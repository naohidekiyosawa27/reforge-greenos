import type {Mode,Op} from './engine'
import {profiles,route} from './engine'
import {zipSync,strToU8} from 'fflate'
import reference from '../app/reference.json'
type Run=ReturnType<typeof route>
export function verifyRun(run:Run,ops:Op[],mode:Mode){
 let clock=0,travel=0,kwh=0
 const profile=profiles[mode],same=(a:number,b:number)=>Math.abs(a-b)<1e-6
 const expected=ops.flatMap(op=>op.points.slice(1).flatMap((to,i)=>op.points[i].every((v,k)=>v===to[k])?[]:[{id:op.id,a:op.points[i],b:to}]))
 const actual=run.moves.filter(m=>m.work)
 const geometry=expected.length===actual.length&&expected.every((seg,i)=>seg.id===actual[i].id&&seg.a.every((v,k)=>same(v,actual[i].a[k]))&&seg.b.every((v,k)=>same(v,actual[i].b[k])))
 let timeline=true
 for(const [i,m] of run.moves.entries()){
  const length=Math.hypot(...m.b.map((n,k)=>n-m.a[k]))
  const dt=length/(m.work?profile.feed:profile.rapid)
  if(i&&!m.a.every((n,k)=>same(n,run.moves[i-1].b[k])))timeline=false
  if(!same(m.t0,clock)||!same(m.t1,clock+dt)||dt<=0)timeline=false
  clock+=dt
  if(!m.work)travel+=length
  kwh+=dt*(m.work?profile.active:profile.idle)/3600
 }
 return {operations:geometry,timestamps:timeline&&same(clock,run.time),travel_mm:same(travel,run.rapid),energy_kwh:same(kwh,run.kwh)}
}
export function segmentState(work:boolean,mode:Mode){return work?({Milling:'MILL_CUT',Lathe:'TURN_CUT',Laser:'CUT',Welding:'ARC_ON'})[mode]:'AIR_MOVE'}
export async function bundle(jobId:string,mode:Mode,ops:Op[],sorted:Op[],a:Run,b:Run,report:object){
 const axes=mode==='Lathe'?['Z axial','unused','X radial (radius)']:['X','Y','Z']
 const bytes:Record<string,Uint8Array>={},manifest:Record<string,string>={}
 function put(name:string,obj:unknown){bytes[name]=strToU8(JSON.stringify(obj,null,2))}
 put('inputs.json',{jobId,process:mode,units:'mm',axes,frame:'synthetic machine frame',operations:ops,source:'generated demo geometry',package_hashes:reference.hashes})
 put('profile.json',{revision:'demo-0.3',...profiles[mode],feed_unit:'mm/s',power_unit:'kW',controller:null})
 put('model.json',{revision:'linear-constant-speed-1',power:'constant by segment state',seed:null,optimizer:'deterministic nearest neighbor + 2-opt, fixed within-operation order',uncertainty:'unavailable',training:'none'})
 for(const [variant,run] of [['original',a],['candidate',b]] as const)put('rmir-'+variant+'.json',{revision:'demo-1',job_id:jobId,axes,segments:run.moves.map(m=>({operation_id:m.id,state:segmentState(m.work,mode),from_mm:m.a,to_mm:m.b,start_s:m.t0,end_s:m.t1}))})
 put('metrics.json',report)
 put('verification.json',{original:verifyRun(a,ops,mode),candidate:verifyRun(b,sorted,mode),warnings:['No controller calibration, collision or robot kinematic validation','Synthetic data; prediction uncertainty unavailable'],operator_approval:null})
 for(const [name,data] of Object.entries(bytes)){const digest=await crypto.subtle.digest('SHA-256',new Uint8Array(data));manifest[name]=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')}
 put('manifest.json',{app:'GreenOS 0.3',created_utc:new Date().toISOString(),sha256:manifest})
 return new Blob([new Uint8Array(zipSync(bytes))],{type:'application/zip'})
}

