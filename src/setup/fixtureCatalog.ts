/** Synthetic planning geometry. Local origin is the mount centre, Z up, units mm. */
export type Vec3 = [number, number, number]
type XY = [number, number]
export type FixtureProcess = 'cnc' | 'welding' | 'laser'
export type FixtureRole = 'clamp' | 'locator' | 'support' | 'base' | 'positioner'
export type FixtureSolid = {
  /** For X extrusion the section axes are Y,Z; for Y they are Z,X. */
  axis: 0 | 1 | 2
  outline: XY[]
  holes: XY[][]
  from: number
  to: number
  finish: 'body' | 'detail'
}
export interface FixturePreset {
  id: string
  name: string
  process: FixtureProcess
  role: FixtureRole
  localFrame: 'mount-centre/Z-up'
  units: 'mm'
  primitiveRecipe: FixtureSolid[]
  collisionProxy: { min: Vec3, max: Vec3 }
  contacts: { pointLocalMm: Vec3, normalLocal: Vec3 }[]
  mountingAnchors: Vec3[]
  mountingPattern: string
  parameters: Record<string, number>
  maxLoadN: null
  maxClampForceN: null
  evidence: 'synthetic'
  sourceRef: string
  geometryRevision: string
}
const rect = (x:number,y:number,w:number,h:number):XY[] =>
  [[x,y],[x+w,y],[x+w,y+h],[x,y+h]]
const circle = (a:number,b:number,r:number,n=32):XY[] =>
  Array.from({length:n},(_,i)=>[a+r*Math.cos(i*2*Math.PI/n), b+r*Math.sin(i*2*Math.PI/n)])
const prism = (axis:0|1|2, outline:XY[],from:number,to:number, holes:XY[][]=[]):FixtureSolid =>
  ({axis,outline,from,to,holes,finish:'body'})
const box = (x:number,y:number,z:number,w:number,d:number,h:number) =>
  prism(2,rect(x-w/2,y-d/2,w,d),z,z+h)
