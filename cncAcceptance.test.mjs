import assert from 'node:assert/strict'
import test,{after} from 'node:test'
import {createServer} from 'vite'
const server=await createServer({server:{middlewareMode:true,ws:false},optimizeDeps:{noDiscovery:true,include:[]},appType:'custom'})
after(()=>server.close())
const e=await server.ssrLoadModule('/cncEngine.ts'),p=await server.ssrLoadModule('/cncPhysics.ts')
const {geometryCatalog}=await server.ssrLoadModule('/cncGeometry.ts')
const {machineProfiles}=await server.ssrLoadModule('/cncCatalog.ts')
const {parseCncRmir}=await server.ssrLoadModule('/cncRmir.ts')
const {billetGeometry}=await server.ssrLoadModule('/CncViewer.tsx')
const near=(actual,expected,tolerance=1e-8)=>assert.ok(Math.abs(actual-expected)<=tolerance,`${actual} ≠ ${expected}`)
const input={job:e.jobs[0],machine:machineProfiles[0],strategy:'Zig-zag',endMill:'T06',cuttingSpeed:130,
  chipLoad:.045,specificForce:700,efficiency:.8,stepping:.5}

test('A01 displacement, taper and invalid dimensions',()=>{
  near(p.lengthMm([0,0,0],[3,4,12]),13)
  near(p.taperHalfAngle(60,30,80)*180/Math.PI,10.62,.01)
  near(p.taperDiameter(60,80,p.taperHalfAngle(60,30,80)),30)
  assert.throws(()=>p.taperHalfAngle(-60,30,80))
  assert.throws(()=>e.blankStock({...e.stock,height:-1}))
})
test('A02 rest-to-rest edge cases',()=>{
  near(e.moveSeconds(10,600,100),1.10)
  assert.equal(e.moveSeconds(0,0,100),0)
  assert.throws(()=>e.moveSeconds(1,0,100))
})
test('A03 explicit milling units',()=>{
  near(e.millingPhysics(100,10,.05,4,2,5,1000).rpm,3183.10,.01)
  const out=e.millingPhysics(100,10,.05,4,2,5,1000,3000)
  near(out.feed,600);near(out.nominalRemovalMm3Min,6000);near(out.nominalCuttingPowerKw,.1)
})
test('A04 bore and peck event times',()=>{
  const out=p.drilling(8,10,.1,1000)
  near(out.volumeMm3,502.65,.01);near(out.seconds,6)
  const {optimized}=e.simulateCnc({...input,job:'Multi-feature block'})
  const pecks=optimized.segments.filter(s=>s.operation_id==='HOLE-B1')
  assert.ok(pecks.filter(s=>s.motion_type==='plunge').length>1)
  assert.ok(pecks.some(s=>s.motion_type==='dwell'&&s.removed_volume_mm3===0))
})
test('A05 helix length, endpoints and generated segments',()=>{
  near(p.helixLength(5,2*Math.PI,2),31.48,.01)
  p.helixPoint([0,0,4],5,2,2*Math.PI).forEach((n,i)=>near(n,[5,0,2][i]))
  const {optimized}=e.simulateCnc({...input,job:'Circular pocket',strategy:'Helical'})
  assert.ok(optimized.segments.some(s=>s.motion_type==='helical interpolation'))
})
test('A06 ideal scallop and invalid stepover',()=>{
  near(p.scallopHeight(5,1),.025063,.000001)
  assert.throws(()=>p.scallopHeight(5,11))
})
test('A07 exact rectangular stock reference, convergence, and noncut invariance',()=>{
  for(const cell of [1,.5,.25]){
    const grid={width:10,depth:10,height:10,cell}
    const heights=e.blankStock(grid)
    let removed=0
    for(let y=cell/2;y<5;y+=cell)removed+=e.removeStock(heights,[cell/2,y,8],[5-cell/2,y,8],cell*.7,grid).volume
    near(removed,50)
  }
  const errors=[1,.25,.0625].map(cell=>{
    const grid={width:10,depth:10,height:10,cell},z=e.blankStock(grid)
    return Math.abs(e.removeStock(z,[5,5,10],[5,5,8],3,grid).volume-Math.PI*18)
  })
  assert.ok(errors.at(-1)<errors[0],String(errors))
  const {optimized}=e.simulateCnc(input)
  assert.ok(optimized.segments.filter(s=>['rapid','tool change','dwell'].includes(s.motion_type)).every(s=>s.changes.length===0))
  assert.ok(optimized.finalHeights.every(z=>z>=0))
})
test('A08 base and energy unknown propagation',()=>{
  near(p.energyKWh(2,90),.05);assert.equal(p.energyKWh(null,90),null)
  const {optimized}=e.simulateCnc(input)
  const air=optimized.segments.find(s=>s.motion_type==='rapid')
  near(air.estimated_energy_kwh,1.85*air.estimated_duration_s/3600)
  const batch={attempts:2,accepted:1,setupSeconds:40,setupEnergyKWh:1,reworkSeconds:20,reworkEnergyKWh:.5,
    electricityIdrKWh:1500,materialIdr:500,laborIdr:150,reworkIdr:75,setupIdr:25}
  const job={time:60,energyKWh:.25,toolingIdr:125}
  const summary=p.summarizeBatch(job,batch)
  assert.deepEqual(summary,{timeSeconds:180,energyKWh:2,secKWh:2,costIdr:4000,
    costBreakdownIdr:{electricity:3000,tooling:250,material:500,labor:150,rework:75,setup:25}})
  assert.equal(p.summarizeBatch(job,{...batch,accepted:0}).secKWh,null)
  assert.equal(p.summarizeBatch(job,{...batch,reworkEnergyKWh:null}).energyKWh,null)
})
test('A09 twelve-node ATC and dependent reorder',()=>{
  const a=Array.from({length:12},(_,i)=>({id:String(i),toolId:String(i%4),after:[]}))
  assert.equal(e.countChanges(a,false),11)
  const candidates=e.candidateOrders(a)
  assert.equal(Math.min(...candidates.map(o=>e.countChanges(o,false))),3)
  near((11-3)*8,64)
  const dependent=a.map((n,i)=>({...n,after:i?[a[i-1].id]:[]}))
  assert.equal(e.validOrder([...dependent].reverse()),false)
  assert.ok(e.candidateOrders(dependent).every(e.validOrder))
})
test('A10 RMIR units, modal distance and planes, tools, rejected input',()=>{
  const records=parseCncRmir('G20 G90 G17\nT2 M6\nG0 X1\nG91 G1 X-1 F2\nG21 G90 G17\nG3 X0 Y0 Z-2 I5 J0 F100')
  assert.equal(records[0].tool,2);near(records[1].to[0],25.4);near(records[2].to[0],0);near(records[2].feedMmMin,50.8)
  near(records.at(-1).arc.lengthMm,31.48,.01)
  for(const [plane,arc] of [['G18','I5 K0'],['G19','J5 K0']])
    assert.equal(parseCncRmir(`G21 G90 ${plane}\nG2 ${arc} F300`)[0].arc.plane,plane)
  for(const line of ['#1=5','G81 Z-5','G54','G2 X5 F10','M06'])
    assert.throws(()=>parseCncRmir('G21 G90\n'+line),/Line 2/)
})
test('A11 known collision rejected, unknown holder remains incomplete',()=>{
  const blocked=e.simulateCnc({...input,machine:{...input.machine,fixture_envelope:{min:[0,0,0],max:[120,80,28]}}})
  assert.equal(blocked.valid,'FAIL')
  assert.ok(blocked.optimized.flaggedSegments>0)
  assert.equal(e.simulateCnc(input).valid,'INCOMPLETE')
})
test('C01-C10 paths, stock and equal-quality proxy checks',()=>{
  assert.equal(geometryCatalog.length,50)
  for(const geometry of geometryCatalog.slice(0,10)){
    const result=e.simulateCnc({...input,job:geometry.name,strategy:geometry.id==='C03'?'Helical':'Zig-zag'})
    const r=result.optimized
    assert.equal(result.valid,'INCOMPLETE',geometry.id)
    assert.ok(r.removedMm3>0&&r.time>0&&r.segments.length>0,geometry.id)
    assert.deepEqual(r.finalHeights,result.baseline.finalHeights)
    assert.deepEqual(r.finalHeights,e.stockAt(r.segments,r.time,r.grid))
  }
})
test('Taylor scenario uses only entered coefficients and does not infer RUL',()=>{
  assert.equal(p.taylorWear(100,600,null),null)
  const w=p.taylorWear(100,600,{exponent:.25,constant:200,replacementIdr:1600})
  assert.equal(w.lifeMinutes,16);near(w.damage,.625);near(w.costIdr,1000);assert.equal(w.rulMinutes,null)
})
test('A12 render mesh uses the same heightfield and coordinates as the stock solver',()=>{
  const {optimized}=e.simulateCnc({...input,job:'Rectangular pocket'})
  const time=optimized.time/2
  const heights=e.stockAt(optimized.segments,time,optimized.grid)
  const mesh=billetGeometry(heights,optimized.grid)
  const positions=mesh.getAttribute('position')
  const cell=optimized.grid.cell
  const columns=optimized.grid.width/cell
  try{
    const sampleX=42,sampleY=35
    const highest=Math.max(...Array.from({length:positions.count},(_,i)=>i)
      .filter(i=>positions.getX(i)===sampleX&&positions.getZ(i)===-sampleY)
      .map(i=>positions.getY(i)))
    const adjacent=[-1,0].flatMap(dx=>[-1,0].map(dy=>heights[(sampleY/cell+dy)*columns+sampleX/cell+dx]))
    near(highest,Math.max(...adjacent))
    const operation=e.cursor(optimized.segments,time)
    assert.ok(operation.segment.startS<=time&&operation.segment.endS>=time)
  }finally{mesh.dispose()}
})
