export const machineTypes = ['Vertical milling · 3-axis','Horizontal milling','Indexed 4-axis','Indexed 3+2-axis','Simultaneous 5-axis','Turning','Turn-mill'] as const
export type MachineType = typeof machineTypes[number]
type Axes = [number,number,number]
export interface MachineProfile {
  machine_id: string; manufacturer: string; model: string; controller: string|null
  machine_type: MachineType; axis_configuration: string; axis_travel_mm: Axes|null
  rapid_velocity_mm_min: number|null; axis_acceleration_mm_s2: number|null; axis_jerk_mm_s3: number|null
  spindle_speed_min_max_rpm: [number|null,number|null]; spindle_power_curve: [number,number][]|null
  spindle_torque_curve: [number,number][]|null; tool_magazine_capacity: number|null; tool_change_duration_s: number|null
  machine_idle_power_kw: number|null; auxiliary_power_kw: number|null
  machine_coordinate_system: string|null; fixture_envelope: {min:Axes;max:Axes}|null
  source_url: string|null; provenance: string; validation_status: string
}
const unknown = {
  controller:null,axis_travel_mm:null,rapid_velocity_mm_min:null,axis_acceleration_mm_s2:null,axis_jerk_mm_s3:null,
  spindle_speed_min_max_rpm:[null,null] as MachineProfile['spindle_speed_min_max_rpm'],spindle_power_curve:null,spindle_torque_curve:null,
  tool_magazine_capacity:null,tool_change_duration_s:null,machine_idle_power_kw:null,auxiliary_power_kw:null,
  machine_coordinate_system:null,fixture_envelope:null,source_url:null,
}
export const machineProfiles: MachineProfile[] = [
  {...unknown,machine_id:'demo-vmc',manufacturer:'REFORGE',model:'Generic 3-axis demonstrator',machine_type:machineTypes[0],
    axis_configuration:'XYZ',axis_travel_mm:[300,200,150],rapid_velocity_mm_min:12000,axis_acceleration_mm_s2:500,
    spindle_speed_min_max_rpm:[null,8000],tool_magazine_capacity:12,tool_change_duration_s:5,
    machine_idle_power_kw:1.5,auxiliary_power_kw:0.35,machine_coordinate_system:'Planning frame: stock origin, right-handed XYZ',
    provenance:'Synthetic scenario assumptions',validation_status:'Simulation profile only'},
  {...unknown,machine_id:'haas-vf2',manufacturer:'Haas',model:'VF-2',machine_type:machineTypes[0],axis_configuration:'XYZ',
    axis_travel_mm:[762,406,508],rapid_velocity_mm_min:25400,spindle_speed_min_max_rpm:[null,8100],
    tool_magazine_capacity:20,tool_change_duration_s:4.2,source_url:'https://legacy-aem.haascnc.com/content/haascnc/en/machines/vertical-mills/vf-series/models/small/vf-2.html',
    provenance:'Published OEM configuration',validation_status:'Installed configuration unverified'},
  {...unknown,machine_id:'haas-st20',manufacturer:'Haas',model:'ST-20',machine_type:machineTypes[5],axis_configuration:'XZ',
    spindle_speed_min_max_rpm:[null,4000],tool_magazine_capacity:12,source_url:'https://legacy-aem.haascnc.com/content/haascnc/en/machines/lathes/st/models/standard/st-20.html',
    provenance:'Published OEM configuration',validation_status:'Installed configuration unverified'},
  {...unknown,machine_id:'spinner-u5630',manufacturer:'Spinner',model:'U5-630',machine_type:machineTypes[4],axis_configuration:'Five axes; rotary limits unknown',
    controller:'SINUMERIK 840D sl',source_url:'https://pmc.ncbi.nlm.nih.gov/articles/PMC12269468/',
    provenance:'2025 CNC Machining Data Repository',validation_status:'Reference configuration'},
]
export function customProfile(type:MachineType):MachineProfile {
  return {...unknown,machine_id:'custom',manufacturer:'',model:'Custom machine',machine_type:type,axis_configuration:'',
    provenance:'User-entered engineering assumptions',validation_status:'Unverified'}
}

