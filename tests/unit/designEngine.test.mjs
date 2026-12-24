import assert from 'node:assert/strict'
import {after,test} from 'node:test'
import {readFile} from 'node:fs/promises'
import {createServer} from 'vite'

const vite=await createServer({server:{middlewareMode:true,ws:false},appType:'custom'})
after(()=>vite.close())
const engine=await vite.ssrLoadModule('/src/design/designEngine.ts')
const importer=await vite.ssrLoadModule('/src/design/designImport.ts')
const expected=JSON.parse(await readFile(new URL('../../design-fixtures/expected.json',import.meta.url),'utf8'))
const encode=value=>new TextEncoder().encode(value)
function source(type,revision='C',originalUnits='mm'){
  return {id:type+'-source',type,name:'reference.'+type,revision,originalUnits,partNumber:'DI-15',
    sha256:'0'.repeat(64),warnings:[],transform:{scaleToMm:originalUnits==='mm'?1:null,axis:'XYZ right-handed',translationMm:[0,0,0]}}
}
function reviewed(process='cnc',drawingNominal=20){
  const cad=source('step'),drawing=source('pdf'),featureId='F-B'
  const annotation={sourceId:drawing.id,raw:'BORE DIA '+drawingNominal,page:1,box:[.1,.2,.4,.05]}
  const requirement={...engine.draftRequirement('REQ-01',annotation),description:'Bore size',kind:'diameter',
    unit:'mm',nominal:drawingNominal,minus:0,plus:.021,featureIds:[featureId],linkReview:'confirmed',reviewState:'approved'}
  return {...engine.newProject('test'),cad,drawing,authority:'drawing',standardEdition:'ASME Y14.5-2018',process,
    features:[{id:featureId,instanceId:'M1',faceIds:['M1-F1'],type:'through-hole',sizeMm:20,access:'top'}],
    requirements:[requirement]}
}
const inputs={machineProfile:'test profile',fixture:'test fixture',mat:'A6061',capabilityMm:.01,evidence:'test-only input'}
const close=(actual,goal,delta=1e-10)=>assert.ok(Math.abs(actual-goal)<=delta,`${actual} differs from ${goal}`)

