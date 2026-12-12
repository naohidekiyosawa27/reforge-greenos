"""Pinned CADsy inputs and independently marked NIST evaluation crops."""

from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
import hashlib
import json
import math
from pathlib import Path
import time
from urllib.request import Request, urlopen
from zipfile import ZipFile

from PIL import Image


ROOT = Path(__file__).resolve().parent
RUN = ROOT / "gdt-run"
LOCK = ROOT / "gdt_sources.json"
NIST_ROIS = ROOT / "gdt_nist_rois.json"
NIST_ARCHIVE = ROOT / "nist-pairs" / "sources.zip"
CADSY_CACHE = RUN / "cache" / "cadsy"
FRAME = "feature_control_frame"
TARGET_TYPES = {FRAME, "dimension", "callout", "datum_definition"}
PROFILES = ("asme", "iso")
SPLIT_SALT = "greenos-gdt-v1"


@dataclass
class Crop:
    id: str
    group: str
    document: str
    style: str
    label: str
    box: tuple
    image: Image.Image

    @property
    def target(self):
        return int(self.label == FRAME)

    @property
    def pixel_hash(self):
        header = f"L:{self.image.width}x{self.image.height}:".encode("ascii")
        return sha256(header + self.image.tobytes())


def sha256(raw):
    return hashlib.sha256(raw).hexdigest()


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def matches(raw, spec):
    return len(raw) == spec["bytes"] and sha256(raw) == spec["sha256"]


def verify_cache(cache, lock):
    missing = []
    for path, spec in lock["files"].items():
        target = cache / path
        if not target.is_file() or not matches(target.read_bytes(), spec):
            missing.append(path)
    if missing:
        raise ValueError(f"{len(missing)} CADsy files missing or altered. Run fetch. First: {missing[0]}")


def fetch(cache):
    lock = read_json(LOCK)
    base = f"https://huggingface.co/datasets/{lock['repository']}/resolve/{lock['revision']}"

    def download(entry):
        path, spec = entry
        target = cache / path
        if target.is_file() and matches(target.read_bytes(), spec):
            return False
        for attempt in range(4):
            try:
                request = Request(f"{base}/{path}", headers={"User-Agent": "greenos-gdt-baseline/1"})
                with urlopen(request, timeout=40) as response:
                    raw = response.read(spec["bytes"] + 1)
                break
            except OSError:
                if attempt == 3:
                    raise
                time.sleep(2 ** attempt)
        if not matches(raw, spec):
            raise ValueError(f"CADsy download checksum mismatch: {path}")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(raw)
        return True

    with ThreadPoolExecutor(max_workers=12) as pool:
        downloaded = sum(pool.map(download, lock["files"].items()))
    return {"verified_files": len(lock["files"]), "downloaded_files": downloaded}


def normalized_box(box, size):
    x0, y0, x1, y1 = box
    if not (0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1):
        raise ValueError(f"Invalid normalized XYXY box: {box}")
    width, height = size
    return (math.floor(x0 * width), math.floor(y0 * height),
            math.ceil(x1 * width), math.ceil(y1 * height))


