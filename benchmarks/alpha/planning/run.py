"""Run synthetic 2D Nesting and CAPP scheduling with independent result checks."""

from collections import defaultdict
from hashlib import sha256
from importlib.metadata import version
from itertools import combinations, product
import json
import math
from pathlib import Path
import platform

from ortools.sat.python import cp_model
import shapely
from shapely.affinity import rotate, translate
from shapely.geometry import Polygon, box

TOLERANCE = 1e-9
FIXTURES = Path(__file__).with_name("fixtures.json")
FEASIBLE = (cp_model.OPTIMAL, cp_model.FEASIBLE)


def solver():
    engine = cp_model.CpSolver()
    engine.parameters.num_search_workers = 1
    engine.parameters.random_seed = 17
    engine.parameters.max_time_in_seconds = 15
    return engine


def nesting_candidates(case):
    width, height = case["sheet_mm"]
    margin = case["margin_mm"]
    step = case["step_mm"]
    usable = box(margin, margin, width - margin, height - margin)
    candidates, areas_twice = {}, {}
    for part in case["parts"]:
        part_id = part["id"]
        polygon = Polygon(part["shell"], part.get("holes", []))
        if not polygon.is_valid or polygon.is_empty:
            raise ValueError(f"Invalid nominal geometry for {part_id}")
        areas_twice[part_id] = round(2 * polygon.area)
        if not math.isclose(2 * polygon.area, areas_twice[part_id], abs_tol=TOLERANCE):
            raise ValueError(f"Unexpected area units for {part_id}")
        entries = []
        for angle in part["angles"]:
            oriented = rotate(polygon, angle, origin=(0, 0))
            min_x, min_y, max_x, max_y = oriented.bounds
            last_x = math.floor(width - margin - (max_x - min_x) + TOLERANCE)
            last_y = math.floor(height - margin - (max_y - min_y) + TOLERANCE)
            for y, x in product(range(margin, last_y + 1, step), range(margin, last_x + 1, step)):
                positioned = translate(oriented, x - min_x, y - min_y)
                if usable.covers(positioned):
                    entries.append(((part_id, x, y, angle), positioned))
        candidates[part_id] = entries
    return candidates, areas_twice


def conflict(left, right, gap):
    if gap > 0:
        return left.distance(right) + TOLERANCE < gap
    return left.relate_pattern(right, "T********")


def first_fit(candidates, gap):
    selected = []
    for options in candidates.values():
        for placement, polygon in options:
            if all(not conflict(polygon, candidate, gap) for _, candidate in selected):
                selected.append((placement, polygon))
                break
    return [placement for placement, _ in selected]


def optimize_nesting(candidates, areas_twice, gap):
    model = cp_model.CpModel()
    options = {
        part_id: [(model.new_bool_var(f"{part_id}_{index}"), placement, polygon)
                  for index, (placement, polygon) in enumerate(entries)]
        for part_id, entries in candidates.items()
    }
    for entries in options.values():
        model.add_at_most_one(variable for variable, _, _ in entries)
    for left, right in combinations(options.values(), 2):
        for (a, _, p), (b, _, q) in product(left, right):
            if conflict(p, q, gap):
                model.add_bool_or([~a, ~b])
    model.maximize(sum(areas_twice[part_id] * variable
                       for part_id, entries in options.items() for variable, _, _ in entries))
    engine = solver()
    status = engine.solve(model)
    if status not in FEASIBLE:
        raise RuntimeError(f"No verified nesting candidate: {engine.status_name(status)}")
    selected = [placement for entries in options.values()
                for variable, placement, _ in entries if engine.boolean_value(variable)]
    return selected, engine.status_name(status), engine.best_objective_bound / 2


def placed_shape(part, x, y, angle):
    # Rebuild from raw vertices to check the layout independently of the search transforms.
    quarter_turns = {
        0: lambda u, v: (u, v), 90: lambda u, v: (-v, u),
        180: lambda u, v: (-u, -v), 270: lambda u, v: (v, -u),
    }
    turn = quarter_turns[angle]
    outline = [turn(*point) for point in part["shell"]]
    offset_x = x - min(u for u, _ in outline)
    offset_y = y - min(v for _, v in outline)

    def transform(vertices):
        return [(u + offset_x, v + offset_y) for u, v in (turn(*point) for point in vertices)]

    return Polygon(transform(part["shell"]), [transform(hole) for hole in part.get("holes", [])])