const post = (x:number,y:number,z:number,r:number,h:number) => prism(2,circle(x,y,r),z,z+h)
const detail = (s:FixtureSolid):FixtureSolid => ({...s,finish:'detail'})
const pairs = [-1,1]
function gridPlate(w:number,d:number,h:number,pitch:number){
  const holes:XY[][]=[]
  for(let x=pitch/2;x<w;x+=pitch) for(let y=pitch/2;y<d;y+=pitch)
    holes.push(circle(x-w/2,y-d/2,Math.min(4,pitch/5),12))
  return prism(2,rect(-w/2,-d/2,w,d),0,h,holes)
}
function vise(w:number,jaw:number,h:number,b:number,double=false){
  return [box(0,0,0,w,100,b),...(double?[-1,0,1]:pairs).map(s=>detail(box(s*(w-jaw)/2,0,b,jaw,100,h)))]
}
function cradle(w:number,d:number,h:number,round=false){
  const rim:XY[]=round?Array.from({length:25},(_,i)=>[Math.cos(i*Math.PI/24)*d*.4,h-Math.sin(i*Math.PI/24)*d*.4]):
    [[d*.4,h],[0,h-d*.4],[-d*.4,h]]
  return prism(0,[[-d/2,0],[d/2,0],[d/2,h],...rim,[-d/2,h]],-w/2,w/2)
}
function corner(x:number,y:number,sx=1,sy=1,z=0){
  return [box(x+sx*36,y,z,80,8,30),box(x,y+sy*40,z,8,72,30)]
}
function head(x:number,r:number){
  return [box(x,0,0,60,100,10),box(x,0,10,28,62,85),detail(prism(0,circle(0,85,r),x+14,x+24))]
}
function slats(pitch:number){
  return [box(0,0,0,600,400,5),...Array.from({length:Math.floor(600/pitch)},(_,i)=>
    box(-300+pitch*(i+.5),0,5,3,400,24))]
}
type Recipe = [id:string,name:string,role:FixtureRole,build:(p:Record<string,number>)=>FixtureSolid[],params?:Record<string,number>]
const recipes:Recipe[] = [
  ['C01','Standard milling vise','clamp',()=>vise(160,25,35,20)],
  ['C02','Low-profile vise','clamp',()=>vise(180,18,22,18)],
  ['C03','Double-station vise','clamp',()=>vise(250,25,35,25,true)],
  ['C04','Angle plate 90°','locator',()=>[box(0,0,0,120,100,12),box(-54,0,12,12,100,108),
    ...pairs.map(s=>prism(1,[[12,-48],[12,48],[100,-48]],s*35-3,s*35+3))]],
  ['C05','Adjustable angle fixture','locator',p=>{const a=p.angleDeg*Math.PI/180
    const edge=rect(0,0,150,12).map(([x,z]):XY=>[18+x*Math.sin(a)+z*Math.cos(a),-65+x*Math.cos(a)-z*Math.sin(a)])
    return [box(0,0,0,150,100,12),prism(1,circle(18,-65,8),-52,52),detail(prism(1,edge,-50,50))]
  },{angleDeg:30}],
  ['C06','T-slot modular base','base',()=>[box(0,0,0,300,200,8),...[-75,-25,25,75].flatMap(y=>
    [box(0,y,8,300,36,7),box(0,y,15,300,44,5)])]],
  ['C07','Grid-hole baseplate','base',p=>[gridPlate(300,200,20,p.pitchMm)],{pitchMm:25}],
  ['C08','Strap clamp & step block','clamp',()=>[...Array.from({length:4},(_,i)=>box(-44+i*7,0,0,7,28,28-i*3)),
    box(0,0,28,100,25,10),detail(post(0,0,0,5,42))]],
  ['C09','Toe clamp','clamp',()=>[box(-5,0,0,60,35,20),detail(box(30,0,0,10,35,7))]],
  ['C10','Swing clamp','clamp',()=>[post(0,0,0,18,40),detail(box(23,0,40,66,17,10)),post(48,0,32,6,8)]],
  ['C11','Round locating pin','locator',()=>[post(0,0,0,6,20)]],
  ['C12','Diamond locating pin','locator',()=>[prism(2,circle(0,0,6).map(([x,y])=>[Math.max(-3,Math.min(3,x)),y]),0,20)]],
  ['C13','Rest button','support',()=>[post(0,0,0,10,10)]],
  ['C14','Adjustable screw support','support',p=>[post(0,0,0,12.5,30),post(0,0,30,6,p.extensionMm),detail(post(0,0,30+p.extensionMm,10,4))],{extensionMm:10}],
  ['C15','V-block 90°','support',()=>[cradle(80,60,40)]],
  ['C16','Soft jaws','clamp',p=>pairs.map(s=>prism(2,[[-50,0],[50,0],[50,20],[p.cutoutMm/2,20],[p.cutoutMm/2,12],[-p.cutoutMm/2,12],[-p.cutoutMm/2,20],[-50,20]].map(([x,y])=>[x,s*(40-y)]),0,32)),{cutoutMm:36}],
  ['C17','Mandrel fixture','locator',()=>[prism(0,circle(0,24,24),-48,-40),detail(prism(0,circle(0,24,15),-40,40))]],
  ['C18','Zero-point pallet','base',()=>[prism(2,rect(-100,-75,200,150),0,20,pairs.flatMap(x=>pairs.map(y=>circle(x*70,y*48,12))))]],
  ['C19','Rotary-table demo','positioner',()=>[post(0,0,0,68,28),detail(post(0,0,28,75,17)),box(0,0,45,120,3,1)]],
  ['C20','Multi-workpiece fixture','base',()=>[box(0,0,0,300,200,20),...pairs.flatMap(x=>pairs.flatMap(y=>corner(x*70-28,y*48-25,1,1,20)))]],
  ['W01','Modular weld table','base',p=>[gridPlate(600,400,25,p.pitchMm)],{pitchMm:50}],
  ['W02','L-stop locator','locator',()=>corner(-36,-36)],
  ['W03','Straight fence','locator',()=>[box(0,0,0,200,25,30)]],
  ['W04','Vertical toggle clamp','clamp',()=>[box(0,0,0,55,38,8),box(0,0,8,18,20,42),detail(box(-8,0,46,10,12,52)),box(23,0,36,50,14,7),post(43,0,23,5,13)]],
  ['W05','Horizontal toggle clamp','clamp',()=>[box(0,0,0,66,32,8),box(0,0,8,22,18,27),detail(box(-30,0,35,72,12,9)),prism(0,circle(0,20,5),11,48)]],
  ['W06','Swing-away clamp','clamp',()=>[box(0,0,0,54,48,7),post(-14,0,7,9,48),detail(box(16,0,47,76,14,8)),post(46,0,34,5,13),box(-14,14,7,9,8,35)]],
  ['W07','Screw clamp','clamp',()=>[prism(1,[[0,-38],[0,30],[12,30],[12,-24],[62,-24],[62,30],[76,30],[76,-38]],-10,10),post(20,0,36,5,50),detail(post(20,0,31,11,5))]],
  ['W08','Magnetic square locator','locator',()=>[prism(1,[[0,-40],[0,40],[70,-40]],-12,12,[circle(19,-17,9)])]],
  ['W09','Adjustable height riser','support',p=>[box(0,0,0,62,62,8),post(0,0,8,19,40),post(0,0,48,11,p.extensionMm),detail(box(0,0,48+p.extensionMm,50,50,8))],{extensionMm:20}],
  ['W10','Weld V-block','support',()=>[box(0,0,0,120,80,6),cradle(84,72,52)]],
  ['W11','Pipe saddle locator','locator',p=>[cradle(60,p.diameterMm/0.8,p.diameterMm/2+12,true)],{diameterMm:65}],
  ['W12','Tube end stop','locator',()=>[box(0,0,0,80,76,8),box(0,20,8,80,10,60)]],
  ['W13','Frame corner locator','locator',()=>[box(0,0,0,110,110,10),...corner(-38,-38,1,1,10)]],
  ['W14','Rectangular frame jig','locator',()=>[box(0,0,0,360,240,14),...pairs.flatMap(x=>pairs.flatMap(y=>corner(x*155,y*95,-x,-y,14)))]],
  ['W15','T-joint fixture','locator',()=>[box(0,0,0,150,120,10),box(0,35,10,130,10,32),box(0,-5,10,12,70,65)]],
  ['W16','Butt-joint fixture','locator',p=>[box(0,0,0,140+p.gapMm,80,10),...pairs.map(s=>box(s*(p.gapMm/2+10),0,10,20,72,18))],{gapMm:8}],
  ['W17','Lap-joint fixture','support',()=>[box(0,0,0,154,75,8),box(-33,0,8,62,60,14),detail(box(33,0,8,62,60,20))]],
  ['W18','Headstock rotary positioner','positioner',()=>head(0,52)],
  ['W19','Headstock-tailstock positioner','positioner',()=>[box(0,0,0,280,100,8),...head(-100,50),box(100,0,8,28,65,84),detail(prism(0,circle(0,85,12),68,88))]],
  ['W20','Tilt-turn positioner','positioner',()=>[box(0,0,0,144,104,10),...pairs.map(s=>box(s*60,0,10,15,68,56)),prism(0,circle(0,59,9),-69,69),post(0,0,58,40,12),detail(post(0,0,70,55,12))]],
  ['L01','Parallel slat bed','support',p=>slats(p.pitchMm),{pitchMm:40}],
  ['L02','Dense slat demo','support',p=>slats(p.pitchMm),{pitchMm:20}],
  ['L03','Sparse slat demo','support',p=>slats(p.pitchMm),{pitchMm:80}],
  ['L04','Serrated slat profile','support',()=>[prism(0,[[-120,0],[120,0],[120,8],...Array.from({length:24},(_,i):XY=>[115-i*10,i%2?8:22]),[-120,8]],-2,2)]],
  ['L05','Replaceable slat segment','support',()=>[prism(0,[[-90,0],[-68,0],[-68,5],[68,5],[68,0],[90,0],[90,24],[-90,24]],-2,2)]],
  ['L06','Edge alignment stop','locator',()=>[box(0,0,0,70,40,5),box(0,14,5,68,8,18)]],
  ['L07','Corner alignment stop','locator',()=>[box(0,0,0,90,90,4),...corner(-36,-36,1,1,4)]],
  ['L08','Rectangular remnant carrier','support',()=>[prism(2,rect(-135,-90,270,180),0,12,[rect(-120,-75,240,150)])]],
  ['L09','Irregular remnant support','support',p=>Array.from({length:p.rows},(_,i)=>box(0,(i-(p.rows-1)/2)*24,0,180-12*Math.abs(i-(p.rows-1)/2),4,20)),{rows:5}],
  ['L10','Pallet reference setup','base',()=>[box(0,0,0,400,280,16),...([[-175,-115],[175,-115],[-175,115]] as XY[]).map(([x,y])=>detail(post(x,y,16,7,3)))]]
]

