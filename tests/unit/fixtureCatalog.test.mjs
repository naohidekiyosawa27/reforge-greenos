import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import ts from 'typescript'
import {Shape, Path, Vector2, ExtrudeGeometry} from 'three'

const source=await readFile(new URL('../../src/setup/fixtureCatalog.ts',import.meta.url),'utf8')
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}})
const {fixtureCatalog,getFixturePreset,configureFixture,resolveFixturePreset,sectionPoint}=await import(
  'data:text/javascript;base64,'+Buffer.from(compiled.outputText).toString('base64'))
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-4,`${a} != ${b}`)

test('D08: all 50 stable IDs select distinct recipes in the correct process',()=>{
  const ids=new Set(), shapes=new Set()
  for(const [prefix,process,count] of [['C','cnc',20],['W','welding',20],['L','laser',10]]){
    for(let i=1;i<=count;i++){
      const id=prefix+String(i).padStart(2,'0'), preset=getFixturePreset(id)
      assert.equal(preset.id,id)
      assert.equal(preset.process,process)
      ids.add(id)
      shapes.add(JSON.stringify(preset.primitiveRecipe))
    }
  }
  assert.equal(ids.size,50)
  assert.equal(shapes.size,50)
  assert.equal(fixtureCatalog.length,50)
  assert.equal(getFixturePreset('absent'),undefined)
  assert.equal(resolveFixturePreset({presetId:'absent'}),undefined)
})

test('every recipe triangulates; local machining envelopes enclose the actual meshes',()=>{
  for(const p of fixtureCatalog){
    const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity]
    for(const s of p.primitiveRecipe){
      const points=xy=>xy.map(([u,v])=>new Vector2(u,v))
      const shape=new Shape(points(s.outline))
      shape.holes=s.holes.map(h=>new Path(points(h)))
      const geo=new ExtrudeGeometry(shape,{depth:s.to-s.from,bevelEnabled:false,steps:1})
      const positions=geo.getAttribute('position')
      assert.ok(positions.count>=12,p.id)
      for(let i=0;i<positions.count;i++){
        const v=sectionPoint(s.axis,[positions.getX(i),positions.getY(i)],positions.getZ(i)+s.from)
        v.forEach((n,j)=>{assert.ok(Number.isFinite(n));min[j]=Math.min(min[j],n);max[j]=Math.max(max[j],n)})
      }
      geo.dispose()
    }
    for(let j=0;j<3;j++){close(min[j],p.collisionProxy.min[j]);close(max[j],p.collisionProxy.max[j])}
    assert.equal(p.units,'mm')
    assert.equal(p.evidence,'synthetic')
    assert.equal(p.maxLoadN,null)
    assert.equal(p.maxClampForceN,null)
    assert.ok(p.sourceRef.includes(p.id))
    assert.ok(p.mountingAnchors.length&&p.contacts.length)
    for(const anchor of p.mountingAnchors)close(anchor[2],min[2])
    for(const {pointLocalMm,normalLocal} of p.contacts){
      close(Math.hypot(...normalLocal),1)
      pointLocalMm.forEach((v,j)=>assert.ok(v>=min[j]-1e-5 && v<=max[j]+1e-5,p.id))
    }
  }
})
test('mount frame preserves X,Y,Z for each section extrusion axis',()=>{
  assert.deepEqual(sectionPoint(0,[20,30],10),[10,20,30])
  assert.deepEqual(sectionPoint(1,[30,10],20),[10,20,30])
  assert.deepEqual(sectionPoint(2,[10,20],30),[10,20,30])
})
test('configured component dimensions change geometry, contact samples and bounds together',()=>{
  for(const p of fixtureCatalog){
    const scaled=resolveFixturePreset({presetId:p.id,parameters:{widthMm:p.parameters.widthMm*2,heightMm:p.parameters.heightMm/2}})
    close(scaled.collisionProxy.max[0],p.collisionProxy.max[0]*2)
    close(scaled.collisionProxy.min[0],p.collisionProxy.min[0]*2)
    close(scaled.collisionProxy.max[2],p.collisionProxy.max[2]/2)
    close(scaled.contacts[0].pointLocalMm[0],p.contacts[0].pointLocalMm[0]*2)
    assert.deepEqual(resolveFixturePreset({presetId:p.id}).parameters,p.parameters)
  }
  assert.equal(configureFixture('L01',{pitchMm:20}).primitiveRecipe.length,31)
  assert.equal(configureFixture('L09',{rows:8}).primitiveRecipe.length,8)
  assert.notDeepEqual(configureFixture('C16',{cutoutMm:15}).primitiveRecipe,getFixturePreset('C16').primitiveRecipe)
  assert.ok(configureFixture('C05',{angleDeg:60}).parameters.heightMm>getFixturePreset('C05').parameters.heightMm)
  assert.equal(getFixturePreset('L01').primitiveRecipe.length,16)
})
test('reference dimensions, meaningful section profiles and mounting details',()=>{
  assert.deepEqual(getFixturePreset('C01').collisionProxy,{min:[-80,-50,0],max:[80,50,55]})
  assert.deepEqual(getFixturePreset('L01').collisionProxy,{min:[-300,-200,0],max:[300,200,29]})
  assert.equal(getFixturePreset('C07').primitiveRecipe[0].holes.length,96)
  assert.equal(getFixturePreset('W01').primitiveRecipe[0].holes.length,96)
  assert.equal(getFixturePreset('C18').primitiveRecipe[0].holes.length,4)
  assert.equal(getFixturePreset('L08').primitiveRecipe[0].holes.length,1)
})
test('invalid dimensions, invalid row count, unknown fields and missing IDs reject',()=>{
  for(const value of [0,-1,NaN,Infinity,100000]) assert.throws(()=>configureFixture('C01',{widthMm:value}),RangeError)
  for(const params of [{pitchMm:1},{rows:1.25},{bogus:2}])assert.throws(()=>configureFixture('L09',params),RangeError)
  assert.throws(()=>configureFixture('L01',{pitchMm:0}),RangeError)
  assert.throws(()=>configureFixture('absent'),RangeError)
})