def cadsy_splits(groups):
    groups = list(groups)
    if len(groups) < 5 or len(groups) != len(set(groups)):
        raise ValueError("Expected at least five distinct original part IDs")
    ordered = sorted(groups, key=lambda group: sha256(f"{SPLIT_SALT}:{group}".encode()))
    test = set(ordered[:len(ordered) // 5])
    return {group: "test" if group in test else "train" for group in sorted(groups)}


def load_cadsy(cache):
    lock = read_json(LOCK)
    verify_cache(cache, lock)
    manifest = [json.loads(line) for line in (cache / "metadata.jsonl").read_bytes().splitlines()]
    splits = cadsy_splits(row["uuid"] for row in manifest)
    step_hashes = {lock["files"][row["model_step"]]["sha256"] for row in manifest}
    if len(step_hashes) != len(manifest):
        raise ValueError("Duplicate STEP bytes across CADsy part IDs")

    crops = {"train": [], "test": []}
    sheets = []
    annotation_types = Counter()
    characteristics = Counter()
    used_image_hashes = set()
    for row in manifest:
        group = row["uuid"]
        split = splits[group]
        for style in PROFILES:
            path = row[f"{style}_image"]
            labels = row[f"{style}_labels"]
            image_hash = lock["files"][path]["sha256"]
            if image_hash in used_image_hashes:
                raise ValueError(f"Duplicate CADsy sheet: {path}")
            used_image_hashes.add(image_hash)
            document = f"{row['part_id']}/{style}"
            sheets.append({"document": document, "split": split, "group": group,
                           "source_row": row["source_row"], "image": path, "labels": labels,
                           "step": row["model_step"]})
            annotations = read_json(cache / labels)["annotations"]
            with Image.open(cache / path) as png:
                gray = png.convert("L")
            for index, annotation in enumerate(annotations):
                label = annotation["type"]
                annotation_types[label] += 1
                if label == FRAME:
                    characteristics[annotation["text"].split("|")[0]] += 1
                if label in TARGET_TYPES:
                    box = normalized_box(annotation["box"], gray.size)
                    crops[split].append(Crop(f"{document}/{index}", group, document,
                                             style, label, box, gray.crop(box)))
    inventory = {
        "original_step_parts": len(step_hashes),
        "published_sheets": len(sheets),
        "published_boxes": sum(annotation_types.values()),
        "published_boxes_by_type": dict(sorted(annotation_types.items())),
        "published_frames_by_characteristic": dict(sorted(characteristics.items())),
        "generated_augmentation_instances": 0,
    }
    return crops, sheets, inventory


def roi_corners(roi):
    ax, ay, bx, by, dx, dy = roi
    if (bx - ax) * dy - (by - ay) * dx <= 0:
        raise ValueError(f"Invalid oriented ROI: {roi}")
    return ((ax, ay), (ax + dx, ay + dy), (bx + dx, by + dy), (bx, by))


def rectified_roi(image, roi):
    upper_left, lower_left, lower_right, upper_right = roi_corners(roi)
    width = round(math.dist(upper_left, upper_right))
    height = round(math.dist(upper_left, lower_left))
    quad = (*upper_left, *lower_left, *lower_right, *upper_right)
    return image.transform((width, height), Image.Transform.QUAD, quad, Image.Resampling.BICUBIC)


def load_nist(archive):
    import pypdfium2 as pdfium

    annotations = read_json(NIST_ROIS)
    if sha256(archive.read_bytes()) != annotations["archive_sha256"]:
        raise ValueError("Unexpected NIST source archive SHA-256")
    results = {"axis_aligned": [], "rectified": []}
    with ZipFile(archive) as source:
        for case in annotations["documents"]:
            raw = source.read(case["member"])
            if sha256(raw) != case["sha256"]:
                raise ValueError(f"Unexpected NIST PDF SHA-256: {case['member']}")
            with pdfium.PdfDocument(raw) as pdf:
                page = pdf[case["page"] - 1]
                bitmap = page.render(scale=annotations["render_scale"])
                try:
                    gray = bitmap.to_pil().convert("L")
                finally:
                    bitmap.close()
                    page.close()
            if list(gray.size) != annotations["render_size"]:
                raise ValueError(f"Unexpected rendered PDF size: {case['member']}")
            document = f"{case['id']}/page-{case['page']}"
            for index, (label, _, roi) in enumerate(case["regions"], start=1):
                xs, ys = zip(*roi_corners(roi))
                box = (min(xs), min(ys), max(xs), max(ys))
                if label not in TARGET_TYPES or not (
                    0 <= box[0] < box[2] <= gray.width and 0 <= box[1] < box[3] <= gray.height
                ):
                    raise ValueError(f"Invalid NIST annotation: {document}/{index}")
                common = (f"{document}/{index}", case["group"], document, "nist_asme", label, box)
                results["axis_aligned"].append(Crop(*common, gray.crop(box)))
                results["rectified"].append(Crop(*common, rectified_roi(gray, roi)))
    return results
