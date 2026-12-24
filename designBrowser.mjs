import {chromium,expect} from '@playwright/test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {resolve,sep} from 'node:path'
import {createHash} from 'node:crypto'
import {PerspectiveCamera,Vector3} from 'three'

const staticBuild=process.argv.includes('--static')
const entry=staticBuild?'https://greenos.local.test/?view=design&lang=en':
  process.env.GREENOS_DESIGN_URL??new URL('./Buka-GreenOS.html?view=design&lang=en',import.meta.url).href
const fixture=(file)=>fileURLToPath(new URL('./design-fixtures/'+file,import.meta.url))
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']})
const page=await browser.newPage({viewport:{width:1512,height:1160},acceptDownloads:true})
if(staticBuild){
  const root=fileURLToPath(new URL('./dist/',import.meta.url))
  const headers=JSON.parse(await readFile(new URL('./hosting-headers.json',import.meta.url),'utf8'))
  await page.context().route('**/*',async route=>{
    const url=new URL(route.request().url())
    if(url.origin!==new URL(entry).origin){await route.abort();return}
    const file=resolve(root,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname)))
    if(!file.startsWith(resolve(root)+sep)){await route.abort();return}
    await route.fulfill({path:file,headers})
  })
}
const offOrigin=[],errors=[]
page.on('pageerror',error=>errors.push(error.stack??error.message))
page.on('request',request=>{
  const url=new URL(request.url())
  if(['http:','https:'].includes(url.protocol)&&url.origin!==new URL(entry).origin)offOrigin.push(request.url())
})
const studio=page.locator('.design-studio')
const feature=studio.getByRole('region',{name:'Feature graph'})
const cad=studio.getByRole('region',{name:'3D design model'})
const conflict=studio.locator('.di-conflicts')
const requirement=key=>studio.locator('.di-register').getByRole('button',{name:new RegExp(key)}).first()
const approve=studio.getByRole('button',{name:'Approve design snapshot'})
async function benchmark(id){
  await studio.getByRole('combobox',{name:'Benchmark case'}).selectOption(id)
  await studio.getByRole('button',{name:'Load benchmark'}).click()
  await expect(studio.getByText(id+' · two local fixture hashes verified',{exact:true})).toBeVisible({timeout:30000})
  await expect(cad.locator('canvas')).toBeVisible()
  await expect(studio.locator('.di-document-canvas')).toBeVisible()
}
async function report(){
  const [download]=await Promise.all([page.waitForEvent('download'),studio.getByRole('button',{name:'Export design JSON'}).click()])
  return JSON.parse(await readFile(await download.path(),'utf8'))
}
async function approveRecords(keys){
  await studio.getByLabel('Reviewer name').fill('Browser verification')
  await studio.getByLabel('Project authority').selectOption('drawing')
  for(const key of keys){
    await requirement(key).click()
    await studio.getByRole('button',{name:'Confirm selected links'}).click()
    await studio.getByRole('button',{name:'Approve requirement'}).click()
  }
  await approve.click()
}
function scannedPdf(){
  const draw='q 160 0 0 160 20 20 cm /Im0 Do Q'
  const hex='00E000>\n'
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /XObject << /Im0 5 0 R >> >> >>',
    '<< /Length '+draw.length+' >>\nstream\n'+draw+'\nendstream',
    '<< /Type /XObject /Subtype /Image /Width 3 /Height 3 /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /ASCIIHexDecode /Length '+hex.length+' >>\nstream\n'+hex+'endstream',
  ]
  let data='%PDF-1.4\n'
  const offsets=objects.map((object,i)=>{const n=data.length;data+=(i+1)+' 0 obj\n'+object+'\nendobj\n';return n})
  const xref=data.length
  data+='xref\n0 6\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')
  return Buffer.from(data+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n')
}
try{
  await page.goto(entry)
  await benchmark('DI-01')
  await expect(studio.getByText(/100\.00 × 70\.00 × 10\.00/)).toBeVisible()
  const initial=await report()
  assert.equal(initial.cadEvidence.kind,'tessellated B-rep')
  assert.equal(initial.cadEvidence.faces.length,10)
  assert.equal(initial.cadEvidence.pmi.semantic,'unsupported')
  assert.ok(initial.annotations.some(a=>a.raw.includes('4X DIA')&&a.box[2]>0&&a.box[3]>0))
  assert.deepEqual(initial.bounds,{min:[0,0,0],max:[100,70,10]})
  const label=studio.getByRole('button',{name:/Drawing annotation .*4X DIA/})
  await label.click()
  await expect(cad).toHaveAttribute('data-highlighted-faces','M1-F10,M1-F7,M1-F8,M1-F9')
  await feature.getByRole('button',{name:/Hole 1/}).click()
  await expect(label).toHaveClass(/selected/)
  await expect(cad).toHaveAttribute('data-highlighted-faces','M1-F7')
  const divider=studio.getByRole('separator')
  await divider.focus()
  await page.keyboard.press('ArrowLeft')
  await expect(divider).toHaveAttribute('aria-valuenow','47')
  await studio.getByRole('button',{name:'Section',exact:true}).click()
  await studio.getByLabel('Section axis').selectOption('1')
  await studio.getByLabel('Section position').fill('0.8')
  await studio.getByRole('button',{name:'Section',exact:true}).click()
  await studio.getByRole('button',{name:'Reset view',exact:true}).click()
  await studio.getByRole('button',{name:'Zoom drawing in'}).click()
  await expect(studio.getByRole('button',{name:'125%',exact:true})).toBeVisible()
  await studio.getByRole('button',{name:'125%',exact:true}).click()
  await studio.getByRole('button',{name:'Fit page'}).click()
  await page.evaluate(()=>window.scrollTo(0,0))
  await page.screenshot({path:'design-desktop.png'})
  await approveRecords(['REQ-01','REQ-02'])
  await expect(studio.getByText(/Approved snapshot · DI-01/)).toBeVisible()
  const blocked=await report()
  assert.equal(blocked.plan.state,'blocked')
  for(const [label,value] of [['Reviewed machine profile','Synthetic test VMC'],['Reviewed fixture / setup ID','Plate fixture'],
    ['Material grade','6061'],['Capability evidence','Browser verification assumption'],['Minimum demonstrated tolerance band','0.05']])
    await studio.getByLabel(label,{exact:false}).fill(value)
  const ready=await report()
  assert.equal(ready.plan.state,'review-only')
  assert.deepEqual(ready.plan.operations.map(op=>op.id),['OP-F-A','OP-F-H1','OP-F-H2','OP-F-H3','OP-F-H4'])
  assert.equal(ready.plan.operations[0].operationId,'M01')
  assert.ok(ready.plan.operations.slice(1).every(op=>op.requires.includes('OP-F-A')))
  assert.equal(ready.plan.machineProgram,null)
  assert.equal(ready.units.length,'mm')
  assert.match(ready.modelVersion,/^design-studio-/)
  assert.ok(ready.assumptions.length>=3)
  assert.ok(ready.snapshot.sources.every(s=>/^[a-f0-9]{64}$/.test(s.sha256)&&s.revision==='C'))
  const [markdown]=await Promise.all([page.waitForEvent('download'),studio.getByRole('button',{name:'Export review report'}).click()])
  assert.match(await readFile(await markdown.path(),'utf8'),/SHA-256[\s\S]*Assumptions and scope[\s\S]*Audit history/)
  for(const [to,heading] of [['Setup Studio','Setup'],['Path studio','Path'],['Resource AI','Resource']]){
    await studio.getByRole('button',{name:'Send review to '+to}).click()
    await expect(page.getByRole('heading',{name:'Design review · '+heading})).toBeVisible()
    await page.getByRole('button',{name:'Return to Design Studio'}).click()
  }
  await requirement('REQ-01').click()
  await studio.getByLabel('Reviewed description').fill('Changed after approval')
  await expect(studio.getByText('waiting for snapshot')).toBeVisible()
  await expect(studio.getByRole('button',{name:'Send review to Setup Studio'})).toHaveCount(0)

  for(const id of ['DI-03','DI-12','DI-15','DI-22','DI-32','DI-48']){
    await benchmark(id)
    const result=await report()
    assert.equal(result.project.sourceKind,'synthetic')
    assert.ok(result.project.requirements.every(r=>r.source?.box[2]>0),id+' missing drawing evidence')
    assert.ok(result.project.features.every(f=>f.faceIds.length>0),id+' missing CAD binding')
    if(id==='DI-12'){
      const canvas=cad.locator('canvas')
      await canvas.scrollIntoViewIfNeeded()
      const view=await canvas.boundingBox()
      const camera=new PerspectiveCamera(38,view.width/view.height,.4,2000)
      camera.position.set(195,-95,132.5);camera.up.set(0,0,1);camera.lookAt(50,40,12.5);camera.updateMatrixWorld(true)
      const target=new Vector3(50,40,15).project(camera)
      await page.mouse.click(view.x+(1+target.x)*view.width/2,view.y+(1-target.y)*view.height/2)
      await expect(feature.getByRole('button',{name:/F-P/})).toHaveAttribute('aria-pressed','true')
      await expect(studio.getByRole('button',{name:/Drawing annotation .*POCKET WIDTH/})).toHaveClass(/selected/)
    }
    if(id==='DI-32'){
      assert.deepEqual(result.project.features[0].seamMm.map(p=>p[0]).sort((a,b)=>a-b),[10,90])
      const isolation=studio.getByLabel('Isolate component')
      await expect(isolation).toBeVisible()
      await isolation.selectOption('M2')
      await approveRecords(['REQ-01'])
      await expect(studio.getByText('Approved welding WPS is required.')).toBeVisible()
      assert.equal((await report()).plan.state,'blocked')
    }
    if(id==='DI-48'){
      await requirement('REQ-01').click()
      await studio.getByRole('button',{name:'Confirm selected links'}).click()
      await expect(conflict.getByText(/Drawing nominal 25 differs from CAD 20/)).toBeVisible()
      await expect(approve).toBeDisabled()
      await studio.locator('.di-sides').last().screenshot({path:'design-conflict.png'})
    }
  }
  const complexStudies=JSON.parse(await readFile(fixture('expected-complex.json'),'utf8')).fixtures
  for(const expected of complexStudies){
    await benchmark(expected.id)
    const result=await report()
    assert.equal(result.project.drawing.pageCount,2)
    assert.deepEqual(result.bounds,expected.bounds)
    assert.ok(result.project.features.every(f=>f.faceIds.length===expected.features.find(e=>e.id===f.id).faceBounds.length),
      expected.id+' incomplete binding '+JSON.stringify(result.project.features.map(({id,faceIds,note})=>({id,faceIds,note}))))
    assert.ok(result.project.requirements.every(r=>r.source?.page===2),expected.id+' missing second-sheet evidence')
    assert.equal(result.project.features.filter(f=>f.datumLabel).length,3)
    if(expected.process==='weld'){
      const meshIds=node=>[...node.meshIds,...node.children.flatMap(meshIds)]
      assert.equal(new Set(meshIds(result.cadEvidence.hierarchy)).size,14)
      await studio.getByLabel('Isolate component').selectOption('M1')
    }
    await expect(studio.getByText(expected.name,{exact:false}).first()).toBeAttached()
    await studio.getByRole('button',{name:'Sheet 2 · GD&T and datums'}).click()
    const positionCallout=studio.getByRole('button',{name:/Drawing annotation REQ-02/})
    await positionCallout.click()
    await expect(positionCallout).toHaveClass(/selected/)
    const mapped=result.project.features.find(f=>f.id===result.project.requirements[1].featureIds[0])
    await expect(cad).toHaveAttribute('data-highlighted-faces',mapped.faceIds.slice().sort().join(','))
    if(expected.process==='weld')await expect(studio.getByLabel('Isolate component')).toHaveValue('')
    await expect(studio.getByRole('region',{name:'Requirement inspector'}).locator('.di-datums span')).toHaveCount(3)
    assert.equal(await studio.getByLabel('Zone tolerance').inputValue(),String(expected.requirements[1].tolerance))
    if(expected.id==='DI-52'){
      await studio.getByRole('button',{name:/Drawing annotation REQ-04/}).click()
      await expect(studio.getByRole('combobox',{name:'Kind',exact:true})).toHaveValue('surface-profile')
      await expect(studio.getByLabel('Zone tolerance')).toHaveValue('0.3')
    }
    await studio.getByRole('button',{name:'Fit page'}).click()
    await studio.locator('.di-view-grid').screenshot({path:'design-study-'+expected.id.toLowerCase()+'.png'})
    for(const [label,extension] of [['Download PDF','pdf'],['Download STEP','step']]){
      const [receipt]=await Promise.all([page.waitForEvent('download'),studio.getByRole('button',{name:label,exact:true}).click()])
      const file=expected.id+'.'+extension
      assert.equal(receipt.suggestedFilename(),file)
      assert.equal(createHash('sha256').update(await readFile(await receipt.path())).digest('hex'),expected.hashes[file])
    }
  }
  await benchmark('DI-01')
  await studio.getByText('File capability and source metadata',{exact:true}).click()
  await studio.getByLabel('Source verification note').fill('Test deliberate revision mismatch')
  await studio.getByLabel('CAD revision').fill('D')
  await expect(conflict.getByText('Drawing and CAD revisions conflict.')).toBeVisible()
  await expect(approve).toBeDisabled()

  const cadUpload=studio.getByLabel('Upload CAD'), drawingUpload=studio.getByLabel('Upload drawing')
  await cadUpload.setInputFiles({name:'bad.dwg',mimeType:'application/octet-stream',buffer:Buffer.from('application test')})
  await expect(studio.getByRole('alert')).toContainText('Unsupported file type')
  await cadUpload.setInputFiles({name:'bad.step',mimeType:'application/octet-stream',buffer:Buffer.from('invalid')})
  await expect(studio.getByRole('alert')).toContainText('Missing STEP Part 21 envelope')
  await cadUpload.setInputFiles(fixture('DI-01.step'))
  await expect(studio.getByText('Local source loaded · DI-01.step')).toBeVisible({timeout:25000})
  let data=await report()
  assert.equal(data.project.sourceKind,'user')
  assert.ok(data.project.features.some(f=>f.type==='through-hole'))
  assert.ok(data.project.features.some(f=>f.type==='unknown'))
  await cadUpload.setInputFiles(fixture('DI-12.step'))
  await expect(studio.getByText('Local source loaded · DI-12.step')).toBeVisible({timeout:25000})
  data=await report()
  assert.ok(data.project.features.some(f=>f.type==='pocket'&&f.depthMm===10))

  await drawingUpload.setInputFiles({name:'scan.pdf',mimeType:'application/pdf',buffer:scannedPdf()})
  await expect(studio.getByText(/Image-only page/)).toBeVisible({timeout:15000})
  assert.equal((await report()).annotations.length,0)
  await studio.getByRole('button',{name:'Draw box',exact:true}).click()
  const drawing=studio.locator('.di-paper')
  await drawing.scrollIntoViewIfNeeded()
  const box=await drawing.boundingBox()
  await page.mouse.move(box.x+35,box.y+26);await page.mouse.down();await page.mouse.move(box.x+118,box.y+80,{steps:5});await page.mouse.up()
  await studio.getByRole('button',{name:'Add selected requirement'}).click()
  await expect(studio.getByRole('region',{name:'Requirement inspector'})).toContainText('Manually boxed evidence')
  assert.equal((await report()).annotations[0].method,'manual')
  await drawingUpload.setInputFiles(fixture('DI-01.pdf'))
  await expect(studio.getByText('Local source loaded · DI-01.pdf')).toBeVisible()
  assert.ok((await report()).annotations.some(a=>a.method==='vector'))

  const dxf=Buffer.from('0\nSECTION\n2\nENTITIES\n0\nLINE\n8\nOUTLINE\n10\n0\n20\n0\n11\n4\n21\n3\n0\nTEXT\n8\nNOTES\n10\n1\n20\n1\n40\n.4\n1\nREV C\n0\nINSERT\n2\nTITLE\n0\nENDSEC\n0\nEOF\n')
  await drawingUpload.setInputFiles({name:'unknown.dxf',mimeType:'application/octet-stream',buffer:dxf})
  await expect(studio.getByText(/Source units unresolved/)).toBeVisible()
  assert.ok((await report()).project.drawing.warnings.some(note=>note.includes('unresolved block TITLE')))
  await studio.getByLabel('DXF layer').selectOption('OUTLINE')
  await expect(studio.getByRole('button',{name:'Drawing annotation REV C'})).toHaveCount(0)
  await studio.getByLabel('Drawing source units').selectOption('in')
  assert.equal((await report()).project.drawing.transform.scaleToMm,25.4)
  const stl={name:'test.stl',mimeType:'application/octet-stream',buffer:Buffer.from('solid T\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid T')}
  await cadUpload.setInputFiles(stl)
  await expect(studio.getByRole('alert')).toContainText('Choose mm or inch')
  await studio.getByLabel('Unit if STL').selectOption('in')
  await cadUpload.setInputFiles(stl)
  await expect(studio.getByText('Local source loaded · test.stl')).toBeVisible()
  data=await report()
  assert.equal(data.cadEvidence.kind,'triangle mesh')
  assert.equal(data.project.cad.transform.scaleToMm,25.4)
  assert.ok(Math.abs(data.bounds.max[0]-25.4)<1e-5)
  await studio.getByRole('button',{name:'Clear session project'}).click()
  await studio.getByRole('button',{name:'Clear now'}).click()
  await expect(studio.getByText('Project cleared from this session.')).toBeVisible()
  await expect(studio.getByRole('button',{name:'Export design JSON'})).toBeDisabled()

  await page.setViewportSize({width:390,height:844})
  await benchmark('DI-12')
  await page.evaluate(()=>window.scrollTo(0,0))
  await page.screenshot({path:'design-mobile.png',fullPage:true})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  assert.deepEqual(errors,[])
  assert.deepEqual(offOrigin,[])
  console.log('Design Studio browser checks passed ('+(staticBuild?'static build over isolated HTTPS':'offline or preview')+'): ten paired fixtures, three complex GD&T studies, three handoffs, desktop and mobile.')
} finally {
  await browser.close()
}