type ToolShape = 'flat'|'ball'|'taper'|'drill'|'tap'|'insert'|'special'
type Recipe = [string, number, number, ToolShape]
const toolRows: Recipe[] = [
  ['Face mill',32,5,'flat'],['Roughing end mill',12,4,'flat'],['High-feed mill',25,3,'flat'],
  ['Indexable end mill',20,3,'flat'],['Shell mill',50,6,'flat'],['Flat end mill',8,3,'flat'],
  ['Ball nose',8,2,'ball'],['Bull nose',10,4,'flat'],['Tapered end mill',6,3,'taper'],['Barrel cutter',12,4,'special'],
  ['Spot drill',5,2,'drill'],['Twist drill',8,2,'drill'],['Step drill',10,2,'drill'],['Gun drill',5,1,'drill'],
  ['Counterbore',14,3,'flat'],['Countersink',12,3,'taper'],['Reamer',6,6,'flat'],['Boring bar',12,1,'insert'],
  ['Chamfer mill',8,3,'taper'],['T-slot cutter',16,4,'special'],['Dovetail cutter',14,4,'taper'],
  ['Thread mill',6,4,'special'],['V-bit',5,2,'taper'],['Lollipop cutter',8,3,'ball'],
  ['Straight-flute tap',6,3,'tap'],['Spiral-flute tap',8,3,'tap'],['Spiral-point tap',10,3,'tap'],
  ['Turning insert',9,1,'insert'],['Grooving insert',3,1,'insert'],['Parting insert',2,1,'insert'],
]
const ids = (n:number)=>'T'+String(n).padStart(2,'0')
export const tools = toolRows.map(([name,diameterMm,flutes,shape],i)=>{
  const fluteMm=shape==='insert'?4:shape==='drill'?Math.max(12,diameterMm*3):Math.max(8,diameterMm*1.7)
  const shankMm=shape==='insert'?12:Math.min(20,Math.max(6,diameterMm))
  return {id:ids(i+1),name,diameterMm,flutes,shape,fluteMm,overallMm:fluteMm+36,stickOutMm:fluteMm+8,shankMm,
    cornerRadiusMm:i===7?1:shape==='ball'?diameterMm/2:shape==='insert'?0.4:0,
    taperAngleDeg:shape==='taper'?(i===8?5:i===20?30:45):null,
    material:shape==='tap'?'HSS (assumed)':'Carbide (assumed)',coating:null,holder:shape==='insert'?'Turning holder proxy':'Collet/arbor proxy',
    envelope:{radiusMm:Math.max(diameterMm,shankMm)/2,holderRadiusMm:Math.max(shankMm/2+6,diameterMm/2)},
    priceIdr:null,wearModel:'Not calibrated',source:'Parametric synthetic catalogue',validation:'Illustrative geometry'}
})
export type CuttingTool = typeof tools[number]

