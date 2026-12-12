"""Build original generic manufacturing scenes with Blender 4.3 or later."""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT.parent / 'public' / 'industrial'
SCENES = ROOT / 'blend'


def material(name, color, metal=0, rough=.4):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    p = m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = m.diffuse_color
    p.inputs['Metallic'].default_value = metal
    p.inputs['Roughness'].default_value = rough
    return m


def part(name, mat, bevel):
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(mat)
    if bevel:
        b = obj.modifiers.new('Machined edges', 'BEVEL')
        b.width, b.segments = bevel, 3
        obj.modifiers.new('Weighted normals', 'WEIGHTED_NORMAL')
    return obj


def box(name, loc, size, mat, bevel=.025):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    bpy.context.object.dimensions = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return part(name, mat, bevel)


def cylinder(name, loc, r, depth, mat, r_top=None, sides=48):
    if r_top is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=sides, radius=r, depth=depth, location=loc)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=sides, radius1=r, radius2=r_top, depth=depth, location=loc)
    return part(name, mat, min(.012, r * .1))


def link(name, a, b, width, mat, rectangular=False):
    v = Vector(b)-Vector(a)
    center = (Vector(a)+Vector(b))/2
    obj = box(name, center, (width, width, v.length), mat) if rectangular else cylinder(name, center, width/2, v.length, mat)
    obj.rotation_euler = v.to_track_quat('Z', 'Y').to_euler()
    return obj


def tube(name, points, diameter, mat):
    curve = bpy.data.curves.new(name, 'CURVE')
    curve.dimensions, curve.bevel_depth, curve.bevel_resolution = '3D', diameter/2, 3
    spline = curve.splines.new('POLY')
    spline.points.add(len(points)-1)
    for point, c in zip(spline.points, points):
        point.co = (*c, 1)
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    curve.materials.append(mat)
    return obj


def ring(name, loc, r, width, mat):
    bpy.ops.mesh.primitive_torus_add(major_segments=64, minor_segments=10, location=loc,
                                    major_radius=r, minor_radius=width/2)
    return part(name, mat, 0)


def engraved(label, loc, size):
    bpy.ops.object.text_add(location=loc, rotation=(math.pi/2, 0, 0))
    obj = bpy.context.object
    obj.name = label
    obj.data.body, obj.data.size = label, size
    obj.data.materials.append(silver)


def console(x, y, z):
    box('Industrial control pendant', (x,y,z), (.44,.24,.75), black)
    box('Display surround', (x,y-.131,z+.16), (.37,.025,.31), steel)
    box('Display', (x,y-.148,z+.16), (.31,.025,.25), glass)
    for i in range(4):
        box('Display telemetry', (x-.072,y-.165,z+.23-i*.048), (.12+i*.027,.009,.009), mint, .003)
    for row in range(3):
        for col in range(5):
            box('Key', (x-.128+col*.064,y-.141,z-.06-row*.056), (.041,.026,.034), silver if col<4 else mint, .005)
    cylinder('Emergency stop', (x+.105,y-.17,z-.295), .061,.055, red).rotation_euler.x=math.pi/2


def enclosure(w, d, h, label, opening):
    box('Cast base', (0,0,.24), (w+.1,d+.1,.46), black, .065)
    box('Rear skin', (0,d/2,.5+h/2), (w,.15,h), graphite)
    box('Right panel', (w/2,0,.5+h/2), (.14,d,h), silver)
    box('Left panel', (-w/2,0,.5+h/2), (.14,d,h), graphite)
    box('Overhead canopy', (0,0,.5+h), (w+.12,d+.16,.23), silver, .055)
    for side in (-1,1):
        x=side*(w+opening)/4
        box('Front door pillar', (x,-d/2,.48+h/2), ((w-opening)/2,.16,h), graphite, .034)
        box('Door pull', (side*(opening/2+.11),-d/2-.126,h*.57), (.07,.1,.59), steel)
        for i in range(6):
            box('Base ventilation slot', (side*(w*.23+i*.063),-d/2-.059,.22), (.035,.015,.17), steel, .004)
    z=.52+h
    engraved(label, (-w*.42,-d/2-.091,z), .13)
    console(w*.39,-d/2-.19,h*.64)
    cylinder('Status tower base', (w*.38,.08,z+.18), .055,.2, black)
    for i,m in enumerate((mint,silver,red)):
        cylinder('Status tower lens', (w*.38,.08,z+.3+i*.079), .041,.071,m)


