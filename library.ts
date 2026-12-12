import type {Mode, Op, P} from './engine'
import {latheRecipes} from './lathe'
import {ring} from './parts'

// Selected recipes from REFORGE Technical Package v1.0, geometry_library.json.
// Each solid and its inspection passes share a coordinate system in mm.
type XY=[number,number]
export type Solid={outline:XY[],holes:XY[][],base:number,height:number}
export type Recipe={id:string,name:string,scale:number,viewTarget?:P,keepOutVolumes?:{min:P,max:P}[],home:P,solids:Solid[],ops:Op[],profile?:typeof latheRecipes[number]['profile'],difficulty?:typeof latheRecipes[number]['difficulty']}
const rectangle=(w:number,h:number,x=0,y=0):XY[]=>[
 [x-w/2,y-h/2],[x+w/2,y-h/2],[x+w/2,y+h/2],[x-w/2,y+h/2]]
const circle=(x:number,y:number,r:number):XY[]=>ring(x,y,r,0).slice(0,-1).map(([a,b])=>[a,b])
function closedLoops(holes:XY[][]):Op[]{
 const loops=holes.map((loop,i)=>({id:i+1,points:[...loop,loop[0]].map(([x,y]):P=>[x,y,.3])}))
 return [...loops.filter((_,i)=>i%2===0),...loops.filter((_,i)=>i%2===1).reverse()]
}
function plate(id:string,name:string,outline:XY[],holes:XY[][],height:number,scale:number):Recipe{
 const solids=[{outline,holes,height,base:-height}]
 return {id,name,solids,ops:closedLoops(holes),scale,home:[outline.reduce((v,p)=>Math.min(v,p[0]),0),-45,12]}
}
function boltCircle(count:number,pcd:number,r:number){
 return Array.from({length:count},(_,i)=>circle(pcd/2*Math.cos(i*2*Math.PI/count),pcd/2*Math.sin(i*2*Math.PI/count),r))
}
const flange=plate('CNC-02','Circular flange',circle(0,0,70),[circle(0,0,25),...boltCircle(6,100,5)],20,.85)
const block=plate('CNC-05','Four-hole mounting block',rectangle(140,90),[-1,1].flatMap(x=>[-1,1].map(y=>circle(x*51,y*30,6))),22,1)
const gasket=plate('LAS-03','Bolt-circle gasket',circle(0,0,70),[circle(0,0,35),...boltCircle(8,111,4.5)],2,.85)
const grille=plate('LAS-06','Ventilation grille',rectangle(220,140),Array.from({length:12},(_,i)=>rectangle(82,10,i%2?50:-50,(Math.floor(i/2)-2.5)*21)),1.5,.65)
const frame:Recipe={id:'WELD-04',name:'Square frame',scale:.46,home:[-155,-115,48],solids:[],ops:[]}
// Four mitred frame members; each operation follows one top joint.
for(const s of [-1,1]){
 frame.solids.push({outline:[[-150,s*110],[150,s*110],[120,s*80],[-120,s*80]],holes:[],base:-15,height:30},
 {outline:[[s*150,-110],[s*150,110],[s*120,80],[s*120,-80]],holes:[],base:-15,height:30})
 for(const k of [-1,1])frame.ops.push({id:frame.ops.length+1,points:[[s*150,k*110,15.3],[s*120,k*80,15.3]]})
}
const channel:Recipe={id:'WELD-17',name:'Stitch-welded channel',scale:.26,home:[-300,-90,75],solids:[
 {outline:rectangle(600,140),holes:[],base:-4,height:4},
 ...[-68,68].map(y=>({outline:rectangle(600,4,0,y),holes:[],base:0,height:50}))],ops:[]}
