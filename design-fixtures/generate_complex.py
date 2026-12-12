"""Original engineering-study pairs. Run with the FreeCAD Python runtime."""
from pathlib import Path
import hashlib
import json
import math

import FreeCAD as App
import Part
import TechDraw

OUT = Path(__file__).parent
V = App.Vector
EPS = 1e-6
STANDARD = "ASME Y14.5-2018"


def box(x, y, z, length, width, height):
    return Part.makeBox(length, width, height, V(x, y, z))


def cylinder(radius, depth, origin, direction=(0, 0, 1)):
    return Part.makeCylinder(radius, depth, V(*origin), V(*direction))


def bounds(shape):
    b = shape.BoundBox
    return {"min": [b.XMin, b.YMin, b.ZMin], "max": [b.XMax, b.YMax, b.ZMax]}


def plane_faces(shape, axis, value):
    return [f for f in shape.Faces if isinstance(f.Surface, Part.Plane) and
            all(abs(bounds(f)[end][axis] - value) < EPS for end in ("min", "max"))]


def cylinder_faces(shape, radius):
    return [f for f in shape.Faces if isinstance(f.Surface, Part.Cylinder) and abs(f.Surface.Radius-radius) < EPS]


def feature(id, label, kind, faces, size=None, depth=None, datum=None, seam=None):
    assert faces, id
    result = {"id": id, "label": label, "type": kind, "faceBounds": [bounds(f) for f in faces],
              "sizeMm": size, "depthMm": depth, "centerMm": None, "axis": None,
              "access": "unverified", "note": "Original synthetic GD&T target; inspection and access require review."}
    if datum:
        result["datumLabel"] = datum
    if seam:
        result["seamMm"] = seam
    return result


def requirement(n, kind, ids, description, nominal=None, deviation=None, tolerance=None, datums=()):
    return {"id": f"REQ-{n:02}", "kind": kind, "featureIds": ids, "description": description,
            "nominal": nominal, "minus": -deviation if deviation is not None else None, "plus": deviation,
            "tolerance": tolerance, "datumRefs": list(datums), "unit": "mm",
            "raw": f"REQ-{n:02}  {description}".replace("  ", " ")}


def note(x, y, value, size=12, bold=False):
    escaped = value.replace(chr(92), chr(92)*2).replace("(", chr(92)+"(").replace(")", chr(92)+")")
    return f"BT /{'F2' if bold else 'F1'} {size} Tf {x:.3f} {y:.3f} Td ({escaped}) Tj ET"


def line(*points):
    p = " m ".join([f"{points[0][0]:.3f} {points[0][1]:.3f}", " ".join(f"{x:.3f} {y:.3f} l" for x, y in points[1:])])
    return p + " S"


def projected(shape, direction, area, rotate=False):
    x, y, width, height = area
    parts = TechDraw.projectEx(shape, V(*direction))
    visible = [edge for part in parts[:5] for edge in part.Edges]
    assert visible
    limit = Part.makeCompound(visible).BoundBox
    source_width, source_height = (limit.YLength,limit.XLength) if rotate else (limit.XLength,limit.YLength)
    scale = min(width/max(source_width, EPS), height/max(source_height, EPS))
    def project(p):
        u,v = (p.y-limit.YMin,limit.XMax-p.x) if rotate else (p.x-limit.XMin,p.y-limit.YMin)
        return x+u*scale,y+v*scale
    paths = []
    for edge in visible:
        if edge.Length < EPS:
            continue
        count = 2 if isinstance(edge.Curve, Part.Line) else min(96, max(10, math.ceil(edge.Length*scale/3)))
        points = [project(p) for p in edge.discretize(Number=count)]
        paths.append(line(*points))
    return paths, scale


