"""Create a wireframe inspection PDF from the bundled, published MFCAD STEP."""

from pathlib import Path

import numpy as np

from mfcad_faces import _step_faces
from mfcad_train import file_hash, write_json


ROOT = Path(__file__).resolve().parent


def make_pdf(step, out):
    faces = _step_faces(step.read_bytes(), require_ids=False)
    points = np.concatenate([loop for f in faces for loop in f.loops])
    minimum, maximum = points.min(axis=0), points.max(axis=0)
    commands = ["0.12 0.14 0.17 RG 0.12 0.14 0.17 rg 0.6 w", "24 24 752 492 re S",
                "BT /F1 19 Tf 48 468 Td (MFCAD planar STEP inspection sample) Tj ET",
                "BT /F1 11 Tf 48 440 Td (PART MFCAD-0-0-0-0-14-23   UNITS MM) Tj ET",
                "BT /F1 10 Tf 48 47 Td (Wireframe projections from the paired synthetic STEP. Hidden edges shown.) Tj ET"]
    for a, b, origin in ((0, 1, 55), (0, 2, 304), (1, 2, 552)):
        scale = 176 / max(maximum[a]-minimum[a], maximum[b]-minimum[b])
        name = "XYZ"[a]+"XYZ"[b]
        commands.append(f"BT /F1 12 Tf {origin} 363 Td ({name} view) Tj ET")
        edges = {key: pair for face in faces for key, pair in face.edges.items()}
        for start, end in edges.values():
            x, y = origin+scale*(start[a]-minimum[a]), 127+scale*(start[b]-minimum[b])
            u, v = origin+scale*(end[a]-minimum[a]), 127+scale*(end[b]-minimum[b])
            commands.append(f"{x:.3f} {y:.3f} m {u:.3f} {v:.3f} l S")
    stream = "\n".join(commands).encode("ascii")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 800 540] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length %d >>\nstream\n%s\nendstream" % (len(stream), stream),
    ]
    pdf = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, entry in enumerate(objects, 1):
        offsets.append(len(pdf))
        pdf.extend(b"%d 0 obj\n%s\nendobj\n" % (i, entry))
    pointer = len(pdf)
    pdf.extend(f"xref\n0 {len(objects)+1}\n0000000000 65535 f \n".encode())
    for offset in offsets:
        pdf.extend(f"{offset:010d} 00000 n \n".encode())
    pdf.extend(f"trailer\n<< /Size {len(objects)+1} /Root 1 0 R >>\nstartxref\n{pointer}\n%%EOF\n".encode())
    out.write_bytes(pdf)


if __name__ == "__main__":
    source = ROOT / "mfcad-run" / "sample.step"
    target = ROOT / "final-alpha" / "step" / "sample-drawing.pdf"
    make_pdf(source, target)
    write_json(target.with_name("sample-pair.json"), {"origin": "orthographic projections of published synthetic MFCAD STEP",
        "stepSha256": file_hash(source), "pdfSha256": file_hash(target)})
