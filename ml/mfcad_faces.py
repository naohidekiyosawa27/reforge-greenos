"""Geometric and adjacency descriptors for the planar MFCAD STEP subset."""

from collections import defaultdict
from dataclasses import dataclass
import hashlib
import re

import numpy as np


ENTITY = re.compile(rb"(?m)^\s*#(\d+)\s*=\s*([A-Z][A-Z0-9_]*)\s*\(([^;]*)\)\s*;")
REFERENCE = re.compile(rb"#(\d+)")
FACE_ID = re.compile(rb"^\s*'([0-9]+)'\s*,")

FEATURES = (
    "area_fraction", "area_over_median", "perimeter_norm", "compactness", "boundary_edges",
    "inner_loops", "min_edge_norm", "max_edge_norm", "edge_cv", "corner_cos_min", "corner_cos_max",
    "corners_nonorthogonal", "span_short", "span_mid", "span_long", "centroid_offset",
    "hull_inset", "normal_small", "normal_mid", "normal_large", "neighbors", "neighbor_area_ratio_median",
    "neighbor_area_ratio_max", "neighbor_degree_mean", "neighbor_dot_min", "neighbor_dot_mean",
    "neighbor_dot_max", "nonorthogonal_neighbors", "concave_edge_fraction", "coplanar_neighbors",
    "neighbor_holes", "normal_parallel_faces", "relative_plane_span", "shared_edge_perimeter_frac",
)


@dataclass
class Face:
    entity: int
    number: int | None
    loops: list[np.ndarray]
    normal: np.ndarray
    edges: dict[int, tuple[np.ndarray, np.ndarray]]


def _floats(value):
    return np.array([float(token) for token in value.rsplit(b"(", 1)[1].rstrip(b") \n\r\t").split(b",")])


def _step_faces(step, require_ids):
    entities = {int(n): (kind, args) for n, kind, args in ENTITY.findall(step)}
    if not entities or b"ISO-10303-21;" not in step[:512]:
        raise ValueError("Expected a textual STEP Part 21 model")

    def entry(number, kind):
        actual, args = entities[number]
        if actual != kind:
            raise ValueError(f"Expected {kind.decode()} but found {actual.decode()}")
        return args

    def references(args):
        return [int(match) for match in REFERENCE.findall(args)]

    vertices = {}

    def vertex(number):
        if number not in vertices:
            point, = references(entry(number, b"VERTEX_POINT"))
            xyz = _floats(entry(point, b"CARTESIAN_POINT"))
            if xyz.shape != (3,) or not np.isfinite(xyz).all():
                raise ValueError("Nonfinite or non-3D vertex")
            vertices[number] = xyz
        return vertices[number]

    faces = []
    for entity, (kind, args) in entities.items():
        if kind != b"ADVANCED_FACE":
            continue
        number = FACE_ID.match(args)
        if require_ids and number is None:
            raise ValueError("MFCAD ADVANCED_FACE missing its integer name")
        *bounds, plane = references(args)
        axis, = references(entry(plane, b"PLANE"))
        _, direction, *_ = references(entry(axis, b"AXIS2_PLACEMENT_3D"))
        normal = _floats(entry(direction, b"DIRECTION"))
        if normal.shape != (3,) or not np.isfinite(normal).all() or np.linalg.norm(normal) < 1e-9:
            raise ValueError("Invalid plane normal")
        normal /= np.linalg.norm(normal)
        if args.rstrip().endswith(b".F."):
            normal *= -1
        loops, edges = [], {}
        for bound in bounds:
            bound_kind, bound_args = entities[bound]
            if bound_kind not in (b"FACE_OUTER_BOUND", b"FACE_BOUND"):
                raise ValueError("Unsupported face bound")
            loop, = references(bound_args)
            edges_in_loop = []
            for oriented in references(entry(loop, b"EDGE_LOOP")):
                oriented_args = entry(oriented, b"ORIENTED_EDGE")
                edge, = references(oriented_args)
                start, end, curve = references(entry(edge, b"EDGE_CURVE"))
                if entities[curve][0] in (b"SURFACE_CURVE", b"SEAM_CURVE"):
                    curve = references(entities[curve][1])[0]
                entry(curve, b"LINE")
                if oriented_args.rstrip().endswith(b".F."):
                    start, end = end, start
                edges_in_loop.append((start, end))
                edges[edge] = (vertex(start), vertex(end))
            if len(edges_in_loop) < 3 or any(
                a[1] != b[0] for a, b in zip(edges_in_loop, edges_in_loop[1:] + edges_in_loop[:1])
            ):
                raise ValueError("Open or degenerate boundary loop")
            points = np.array([vertex(start) for start, _ in edges_in_loop])
            # Preserve the outward traversal for concavity and place any explicit outer loop first.
            if bound_args.rstrip().endswith(b".F."):
                points = points[::-1]
                for oriented in references(entry(loop, b"EDGE_LOOP")):
                    edge, = references(entry(oriented, b"ORIENTED_EDGE"))
                    edges[edge] = edges[edge][::-1]
            if bound_kind == b"FACE_OUTER_BOUND":
                loops.insert(0, points)
            else:
                loops.append(points)
        if not loops or not edges:
            raise ValueError("Face without boundary geometry")
        faces.append(Face(entity, int(number.group(1)) if number else None, loops, normal, edges))
    if len(faces) < 4:
        raise ValueError("Too few supported faces for a solid")
    return faces


