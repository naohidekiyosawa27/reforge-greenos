"""Add illustrative motion to the Blender scenes and export browser-ready GLB."""
import math
import sys
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT.parent / 'public' / 'industrial'
SCENES = ROOT / 'blend'
STAGE = ROOT.parents[1] / 'ROURGE-film' / 'cad' / 'edge-studio.blend'
END = 145


def parts(*prefixes):
    return [obj for obj in bpy.context.scene.objects if any(obj.name.startswith(prefix) for prefix in prefixes)]


def pivot(name, center, objects):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.location = center
    bpy.context.view_layer.update()
    for child in objects:
        child.parent = obj
        child.matrix_parent_inverse = obj.matrix_world.inverted()
    return obj


def key(obj, prop, axis, samples, linear=False):
    value = getattr(obj, prop)
    origin = value[axis]
    for frame, offset in samples:
        value[axis] = origin + offset
        obj.keyframe_insert(data_path=prop, frame=frame, index=axis)
    for curve in obj.animation_data.action.fcurves:
        for point in curve.keyframe_points:
            point.interpolation = 'LINEAR' if linear else 'BEZIER'
            point.handle_left_type = 'AUTO_CLAMPED'
            point.handle_right_type = 'AUTO_CLAMPED'


def milling():
    column = pivot('Spindle head / Z',(0,-.61,2.0),parts('Z head casting','Spindle nose','Precision collet',
                                                          'Ground shank','Carbide core','Helical cutting land'))
    table = pivot('CNC table / X and Y',(0,-.54,1.0),parts('Saddle','T-slot','Ground vise','Guide ways','Fixed jaw',
                                                          'Moving jaw','Jaw serration','Jaw cap screw','Machined workpiece'))
    key(column,'location',2,[(1,0),(28,-.11),(112,-.11),(145,0)])
    key(table,'location',0,[(1,0),(32,-.18),(67,.18),(111,-.07),(145,0)])
    key(table,'location',1,[(1,0),(42,-.11),(96,.105),(145,0)])


def laser():
    head = pivot('Laser head / Y',(.53,-.66,1.1),parts('Laser Z carriage','Focusing head','Nozzle'))
    bridge = pivot('Gantry / X',(.72,.15,1.55),[head,*parts('X bridge')])
    key(head,'location',1,[(1,0),(26,.18),(52,-.16),(78,-.58),(103,-.43),(127,.2),(END,0)])
    key(bridge,'location',0,[(1,0),(25,-.39),(58,-.8),(79,-.63),(113,-.11),(END,0)])


def lathe():
    chuck = pivot('Lathe spindle / rotation',(-.87,.16,1.51),parts('Three-jaw chuck','Stepped chuck jaw','Stepped shaft'))
    turret = pivot('Tool approach',(.76,-.29,1.31),parts('Tool turret','Turning holder','Indexable insert'))
    key(chuck,'rotation_euler',0,[(1,0),(END,math.tau*4)],linear=True)
    key(turret,'location',1,[(1,0),(39,.073),(85,.073),(END,0)])
    key(turret,'location',0,[(1,0),(39,0),(100,.13),(END,0)])


def welding():
    arm_objects = parts('Robot link','Joint cap','Torch cable routing','Torch cup')
    wrist_objects = parts('Robot link.005','Robot link.006','Joint cap.005','Torch cup')
    wrist = pivot('Torch wrist / tilt',(.1,.34,1.62),wrist_objects)
    arm = pivot('Arm base / nominal yaw',(-1.4,1.23,.38),[wrist,*[obj for obj in arm_objects if obj not in wrist_objects]])
    key(arm,'rotation_euler',2,[(1,0),(40,.12),(80,-.13),(110,-.075),(END,0)])
    key(wrist,'rotation_euler',0,[(1,0),(33,.08),(78,-.08),(115,-.03),(END,0)])


def fixtures():
    leaf = pivot('Drill jig leaf / hinge',(-.83,.07,1.074),parts('Hinged guide plate','Hardened drill bushing'))
    lever = pivot('Toggle lever',(-1.25,-.63,.72),parts('Handle frame','Handle grip'))
    key(leaf,'rotation_euler',0,[(1,-.75),(55,0),(102,0),(END,-.75)])
    key(lever,'rotation_euler',1,[(1,-.27),(55,-.27),(78,0),(104,0),(END,-.27)])


def tools():
    rotating = parts('Precision collet','Ground shank','Carbide core','Drill point',
                     'Helical cutting land','Ball nose','Thread profile','Chamfer head')
    centers = [(i-2)*.59 for i in range(5)]
    for index,x in enumerate(centers):
        def tool_x(obj):
            return obj.data.splines[0].points[0].co.x if obj.type=='CURVE' else obj.location.x
        mounted = [obj for obj in rotating if min(centers,key=lambda c:abs(c-tool_x(obj))) == x]
        shank = pivot(f'Tool inspection {index+1}',(x,0,.39),mounted)
        key(shank,'rotation_euler',2,[(1,0),(END,math.tau)],linear=True)


def design():
    deck = pivot('Exploded view / deck',(0,0,1.29),parts('Cylinder block deck','Honed bore lip'))
    key(deck,'location',2,[(1,0),(55,.43),(102,.43),(END,0)])


def circular():
    for index,obj in enumerate(sorted(parts('Recovered blank'),key=lambda obj:obj.location.y)):
        key(obj,'location',2,[(1,0),(28+index*11,.22),(78+index*11,.22),(END,0)])


def edge():
    lid, = parts('REFORGE Edge Rev B - Lid')
    lid.animation_data_clear()
    lid.location.z = 0
    key(lid,'location',2,[(1,0),(50,.43),(102,.43),(END,0)])


MOTION={f.__name__:f for f in (milling,laser,lathe,welding,fixtures,tools,design,circular,edge)}


def export(name):
    file = STAGE if name=='edge' else SCENES/f'{name}.blend'
    bpy.ops.wm.open_mainfile(filepath=str(file))
    scene=bpy.context.scene
    scene.render.fps, scene.frame_start, scene.frame_end = 24, 1, END
    scene.frame_set(1)
    MOTION[name]()
    scene.frame_set(1)
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(SCENES/f'{name}-motion.blend'),compress=True)
    for obj in scene.objects:
        obj.select_set(obj.type in {'EMPTY','CURVE','FONT','MESH'} and obj.name not in {'Studio floor','Plane'})
    bpy.ops.export_scene.gltf(filepath=str(OUTPUT/f'{name}.glb'),export_format='GLB',use_selection=True,
                             export_apply=True,export_animations=True,export_animation_mode='SCENE')


if __name__=='__main__':
    names=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
    for name in names or MOTION:
        export(name)