def laser():
    enclosure(5.8,2.8,1.85,'FIBER LASER',4.25)
    box('Shuttle bed frame', (0,-.94,.55), (4.75,3.37,.19), steel)
    for i in range(35):
        x=-2.2+i*.128
        box('Replaceable steel slat', (x,-.97,.668), (.038,3.14,.13), steel, .005)
        for j in range(12):
            tooth=box('Slat tooth', (x,-2.38+j*.25,.745), (.039,.057,.057), steel, .004)
            tooth.rotation_euler.x=math.pi/4
    box('Sheet stock', (-.27,-.94,.801), (2.8,2.08,.04), silver, .012)
    for q in (-1,1):
        box('Gantry rail', (0,q*1.13,1.02), (4.8,.09,.08), steel)
    box('X bridge', (.72,.15,1.55), (.34,2.1,.29), graphite)
    box('Laser Z carriage', (.59,-.53,1.35), (.35,.38,.52), steel)
    cylinder('Focusing head', (.53,-.66,1.11), .145,.5, graphite)
    cylinder('Nozzle', (.53,-.66,.878), .047,.135, carbide,.105)
    for x,y,r in [(-1.1,-.99,.29),(-.2,-1.4,.21),(.45,-.66,.26),(.64,-1.67,.18)]:
        ring('Illustrative cut contour', (x,y,.825),r,.016,black)
    for x in (-1.96,1.91):
        box('Shuttle support', (x,-2.25,.33), (.18,.17,.55), black)


def vise(p=(0,0,0), scale=1):
    x,y,z=p
    for name,a,b,m in [('Ground vise base',(0,0,.12),(1.76,1.04,.24),graphite),
                        ('Guide ways',(0,0,.255),(1.46,.81,.08),steel),
                        ('Fixed jaw',(-.62,0,.43),(.31,.91,.33),steel),
                        ('Moving jaw',(.62,0,.43),(.31,.91,.33),steel)]:
        box(name,(x+a[0]*scale,y+a[1]*scale,z+a[2]*scale),[v*scale for v in b],m,.033*scale)
    for sign in (-1,1):
        for i in range(7):
            box('Jaw serration',(x+sign*.46*scale,y+(.11*i-.33)*scale,z+.48*scale),(.035*scale,.045*scale,.2*scale),silver,.006)
        cylinder('Jaw cap screw', (x+sign*.63*scale,y,z+.61*scale),.072*scale,.029*scale,black,sides=6)


def cutter(x,y,z,r,h,style):
    cylinder('Precision collet', (x,y,z+h+.27),r*1.3,.28,steel,r*.75)
    cylinder('Ground shank', (x,y,z+h+.06),r*.76,.24,silver)
    cylinder('Carbide core', (x,y,z+h/2),r*.68,h,carbide,r*.8)
    tip=r*.8 if style=='drill' else 0
    if tip:
        cylinder('Drill point',(x,y,z-tip/2),.003,tip,carbide,r*.68)
    for n in range(2 if style=='drill' else 4):
        points=[]
        for i in range(57):
            t=i/56
            a=n*math.pi/(1 if style=='drill' else 2)+t*math.pi*1.45
            points.append((x+r*.79*math.cos(a),y+r*.79*math.sin(a),z+h*t))
        tube('Helical cutting land',points,r*.24,silver)


def mill():
    enclosure(3.6,2.45,2.9,'VERTICAL MILL',2.48)
    box('Column', (0,.58,1.86), (1.03,.6,2.65), steel)
    box('Z head casting', (0,-.1,2.48), (1.03,1.26,.63), graphite, .075)
    cylinder('Spindle nose', (0,-.61,2.02), .32,.48, steel)
    cutter(0,-.61,1.48,.098,.24,'flat')
    box('Saddle', (0,-.45,.78), (2.3,1.51,.47), graphite)
    for i in range(6):
        box('T-slot table rail', (0,-1.13+i*.24,1.05), (2.35,.206,.13), steel)
    vise((0,-.54,1.11),.61)
    plate('Machined workpiece',(0,-.54,1.43),(.73,.51,.13),[(0,0,.13),(-.23,.105,.045),(.23,-.105,.045)])


