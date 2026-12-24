import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {createServer} from 'vite'

const close=(a,b)=>Math.abs(a-b)<=1e-6
const xyDistance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const exactLimit=13
const targets={nonCuttingPercent:15,cyclePercent:5}

/** Independent directed tour reference for fixed entry and exit points. */
function exactTravel(operations,origin){
  const n=operations.length
  if(n>exactLimit)return null
  if(!n)return 0
  const entrance=operations.map(operation=>operation.points[0])
  const exit=operations.map(operation=>operation.points.at(-1))
  const lift=entrance.reduce((sum,p,i)=>sum+Math.abs(origin[2]-p[2])+Math.abs(origin[2]-exit[i][2]),0)
  const transfer=exit.map(start=>entrance.map(end=>xyDistance(start,end)))
  const lastMask=(1<<n)-1
  const cost=new Float64Array((lastMask+1)*n).fill(Infinity)
  for(let i=0;i<n;i++)cost[(1<<i)*n+i]=xyDistance(origin,entrance[i])
  for(let visited=1;visited<=lastMask;visited++){
    for(let out=0;out<n;out++){
      const prior=cost[visited*n+out]
      if(!Number.isFinite(prior))continue
      for(let next=0;next<n;next++){
        const bit=1<<next
        if(visited&bit)continue
        const index=(visited|bit)*n+next
        cost[index]=Math.min(cost[index],prior+transfer[out][next])
      }
    }
  }
  return lift+Math.min(...exit.map((p,i)=>cost[lastMask*n+i]+xyDistance(p,origin)))
}

const metrics=({time,rapid,kwh})=>({cycleSeconds:time,nonCuttingMm:rapid,energyKWh:kwh})
const savings=(before,after)=>before>0?(before-after)/before*100:null
const digest=filename=>createHash('sha256').update(readFileSync(new URL(filename,import.meta.url))).digest('hex')
const server=await createServer({server:{middlewareMode:true,ws:false},optimizeDeps:{noDiscovery:true,include:[]},appType:'custom'})

try{
  const {demo,route,optimize}=await server.ssrLoadModule('/engine.ts')
  const {verifyRun}=await server.ssrLoadModule('/audit.ts')
  const {library}=await server.ssrLoadModule('/library.ts')
  const rows=[]
  for(const [process,recipes] of Object.entries(library)){
    const defaults=demo(process)
    const fixtures=[{id:'default',name:'Default synthetic job',ops:defaults,home:route(defaults,process).moves[0].a},...recipes]
    for(const {id,name,ops,home} of fixtures){
      const sorted=optimize(ops,process,home)
      const original=route(ops,process,home),candidate=route(sorted,process,home)
      assert.deepEqual(sorted.map(op=>op.id).sort((a,b)=>a-b),ops.map(op=>op.id).sort((a,b)=>a-b))
      assert.ok(sorted.every(op=>ops.find(original=>original.id===op.id)===op))
      assert.ok(Object.values(verifyRun(candidate,sorted,process)).every(Boolean))
      assert.ok(Object.values(verifyRun(original,ops,process)).every(Boolean))
      for(const run of [original,candidate]){
        assert.ok(run.moves[0].a.every((n,i)=>close(n,home[i])))
        assert.ok(run.moves.at(-1).b.every((n,i)=>close(n,home[i])))
      }
      assert.ok(candidate.rapid<=original.rapid+1e-6)
      const min=exactTravel(ops,home)
      if(min!==null)assert.ok(candidate.rapid>=min-1e-6)
      rows.push({id,process,name,operations:ops.length,original:metrics(original),candidate:metrics(candidate),
        nonCuttingSavingsPercent:savings(original.rapid,candidate.rapid),cycleSavingsPercent:savings(original.time,candidate.time),
        exactMinMm:min,gapMm:min===null?null:Math.max(0,candidate.rapid-min)})
    }
  }
  const eligible=rows.filter(row=>row.exactMinMm!==null)
  const summary={jobs:rows.length,exactCases:eligible.length,onExactMinimum:eligible.filter(row=>close(row.gapMm,0)).length,
    meetsNonCuttingTarget:rows.filter(row=>row.nonCuttingSavingsPercent>=targets.nonCuttingPercent).length,
    meetsCycleTarget:rows.filter(row=>row.cycleSavingsPercent>=targets.cyclePercent).length,
    meetsBothTargets:rows.filter(row=>row.nonCuttingSavingsPercent>=targets.nonCuttingPercent&&row.cycleSavingsPercent>=targets.cyclePercent).length,
    sameDistance:rows.filter(row=>close(row.original.nonCuttingMm,row.candidate.nonCuttingMm)).length,
    travelRegressions:rows.filter(row=>row.candidate.nonCuttingMm>row.original.nonCuttingMm+1e-6).length}
  console.log(JSON.stringify({evidence:'Synthetic application catalog only, with fixed operation interiors and return to origin',
    scope:'Independent operations. Cycle uses the application constant-speed profile.',
    exactLimit,targets,summary,sourceSha256:Object.fromEntries(
      ['path-catalog.mjs','../../engine.ts','../../audit.ts','../../library.ts','../../lathe.ts','../../parts.ts'].map(file=>[file,digest(file)])),rows},null,2))
  assert.equal(summary.onExactMinimum, summary.exactCases, 'a supported route misses the exact minimum')
}finally{await server.close()}
