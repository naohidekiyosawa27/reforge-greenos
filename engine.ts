import {latheRecipes} from './lathe'
import {housingOps,frameOps} from './parts'
export type P=[number,number,number] // machine X,Y,Z in mm
export type Mode='Milling'|'Laser'|'Welding'|'Lathe'
export type Op={id:number,points:P[]}
export type Move={a:P,b:P,work:boolean,mm:number,t0:number,t1:number,id:number}
export const profiles={
 Milling:{name:'CNC milling',axis:'3-axis',job:'Twin-bearing gearbox cover',code:'ML',feed:6,rapid:18,active:3.8,idle:2.1},
 Lathe:{name:'CNC lathe',axis:'2-axis X/Z',job:'Straight pin',code:'LAT',feed:4,rapid:24,active:3.2,idle:1.6},
 Laser:{name:'Laser cutting',axis:'2D sheet',job:'Panel cutouts',code:'LC',feed:10,rapid:35,active:5.2,idle:2.8},
 Welding:{name:'Robotic welding',axis:'6-axis cell',job:'Vehicle ladder chassis',code:'RW',feed:7,rapid:160,active:6.1,idle:1.7}
}
const dist=(a:P,b:P)=>Math.hypot(...a.map((v,i)=>v-b[i]))
export function demo(mode:Mode):Op[]{
 if(mode==='Lathe')return latheRecipes[0].ops
 if(mode==='Milling')return housingOps()
 if(mode==='Welding')return frameOps()
 return [0,7,2,5,1,6,3,4].map((site,id)=>{
 const x=-51+34*(site%4), y=-19+38*Math.floor(site/4)
 const offsets=[[-9,-8],[6,-8],[11,-3],[11,8],[-9,8],[-9,-8]]
 return {id:id+1,points:offsets.map(([u,v])=>[x+u,y+v,1] as P)}
 })}
