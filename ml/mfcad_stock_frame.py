"""Estimate a rotation-equivariant reference frame from planar face normals."""

import re

import numpy as np

from mfcad_faces import ENTITY, _step_faces, describe_step


FRAME_ID = "dominant-orthogonal-normals-v1"
TUPLE = re.compile(rb"\(([^()]*)\)\s*$")


def loop_area(points):
    offsets = points - points[0]
    return np.linalg.norm(np.cross(offsets, np.roll(offsets, -1, axis=0)).sum(axis=0)) / 2


def stock_frame(faces):
    normals = np.array([face.normal for face in faces])
    areas = []
    for face in faces:
        loops = [loop_area(points) for points in face.loops]
        areas.append(2 * max(loops) - sum(loops))
    areas = np.array(areas)
    if not np.isfinite(areas).all() or np.any(areas <= 1e-10):
        raise ValueError("Degenerate face area in frame estimation")
    unique = []
    for normal in normals:
        if not any(abs(float(normal @ axis)) >= 1 - 1e-8 for axis in unique):
            unique.append(normal)
    best_score = 0.
    best_basis = None
    margin = float(areas.sum()) * 1e-9
    for i, x in enumerate(unique):
        for direction in unique[i+1:]:
            alignment = float(x @ direction)
            if abs(alignment) >= 1e-6:
                continue
            y = direction - alignment * x
            y /= np.linalg.norm(y)
            z = np.cross(x, y)
            basis = np.vstack((x, y, z))
            covered = np.max(np.abs(normals @ basis.T), axis=1) >= 1 - 1e-7
            score = float(areas[covered].sum())
            if score > best_score + margin:
                best_score, best_basis = score, basis
    if best_basis is None:
        raise ValueError("No defensible orthogonal frame for planar model")
    return best_basis, faces[0].loops[0][0]


def transform_step(step, transform_point, transform_direction):
    """Apply a rigid coordinate transform to textual 3D STEP tuples only."""
    def replace(match):
        _, kind, args = match.groups()
        if kind not in (b"CARTESIAN_POINT", b"DIRECTION"):
            return match[0]
        coordinates = TUPLE.search(args)
        if not coordinates:
            return match[0]
        terms = coordinates[1].split(b",")
        if len(terms) != 3:
            return match[0]
        original = np.array([float(term) for term in terms])
        values = transform_point(original) if kind == b"CARTESIAN_POINT" else transform_direction(original)
        start = match.start(3) - match.start() + coordinates.start(1)
        end = match.start(3) - match.start() + coordinates.end(1)
        terms = [format(value, ".16G") for value in values]
        encoded = ",".join(term if "." in term or "E" in term else term + ".0" for term in terms).encode("ascii")
        return match[0][:start] + encoded + match[0][end:]
    return ENTITY.sub(replace, step)


def describe_in_stock_frame(step, require_ids=False):
    faces = _step_faces(step, require_ids)
    basis, origin = stock_frame(faces)
    normalized = transform_step(step, lambda point: np.rint((basis @ (point-origin)) * 1e8)/1e8,
                               lambda direction: np.rint((basis @ direction) * 1e12)/1e12)
    return describe_step(normalized, require_ids=require_ids)


def rotated_copy(step, seed):
    """Return a reproducible proper rotation and translation for robustness evaluation."""
    rng = np.random.default_rng(seed)
    rotation, _ = np.linalg.qr(rng.normal(size=(3, 3)))
    if np.linalg.det(rotation) < 0:
        rotation[:, 0] *= -1
    displacement = rng.uniform(-35, 35, 3)
    return transform_step(step, lambda point: rotation @ point + displacement, lambda direction: rotation @ direction)