type Row = [string,string,string,number[],string?]
const rows:Row[] = [
  ['M01','Face milling','Planar stock face',[1,5],'Facing first'],
  ['M02','Shoulder milling','Shoulder and wall',[2,4,6]],['M03','Pocket milling','Rectangle and depth',[2,6],'After facing'],
  ['M04','Slot milling','Slot width, length and depth',[2,6]],['M05','Profile milling','Closed profile',[2,6]],
  ['M06','Adaptive roughing','Boundary and engagement limits',[2,3,4]],['M07','Rest machining','Previous stock state',[6,7]],
  ['M08','Contour finishing','Finish boundary and allowance',[6,7,8]],['M09','Chamfer milling','Edge and chamfer size',[19]],
  ['M10','Taper milling','Tapered wall',[9]],['M11','Radius milling','Radius and tangent faces',[7,8]],
  ['M12','T-slot milling','Pilot slot and undercut',[20]],['M13','Dovetail milling','Open slot and flank angle',[21]],
  ['M14','Engraving','Curve and stroke depth',[23]],['M15','Thread milling','Hole and thread specification',[22]],
  ['H01','Spot drilling','Hole centres',[11]],['H02','Conventional drilling','Hole centres, diameter and depth',[12],'After facing and specified pocket'],
  ['H03','Peck drilling','Hole with peck schedule',[12]],['H04','Deep-hole drilling','Deep bore and coolant limits',[14]],
  ['H05','Counterboring','Pilot hole and step',[15]],['H06','Countersinking','Pilot hole and included angle',[16]],
  ['H07','Reaming','Pilot bore and allowance',[17]],['H08','Boring','Pilot bore and finish diameter',[18]],
  ['H09','Tapping','Prepared hole and pitch',[25,26,27]],['H10','Helical hole milling','Diameter larger than tool',[6]],
  ['S01','3D roughing','Solid surface and stock',[2,7]],['S02','Surface finishing','3D surface',[7,8,10]],
  ['S03','Cavity machining','Enclosed cavity',[6,7]],['S04','Tapered wall machining','Drafted surface',[9]],
  ['S05','Sculptured surface machining','Freeform surface',[7,10]],['S06','Undercut machining','Undercut with access',[24]],
  ['S07','4-axis rotary machining','Rotary axis and form',[6,7]],['S08','3+2-axis indexed machining','Indexed faces',[6,7]],
  ['S09','Simultaneous 5-axis machining','Surface and orientation field',[7,10]],['S10','Swarf machining','Ruled flank surface',[9]],
  ['L01','Facing','End face',[28]],['L02','Straight turning','Cylinder and length',[28]],['L03','Step turning','Stepped diameters',[28]],
  ['L04','Taper turning','Conical profile',[28]],['L05','Profile turning','Axial/radial curve',[28]],['L06','External grooving','Groove width and depth',[29]],
  ['L07','Internal boring','Pilot bore and finish ID',[18]],['L08','External threading','External thread profile and pitch',[28]],
  ['L09','Internal threading','Bore and internal thread pitch',[18]],['L10','Parting-off','Cut-off plane and stock diameter',[30]],
  ['L11','Axial drilling','Centred axial hole',[12]],['L12','Knurling','Axial band and pattern',[]],
]
const implemented=new Set(['M01','M03','M04','M05','M09','M10','H02','H03','H05','H10','S02'])
const dependencies:Record<string,string>={M07:'Roughing and remaining stock',M08:'Roughing before finish',M12:'Pilot slot',M13:'Pilot slot',M15:'Pilot bore',
  H02:'After facing and specified pocket',H05:'Pilot hole',H06:'Pilot hole',H07:'Pilot bore',H08:'Pilot bore',H09:'Prepared hole',
  L07:'Pilot bore',L08:'Prepare thread diameter',L09:'Pilot bore',L10:'Complete work before separation'}
export const operations=rows.map(([id,name,geometry,compatibleTools,precedence])=>{
  const turning=id.startsWith('L'), hole=id.startsWith('H')
  const machines=id==='S07'?[machineTypes[2]]:id==='S08'?[machineTypes[3]]:id==='S09'||id==='S10'?[machineTypes[4]]:
    turning?[machineTypes[5],machineTypes[6]]:machineTypes.slice(0,5)
  return {id,name,geometry,toolIds:compatibleTools.map(ids),machines,implemented:implemented.has(id),
    parameters:turning?(id==='L12'?'Rolling pitch, feed, band and tool load':'Speed, feed/rev, depth and feature dimensions'):
      hole?'RPM, plunge feed, hole depth and diameter':'Cutting speed, feed/tooth, axial depth and stepover',
    precedence:precedence??dependencies[id]??'Job-specific precedence review',
    removal:id==='L12'?'Deformation process':turning?'Axisymmetric removal':hole?'Axial bore':'Swept cutter',
  }
})
export const strategies=['Unidirectional','Zig-zag','Raster','Contour parallel','Concentric offset','Spiral','Helical','Linear ramp','Trochoidal',
  'Adaptive clearing','Rest machining','Waterline / Z-level','Scallop','Parallel finishing','Radial','Morphed spiral','Pencil finishing',
  'Steep and shallow','Flowline','Swarf machining'] as const
export type Strategy = typeof strategies[number]
export const supportedStrategies:ReadonlySet<Strategy>=new Set(['Unidirectional','Zig-zag','Raster','Contour parallel','Concentric offset','Helical','Linear ramp'])
