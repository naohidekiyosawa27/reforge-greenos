import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {resolve,sep} from 'node:path'
import {chromium,expect} from '@playwright/test'

const directory=new URL('./design-fixtures/independent-verification/',import.meta.url)
const fixture=name=>fileURLToPath(new URL(name,directory))
const expected=JSON.parse(await readFile(new URL('expected.json',directory),'utf8'))
const url=new URL('./Buka-GreenOS.html?view=design&lang=en',import.meta.url).href
const compare=(actual,baseline,message)=>assert.deepEqual(actual,baseline,message)
const faceIds=expected.target.bores.map(bore=>bore.viewerFace).sort()
const scanVariant=process.argv.includes('--ocr')
const staticBuild=process.argv.includes('--static')
const baseUrl=staticBuild?'https://greenos.local.test/?view=design&lang=en':process.env.REFORGE_TEST_URL??url
const name=scanVariant?'DI-51-composite-position-raster.pdf':expected.pdf
const drawingHash=expected.sourceSha256[scanVariant?'rasterPdf':'pdf']
for(const [file,hash] of [[name,drawingHash],[expected.basePdf,expected.sourceSha256.basePdf],[expected.step,expected.sourceSha256.step]]){
  compare(createHash('sha256').update(await readFile(fixture(file))).digest('hex'),hash,file+' manifest hash')
}
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})