def lathe():
    enclosure(4.35,2.45,2.35,'CNC TURNING',3.07)
    box('Slant-bed casting',(0,-.27,.78),(3.25,1.65,.48),graphite)
    for i in range(5):
        box('Way cover',(0,-.76+i*.18,1.065+i*.067),(3.25,.152,.11),steel)
    box('Headstock',(-1.23,.19,1.55),(.58,.94,1.1),steel)
    cylinder('Three-jaw chuck',(-.87,.16,1.51),.46,.27,graphite).rotation_euler.y=math.pi/2
    for i in range(3):
        a=i*math.tau/3
        jaw=box('Stepped chuck jaw',(-.7,.16+math.sin(a)*.34,1.51+math.cos(a)*.34),(.2,.15,.24),silver)
        jaw.rotation_euler.x=-a
    for x,r,w in [(-.49,.23,.41),(-.13,.158,.31),(.12,.111,.19),(.36,.08,.31)]:
        cylinder('Stepped shaft', (x,.16,1.51),r,w,silver).rotation_euler.y=math.pi/2
    cylinder('Tool turret',(.76,-.29,1.31),.34,.31,graphite,sides=8).rotation_euler.y=math.pi/2
    link('Turning holder',(.6,-.25,1.32),(.17,.03,1.51),.155,steel,True)
    box('Indexable insert',(.16,.025,1.53),(.13,.09,.04),carbide).rotation_euler.z=math.pi/4


def plate(name, loc, size, holes):
    obj=box(name,loc,size,steel,0)
    for x,y,r in holes:
        tool=cylinder('Bore cutter',(loc[0]+x,loc[1]+y,loc[2]),r,size[2]+.15,black,sides=36)
        tool.modifiers.clear()
        b=obj.modifiers.new('Bored hole','BOOLEAN')
        b.operation,b.object='DIFFERENCE',tool
        bpy.context.view_layer.objects.active=obj
        bpy.ops.object.modifier_apply(modifier=b.name)
        bpy.data.objects.remove(tool,do_unlink=True)
    b=obj.modifiers.new('Edge breaks','BEVEL')
    b.width,b.segments=.015,3
    obj.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
    return obj


def table(w,d,h):
    box('Fixture table',(0,0,h-.15),(w,d,.3),graphite)
    for x in (-w*.42,w*.42):
        for y in (-d*.4,d*.4):
            box('Welded leg',(x,y,h/2-.15),(.17,.17,h-.3),steel)
    for i in range(13):
        for j in range(8):
            cylinder('Grid bore',(w*(i/13-.47),d*(j/8-.44),h+.001), min(w,d)*.017,.009,black,sides=16)


def toggle(x,y,z,flip=1):
    box('Toggle clamp mount',(x,y,z+.046),(.44,.38,.09),steel)
    for sign in (-1,1):
        box('Toggle bracket',(x,y+sign*.105,z+.18),(.19,.06,.28),silver)
        for dx in (-.145,.145):
            cylinder('Hex fastener',(x+dx,y+sign*.129,z+.105),.037,.034,graphite,sides=6)
    link('Toggle linkage',(x,y,z+.25),(x+flip*.34,y,z+.26),.092,steel,True)
    link('Handle frame',(x,y,z+.21),(x-flip*.21,y,z+.51),.08,steel)
    link('Handle grip',(x-flip*.12,y,z+.39),(x-flip*.33,y,z+.67),.13,graphite)
    cylinder('Pressure screw',(x+flip*.33,y,z+.20),.04,.23,silver)
    cylinder('Swivel pad',(x+flip*.33,y,z+.096),.068,.035,black)


def jig():
    table(3.9,2.45,.51)
    plate('Hinged guide plate',(-.84,-.26,1.13),(1.15,.7,.12),[(-.35,0,.087),(0,0,.105),(.35,0,.087)])
    for x in (-1.19,-.84,-.49):
        ring('Hardened drill bushing',(x,-.26,1.194),.102,.027,silver)
    for x in (-1.37,-.31):
        box('Guide plate riser',(x,.01,.81),(.132,.22,.60),graphite)
        cylinder('Hinge pivot',(x,.07,1.074),.082,.19,silver).rotation_euler.y=math.pi/2
    box('Drill jig workpiece',(-.83,-.31,.61),(.89,.53,.18),silver)
    toggle(-1.25,-.63,.51)
    vise((.91,.18,.51),.83)
    for y in (-.78,.82):
        for x in (-1.56,1.58):
            box('Corner stop block',(x,y,.60),(.36,.13,.18),steel)