def symbol(kind, x, y):
    if kind == "flatness":
        return line((x-7,y-4),(x+4,y-4),(x+7,y+4),(x-4,y+4),(x-7,y-4))
    if kind == "position":
        return (
                f"{x+5} {y} m {x+5} {y+2.76} {x+2.76} {y+5} {x} {y+5} c "
                f"{x-2.76} {y+5} {x-5} {y+2.76} {x-5} {y} c "
                f"{x-5} {y-2.76} {x-2.76} {y-5} {x} {y-5} c "
                f"{x+2.76} {y-5} {x+5} {y-2.76} {x+5} {y} c S " +
                line((x-8,y),(x+8,y)) + " " + line((x,y-8),(x,y+8)))
    if kind == "perpendicularity":
        return line((x-7,y-5),(x+7,y-5)) + " " + line((x,y-5),(x,y+7))
    if kind == "parallelism":
        return line((x-7,y-6),(x-1,y+6)) + " " + line((x+1,y-6),(x+7,y+6))
    if kind == "surface-profile":
        return (f"{x-7} {y-3} m {x-7} {y+6.3} {x+7} {y+6.3} {x+7} {y-3} c S " +
                line((x-7,y-3),(x+7,y-3)))
    raise ValueError(kind)


def draw_pdf(path, name, part, shape, requirements, datum_notes, alternate):
    def sheet(heading, n):
        return ["0.16 0.18 0.21 RG 0.16 0.18 0.21 rg 0.7 w", "25 25 910 570 re S",
                note(48, 557, name, 23, True), note(48, 530, f"PART: {part}    REV: C    UNITS: mm"),
                note(48, 513, f"STANDARD: {STANDARD}"),
                note(48, 478, heading, 16, True),
                note(48, 43, "REFORGE DESIGN STUDIO   |   SYNTHETIC STUDY   |   REVIEW ONLY", 10, True),
                note(825, 43, f"SHEET {n} OF 2", 10, True)]

    overview = sheet("MODEL VIEWS AND OVERALL DIMENSIONS", 1)
    views = [("PLAN / DECK SIDE", (0,0,1), (64,260,448,173)),
             ("ISOMETRIC", (1,-1,1), (584,254,308,182)),
             ("ELEVATION / LONG SIDE", (0,-1,0), (66,87,375,122)),
             (alternate[0], alternate[1], (584,86,302,120))]
    for label, direction, area in views:
        x,y,_,h = area
        paths, _ = projected(shape, direction, area, label.startswith("ELEVATION"))
        overview.extend([note(x,y+h+12,label,10,True), "0.62 w", *paths])
    size = shape.BoundBox
    # Dimension lines use the same plan view scale as the projected part.
    scale = min(448/size.XLength,173/size.YLength)
    x0,y0 = 64,260
    x1,y1 = x0+size.XLength*scale,y0+size.YLength*scale
    overview.extend(["0.45 w", line((x0,y0-16),(x1,y0-16)),
                     line((x0,y0-22),(x0,y0-8)),line((x1,y0-22),(x1,y0-8)),
                     note((x0+x1)/2-28,y0-31,f"{size.XLength:.0f} REF",10),
                     line((x0-12,y0),(x0-12,y1)), line((x0-17,y0),(x0-7,y0)),
                     line((x0-17,y1),(x0-7,y1)), note(x0-31,(y0+y1)/2,f"{size.YLength:.0f}",9),
                     note(658, 516, f"ENVELOPE  {size.XLength:.0f} x {size.YLength:.0f} x {size.ZLength:.0f} mm",12,True),
                     note(658, 496, "Feature control frames and datums on sheet 2",10)])

    schedule = sheet("GEOMETRIC CONTROLS AND SIZE REQUIREMENTS", 2)
    schedule.extend([note(48,448,"DRAWING REQUIREMENT - select text to locate its CAD faces",11),
                     note(595,448,"FEATURE CONTROL FRAME",11,True)])
    for i,r in enumerate(requirements):
        y = 414-40*i
        schedule.extend([line((48,y-13),(903,y-13)),note(52,y,r["raw"],12,True)])
        if r["tolerance"] is not None:
            labels = [f"{r['tolerance']:.2f}", *r["datumRefs"]]
            x = 603
            schedule.extend([f"{x} {y-8} 28 24 re S", symbol(r["kind"],x+14,y+4)])
            x += 28
            for j,value in enumerate(labels):
                width = 58 if j == 0 else 29
                schedule.append(f"{x} {y-8} {width} 24 re S")
                if j == 0 and r["kind"] == "position":
                    schedule.extend([f"{x+12} {y+8} m {x+12} {y+12} {x+6} {y+12} {x+6} {y+8} c "
                                     f"{x+6} {y+4} {x+12} {y+4} {x+12} {y+8} c S",
                                     line((x+5,y+4),(x+13,y+12)),note(x+19,y,value,12)])
                else:
                    schedule.append(note(x+8,y,value,12))
                x += width
    schedule.append(note(48, 155, "DATUM FEATURE LEGEND", 11, True))
    for i,(label,description) in enumerate(datum_notes):
        y = 127-i*25
        schedule.extend([f"50 {y-5} 19 18 re S",note(55,y,label,11,True),note(82,y,description,11)])

    objects = [b"<< /Type /Catalog /Pages 2 0 R >>",
               b"<< /Type /Pages /Count 2 /Kids [5 0 R 7 0 R] >>",
               b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
               b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"]
    for number, commands in [(6,overview),(8,schedule)]:
        objects.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 960 620] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {number} 0 R >>".encode("ascii"))
        stream = "\n".join(commands).encode("ascii")
        objects.append(f"<< /Length {len(stream)} >>\nstream\n".encode("ascii")+stream+b"\nendstream")
    pdf = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i,obj in enumerate(objects,1):
        offsets.append(len(pdf))
        pdf.extend(f"{i} 0 obj\n".encode("ascii")+obj+b"\nendobj\n")
    xref = len(pdf)
    pdf.extend(f"xref\n0 {len(objects)+1}\n0000000000 65535 f \n".encode("ascii"))
    pdf.extend("".join(f"{offset:010} 00000 n \n" for offset in offsets).encode("ascii"))
    pdf.extend(f"trailer\n<< /Root 1 0 R /Size {len(objects)+1} >>\nstartxref\n{xref}\n%%EOF\n".encode("ascii"))
    path.write_bytes(pdf)


