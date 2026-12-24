"""Append the synthetic verification sheet to the pinned DI-51 drawing."""

import argparse
import hashlib
import json
import math
from pathlib import Path
import re


HERE = Path(__file__).resolve().parent


def text(x, y, value, size=12, font="F1"):
    escaped = value.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    escaped = "".join(chr(byte) if byte < 128 else f"\\{byte:03o}" for byte in escaped.encode("cp1252"))
    return f"BT /{font} {size} Tf {x:.3f} {y:.3f} Td ({escaped}) Tj ET"


def path(*points, close=False, fill=False):
    coordinates = " ".join(
        f"{x:.3f} {y:.3f} {'m' if index == 0 else 'l'}"
        for index, (x, y) in enumerate(points)
    )
    return coordinates + (" h" if close else "") + (" f" if fill else " S")


def box(x, y, width, height):
    return f"{x:.3f} {y:.3f} {width:.3f} {height:.3f} re S"


def circle(x, y, radius):
    tangent = radius * 0.5522847498307936
    curves = [
        (x + radius, y + tangent, x + tangent, y + radius, x, y + radius),
        (x - tangent, y + radius, x - radius, y + tangent, x - radius, y),
        (x - radius, y - tangent, x - tangent, y - radius, x, y - radius),
        (x + tangent, y - radius, x + radius, y - tangent, x + radius, y),
    ]
    return (
        f"{x + radius:.3f} {y:.3f} m "
        + " ".join(" ".join(f"{n:.3f}" for n in curve) + " c" for curve in curves)
        + " h S"
    )


def arrow_tip(point, toward):
    x, y = point
    dx, dy = toward[0] - x, toward[1] - y
    length = math.hypot(dx, dy)
    ux, uy = dx / length, dy / length
    return path(
        point,
        (x + 8 * ux - 2 * uy, y + 8 * uy + 2 * ux),
        (x + 8 * ux + 2 * uy, y + 8 * uy - 2 * ux),
        close=True,
        fill=True,
    )


def sheet(expected):
    target = expected["target"]
    plan = expected["plan"]
    origin_x, origin_y = plan["originPt"]
    scale = plan["pointsPerMm"]

    def project(x, y):
        return origin_x + scale * x, origin_y + scale * y

    commands = [
        "0.16 0.18 0.21 RG 0.16 0.18 0.21 rg 0.7 w",
        box(25, 25, 910, 570),
        text(48, 557, "Inline-four engine block", 23, "F2"),
        text(48, 530, "PART DI-51   |   REV C   |   UNITS mm"),
        text(48, 491, "CYLINDER BORE PATTERN", 16, "F2"),
        text(105, 442, "DECK PLAN DETAIL (+Z)", 10, "F2"),
        text(48, 43, "INDEPENDENT VERIFICATION   |   SYNTHETIC STUDY", 10, "F2"),
        text(789, 43, "SHEET 3 / SUPPLEMENT", 10, "F2"),
        "0.72 w",
        box(origin_x, origin_y, 320 * scale, 156 * scale),
        path(project(0, 7), project(320, 7)),
        path(project(0, 149), project(320, 149)),
    ]

    # The casting envelope, deck limits and bolt holes come from engine_block().
    for x in (32, 112, 208, 288):
        for y in (24, 132):
            commands.append(circle(*project(x, y), 5 * scale))

    bore_radius = target["nominalDiameterMm"] * scale / 2
    counterbore_radius = target["counterboreDiameterMm"] * scale / 2
    centers = [bore["centerXYMm"] for bore in target["bores"]]
    for x, y in centers:
        commands.append(circle(*project(x, y), counterbore_radius))
    commands.append("1.05 w")
    for x, y in centers:
        commands.append(circle(*project(x, y), bore_radius))

    # Ordinate extension lines show which center belongs to each boxed dimension.
    y_mm = centers[0][1]
    center_y = project(0, y_mm)[1]
    commands.extend([
        "q 0.43 0.45 0.47 RG 0.5 w [9 3 2 3] 0 d",
        path((87, center_y), (project(*centers[-1])[0] + counterbore_radius + 8, center_y)),
    ])
    for x, y in centers:
        center_x, _ = project(x, y)
        commands.append(path((center_x, 140), (center_x, center_y + counterbore_radius + 8)))
    commands.extend([
        "Q 0.62 w",
        box(56, center_y - 9, 31, 18),
        text(65, center_y - 4, str(y_mm), 11),
        text(56, center_y + 16, "Y", 10, "F2"),
        text(105, 127, "X", 10, "F2"),
    ])
    for x, y in centers:
        center_x, _ = project(x, y)
        commands.extend([
            box(center_x - 18, 122, 36, 18),
            text(center_x - len(str(x)) * 3.06, 127, str(x), 11),
        ])
    commands.append(text(105, 98, "Ordinate values measured from the model origin.", 10))

    frame = expected["frame"]
    left, bottom, symbol_right, top = frame["mergedCharacteristicCellPt"]
    rows = frame["rowsTopToBottom"]
    row_height = (top - bottom) / len(rows)
    symbol_x, symbol_y = (left + symbol_right) / 2, (top + bottom) / 2
    quantity = len(centers)
    size = target["nominalDiameterMm"]
    deviation = target["sizePlusMinusMm"]
    commands.extend([
        "0.9 w",
        text(left, top + 10, f"{quantity}X Ø{size:.2f} ±{deviation:.2f}", 15, "F3"),
        box(left, bottom, symbol_right - left, top - bottom),
        circle(symbol_x, symbol_y, 6),
        path((symbol_x - 9, symbol_y), (symbol_x + 9, symbol_y)),
        path((symbol_x, symbol_y - 9), (symbol_x, symbol_y + 9)),
    ])
    for index, row in enumerate(rows, 1):
        row_bottom = top - index * row_height
        center_y = row_bottom + row_height / 2
        zone_x = symbol_right + 12
        commands.extend([
            box(symbol_right, row_bottom, 58, row_height),
            circle(zone_x, center_y, 4),
            path((zone_x - 5, center_y - 5), (zone_x + 5, center_y + 5)),
            text(symbol_right + 22, center_y - 5, f"{row['tolerance']:.2f}", 15),
        ])
        for datum_index, datum in enumerate(row["datumRefs"]):
            datum_x = symbol_right + 58 + 30 * datum_index
            commands.extend([
                box(datum_x, row_bottom, 30, row_height),
                text(datum_x + 10, center_y - 5, datum, 15),
            ])

    leader_tip = project(*plan["leaderTipMm"][:2])
    elbow = (651, symbol_y)
    commands.extend([
        path((left, symbol_y), elbow, leader_tip),
        arrow_tip(leader_tip, elbow),
        text(left, 328, "Datum features are defined on sheet 2.", 10),
    ])
    return "\n".join(commands).encode("ascii")