function home(mode:Mode):P{return mode==='Lathe'?latheRecipes[0].home:mode==='Welding'?[-1900,-810,260]:[-72,-37,mode==='Milling'?18:12]}
export function route(ops:Op[],mode:Mode,origin=home(mode)){
 const p=profiles[mode], moves:Move[]=[]; const lift=origin[2]; let at:P=origin,time=0
 const add=(b:P,work:boolean,id:number)=>{const mm=dist(at,b);if(mm){const dt=mm/(work?p.feed:p.rapid);moves.push({a:at,b,work,mm,t0:time,t1:time+dt,id});time+=dt}at=b}
 for(const op of ops){const start=op.points[0];add([start[0],start[1],lift],false,op.id);add(start,false,op.id);op.points.slice(1).forEach(b=>add(b,true,op.id));add([at[0],at[1],lift],false,op.id)}
 add(origin,false,0)
 const rapid=moves.reduce((s,m)=>s+(m.work?0:m.mm),0), air=rapid/p.rapid
 return {moves,time,rapid,air,kwh:((time-air)*p.active+air*p.idle)/3600}
}
export const exactPathLimit=13
export function pathOptimizer(operationCount:number){
 return operationCount<=exactPathLimit?'exact-fixed-direction-tour':'nearest-neighbor-2opt'
}
function exactOperationOrder(ops:Op[],entryCost:number[],exitCost:number[],transfer:number[][]){
 const n=ops.length,complete=(1<<n)-1
 const scores=new Float64Array((complete+1)*n).fill(NaN)
 const successors=new Int8Array(scores.length).fill(-1)
 function tail(current:number,visited:number):number{
  if(visited===complete)return exitCost[current]
  const state=visited*n+current
  if(!Number.isNaN(scores[state]))return scores[state]
  let best=Infinity
  for(let next=0;next<n;next++){
   const bit=1<<next
   if(visited&bit)continue
   const cost=transfer[current][next]+tail(next,visited|bit)
   if(cost<best){best=cost;successors[state]=next}
  }
  return scores[state]=best
 }
 const totals=entryCost.map((cost,i)=>cost+tail(i,1<<i))
 const first=totals.indexOf(Math.min(...totals))
 const ordered:Op[]=[]
 for(let index=first,visited=0;index!==-1;index=successors[visited*n+index]){
  ordered.push(ops[index]);visited|=1<<index
 }
 return ordered
}
export function optimize(ops:Op[],mode:Mode,origin=home(mode)){
 if(ops.length<2)return [...ops]
 // With fixed lifts and operation interiors, only the XY transfers depend on order.
 const xy=(a:P,b:P)=>Math.hypot(a[0]-b[0],a[1]-b[1])
 if(ops.length<=exactPathLimit){
  const entrances=ops.map(op=>op.points[0]),exits=ops.map(op=>op.points.at(-1)!)
  const entry=entrances.map(p=>xy(origin,p)),exit=exits.map(p=>xy(p,origin))
  const matrix=exits.map(p=>entrances.map(next=>xy(p,next)))
  const exact=exactOperationOrder(ops,entry,exit,matrix)
  return route(exact,mode,origin).rapid<route(ops,mode,origin).rapid-1e-7?exact:[...ops]
 }
 const pending=[...ops], greedy:Op[]=[];let last:P=origin
 while(pending.length){pending.sort((a,b)=>dist(last,a.points[0])-dist(last,b.points[0])||a.id-b.id);const op=pending.shift()!;greedy.push(op);last=op.points.at(-1)!}
 const transfers=new Map(ops.map(op=>[op.id,new Map(ops.map(next=>[next.id,xy(op.points.at(-1)!,next.points[0])]))]))
 function cost(order:Op[]){
  let length=xy(origin,order[0].points[0])+xy(order.at(-1)!.points.at(-1)!,origin)
  for(let i=1;i<order.length;i++)length+=transfers.get(order[i-1].id)!.get(order[i].id)!
  return length
 }
 let best=cost(greedy)<cost(ops)?greedy:[...ops],score=cost(best)
 for(;;){
  let next=best
  for(let i=0;i<best.length;i++)for(let j=i+1;j<best.length;j++){
   const candidate=[...best.slice(0,i),...best.slice(i,j+1).reverse(),...best.slice(j+1)]
   const distance=cost(candidate)
   if(distance<score-1e-7){score=distance;next=candidate}
  }
  if(next===best)return best
  best=next
 }
}
export function current(moves:Move[],t:number){const m=moves.find(m=>m.t1>=t)??moves.at(-1)!;const f=Math.min(1,Math.max(0,(t-m.t0)/(m.t1-m.t0)));return {point:m.a.map((v,i)=>v+(m.b[i]-v)*f) as P,work:m.work,done:t>=moves.at(-1)!.t1}}
export const sample='G21\nG90\nG0 X10 Y10 Z5\nG1 Z0 F300\nG1 X30\nG1 Y25\nG0 Z5'
export function parseNC(src:string){let at:P=[0,0,0],feed=0,metric=false,absolute=false;const rows=[]
 for(const [n,line] of src.split(/\r?\n/).entries()){const s=line.split(';')[0].trim().toUpperCase();if(!s)continue
 const fail=(msg:string):never=>{throw Error('Line '+(n+1)+' · '+msg)}
 if(s==='G21'){metric=true;continue}if(s==='G90'){absolute=true;continue}
 const [cmd,...words]=s.split(/\s+/);if(!['G0','G1'].includes(cmd))fail('Unsupported instruction: '+cmd)
 if(!metric||!absolute)fail('Declare G21 and G90 first')
 const seen=new Set<string>(),to:P=[...at];for(const w of words){if(!/^[XYZF][+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(w)||seen.has(w[0]))fail('Invalid or repeated word: '+w);seen.add(w[0]);const v=Number(w.slice(1));if(!Number.isFinite(v)||Math.abs(v)>100000)fail('Value outside demo range');if(w[0]==='F'){if(v<=0||cmd==='G0')fail('Use positive feed on G1');feed=v}else to['XYZ'.indexOf(w[0])]=v}
 if(!['X','Y','Z'].some(k=>seen.has(k))||cmd==='G1'&&!feed)fail('Motion needs an axis and G1 needs a feed')
 rows.push({line:n+1,motion:cmd==='G0'?'travel':'linear',from:at,to,feedMmMin:cmd==='G1'?feed:null});at=to
 }if(!rows.length)throw Error('No motion records');return rows}