export function sectionPoint(axis:0|1|2, [u,v]:XY, depth:number):Vec3 {
  if(axis===0) return [depth,u,v]
  if(axis===1) return [v,depth,u]
  return [u,v,depth]
}
function bounds(solids:FixtureSolid[]) {
  const min:Vec3=[Infinity,Infinity,Infinity], max:Vec3=[-Infinity,-Infinity,-Infinity]
  for(const s of solids) for(const uv of s.outline) for(const t of [s.from,s.to]){
    const p=sectionPoint(s.axis,uv,t)
    for(let i=0;i<3;i++){min[i]=Math.min(min[i],p[i]);max[i]=Math.max(max[i],p[i])}
  }
  return {min,max}
}
const ranges:Record<string,[number,number]>={
  pitchMm:[10,150],rows:[1,15],extensionMm:[1,80],diameterMm:[10,200],
  cutoutMm:[4,90],angleDeg:[0,85],gapMm:[1,80]
}
const dimensions=['widthMm','depthMm','heightMm']
function generate([id,name,role,build,defaults={}]:Recipe, overrides:Record<string,number>):FixturePreset {
  const p={...defaults}
  for(const [key,value] of Object.entries(overrides)){
    const range=Object.hasOwn(defaults,key)?ranges[key]:dimensions.includes(key)?[0.1,5000]:undefined
    if(!range || !Number.isFinite(value) || value<range[0] || value>range[1] || (key==='rows'&&!Number.isInteger(value)))
      throw new RangeError('Invalid '+id+' parameter '+key)
    if(Object.hasOwn(defaults,key)) p[key]=value
  }
  const parts=build(p), raw=bounds(parts)
  const scale=dimensions.map((key,i)=>(overrides[key]??(raw.max[i]-raw.min[i]))/(raw.max[i]-raw.min[i]))
  const primitiveRecipe=parts.map(s=>{
    const uv=([a,b]:XY):XY=>[a*scale[(s.axis+1)%3],b*scale[(s.axis+2)%3]]
    return {...s, from:s.from*scale[s.axis],to:s.to*scale[s.axis],outline:s.outline.map(uv),holes:s.holes.map(h=>h.map(uv))}
  })
  const collisionProxy=bounds(primitiveRecipe)
  const vertices=primitiveRecipe.flatMap(s=>s.outline.flatMap(uv=>[s.from,s.to].map(t=>sectionPoint(s.axis,uv,t))))
  const mountingAnchors=vertices.filter(v=>v[2]===collisionProxy.min[2]).filter((_,i,a)=>i===0||i===Math.floor(a.length/2))
  const top=vertices.find(v=>v[2]===collisionProxy.max[2])!
  // Sample local contact on the modeled surface. Clamp and locator faces can
  // oppose lateral motion; these samples do not establish force closure.
  let contacts:FixturePreset['contacts']=[{pointLocalMm:top,normalLocal:[0,0,1]}]
  if(['C01','C02','C03','W16'].includes(id)){
    contacts=pairs.map((sign,i)=>{
      const jaw=bounds([primitiveRecipe[i?primitiveRecipe.length-1:1]])
      return {pointLocalMm:[sign<0?jaw.max[0]:jaw.min[0],0,(jaw.min[2]+jaw.max[2])/2],normalLocal:[-sign,0,0]}
    })
  } else if(['C11','C12','W03','L06','W12'].includes(id)){
    const face=bounds([primitiveRecipe.at(-1)!])
    contacts=[{pointLocalMm:[(face.min[0]+face.max[0])/2,face.min[1],(face.min[2]+face.max[2])/2],normalLocal:[0,-1,0]}]
  } else if(['C09','C10','W04','W06','W07'].includes(id)){
    const pad=bounds([primitiveRecipe[id==='W06'?3:primitiveRecipe.length-1]])
    contacts=[{pointLocalMm:[(pad.min[0]+pad.max[0])/2,(pad.min[1]+pad.max[1])/2,pad.min[2]],normalLocal:[0,0,-1]}]
  }
  const parameters={...p}
  dimensions.forEach((k,i)=>parameters[k]=collisionProxy.max[i]-collisionProxy.min[i])
  return {id,name,role,process:id[0]==='C'?'cnc':id[0]==='W'?'welding':'laser',units:'mm',
    localFrame:'mount-centre/Z-up',primitiveRecipe,collisionProxy,parameters,contacts,mountingAnchors,
    mountingPattern:id==='C07'||id==='W01'?'Synthetic grid, '+p.pitchMm+' mm pitch':'Synthetic mounting references; interface unverified',
    maxLoadN:null,maxClampForceN:null,evidence:'synthetic',sourceRef:'REFORGE Setup Studio brief Rev A §07 / '+id,geometryRevision:'1'}
}
export const fixtureCatalog=recipes.map(r=>generate(r,{}))
const byId=new Map(fixtureCatalog.map(p=>[p.id,p]))
export const getFixturePreset=(id:string)=>byId.get(id)
export function configureFixture(id:string,overrides:Record<string,number>={}){
  const recipe=recipes.find(r=>r[0]===id)
  if(!recipe) throw new RangeError('Missing fixture preset '+id)
  return generate(recipe,overrides)
}
export function resolveFixturePreset(instance:{presetId:string;parameters?:Record<string,number>}){
  const preset=getFixturePreset(instance.presetId)
  return preset && instance.parameters ? configureFixture(preset.id,instance.parameters) : preset
}
