"""Generate original synthetic PDF/STEP pairs. Run with FreeCAD 1.1.3 Python."""
import hashlib
import json
import math
from pathlib import Path
import FreeCAD as App
import Part

OUT = Path(__file__).parent
V = App.Vector
STANDARD = "ASME Y14.5-2018"


def bounds(shape):
    b = shape.BoundBox
    return {"min": [b.XMin, b.YMin, b.ZMin], "max": [b.XMax, b.YMax, b.ZMax]}


def pdf(path, name, part, revision, lines, views):
    """Type 1 vector text and original orthographic linework, zero external references."""
    def string(value):
        return value.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

    content = ["0.18 0.21 0.24 RG 0.8 w", "32 32 548 728 re S"]

    def note(x, y, t, size=11):
        content.append(f"BT /F1 {size} Tf {x} {y} Td ({string(t)}) Tj ET")

    note(52, 722, name, 19)
    note(52, 696, f"PART: {part}   REV: {revision}   UNITS: mm")
    note(52, 678, "STANDARD: "+STANDARD)
    note(52, 650, "SYNTHETIC VERIFICATION FIXTURE")
    note(52, 630, "MODEL VIEWS / THIRD-ANGLE REGISTRATION")
    for command in views:
        content.append(command)
    note(52, 330, "REVIEW REQUIREMENTS", 13)
    for i, line in enumerate(lines):
        note(52, 306-23*i, line)
    note(52, 55, "Do not manufacture from this exercise. Sheet 1 of 1.")
    stream = "\n".join(content).encode("ascii")
    objects = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
               b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
               b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
               f"<< /Length {len(stream)} >>\nstream\n".encode()+stream+b"\nendstream"]
    file = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, obj in enumerate(objects, 1):
        offsets.append(len(file))
        file.extend(f"{i} 0 obj\n".encode()+obj+b"\nendobj\n")
    xref = len(file)
    file.extend(f"xref\n0 {len(objects)+1}\n0000000000 65535 f \n".encode())
    for offset in offsets:
        file.extend(f"{offset:010} 00000 n \n".encode())
    file.extend(f"trailer\n<< /Root 1 0 R /Size {len(objects)+1} >>\nstartxref\n{xref}\n%%EOF\n".encode())
    path.write_bytes(file)


def circle(x,y,r):
    k=.5522847498*r
    return (f"{x+r} {y} m {x+r} {y+k} {x+k} {y+r} {x} {y+r} c "
            f"{x-k} {y+r} {x-r} {y+k} {x-r} {y} c "
            f"{x-r} {y-k} {x-k} {y-r} {x} {y-r} c "
            f"{x+k} {y-r} {x+r} {y-k} {x+r} {y} c S")


def frame(width,depth,thick,extras=()):
    return [f"90 408 {width*2.5} {depth*2.5} re S", f"90 363 {width*2.5} {thick} re S", *extras]


def feat(id,label,kind,faces,size=None,depth=None,center=None,access="top",note="Synthetic analytic face reference"):
    return {"id":id,"label":label,"type":kind,"faceBounds":[bounds(f) for f in faces],"sizeMm":size,
            "depthMm":depth,"centerMm":center,"axis":[0,0,1],"access":access,"note":note}


def faces_at_z(shape,z):
    return [f for f in shape.Faces if abs(f.BoundBox.ZMin-z)<1e-6 and abs(f.BoundBox.ZMax-z)<1e-6]


def cylindrical(shape,radius):
    return [f for f in shape.Faces if isinstance(f.Surface,Part.Cylinder) and abs(f.Surface.Radius-radius)<1e-6]


def req(id,kind,feature,raw,nominal=None,minus=None,plus=None,tolerance=None,datums=(),unit="mm"):
    return {"id":id,"kind":kind,"featureIds":feature,"description":raw,"nominal":nominal,"minus":minus,
            "plus":plus,"tolerance":tolerance,"datumRefs":list(datums),"unit":unit,"raw":id+" "+raw}


jobs=[]