for(let i=0;i<6;i++)for(const side of [-1,1]){
 const x=-270+i*100,y=66*side
 channel.ops.push({id:channel.ops.length+1,points:[[x,y,.35],[x+40,y,.35]]})
}
const tau=2*Math.PI
function polarLoop(n:number,radius:(i:number)=>number):XY[]{
 return Array.from({length:n},(_,i)=>[radius(i)*Math.cos(tau*i/n),radius(i)*Math.sin(tau*i/n)])
}
const gear=(teeth:number,outer:number,root:number)=>polarLoop(teeth*4,i=>i%4===1||i%4===2?outer:root)
function pointLoop(outline:XY[],z:number):P[]{return [...outline,outline[0]].map(([x,y])=>[x,y,z])}
function assembly(id:string,name:string,scale:number,home:P,solids:Solid[],paths:P[][]):Recipe{
 return {id,name,scale,home,solids,ops:paths.map((points,i)=>({id:i+1,points}))}
}
function solid(outline:XY[],base:number,height:number,holes:XY[][]=[]):Solid{return {outline,base,height,holes}}
function sector(inner:number,outer:number,a:number,b:number):XY[]{
 const arc=(r:number)=>Array.from({length:17},(_,i):XY=>{const t=a+(b-a)*i/16;return [r*Math.cos(t),r*Math.sin(t)]})
 return [...arc(outer),...arc(inner).reverse()]
}
function array<T>(n:number,f:(i:number)=>T){return Array.from({length:n},(_,i)=>f(i))}
const vaneProfiles=array(6,i=>{
 const flank=(offset:number)=>array(20,j=>{const r=16+55*j/19,t=tau*i/6+.9*j/19+offset;return [r*Math.cos(t),r*Math.sin(t)] as XY})
 return [...flank(0),...flank(.10).reverse()]
})
const impeller=assembly('CNC-10','Swept six-vane impeller',.8,[-74,-64,38],[
 solid(circle(0,0,75),-8,8,[circle(0,0,9)]),solid(circle(0,0,18),0,27,[circle(0,0,9)]),...vaneProfiles.map(v=>solid(v,0,21))
],vaneProfiles.map(v=>pointLoop(v,21.25)))
const fins=array(12,i=>rectangle(150,3.5,0,-44+i*8))
const heatSink=assembly('CNC-14','Twelve-fin heat sink',.84,[-82,-55,36],[solid(rectangle(160,100),-6,6),...fins.map(f=>solid(f,0,24))],fins.map(f=>pointLoop(f,24.2)))
const gearBody=gear(28,45,38)
const gearBlank=plate('CNC-11','28-tooth gear blank',gearBody,[circle(0,0,15),...boltCircle(5,51,4)],14,1.25)
const camBody=polarLoop(120,i=>45+9*(1+Math.cos(tau*i/120)))
const cam=plate('CNC-12','Eccentric cam plate',camBody,[circle(0,0,10),...boltCircle(3,53,4)],12,1.1)
const triangularCells=array(8,i=>{const x=(i%4-1.5)*40,y=i<4?-24:24,d=i%2===0?1:-1;return [[x-15,y-d*14],[x+15,y-d*14],[x,y+d*15]] as XY[]})
const lattice=plate('CNC-19','Triangular lattice pocket panel',rectangle(180,120),triangularCells,20,.75)
lattice.solids.push(solid(rectangle(180,120),-22,2))
const manifold=plate('CNC-13','Eight-port manifold',rectangle(180,100),array(8,i=>circle(-64+i%4*42,i<4?-23:23,i%3===0?12:8)),60,.65)
const boss=assembly('CNC-03','Stepped shaft boss',.90,[-65,-50,37],[solid(circle(0,0,60),-8,8,[circle(0,0,12)]),solid(circle(0,0,35),0,20,[circle(0,0,12)])],[ring(0,0,12,20.3),ring(0,0,35,20.3),ring(0,0,59,.3)])
const sprocket=plate('LAS-09','24-tooth sprocket disk',gear(24,80,67),[circle(0,0,17.5),...array(6,i=>sector(29,57,tau*i/6+.1,tau*(i+1)/6-.1))],5,.82)
const hinge=plate('LAS-11','Living-hinge strip',rectangle(240,80),array(60,i=>rectangle(1.6,26,-107+(i%30)*7.3,(i<30?-17:17)+(i%2?2:-2))),1.5,.60)
const enclosure=plate('LAS-07','Instrument enclosure face',rectangle(300,220),[rectangle(132,61,-52,44),rectangle(72,30,76,57),...array(4,i=>circle(-105+68*i,-53,13)),...array(3,i=>rectangle(13,24,41+i*27,8))],2,.46)
const flangeLaser=plate('LAS-14','Twelve-bolt pipe flange',circle(0,0,110),[circle(0,0,55),...boltCircle(12,172,8)],8,.60)
const gusset=plate('LAS-08','Triangular gusset',[[ -90,-90],[90,-90],[-90,90]],[[[-59,-54],[21,-54],[-59,26]],circle(-70,59,5),circle(59,-70,5)],6,.72)
const link=plate('LAS-04','Slotted linkage',rectangle(180,45),[rectangle(100,14),circle(-70,0,9),circle(70,0,9)],4,.84)
const organic=plate('LAS-20','Scalloped manifold cover',polarLoop(160,i=>1+.09*Math.cos(tau*5*i/160)).map(([x,y])=>[x*155,y*108]),[...array(8,i=>circle(104*Math.cos(tau*i/8),65*Math.sin(tau*i/8),12)),...[-50,0,50].map(x=>circle(x,0,16))],3,.43)
// Representative weld seams on assembled material in machine coordinates.
function tube(radius:number,base:number,height:number,wall:number){return solid(circle(0,0,radius),base,height,[circle(0,0,radius-wall)])}
const girth=assembly('WELD-05','Pipe girth joint',.70,[-81,-70,91],[tube(80,-45,45,6),tube(80,0,45,6)],[ring(0,0,80.4,0)])
const saddle=assembly('WELD-06','Pipe-to-plate joint',.67,[-89,-70,90],[solid(rectangle(180,145),-10,10),tube(50,0,65,6)],[ring(0,0,50.3,.4)])
const box=assembly('WELD-08','Corner-welded box',.50,[-138,-96,90],[solid(rectangle(260,180),-60,3),...[-1,1].flatMap(k=>[solid(rectangle(260,3,0,88.5*k),-57,117),solid(rectangle(3,174,128.5*k,0),-57,117)])],[-1,1].flatMap(k=>[-1,1].map(j=>[[k*130,j*87,-56],[k*130,j*87,60]] as P[])))
const helix=array(193,i=>[150.4*Math.cos(tau*3*i/192),150.4*Math.sin(tau*3*i/192),-120+240*i/192] as P)
const tank=assembly('WELD-12','Helical tank seam',.32,[-155,-130,162],[tube(150,-120,240,6)],[helix])
const spokes=array(12,i=>{
 const angle=tau*i/12
 return [[54,-9],[235,-9],[235,9],[54,9]].map(([x,y]):XY=>[x*Math.cos(angle)-y*Math.sin(angle),x*Math.sin(angle)+y*Math.cos(angle)])
})
const wheel=assembly('WELD-18','Radial spoke assembly',.26,[-245,-100,48],[tube(250,-12,24,16),tube(55,-12,24,15),...spokes.map(s=>solid(s,-8,16))],spokes.flatMap(s=>[[[...s[0],8.3],[...s[3],8.3]],[[...s[1],8.3],[...s[2],8.3]]] as P[][]))
const bent=sector(174,186,-Math.PI/3,Math.PI/3).map(([x,y]):XY=>[x-125,y])
const bracket=assembly('WELD-11','Curved stiffener bracket',.40,[-80,-158,60],[solid(rectangle(154,336),-7,7),solid(bent,0,40)],[array(65,i=>{const t=-Math.PI/3+2*Math.PI*i/192;return [186.2*Math.cos(t)-125,186.2*Math.sin(t),.3]})])
const weave=assembly('WELD-09','Zigzag weave coupon',.55,[-128,-40,24],[solid(rectangle(250,38,0,-19),-8,8),solid(rectangle(250,38,0,19),-8,8)],[array(61,i=>[-120+4*i,i%2?6:-6,.35])])
export const library:Record<Mode,Recipe[]>={
 Lathe:latheRecipes,
 Milling:[flange,block,impeller,gearBlank,cam,heatSink,manifold,lattice,boss],
 Laser:[gasket,grille,sprocket,hinge,enclosure,flangeLaser,gusset,link,organic],
 Welding:[frame,channel,girth,saddle,box,tank,wheel,bracket,weave]
}
