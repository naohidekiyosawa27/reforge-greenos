"""Check fixed CAPP replay intervals against a one-machine CP-SAT model."""

import argparse
from hashlib import sha256
from importlib.metadata import version
import json
from math import ceil
from pathlib import Path

from planning.run import optimize_schedule, verify_schedule


def solve(case):
    assignment, status, _ = optimize_schedule(case)
    if assignment is None:
        return {"status": status}
    verified = verify_schedule(case, assignment)
    assert not verified["violations"], verified
    return {"status": status, "makespan_ms": verified["makespan_s"]}


def benchmark(replay, machine):
    # The shared solver works on integer ticks. Use one tick per millisecond here.
    operations = [{
        "id": op["id"],
        "after": list(op["after"]),
        "alternatives": {machine: [ceil((op["end_s"] - op["start_s"]) * 1000), 0]},
    } for op in replay["operations"]]
    horizon = sum(op["alternatives"][machine][0] for op in operations)
    case = {"operations": operations, "horizon_s": horizon}
    feasible = solve(case)
    assert feasible == {"status": "OPTIMAL", "makespan_ms": horizon}, feasible
    observed = replay["cycle_s"] * 1000
    assert -1e-7 <= horizon - observed < len(operations) + 1e-7

    short = solve({**case, "horizon_s": horizon - 1})
    assert short == {"status": "INFEASIBLE"}, short
    root, *rest = operations
    last = rest[-1]
    assert root["id"] in last["after"]
    cycle = solve({**case, "operations": [{**root, "after": [last["id"]]}, *rest]})
    assert cycle == {"status": "INFEASIBLE"}, cycle
    return {"run": replay["id"], "operations": len(operations), "browser_cycle_ms": observed,
            "rounded_machine_window_ms": horizon, "schedule": feasible,
            "capacity_one_tick_short": short, "circular_dependency": cycle}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("browser_evidence", type=Path)
    parser.add_argument("--static-evidence", type=Path)
    args = parser.parse_args()
    raw = args.browser_evidence.read_bytes()
    evidence = json.loads(raw)
    assert {case["id"] for case in evidence["cases"]} == {"DI-01", "DI-12"}
    build_hashes = {evidence["build"]: sha256(raw).hexdigest()}
    if args.static_evidence:
        other_raw = args.static_evidence.read_bytes()
        other = json.loads(other_raw)
        assert evidence["build"] == "offline" and other["build"] == "static"
        assert evidence["cases"] == other["cases"] and evidence["controls"] == other["controls"]
        build_hashes[other["build"]] = sha256(other_raw).hexdigest()
    print(json.dumps({
        "scope": "Synthetic VMC single-machine scheduling with fixed durations from browser replay.",
        "ortools": version("ortools"),
        "browserEvidenceSha256": build_hashes,
        "runnerSha256": sha256(Path(__file__).read_bytes()).hexdigest(),
        "cases": [{"id": case["id"], "results": [benchmark(run, case["machine"]) for run in case["runs"]]}
                  for case in evidence["cases"]],
    }, indent=2))


if __name__ == "__main__":
    main()