def emit(job,name,shape,volume,features,requirements,views,part=None):
    assert shape.isValid() and abs(shape.Volume-volume)<1e-5, (job,shape.Volume,volume)
    part=part or job
    step=OUT/(job+".step")
    shape.exportStep(str(step))
    reread=Part.Shape()
    reread.read(str(step))
    assert reread.isValid() and abs(reread.Volume-volume)<1e-5, (job,"round-trip")
    drawing=OUT/(job+".pdf")
    pdf(drawing,name,part,"C",[r["raw"] for r in requirements],views)
    hashes={f.name:hashlib.sha256(f.read_bytes()).hexdigest() for f in (step,drawing)}
    jobs.append({"id":job,"name":name,"partNumber":part,"cadRevision":"C","drawingRevision":"C","standard":STANDARD,
                 "process":"weld" if job=="DI-32" else "cnc","volumeMm3":volume,"bounds":bounds(shape),"features":features,
                 "requirements":requirements,"hashes":hashes})


centers=[[18,17],[82,17],[18,53],[82,53]]
plate=Part.makeBox(100,70,10)
for x,y in centers: plate=plate.cut(Part.makeCylinder(4,10,V(x,y,0)))
holes=cylindrical(plate,4)
assert len(holes)==4 and all(len(f.Wires)>=1 for f in holes)
fs=[]
for i,(x,y) in enumerate(centers,1):
    face=min(holes,key=lambda f:(f.CenterOfMass.x-x)**2+(f.CenterOfMass.y-y)**2)
    fs.append(feat(f"F-H{i}",f"Hole {i}","through-hole",[face],8,10,[x,y,5]))
fs.append(feat("F-A","Planar datum A candidate","datum-candidate",faces_at_z(plate,10)))
ids=[f"F-H{i}" for i in range(1,5)]
emit("DI-01","Rectangular plate / four holes",plate,70000-4*math.pi*16*10,fs,[
    req("REQ-01","diameter",ids,"4X DIA 8.00 +/-0.05",8,-.05,.05),
    req("REQ-02","position",ids,"POSITION DIA 0.10 DATUM A",tolerance=.1,datums=["A"]),
],frame(100,70,10,[circle(90+x*2.5,408+y*2.5,10) for x,y in centers]))

shaft=Part.makeCylinder(15,40).fuse(Part.makeCylinder(10,40,V(0,0,40))).removeSplitter()
emit("DI-03","Stepped shaft",shaft,math.pi*(225+100)*40,[
    feat("F-D20","Reduced outer diameter","shaft-od",cylindrical(shaft,10),20,40,[0,0,60],"unverified"),
    feat("F-D30","Large outer diameter datum candidate","shaft-od",cylindrical(shaft,15),30,40,[0,0,20],"unverified"),
],[
    req("REQ-01","diameter",["F-D20"],"SHAFT DIA 20.000 +0.021/0",20,0,.021),
    req("REQ-02","runout",["F-D20"],"RUNOUT 0.04 RELATIVE TO DATUM A",tolerance=.04,datums=["A"]),
],["90 462 m 210 462 l 210 477 l 330 477 l 330 537 l 210 537 l 210 552 l 90 552 l h S",circle(430,508,45),circle(430,508,30)])

pocket=Part.makeBox(100,80,25).cut(Part.makeBox(50,40,10,V(25,20,15)))
emit("DI-12","Pocket block",pocket,100*80*25-50*40*10,[
    feat("F-P","Pocket floor / 50 x 40","pocket",faces_at_z(pocket,15),40,10,[50,40,15]),
    feat("F-A","Top datum candidate","datum-candidate",faces_at_z(pocket,25)),
],[
    req("REQ-01","width",["F-P"],"POCKET WIDTH 40.00 +/-0.10",40,-.1,.1),
    req("REQ-02","depth",["F-P"],"POCKET DEPTH 10.00 +/-0.10",10,-.1,.1),
    req("REQ-03","flatness",["F-P"],"POCKET FLOOR FLATNESS 0.05",tolerance=.05),
],frame(100,80,25,["152.5 458 125 100 re S"]))