def verify_nesting(case, placements):
    parts = {part["id"]: part for part in case["parts"]}
    width, height = case["sheet_mm"]
    margin = case["margin_mm"]
    gap = case["kerf_mm"] + case["web_mm"]
    polygons = {}
    violations = set()
    for part_id, x, y, angle in placements:
        if part_id in polygons or part_id not in parts:
            violations.add("part_identity")
            continue
        part = parts[part_id]
        if angle not in part["angles"]:
            violations.add("rotation")
            continue
        polygon = placed_shape(part, x, y, angle)
        polygons[part_id] = polygon
        low_x, low_y, high_x, high_y = polygon.bounds
        if min(low_x, low_y, width - high_x, height - high_y) < margin - TOLERANCE:
            violations.add("sheet_margin")
    for left, right in combinations(polygons.values(), 2):
        if left.intersection(right).area > TOLERANCE:
            violations.add("interior_overlap")
        if left.distance(right) + TOLERANCE < gap:
            violations.add("spacing")
    area = sum(polygon.area for polygon in polygons.values())
    return {
        "violations": sorted(violations),
        "placed_area_mm2": area,
        "sheet_utilization_percent": 100 * area / (width * height),
        "unplaced": sorted(set(parts) - polygons.keys()),
    }


def benchmark_nesting(case):
    candidates, areas_twice = nesting_candidates(case)
    gap = case["kerf_mm"] + case["web_mm"]
    baseline = first_fit(candidates, gap)
    candidate, status, bound = optimize_nesting(candidates, areas_twice, gap)
    before = verify_nesting(case, baseline)
    after = verify_nesting(case, candidate)
    assert not before["violations"], (case["id"], before)
    assert not after["violations"], (case["id"], after)
    assert status == "OPTIMAL" and after["placed_area_mm2"] == case["expected_area_mm2"], case["id"]
    controls = {}
    for control in case.get("controls", []):
        errors = verify_nesting(case, control["placements"])["violations"]
        assert control["error"] in errors, (case["id"], control, errors)
        controls[control["error"]] = errors
    return {
        "id": case["id"], "solver_status": status, "grid_upper_bound_mm2": bound,
        "grid_candidate_count": sum(map(len, candidates.values())),
        "first_fit": {**before, "placements": baseline},
        "cp_sat": {**after, "placements": candidate},
        "negative_controls": controls,
    }


def greedy_schedule(case):
    assignments = {}
    machine_available = defaultdict(int)
    waiting = case["operations"].copy()
    while waiting:
        ready = next((op for op in waiting if all(p in assignments for p in op["after"])), None)
        if ready is None:
            return None
        release = max((assignments[p][3] for p in ready["after"]), default=0)
        choices = []
        for machine, (duration, energy) in ready["alternatives"].items():
            start = max(release, machine_available[machine])
            choices.append((start + duration, machine, start))
        end, machine, start = min(choices)
        if end > case["horizon_s"]:
            return None
        machine_available[machine] = end
        assignments[ready["id"]] = (ready["id"], machine, start, end)
        waiting.remove(ready)
    return list(assignments.values())