def describe_step(step, require_ids=False):
    faces = _step_faces(step, require_ids)
    all_points = np.concatenate([loop for face in faces for loop in face.loops])
    lo, hi = all_points.min(axis=0), all_points.max(axis=0)
    extent = hi - lo
    diameter = np.linalg.norm(extent)
    if min(extent) < 1e-9:
        raise ValueError("Degenerate solid bounding box")

    owners = defaultdict(list)
    face_lengths, local, centroids, areas = [], [], [], []
    geometry_signature = []
    eps = 1e-10
    for index, face in enumerate(faces):
        loops = face.loops
        # The largest planar loop bounds the outside. Smaller loops remove surface area.
        vectors = [np.roll(loop, -1, axis=0) - loop for loop in loops]
        loop_areas = [np.linalg.norm(np.cross(loop - loop[0], np.roll(loop - loop[0], -1, axis=0)).sum(axis=0))/2 for loop in loops]
        area = 2 * max(loop_areas) - sum(loop_areas)
        lengths = np.concatenate([np.linalg.norm(value, axis=1) for value in vectors])
        if area <= eps or lengths.min() <= eps:
            raise ValueError("Degenerate face or zero-length edge")
        exterior = loops[int(np.argmax(loop_areas))]
        centroid = exterior.mean(axis=0)
        centroids.append(centroid)
        areas.append(area)
        face_lengths.append(lengths)
        perimeter = lengths.sum()
        corner_cos = np.concatenate([
            (directions * np.roll(directions, 1, axis=0)).sum(axis=1)
            for vec in vectors for directions in [vec / np.linalg.norm(vec, axis=1)[:, None]]
        ])
        span = np.sort(np.ptp(exterior, axis=0) / diameter)
        position = (centroid - lo) / extent
        inset = min(np.minimum(position, 1 - position))
        for edge in face.edges:
            owners[edge].append(index)
        normal = np.sort(np.abs(face.normal))
        local.append((perimeter/diameter, 4*np.pi*area/(perimeter*perimeter), len(lengths), len(loops)-1,
                      lengths.min()/diameter, lengths.max()/diameter, lengths.std()/lengths.mean(),
                      corner_cos.min(), corner_cos.max(), np.count_nonzero(np.abs(corner_cos)>.1),
                      *span.tolist(), np.linalg.norm(position-.5), max(0, inset), *normal.tolist()))
        # Geometry-only signature ignores STEP numbering, face name, iteration order and translation.
        geometry_signature.append(sorted(tuple(sorted(map(tuple, np.rint((loop-lo)*1e6).astype(np.int64)))) for loop in loops))

    if any(len(indices) != 2 for indices in owners.values()):
        raise ValueError("Nonmanifold or unshared edge in planar model")
    normals = np.array([face.normal for face in faces])
    centers = np.array(centroids)
    areas = np.array(areas)
    median_area = np.median(areas)
    total_area = areas.sum()
    rows = []
    for index, (face, intrinsic) in enumerate(zip(faces, local)):
        neighbors, concave, longest_shared = set(), 0, 0.0
        for edge, (start, end) in face.edges.items():
            other = next(v for v in owners[edge] if v != index)
            neighbors.add(other)
            delta = end - start
            edge_length = np.linalg.norm(delta)
            longest_shared = max(longest_shared, edge_length)
            turn = np.dot(delta, np.cross(face.normal, faces[other].normal)) / edge_length
            concave += turn < -.1
        near = sorted(neighbors)
        align = normals[near] @ face.normal
        parallel = np.abs(normals @ face.normal) > .995
        planes = centers[parallel] @ face.normal
        ratios = np.log1p(areas[near]/areas[index])
        rows.append((areas[index]/total_area, np.log1p(areas[index]/median_area), *intrinsic,
                     len(near), np.median(ratios), np.max(ratios),
                     np.mean([len(faces[j].edges) for j in near]),
                     align.min(), align.mean(), align.max(), np.count_nonzero((np.abs(align)>.1)&(np.abs(align)<.98)),
                     concave/len(face.edges), np.count_nonzero(align>.98), sum(len(faces[j].loops)-1 for j in near),
                     np.count_nonzero(parallel), np.ptp(planes)/diameter, longest_shared/face_lengths[index].sum()))
    vectors = np.array(rows, dtype=np.float32)
    if vectors.shape != (len(faces), len(FEATURES)) or not np.isfinite(vectors).all():
        raise ValueError("Invalid geometric descriptor matrix")
    fingerprint = hashlib.sha256(repr(sorted(geometry_signature)).encode("ascii")).hexdigest()
    return vectors, [(face.entity, face.number) for face in faces], fingerprint