try{
  const page=await browser.newPage({viewport:{width:1500,height:1110},acceptDownloads:true})
  const errors=[],offOrigin=[]
  if(staticBuild){
    const root=fileURLToPath(new URL('./dist/',import.meta.url))
    const headers=JSON.parse(await readFile(new URL('./hosting-headers.json',import.meta.url),'utf8'))
    await page.context().route('**/*',async route=>{
      const {origin,pathname}=new URL(route.request().url())
      const file=resolve(root,'.'+(pathname==='/'?'/index.html':decodeURIComponent(pathname)))
      if(origin!==new URL(baseUrl).origin||!file.startsWith(resolve(root)+sep)){await route.abort();return}
      await route.fulfill({path:file,headers})
    })
  }
  page.context().on('request',request=>{
    const {protocol,origin}=new URL(request.url())
    if(/^https?:$/.test(protocol)&&origin!==new URL(baseUrl).origin)offOrigin.push(origin)
  })
  page.on('pageerror',error=>errors.push(error.message))
  page.on('console',message=>{if(message.text().includes('OCR could not finish'))console.log(message.text())})
  await page.goto(baseUrl)
  await page.getByLabel('Upload drawing',{exact:true}).setInputFiles(fixture(name))
  const panel=page.getByRole('region',{name:'Automatic GD&T'})
  await expect(panel.getByText(/pages scanned.*frame candidates/)).toBeVisible({timeout:85000})
  await page.getByLabel('Upload CAD',{exact:true}).setInputFiles(fixture(expected.step))
  await expect(page.getByText('Local source loaded · DI-51.step')).toBeVisible({timeout:30000})
  const exportReview=async()=>{
    const downloading=page.waitForEvent('download')
    await page.getByRole('button',{name:'Export design JSON'}).click()
    return JSON.parse(await readFile(await (await downloading).path(),'utf8'))
  }
  const report=await exportReview()
  compare(report.sourcePair.status,'fixture','The browser must recognize the exact drawing/STEP pair.')
  compare(report.project.drawing.sha256,drawingHash)
  compare(report.project.cad.sha256,expected.sourceSha256.step)
  const rows=report.gdtScan.frames.filter(f=>f.stack)
  if(process.argv.includes('--inspect-learned'))console.log(JSON.stringify(rows.map(row=>row.cellModel)))
  if(rows.length!==3)console.log(JSON.stringify(report.gdtScan,null,2),errors)
  compare(rows.length,3,'three tiers with no extra matches')
  compare(new Set(rows.map(row=>row.stack.id)).size,1)
  compare(report.gdtScan.imageFailures,[])
  compare(report.gdtScan.ocrFailures,[])
  if(scanVariant){
    assert.ok(report.gdtScan.ocrPages.includes(1))
    assert.ok(report.gdtScan.ocrAnnotations.some(a=>/inline.four engine block/i.test(a.raw)))
    assert.ok(rows.every(row=>row.annotation.method==='ocr'))
    const ocrText=panel.getByText(/OCR text on this page/)
    await ocrText.click()
    await panel.getByRole('button',{name:'Inline-four engine block',exact:true}).click()
    await expect(page.locator('button.di-annotation.selected')).toHaveAttribute('title','Inline-four engine block')
    await ocrText.click()
  }
  for(const [index,row] of rows.entries()){
    const datum=expected.frame.rowsTopToBottom[index]
    compare(row.annotation.page,scanVariant?1:expected.page)
    compare(row.stack.row,index+1)
    compare(row.stack.total,3)
    compare(row.cellModel.id,'reforge-gdt-cells-alpha-1')
    if(scanVariant)compare(row.cellModel.candidates,[datum.tolerance.toFixed(2),...datum.datumRefs])
    compare([row.characteristic,row.tolerance,row.zone,row.datumRefs,row.unit],
      [expected.frame.characteristic,datum.tolerance,expected.frame.zone,datum.datumRefs,expected.unit],row.annotation.raw)
    if(!scanVariant){
      const [x,y]=expected.plan.leaderTipPt
      assert.ok(row.target&&Math.hypot(row.target[0]-x/960,row.target[1]-(620-y)/620)<.005,'shared leader maps to projected bore wall')
    }
    await panel.getByRole('button',{name:new RegExp(`position.*Tier ${index+1}/3`)}).click()
    await expect(panel.getByText(`Ordered datums · ${datum.datumRefs.join(' → ')||'—'}`,{exact:true})).toBeVisible()
    const cad=page.getByRole('region',{name:'3D design model'})
    try{await expect(cad).toHaveAttribute('data-highlighted-faces',faceIds.join(','))}
    catch(error){
      console.log(JSON.stringify({row,annotations:[...report.annotations,...report.gdtScan.ocrAnnotations].filter(a=>a.page===row.annotation.page&&/58|UNITS/.test(a.raw)),
        drawing:report.project.drawing,cad:report.project.cad,features:report.project.features.filter(f=>f.sizeMm>55&&f.sizeMm<65),
        status:await panel.locator('.di-gdt-readout').innerText()},null,2))
      throw error
    }
    const selected=page.locator('button.di-drawing-gdt.selected')
    await expect(selected).toHaveCount(1)
  }
  for(const bore of expected.target.bores){
    const feature=report.project.features.find(f=>f.faceIds.includes(bore.viewerFace))
    assert.ok(feature&&Math.abs(feature.sizeMm-expected.target.nominalDiameterMm)<.02)
    assert.ok(bore.centerXYMm.every((p,i)=>Math.abs(p-feature.centerMm[i])<.02))
    const face=report.cadEvidence.faces.find(f=>f.id===bore.viewerFace)
    assert.ok(face&&[face.bounds.min[2],face.bounds.max[2]].every((p,i)=>Math.abs(p-expected.target.trimmedZRangeMm[i])<.02))
  }
  await expect(panel.getByText(/Several features match/)).toBeVisible()
  assert.deepEqual(errors,[])
  assert.deepEqual(offOrigin,[])
  await expect.poll(async()=>{
    const frame=await page.getByRole('region',{name:'3D design model'}).locator('canvas').screenshot()
    return page.evaluate(async png=>{
      const image=new Image()
      image.src='data:image/png;base64,'+png
      await image.decode()
      const canvas=document.createElement('canvas')
      canvas.width=image.width;canvas.height=image.height
      const context=canvas.getContext('2d')
      context.drawImage(image,0,0)
      const {data}=context.getImageData(0,0,image.width,image.height)
      let highlighted=0
      for(let i=0;i<data.length;i+=4)if(data[i]<135&&data[i+1]>155&&data[i+1]-data[i]>65&&data[i+2]>105&&data[i+1]-data[i+2]>18)highlighted++
      return highlighted
    },frame.toString('base64'))
  },{message:'GD&T selection must be visible on the rendered STEP model'}).toBeGreaterThan(60)
  if(process.argv.includes('--preview')){
    await page.getByRole('button',{name:'Fit page',exact:true}).click()
    await panel.getByRole('button',{name:/position.*Tier 1\/3/}).click()
    await page.locator('.di-view-grid').evaluate(element=>element.scrollIntoView({block:'start'}))
    await page.screenshot({path:fixture(scanVariant?'preview-ocr.png':'preview.png')})
  }
  await panel.getByRole('button',{name:'Add to review'}).click()
  const draft=(await exportReview()).project.requirements.at(-1)
  compare(draft.compositeSegment,{id:rows[0].stack.id,row:process.argv.includes('--preview')?1:3,total:3})
  compare(draft.reviewState,'pending')
  const leaderFace=expected.target.bores.find(bore=>bore.stepFace===expected.plan.leaderTipStepFace).viewerFace
  await panel.getByRole('button',{name:'F-'+leaderFace,exact:true}).click()
  await panel.getByRole('button',{name:/position.*Tier 2\/3/}).click()
  await expect(page.getByRole('region',{name:'3D design model'})).toHaveAttribute('data-highlighted-faces',leaderFace)
  console.log(`Verified ${scanVariant?'raster OCR':'vector CAD PDF'}: three exact rows, one common symbol, four exact bore faces, and pending review.`)
}finally{await browser.close()}