def emit(id, name, shape, size, features, requirements, datums, alternate, process="cnc"):
    assert not shape.isNull() and shape.isValid() and shape.Volume > 0
    actual_size = shape.BoundBox
    assert all(abs(actual-expected)<EPS for actual,expected in
               zip((actual_size.XLength,actual_size.YLength,actual_size.ZLength),size)), id
    step, drawing = OUT/f"{id}.step", OUT/f"{id}.pdf"
    shape.exportStep(str(step))
    reread = Part.Shape()
    reread.read(str(step))
    assert reread.isValid() and len(reread.Solids)==len(shape.Solids)
    assert math.isclose(reread.Volume,shape.Volume,rel_tol=1e-6,abs_tol=1e-4), (id,shape.Volume,reread.Volume)
    draw_pdf(drawing,name,id,shape,requirements,datums,alternate)
    return {"id":id,"name":name,"partNumber":id,"cadRevision":"C","drawingRevision":"C","standard":STANDARD,
            "study":"complex-gdt","process":process,"volumeMm3":shape.Volume,"bounds":bounds(shape),"features":features,
            "requirements":requirements,"hashes":{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in (step,drawing)}}


def engine_block():
    casting = box(0,0,0,320,156,15).fuse(box(0,7,15,320,142,81))
    ribs = [box(x,y,15,8,7,60) for x in (40,82,137,178,230,274) for y in (0,149)]
    casting = casting.fuse(ribs).removeSplitter()
    cutters = [box(18,36,-1,284,84,39)]
    # The lower crank recess spans the whole row of bores and opens below the casting.
    for x in (58,126,194,262):
        cutters.append(cylinder(29,59,(x,78,37)))
        cutters.append(cylinder(32,4,(x,78,92)))
    bolts = [(x,y) for x in (32,112,208,288) for y in (24,132)]
    cutters.extend(cylinder(5,30,(x,y,66)) for x,y in bolts)
    cutters.extend(cylinder(8,15,(x,7,48),(0,1,0)) for x in (57,165,255))
    block = casting.cut(cutters).removeSplitter()
    bore_faces = cylinder_faces(block,29)
    bolt_faces = cylinder_faces(block,5)
    assert len(bore_faces)==4 and len(bolt_faces)==8
    features = [
        feature("F-BORES","Four cylinder bores","through-hole",bore_faces,58,54),
        feature("F-BOLTS","Eight deck bolt holes","blind-hole",bolt_faces,10,30),
        feature("F-A","Datum A / machined deck","datum-candidate",plane_faces(block,2,96),datum="A"),
        feature("F-B","Datum B / front end face","datum-candidate",[max(plane_faces(block,0,0),key=lambda f:f.Area)],datum="B"),
        feature("F-C","Datum C / longitudinal pad","datum-candidate",[max(plane_faces(block,1,7),key=lambda f:f.Area)],datum="C"),
    ]
    reqs = [
        requirement(1,"diameter",["F-BORES"],"4X CYLINDER BORE DIA 58.00 +/- 0.02",58,.02),
        requirement(2,"position",["F-BORES"],"CYLINDER BORE PATTERN POSITION DIA 0.08",tolerance=.08,datums="ABC"),
        requirement(3,"flatness",["F-A"],"DECK FLATNESS 0.05",tolerance=.05),
        requirement(4,"perpendicularity",["F-B"],"FRONT END PERPENDICULARITY 0.10",tolerance=.10,datums="A"),
        requirement(5,"position",["F-BOLTS"],"DECK BOLT PATTERN POSITION DIA 0.20",tolerance=.20,datums="ABC"),
    ]
    return emit("DI-51","Inline-four engine block",block,(320,156,96),features,reqs,
                [("A","Machined deck"),("B","Front end face"),("C","Longitudinal machined pad")],
                ("UNDERSIDE / CRANK RECESS",(0,0,-1)))