def frame(z):
    nodes=[(-1.39,-.41),(-.95,-.68),(.93,-.64),(1.4,-.4),(1.4,.4),(.93,.65),(-.95,.68),(-1.39,.41)]
    for i,(x,y) in enumerate(nodes):
        u,v=nodes[(i+1)%len(nodes)]
        link('Chassis rail',(x,y,z),(u,v,z),.108,steel,True)
    for x in (-.88,0,.91):
        link('Crossmember',(x,-.63,z),(x,.63,z),.105,silver,True)
    for x in (-.77,.7):
        link('Diagonal chassis brace',(x,-.57,z),(x+.54,.54,z),.085,steel,True)


def welding():
    table(3.55,2.12,.86)
    frame(.96)
    toggle(-1.4,-.68,.86)
    toggle(1.47,.57,.86,-1)
    joints=[(-1.4,1.23,.38),(-1.4,1.23,.74),(-1.6,1.21,1.2),(-1.26,.99,2.12),
            (-.47,.7,2.02),(.1,.34,1.62),(.18,.01,1.29),(.06,-.04,1.04)]
    cylinder('Robot base',(-1.4,1.23,.24),.43,.47,graphite)
    for i,(a,b) in enumerate(zip(joints,joints[1:])):
        size=[.48,.37,.32,.31,.205,.13,.083][i]
        link('Robot link',a,b,size,graphite if i<2 else silver,rectangular=i in (2,3,4))
        if i<6:
            joint=cylinder('Joint cap',a,size*.61,size*.73,steel)
            joint.rotation_euler.x=math.pi/2
    tube('Torch cable routing',[(-1.4,1.4,.54),(-1.73,1.42,1.36),(-1.33,1.17,2.33),(-.34,.83,2.12),(.28,.47,1.74),(.29,.02,1.27)],.096,black)
    cylinder('Torch cup',(.06,-.04,1.045),.042,.135,carbide,.063)


def tools():
    box('Inspection rack',(0,0,.16),(3.3,1.23,.32),graphite)
    for i,style in enumerate(('flat','drill','ball','tap','taper')):
        x=(i-2)*.59
        cylinder('Tool rack socket',(x,0,.316),.2,.071,steel)
        cutter(x,0,.39,.126 if i==1 else .153,.98 if i==1 else .73,style)
        if style=='ball':
            bpy.ops.mesh.primitive_uv_sphere_add(radius=.12,location=(x,0,.44))
            part('Ball nose',carbide,0)
        if style=='tap':
            for q in range(7):
                ring('Thread profile',(x,0,.51+q*.077),.131,.029,steel)
        if style=='taper':
            cylinder('Chamfer head',(x,0,.53),.038,.31,carbide,.174)
    for x in (-.62,.02,.66):
        box('Indexable insert holder',(x,-.52,.46),(.22,.42,.11),steel)
        box('Indexable insert',(x,-.66,.532),(.136,.136,.048),carbide).rotation_euler.z=math.pi/4


def design():
    bores=[(x,y,.24) for x in (-1.02,-.34,.34,1.02) for y in (-.07,)]
    for x in (-1.22,-.62,0,.62,1.22):
        for y in (-.49,.49):
            bores.append((x,y,.046))
    plate('Cylinder block deck',(0,0,1.29),(2.88,1.27,.19),bores)
    plate('Bored block casting',(0,0,.76),(2.65,1.12,.93),bores[:4])
    box('Oil pan flange',(0,0,.24),(2.88,1.29,.15),steel)
    for x in (-1.17,-.76,-.38,0,.38,.76,1.17):
        for y in (-.53,.53):
            link('Cast web',(x,y,.28),(x,y*1.04,1.18),.106,graphite,True)
    for x,y,r in bores[:4]:
        ring('Honed bore lip',(x,y,1.387),r+.017,.017,silver)


