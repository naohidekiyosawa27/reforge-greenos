"""Create the image-only DI-51 OCR fixture from sheet 3 using Poppler."""

import argparse
from pathlib import Path
import subprocess
import zlib


HERE = Path(__file__).resolve().parent
SOURCE = HERE / "DI-51-composite-position.pdf"
OUTPUT = HERE / "DI-51-composite-position-raster.pdf"


def render_sheet():
    result = subprocess.run(
        [
            "pdftoppm", "-f", "3", "-l", "3", "-r", "300",
            "-gray", "-singlefile", str(SOURCE),
        ],
        check=True,
        stdout=subprocess.PIPE,
    )
    magic, dimensions, depth, pixels = result.stdout.split(b"\n", 3)
    width, height = map(int, dimensions.split())
    if magic != b"P5" or depth != b"255" or len(pixels) != width * height:
        raise ValueError("Expected an 8-bit binary grayscale image from pdftoppm.")
    return width, height, pixels


def stream(dictionary, data):
    return (
        f"<< {dictionary}/Length {len(data)} >>\nstream\n".encode("ascii")
        + data
        + b"\nendstream"
    )


def image_pdf(width, height, pixels):
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
        (
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 960 620] "
            b"/Resources << /XObject << /Sheet 4 0 R >> >> /Contents 5 0 R >>"
        ),
        stream(
            f"/Type /XObject /Subtype /Image /Width {width} /Height {height} "
            "/ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode ",
            zlib.compress(pixels, level=9),
        ),
        stream("", b"q\n960 0 0 620 0 0 cm\n/Sheet Do\nQ\n"),
    ]
    pdf = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = [b"0000000000 65535 f \n"]
    for number, obj in enumerate(objects, 1):
        offsets.append(f"{len(pdf):010} 00000 n \n".encode("ascii"))
        pdf.extend(f"{number} 0 obj\n".encode("ascii") + obj + b"\nendobj\n")
    xref = len(pdf)
    count = len(offsets)
    pdf.extend(f"xref\n0 {count}\n".encode("ascii") + b"".join(offsets))
    pdf.extend(
        f"trailer\n<< /Root 1 0 R /Size {count} >>\nstartxref\n{xref}\n%%EOF\n".encode("ascii")
    )
    return bytes(pdf)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="compare the saved PDF byte for byte")
    args = parser.parse_args()
    generated = image_pdf(*render_sheet())
    if args.check:
        if not OUTPUT.is_file() or OUTPUT.read_bytes() != generated:
            parser.exit(1, f"{OUTPUT.name} differs from this renderer's output.\n")
        print(f"{OUTPUT.name} matches this renderer's output.")
    else:
        OUTPUT.write_bytes(generated)
        print(f"Wrote {OUTPUT.name} ({len(generated):,} bytes).")


if __name__ == "__main__":
    main()