def wire(halfX,halfY,z):
    pts=[V(60+x,45+y,z) for x,y in [(-halfX,-halfY),(halfX,-halfY),(halfX,halfY),(-halfX,halfY),(-halfX,-halfY)]]
    return Part.makePolygon(pts)

offset=12*math.tan(math.radians(7))
cavity=Part.makeLoft([wire(30-offset,22-offset,23),wire(30,22,35)],True,True)
draft=Part.makeBox(120,90,35).cut(cavity)
assert abs(math.degrees(math.atan(offset/12))-7)<1e-9
bottom=(60-2*offset)*(44-2*offset)
midarea=(60-offset)*(44-offset)
analytic_cavity_volume=12*(bottom+4*midarea+60*44)/6
draft_walls=[f for f in draft.Faces if abs(f.BoundBox.ZMin-23)<1e-6 and abs(f.BoundBox.ZMax-35)<1e-6]
assert len(draft_walls)==4
emit("DI-22","Tapered cavity",draft,120*90*35-analytic_cavity_volume,[
    feat("F-T","Drafted walls / floor","tapered-cavity",faces_at_z(draft,23)+draft_walls,7,12,[60,45,23],"unverified"),
],[
    req("REQ-01","angle",["F-T"],"DRAFT 7.00 DEG +/-0.20",7,-.2,.2,unit="deg"),
    req("REQ-02","depth",["F-T"],"CAVITY DEPTH 12.00 +/-0.10",12,-.1,.1),
],frame(120,90,35,["165 465.5 150 110 re S",f"{165+offset*2.5} {465.5+offset*2.5} {150-offset*5} {110-offset*5} re S"]))

base=Part.makeBox(100,60,5); web=Part.makeBox(80,5,40,V(10,27.5,5))
weld=Part.makeCompound([base,web])
seam=[f for f in web.Faces if abs(f.CenterOfMass.y-27.5)<1e-6 and f.Area>100]
seam_edge=next(edge for edge in seam[0].Edges if abs(edge.Length-80)<1e-6 and abs(edge.CenterOfMass.z-5)<1e-6)
seam_endpoints=[list(v.Point) for v in seam_edge.Vertexes]
assert seam_endpoints[0][1:]==seam_endpoints[1][1:]==[27.5,5]
assert sorted(v[0] for v in seam_endpoints)==[10,90]
seam_feature=feat("F-W","Arrow-side seam / 80 mm","weld-seam",seam,80,None,[50,27.5,5],"unverified","Explicit seam reference; approved WPS not provided")
seam_feature.update(axis=[1,0,0],seamMm=seam_endpoints)
emit("DI-32","Welded T-joint plates",weld,100*60*5+80*5*40,[
    seam_feature,
],[
    req("REQ-01","weld",["F-W"],"ARROW-SIDE FILLET 5 MM / LENGTH 80 / WPS NOT SUPPLIED"),
],["90 445 250 150 re S","115 513.75 200 12.5 re S","90 375 250 12.5 re S","115 387.5 200 100 re S","205 410 m 200 387.5 l S"])

housing=Part.makeBox(100,80,40).cut(Part.makeCylinder(10,40,V(50,40,0)))
for job,nominal in [("DI-15",20),("DI-48",25)]:
    emit(job,"Bearing housing" if job=="DI-15" else "Bearing drawing nominal conflict",housing,100*80*40-math.pi*100*40,[
        feat("F-B","Through bore","through-hole",cylindrical(housing,10),20,40,[50,40,20]),
    ],[req("REQ-01","diameter",["F-B"],f"BORE DIA {nominal}.000 +0.021/0",nominal,0,.021)],
       frame(100,80,40,[circle(215,508,25)]),part="DI-15")

(OUT/"expected.json").write_text(json.dumps({"schemaVersion":1,"generator":"FreeCAD 1.1.3 / OCCT",
    "projection":{"axis":"XY","rotation":[[1,0,0],[0,-1,0]],"scalePtPerMm":2.5,"offsetPt":[90,384]},
    "fixtures":jobs},indent=2),encoding="utf-8")