test('A04 · DXF unresolved units and blocks; STL requires explicit interpretation at intake',()=>{
  const dxf=encode('0\nSECTION\n2\nENTITIES\n0\nLINE\n8\nOUTLINE\n10\n0\n20\n0\n11\n4\n21\n3\n0\nINSERT\n2\nTITLE\n0\nENDSEC\n0\nEOF\n')
  const draw=importer.parseDxf(dxf,'drawing')
  assert.equal(draw.units,null)
  assert.equal(draw.shapes[0].layer,'OUTLINE')
  assert.ok(draw.warnings.some(w=>w.includes('unresolved block TITLE')))
  assert.ok(engine.projectIssues({...reviewed(),drawing:source('dxf','C',null)}).some(w=>w.includes('units explicitly')))
  assert.equal(importer.parseDxf(dxf,'drawing','in').units,'in')
})
test('A05 · original inch and 25.4 mm conversion',()=>{
  const stl=encode('solid T\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid T')
  close(importer.stlModel(stl,'in').bounds.max[0],25.4,1e-5)
  assert.equal(engine.toMm(1,'in'),25.4)
  const project=reviewed()
  project.drawing={...source('pdf','C','in'),transform:{...source('pdf').transform,scaleToMm:25.4}}
  assert.equal(engine.approveSnapshot(project,'Lab',null).sources[0].originalUnits,'in')
})
test('A06 and A07 · nominal conflict and revision conflict block approval',()=>{
  assert.throws(()=>engine.approveSnapshot(reviewed('cnc',25),'Lab',null),/Drawing nominal 25 differs from CAD 20/)
  const project=reviewed()
  project.cad.revision='D'
  assert.throws(()=>engine.approveSnapshot(project,'Lab',null),/Drawing and CAD revisions conflict/)
  assert.ok(engine.projectIssues(engine.revise(project,{cad:source('step','C')},'verified correction')).some(x=>x.includes('Individual approval')))
})
test('A08 · size limits and domain checks',()=>{
  const [lo,hi]=engine.sizeInterval(20,0,.021)
  assert.equal(lo,20);close(hi,20.021);assert.ok(20.022>hi)
  assert.throws(()=>engine.sizeInterval(20,.022,0),/Invalid/)
})
test('A09 · diametric 2D position',()=>{
  const result=engine.position2D(.025,.015)
  close(result,.05831,.000005);assert.ok(result<.1&&result>.05)
})
test('A10 · internal MMC only with modifier and in-size diameter',()=>{
  close(engine.internalBonus(20,0,.021,20.015,.05,'MMC'),.065)
  assert.equal(engine.internalBonus(20,0,.021,20.015,.05,null),.05)
  assert.equal(engine.internalBonus(20,0,.021,20.022,.05,'MMC'),null)
})
test('A11 · fixed-normal coplanar thickness subset',()=>{
  assert.equal(engine.flatnessAlong([[0,0,2],[1,0,2],[0,1,2]],[0,0,1]),0)
  assert.throws(()=>engine.flatnessAlong([[0,0,2],[1,0,2],[0,1,2]],[0,0,0]),/Invalid/)
})
test('A12 · unresolved association, unsupported frame and stale drawing evidence abstain',()=>{
  const project=reviewed()
  const pending={...project.requirements[0],kind:'unsupported-fcf',linkReview:'pending'}
  const issues=engine.requirementIssues(project,pending)
  assert.ok(issues.some(i=>i.includes('manual confirmation')))
  assert.ok(issues.some(i=>i.includes('unsupported')))
  assert.ok(engine.requirementIssues({...project,drawing:source('dxf')},project.requirements[0]).some(i=>i.includes('evidence')))
})
test('Complex GD&T controls require a positive tolerance and resolvable ordered datum features',()=>{
  const project=reviewed()
  project.features.push({id:'F-A',type:'datum-candidate',datumLabel:'A',faceIds:['M1-F2'],instanceId:'M1'})
  for(const kind of ['perpendicularity','parallelism','surface-profile']){
    const record={...project.requirements[0],kind,tolerance:.15,datumRefs:['A']}
    assert.deepEqual(engine.requirementIssues(project,record),[])
    assert.ok(engine.requirementIssues(project,{...record,tolerance:0}).some(x=>x.includes('Tolerance')))
    assert.ok(engine.requirementIssues(project,{...record,datumRefs:['',' ']}).some(x=>x.includes('missing')))
    assert.ok(engine.requirementIssues(project,{...record,datumRefs:['A','B']}).some(x=>x.includes('does not resolve')))
    const snapshot=engine.approveSnapshot({...project,requirements:[record]},'Reviewer',null)
    assert.ok(engine.buildPlan(snapshot,snapshot.version,inputs).reasons.some(x=>x.includes('GD&T inspection method')))
  }
})
test('A13 · snapshot is detached and plan refuses an edit to an approved drawing',()=>{
  const project=reviewed(),frozen=engine.approveSnapshot(project,'Reviewer',null)
  project.requirements[0].description='Altered source'
  assert.equal(frozen.requirements[0].description,'Bore size')
  assert.ok(Object.isFrozen(frozen.requirements[0]))
  const latest=engine.revise(project,{drawing:source('pdf','D')},'New drawing')
  assert.throws(()=>engine.buildPlan(frozen,latest.version,inputs),/stale/)
})
test('A15 · operation order rejects missing dependencies and duplicates',()=>{
  const prepare={id:'drill',requires:[]},finish={id:'ream',requires:['drill']}
  assert.ok(engine.validPlanOrder([prepare,finish]))
  assert.ok(!engine.validPlanOrder([finish,prepare]))
  assert.ok(!engine.validPlanOrder([prepare,prepare]))
  const project=reviewed()
  project.features[0].sizeMm=project.requirements[0].nominal=8
  const snap=engine.approveSnapshot(project,'Reviewer',null)
  assert.equal(engine.buildPlan(snap,snap.version,inputs).state,'review-only')
  assert.equal(engine.buildPlan(snap,snap.version,{...inputs,capabilityMm:.1}).state,'blocked')
})
test('A16 · weld WPS gate; laser contour and process gate; no machine program',()=>{
  for(const mode of ['weld','laser']){
    const project=reviewed(mode),snap=engine.approveSnapshot(project,'Reviewer',null),plan=engine.buildPlan(snap,snap.version,inputs)
    assert.equal(plan.state,'blocked')
    assert.equal(plan.machineProgram,null)
    assert.match(plan.reasons[0],mode==='weld'?/WPS/:/contours/)
  }
})
test('A17 · invalid signatures and unknown extensions',()=>{
  assert.throws(()=>importer.decideKind('example.dwg'),/Unsupported/)
  assert.throws(()=>importer.checkSignature('step',encode('not a STEP document')),/Part 21/)
  assert.throws(()=>importer.checkSignature('pdf',encode('<html>fake')),/Invalid PDF/)
})
test('Projection and engineering domain checks',()=>{
  const p=expected.projection
  assert.deepEqual(engine.projectOrthographic([18,17,10],p.rotation,p.scalePtPerMm,p.offsetPt),[135,341.5])
  assert.equal(engine.numericalCpk(0,1,.5,0),null)
  assert.ok(engine.uncertaintyBudget([.01,-.015],.01,.04))
})
