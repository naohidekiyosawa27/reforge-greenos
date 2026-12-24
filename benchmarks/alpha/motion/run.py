"""Verify independent analytical one-axis, rest-to-rest profiles with Ruckig."""

from hashlib import sha256
import json
import math
from pathlib import Path
import platform

import ruckig

FIXTURES = Path(__file__).with_name("fixtures.json")
TOLERANCE = 1e-8
INTERVALS = 1200


def close(actual, expected):
    return math.isclose(actual, expected, rel_tol=0, abs_tol=TOLERANCE)


def run_case(case):
    length = case["length_mm"]
    velocity = case["velocity_mm_s"]
    accel = case["acceleration_mm_s2"]
    jerk = case["jerk_mm_s3"]
    params = ruckig.InputParameter(1)
    params.current_position = [0.0]
    params.current_velocity = [0.0]
    params.current_acceleration = [0.0]
    params.target_position = [length]
    params.target_velocity = [0.0]
    params.target_acceleration = [0.0]
    params.max_velocity = [velocity]
    params.max_acceleration = [accel]
    params.max_jerk = [jerk]
    trajectory = ruckig.Trajectory(1)
    status = ruckig.Ruckig(1).calculate(params, trajectory)
    assert status in (ruckig.Result.Working, ruckig.Result.Finished), status
    duration = trajectory.duration
    assert close(duration, case["expected_s"]), (case["id"], duration, case["expected_s"])

    step = duration / INTERVALS
    samples = []
    for index in range(INTERVALS + 1):
        t = duration if index == INTERVALS else index * step
        position, speed, acceleration, *_ = trajectory.at_time(t)
        samples.append((position[0], speed[0], acceleration[0]))
    assert all(close(x, y) for x, y in zip(samples[0], (0, 0, 0)))
    assert all(close(x, y) for x, y in zip(samples[-1], (length, 0, 0)))
    assert all(right[0] >= left[0] - TOLERANCE for left, right in zip(samples, samples[1:]))
    vmax = max(abs(sample[1]) for sample in samples)
    amax = max(abs(sample[2]) for sample in samples)
    sampled_jerk = max(abs(right[2] - left[2]) / step for left, right in zip(samples, samples[1:]))
    assert vmax <= velocity + TOLERANCE and close(vmax, case["peak_velocity_mm_s"])
    assert amax <= accel + TOLERANCE and close(amax, case["peak_acceleration_mm_s2"])
    assert sampled_jerk <= jerk + TOLERANCE and close(sampled_jerk, jerk)

    comparison = 2 * math.sqrt(length / accel) if length < velocity**2 / accel else length / velocity + velocity / accel
    return {
        "id": case["id"], "analytical_jerk_limited_s": case["expected_s"],
        "ruckig_s": duration, "acceleration_only_s": comparison,
        "peak_sampled_velocity_mm_s": vmax, "peak_sampled_acceleration_mm_s2": amax,
        "peak_interval_mean_abs_jerk_mm_s3": sampled_jerk, "sampled_intervals": INTERVALS,
    }


def main():
    raw = FIXTURES.read_bytes()
    fixture = json.loads(raw)
    report = {
        "fixture_sha256": sha256(raw).hexdigest(),
        "source_sha256": sha256(Path(__file__).read_bytes()).hexdigest(),
        "provenance": fixture["provenance"],
        "environment": {
            "python": platform.python_version(), "os": platform.system(), "arch": platform.machine(),
            "ruckig": ruckig.__version__,
        },
        "results": [run_case(case) for case in fixture["cases"]],
    }
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
