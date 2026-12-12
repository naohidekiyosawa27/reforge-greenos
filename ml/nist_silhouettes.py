"""Render shaded NIST drawing masks and orthographic CAD silhouettes."""

from collections import deque
from io import BytesIO
from itertools import product
import json
from pathlib import Path
import subprocess

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

FEATURES = ("silhouette_iou", "coarse_dice", "boundary_f1")
GRID = 48
VIEW_DIRECTIONS = [v for v in product((-1, 0, 1), repeat=3) if any(v)]


def largest_component(mask):
    remaining = np.pad(mask, 1)
    best = []
    for y, x in zip(*np.nonzero(remaining)):
        if not remaining[y, x]:
            continue
        pending = deque([(y, x)])
        component = []
        remaining[y, x] = False
        while pending:
            row, col = pending.popleft()
            component.append((row - 1, col - 1))
            for next_y, next_x in ((row - 1, col), (row + 1, col),
                                   (row, col - 1), (row, col + 1)):
                if remaining[next_y, next_x]:
                    remaining[next_y, next_x] = False
                    pending.append((next_y, next_x))
        if len(component) > len(best):
            best = component
    if not best:
        raise ValueError("Drawing lacks a connected shaded region")
    result = np.zeros_like(mask, dtype=np.uint8)
    rows, cols = np.array(best).T
    result[rows, cols] = 255
    return Image.fromarray(result)


def drawing_views(path):
    rendered = subprocess.check_output([
        "pdftoppm", "-q", "-f", "1", "-l", "1", "-scale-to", "600", str(path.resolve()),
    ], timeout=60)
    with Image.open(BytesIO(rendered)) as image:
        pixels = np.asarray(image.convert("RGB"), dtype=np.int16)
    red, green, blue = np.moveaxis(pixels, -1, 0)
    # NIST prints PMI in blue over shaded parts. Remove blue, near-white and near-black pixels.
    blue_ink = (np.abs(red - green) <= 14) & (blue - red >= 40)
    filled = (pixels.min(axis=2) < 245) & (pixels.max(axis=2) > 30) & ~blue_ink
    mask = Image.fromarray(filled.astype(np.uint8) * 255)
    mask = mask.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))
    mask = mask.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(5))
    part = largest_component(np.asarray(mask) > 0)
    bbox = part.getbbox()
    if (bbox[2] - bbox[0]) * (bbox[3] - bbox[1]) < 1024 or np.count_nonzero(part) < 700:
        raise ValueError(f"Drawing has too little shaded geometry: {path.name}")
    crop = part.crop(bbox)
    return describe([normalize(crop.rotate(degrees, expand=True))
                     for degrees in range(0, 360, 15)])


def cad_views(path):
    meshes = json.loads(subprocess.check_output([
        "node", str(Path(__file__).with_name("step_mesh.cjs").resolve()), str(path.resolve()),
    ], timeout=60))
    vertices = [np.asarray(mesh["vertices"]).reshape(-1, 3) for mesh in meshes]
    triangles = [np.asarray(mesh["triangles"], dtype=int).reshape(-1, 3) for mesh in meshes]
    return describe([project_mask(direction, vertices, triangles) for direction in VIEW_DIRECTIONS])


def project_mask(direction, vertices, triangles):
    toward = np.asarray(direction) / np.linalg.norm(direction)
    world_up = [0, 1, 0] if abs(toward[2]) == 1 else [0, 0, 1]
    right = np.cross(world_up, toward)
    right /= np.linalg.norm(right)
    down = np.cross(right, toward)
    projections = [points @ np.array([right, down]).T for points in vertices]
    all_points = np.concatenate(projections)
    low = all_points.min(axis=0)
    spans = all_points.max(axis=0) - low
    if not np.all(np.isfinite(spans)) or spans.max() == 0:
        raise ValueError("Degenerate STEP mesh projection")
    scale = 90 / spans.max()
    mask = Image.new("L", (96, 96))
    draw = ImageDraw.Draw(mask)
    for points, faces in zip(projections, triangles):
        pixels = np.rint((points - low) * scale + 2).astype(int)
        for a, b, c in pixels[faces].tolist():
            draw.polygon([tuple(a), tuple(b), tuple(c)], fill=255)
    return normalize(mask)


def normalize(mask):
    cropped = mask.crop(mask.getbbox())
    factor = (GRID - 4) / max(cropped.size)
    size = tuple(max(1, round(length * factor)) for length in cropped.size)
    canvas = Image.new("L", (GRID, GRID))
    canvas.paste(cropped.resize(size, Image.Resampling.NEAREST),
                 tuple((GRID - length) // 2 for length in size))
    return canvas


def describe(masks):
    foreground = []
    coarse = []
    edge = []
    near_edge = []
    for mask in masks:
        foreground.append(np.asarray(mask).ravel() > 0)
        coarse.append(np.asarray(mask.resize((12, 12), Image.Resampling.BOX)).ravel() / 255)
        boundary = np.asarray(mask) > np.asarray(mask.filter(ImageFilter.MinFilter(3)))
        edge.append(boundary.ravel())
        dilated = Image.fromarray(boundary).convert("L").filter(ImageFilter.MaxFilter(5))
        near_edge.append(np.asarray(dilated).ravel() > 0)
    return tuple(np.asarray(values, dtype=np.float32)
                 for values in (foreground, coarse, edge, near_edge))


def similarities(drawing, cad):
    draw_mask, draw_coarse, draw_edge, draw_near = drawing
    cad_mask, cad_coarse, cad_edge, cad_near = cad
    intersection = draw_mask @ cad_mask.T
    union = draw_mask.sum(axis=1)[:, None] + cad_mask.sum(axis=1) - intersection
    iou = intersection / union
    coarse_match = (2 * (draw_coarse @ cad_coarse.T)
                    / ((draw_coarse ** 2).sum(axis=1)[:, None] + (cad_coarse ** 2).sum(axis=1)))
    precision = (draw_edge @ cad_near.T) / draw_edge.sum(axis=1)[:, None]
    recall = (draw_near @ cad_edge.T) / cad_edge.sum(axis=1)
    boundary = 2 * precision * recall / np.maximum(precision + recall, 1e-6)
    return np.array([iou.max(), coarse_match.max(), boundary.max()], dtype=np.float64)