def circular():
    table(4.2,2.6,.47)
    holes=[(-1.11,-.42,.29),(-.37,-.44,.25),(.42,-.44,.33),
           (-1.17,.37,.33),(-.31,.39,.32),(.48,.39,.27),(.99,.26,.16)]
    plate('Retained sheet remnant',(-.31,.01,.56),(2.78,1.86,.15),holes)
    for i,r in enumerate((.26,.21,.17)):
        cylinder('Recovered blank',(1.46,-.68+i*.58,.54),r,.102,silver)
    box('Offcut support',(-.2,1.12,.56),(2.94,.16,.14),steel)


def light(name, loc, power, size, target):
    bpy.ops.object.light_add(type='AREA',location=loc)
    obj=bpy.context.object
    obj.name,obj.data.energy,obj.data.shape,obj.data.size=name,power,'DISK',size
    obj.rotation_euler=(Vector(target)-obj.location).to_track_quat('-Z','Y').to_euler()


def render(name, shape, loc, target, scale, preview):
    global black, graphite, steel, silver, mint, red, carbide, glass
    bpy.ops.wm.read_factory_settings(use_empty=True)
    black=material('Black oxide',(.037,.043,.051),.37,.47)
    graphite=material('Graphite powder coat',(.105,.118,.133),.29,.39)
    steel=material('Ground steel',(.32,.37,.42),.69,.32)
    silver=material('Titanium silver',(.57,.62,.67),.52,.3)
    mint=material('Status indicator',(.13,.74,.56),.32,.32)
    red=material('Emergency stop',(.58,.09,.055),.1,.4)
    carbide=material('Coated carbide',(.58,.44,.24),.67,.31)
    glass=material('Control panel glass',(.024,.106,.101),.3,.21)
    shape()
    box('Studio floor',(0,0,-.15),(200,200,.21),material('Studio floor',(.055,.061,.07),.13,.52),0)
    scene=bpy.context.scene
    scene.world=bpy.data.worlds.new('Shop ambient')
    scene.world.use_nodes=True
    scene.world.node_tree.nodes.get('Background').inputs[0].default_value=(.27,.31,.39,1)
    scene.world.node_tree.nodes.get('Background').inputs[1].default_value=.34
    light('Key softbox',(-3,-4,7),1500,5,target)
    light('Trim light',(1.8,4,5),1950,4,target)
    light('Front fill',(5,-3,4),1050,4,target)
    bpy.ops.object.camera_add(location=loc)
    camera=bpy.context.object
    camera.rotation_euler=(Vector(target)-camera.location).to_track_quat('-Z','Y').to_euler()
    camera.data.type,camera.data.ortho_scale='ORTHO',scale
    scene.camera=camera
    scene.render.engine='CYCLES'
    scene.cycles.samples=8 if preview else 20
    scene.cycles.use_denoising=True
    scene.cycles.max_bounces=5
    scene.render.resolution_x,scene.render.resolution_y=1920,1080
    scene.render.resolution_percentage=50 if preview else 100
    scene.render.image_settings.file_format='JPEG'
    scene.render.image_settings.quality=92
    scene.render.filepath=str(OUTPUT/f'{name}.jpg')
    scene.view_settings.view_transform='AgX'
    if not preview:
        bpy.context.preferences.filepaths.save_version=0
        bpy.ops.wm.save_as_mainfile(filepath=str(SCENES/f'{name}.blend'),compress=True)
    bpy.ops.render.render(write_still=True)


CATALOG={
    'laser':(laser,(6.0,-9,5.1),(0,-.42,1.27),7.85),
    'milling':(mill,(4.6,-8,5),(0,-.38,1.68),6.95),
    'lathe':(lathe,(4.3,-8,4.35),(0,-.26,1.44),6.85),
    'welding':(welding,(4.4,-6.5,4.55),(-.15,.29,1.1),6.30),
    'fixtures':(jig,(3.9,-6.2,4.85),(0,0,.65),5.65),
    'tools':(tools,(3.15,-6,4),(0,-.1,.88),4.9),
    'design':(design,(3.6,-5.1,4.9),(0,0,.73),4.45),
    'circular':(circular,(3.1,-5.4,5.7),(0,0,.50),5.35),
}

if __name__=='__main__':
    args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
    for directory in (OUTPUT,SCENES):
        directory.mkdir(parents=True,exist_ok=True)
    for name in [a for a in args if a!='--preview'] or CATALOG:
        render(name,*CATALOG[name],'--preview' in args)