def cylinder_head():
    lower = box(0,0,0,288,126,10)
    body = lower.fuse([box(0,4,10,288,118,47),box(12,11,57,264,22,11),box(12,93,57,264,22,11)]).removeSplitter()
    centers = (45,111,177,243)
    cutters = [cylinder(25,9,(x,63,0)) for x in centers]
    cutters.extend(cylinder(4,50,(x+dx,y,8)) for x in centers for dx,y in [(-9,49),(9,77)])
    cutters.extend(cylinder(6.5,17,(x,63,40)) for x in centers)
    cutters.extend(cylinder(8,41,(x-9,4,28),(0,1,0)) for x in centers)
    cutters.extend(cylinder(5,58,(x,y,-1)) for x in (24,91,197,264) for y in (24,102))
    head = body.cut(cutters).removeSplitter()
    seats = cylinder_faces(head,4)
    faces = cylinder_faces(head,25)+plane_faces(head,2,9)
    assert len(seats)==8 and len(cylinder_faces(head,25))==4
    features = [
        feature("F-GUIDES","Eight valve-axis bores","through-hole",seats,8,48),
        feature("F-CHAMBERS","Four combustion recess surfaces","pocket",faces,50,9),
        feature("F-PADS","Two cam cover rail tops","datum-candidate",plane_faces(head,2,68)),
        feature("F-A","Datum A / gasket face","datum-candidate",plane_faces(head,2,0),datum="A"),
        feature("F-B","Datum B / timing end","datum-candidate",[max(plane_faces(head,0,0),key=lambda f:f.Area)],datum="B"),
        feature("F-C","Datum C / intake side","datum-candidate",[max(plane_faces(head,1,4),key=lambda f:f.Area)],datum="C"),
    ]
    reqs = [
        requirement(1,"diameter",["F-GUIDES"],"8X VALVE-AXIS BORE DIA 8.00 +/- 0.02",8,.02),
        requirement(2,"position",["F-GUIDES"],"VALVE-AXIS PATTERN POSITION DIA 0.10",tolerance=.10,datums="ABC"),
        requirement(3,"flatness",["F-A"],"GASKET FACE FLATNESS 0.04",tolerance=.04),
        requirement(4,"surface-profile",["F-CHAMBERS"],"COMBUSTION RECESS SURFACE PROFILE 0.30",tolerance=.30,datums="ABC"),
        requirement(5,"parallelism",["F-PADS"],"COVER RAIL TOPS PARALLELISM 0.10",tolerance=.10,datums="A"),
    ]
    return emit("DI-52","Inline-four cylinder head",head,(288,126,68),features,reqs,
                [("A","Gasket face opposite the cover rails"),("B","Timing end face"),("C","Intake-port side face")],
                ("GASKET SIDE / COMBUSTION RECESSES",(0,0,-1)))