def append_page(base, stream):
    # DI-51 has a classic xref table and eight objects. Keep the source bytes
    # intact and update only its page tree in the incremental revision.
    previous_xref = int(re.search(rb"startxref\s+(\d+)\s+%%EOF\s*$", base)[1])
    objects = {
        2: b"<< /Type /Pages /Count 3 /Kids [5 0 R 7 0 R 9 0 R] >>",
        9: (
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 960 620] "
            b"/Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 11 0 R >> >> "
            b"/Contents 10 0 R >>"
        ),
        10: f"<< /Length {len(stream)} >>\nstream\n".encode() + stream + b"\nendstream",
        11: b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    }
    pdf = bytearray(base)
    offsets = {}
    for number, content in objects.items():
        offsets[number] = len(pdf)
        pdf.extend(f"{number} 0 obj\n".encode() + content + b"\nendobj\n")
    xref = len(pdf)
    pdf.extend(b"xref\n2 1\n")
    pdf.extend(f"{offsets[2]:010} 00000 n \n9 3\n".encode())
    for number in range(9, 12):
        pdf.extend(f"{offsets[number]:010} 00000 n \n".encode())
    pdf.extend(
        f"trailer\n<< /Size 12 /Root 1 0 R /Prev {previous_xref} >>\n"
        f"startxref\n{xref}\n%%EOF\n".encode()
    )
    return bytes(pdf)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="compare the saved PDF byte for byte")
    args = parser.parse_args()
    expected = json.loads((HERE / "expected.json").read_text(encoding="utf-8"))
    base = (HERE / expected["basePdf"]).read_bytes()
    step = (HERE / expected["step"]).read_bytes()
    for kind, content in (("basePdf", base), ("step", step)):
        if hashlib.sha256(content).hexdigest() != expected["sourceSha256"][kind]:
            parser.exit(1, f"DI-51 {kind.upper()} checksum differs from the fixture manifest.\n")
    output = HERE / expected["pdf"]
    generated = append_page(base, sheet(expected))
    if hashlib.sha256(generated).hexdigest() != expected["sourceSha256"]["pdf"]:
        parser.exit(1, f"{output.name} checksum differs from the released fixture manifest.\n")
    if args.check:
        if not output.is_file() or output.read_bytes() != generated:
            parser.exit(1, f"{output.name} does not match the generated PDF.\n")
        print(f"{output.name} matches the generated PDF.")
    else:
        output.write_bytes(generated)


if __name__ == "__main__":
    main()