def optimize_schedule(case):
    model = cp_model.CpModel()
    horizon = case["horizon_s"]
    intervals = defaultdict(list)
    starts, ends, choices, energy_terms = {}, {}, {}, []
    for op in case["operations"]:
        name = op["id"]
        start = starts[name] = model.new_int_var(0, horizon, f"start_{name}")
        end = ends[name] = model.new_int_var(0, horizon, f"end_{name}")
        choices[name] = {}
        for machine, (duration, energy) in op["alternatives"].items():
            selected = choices[name][machine] = model.new_bool_var(f"{name}_{machine}")
            interval = model.new_optional_interval_var(start, duration, end, selected, f"span_{name}_{machine}")
            intervals[machine].append(interval)
            energy_terms.append(energy * selected)
        model.add_exactly_one(choices[name].values())
    for machine_intervals in intervals.values():
        model.add_no_overlap(machine_intervals)
    for op in case["operations"]:
        for parent in op["after"]:
            model.add(starts[op["id"]] >= ends[parent])
    makespan = model.new_int_var(0, horizon, "makespan")
    model.add_max_equality(makespan, list(ends.values()))
    model.minimize(makespan)
    time_solver = solver()
    status = time_solver.solve(model)
    time_status = time_solver.status_name(status)
    if status not in FEASIBLE:
        return None, time_status, None
    if status != cp_model.OPTIMAL:
        raise RuntimeError(f"Time optimum not established: {time_status}")
    model.add(makespan == time_solver.value(makespan))
    model.minimize(sum(energy_terms))
    energy_solver = solver()
    energy_status = energy_solver.solve(model)
    if energy_status not in FEASIBLE:
        raise RuntimeError("No schedule at proven time optimum")
    assignment = [
        (name, machine, energy_solver.value(starts[name]), energy_solver.value(ends[name]))
        for name, alternatives in choices.items() for machine, selected in alternatives.items()
        if energy_solver.boolean_value(selected)
    ]
    return assignment, time_status, energy_solver.status_name(energy_status)


def verify_schedule(case, assignments):
    operations = {op["id"]: op for op in case["operations"]}
    by_id = {entry[0]: entry for entry in assignments}
    violations = set()
    energy = 0
    if len(by_id) != len(assignments) or operations.keys() != by_id.keys():
        violations.add("operation_identity")
    for name, machine, start, end in assignments:
        if not 0 <= start < end <= case["horizon_s"]:
            violations.add("time_window")
        op = operations.get(name)
        if op is None or machine not in op["alternatives"]:
            violations.add("ineligible_machine")
            continue
        duration, wh = op["alternatives"][machine]
        energy += wh
        if end - start != duration:
            violations.add("duration")
        if any(parent not in by_id or by_id[parent][3] > start for parent in op["after"]):
            violations.add("precedence")
    for (_, machine_a, start_a, end_a), (_, machine_b, start_b, end_b) in combinations(assignments, 2):
        if machine_a == machine_b and max(start_a, start_b) < min(end_a, end_b):
            violations.add("machine_overlap")
    return {
        "violations": sorted(violations),
        "makespan_s": max((entry[3] for entry in assignments), default=0),
        "energy_wh": energy,
    }


def benchmark_capp(case):
    baseline = greedy_schedule(case)
    candidate, time_status, energy_status = optimize_schedule(case)
    before = None if baseline is None else {**verify_schedule(case, baseline), "assignments": baseline}
    after = None if candidate is None else {**verify_schedule(case, candidate), "assignments": candidate}
    if before is not None:
        assert not before["violations"], (case["id"], before)
    if case["expected"] is None:
        assert time_status == "INFEASIBLE" and after is None, (case["id"], time_status)
    else:
        assert time_status == energy_status == "OPTIMAL", (case["id"], time_status, energy_status)
        assert not after["violations"], (case["id"], after)
        assert [after["makespan_s"], after["energy_wh"]] == case["expected"], (case["id"], after)
    controls = {}
    for control in case.get("controls", []):
        errors = verify_schedule(case, control["assignments"])["violations"]
        assert control["error"] in errors, (case["id"], control, errors)
        controls[control["error"]] = errors
    return {
        "id": case["id"], "time_status": time_status, "energy_status": energy_status,
        "greedy": before, "cp_sat": after, "negative_controls": controls,
    }


def main():
    raw = FIXTURES.read_bytes()
    cases = json.loads(raw)
    research = {
        "fixture_version": cases["version"],
        "fixture_sha256": sha256(raw).hexdigest(),
        "source_sha256": sha256(Path(__file__).read_bytes()).hexdigest(),
        "provenance": cases["provenance"],
        "environment": {
            "python": platform.python_version(), "os": platform.system(), "arch": platform.machine(),
            "ortools": version("ortools"), "shapely": version("shapely"), "geos": shapely.geos_version_string,
        },
        "nesting": [benchmark_nesting(case) for case in cases["nesting"]],
        "capp": [benchmark_capp(case) for case in cases["capp"]],
    }
    print(json.dumps(research, indent=2))


if __name__ == "__main__":
    main()