def chassis():
    def rail(y):
        return box(0,y,0,500,30,30).cut(box(-1,y+3,3,502,24,24))

    def crossmember(x):
        return box(x,30,0,30,260,30).cut(box(x+3,29,3,24,262,24))

    rails = [rail(0),rail(290)]
    crosses = [crossmember(x) for x in (0,150,320,470)]
    pads = [box(x,y,30,42,45,8).cut(cylinder(6,8,(x+21,y+22.5,30))) for x in (67,391) for y in (0,275)]
    gussets = []
    for x,direction in [(30,1),(470,-1)]:
        for y,side in [(30,1),(290,-1)]:
            triangle = [V(x,y,22),V(x+direction*32,y,22),V(x,y+side*32,22),V(x,y,22)]
            gussets.append(Part.Face(Part.makePolygon(triangle)).extrude(V(0,0,5)))
    frame = Part.makeCompound(rails+crosses+pads+gussets)
    seam_faces = [f for f in plane_faces(crosses[1],1,30) if f.Area > 300]
    features = [
        feature("F-MOUNTS","Four body-mount bores","through-hole",[f for p in pads for f in cylinder_faces(p,6)],12,8),
        feature("F-A","Datum A / body-mount pad tops","datum-candidate",[f for p in pads for f in plane_faces(p,2,38)],datum="A"),
        feature("F-B","Datum B / left rail outside wall","datum-candidate",plane_faces(rails[0],1,0),datum="B"),
        feature("F-C","Datum C / front crossmember face","datum-candidate",plane_faces(crosses[0],0,0),datum="C"),
        feature("F-WELD","Crossmember / left rail seam (candidate)","weld-seam",seam_faces,seam=[[150,30,30],[180,30,30]]),
    ]
    reqs = [
        requirement(1,"diameter",["F-MOUNTS"],"4X BODY-MOUNT BORE DIA 12.00 +/- 0.10",12,.10),
        requirement(2,"position",["F-MOUNTS"],"BODY-MOUNT PATTERN POSITION DIA 0.60",tolerance=.60,datums="ABC"),
        requirement(3,"flatness",["F-A"],"MOUNT PAD TOP FLATNESS 0.30 PER PAD",tolerance=.30),
        requirement(4,"perpendicularity",["F-C"],"FRONT FACE PERPENDICULARITY 0.50",tolerance=.50,datums="B"),
        requirement(5,"weld",["F-WELD"],"CROSSMEMBER SEAM REVIEW - WPS REQUIRED"),
    ]
    return emit("DI-45","Welded chassis frame",frame,(500,320,38),features,reqs,
                [("A","Common datum plane established from the four mounting pad tops"),
                 ("B","Outer wall of the left longitudinal rail"),("C","Front crossmember face")],
                ("END ELEVATION / TUBE SECTION",(1,0,0)),"weld")


if __name__ == "__main__":
    fixtures = [engine_block(),cylinder_head(),chassis()]
    (OUT/"expected-complex.json").write_text(json.dumps({"schemaVersion":1,"generator":"FreeCAD TechDraw / OCCT","fixtures":fixtures},indent=2)+"\n",encoding="utf-8")
