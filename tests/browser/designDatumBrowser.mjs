import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {resolve,sep} from 'node:path'
import {chromium,expect} from '@playwright/test'

const multiFaceStudy=process.argv.includes('--ctc03')
const geometryOnly=multiFaceStudy&&process.argv.includes('--geometry-only')
const assets=new URL(multiFaceStudy?'../../design-fixtures/nist-ctc03/':'../../design-fixtures/nist-datums/',import.meta.url)
const staticBuild=process.argv.includes('--static')
const only=process.argv.includes('--original')?['original']:process.argv.includes('--scan')?['raster']:['original','raster']
const url=staticBuild?'https://greenos.local.test/?view=design&lang=en'
  :process.env.GREENOS_DESIGN_URL??new URL('../../Buka-GreenOS.html?view=design&lang=en',import.meta.url).href
const benchmark=JSON.parse(await readFile(new URL('expected.json',assets),'utf8'))
const stepFile=geometryOnly?benchmark.files.geometryOnlyStep:benchmark.files.step
const labels=['A','B','C']
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
  for(const version of only){
    const page=await browser.newPage({viewport:{width:1480,height:1150},acceptDownloads:true})
    const errors=[],offOrigin=[]
    page.on('pageerror',error=>errors.push(error.message))
    page.on('console',message=>{if(message.text().includes('OCR could not finish'))console.log(message.text())})
    if(staticBuild){
      const root=fileURLToPath(new URL('../../dist/',import.meta.url))
      const headers=JSON.parse(await readFile(new URL('../../hosting-headers.json',import.meta.url),'utf8'))
      await page.context().route('**/*',async route=>{
        const {origin,pathname}=new URL(route.request().url())
        const path=resolve(root,'.'+(pathname==='/'?'/index.html':decodeURIComponent(pathname)))
        if(origin!==new URL(url).origin||!path.startsWith(resolve(root)+sep)){await route.abort();return}
        await route.fulfill({path,headers})
      })
    }
    page.context().on('request',request=>{
      const {protocol,origin}=new URL(request.url())
      if(/^https?:$/.test(protocol)&&origin!==new URL(url).origin)offOrigin.push(origin)
    })
    if(process.argv.includes('--inspect'))page.context().on('requestfailed',request=>console.log(request.failure()?.errorText,request.url()))
    await page.goto(url)
    if(multiFaceStudy||process.argv.includes('--upload')){
      const name=version==='original'?benchmark.files.originalPdf.file:benchmark.files.rasterPdf.file
      await page.getByLabel('Upload drawing',{exact:true}).setInputFiles(fileURLToPath(new URL(name,assets)))
      await expect(page.getByText('Local source loaded · '+name)).toBeVisible({timeout:35000})
      await page.getByLabel('Upload CAD',{exact:true}).setInputFiles(fileURLToPath(new URL(stepFile.file,assets)))
      await expect(page.getByText('Local source loaded · '+stepFile.file)).toBeVisible({timeout:35000})
    }else{
      await page.getByRole('button',{name:version==='original'?'Load original PDF + STEP':'Load OCR sample + STEP',exact:true}).click()
      await expect(page.getByText(/NIST FTC-08 · .*sample/)).toBeVisible({timeout:35000})
    }
    await expect(page.getByRole('region',{name:'Automatic GD&T'}).getByText(/pages scanned.*frame candidates/)).toBeVisible({timeout:120000})
    const exportJob=page.waitForEvent('download')
    await page.getByRole('button',{name:'Export design JSON',exact:true}).click()
    const report=JSON.parse(await readFile(await (await exportJob).path(),'utf8'))
    if(process.argv.includes('--inspect'))console.log(JSON.stringify({version,rows:report.datumRows,scan:report.gdtScan.datumSymbols,
      imageFailures:report.gdtScan.imageFailures,ocrFailures:report.gdtScan.ocrFailures},null,2))
    assert.deepEqual(report.gdtScan.ocrFailures,[])
    assert.deepEqual(report.gdtScan.imageFailures,[])
    const drawingFile=version==='original'?benchmark.files.originalPdf:benchmark.files.rasterPdf
    assert.equal(report.project.drawing.sha256,drawingFile.sha256)
    assert.equal(report.project.cad.sha256,stepFile.sha256)
    assert.equal(report.project.drawing.pageCount,drawingFile.pages)
    if(!geometryOnly)assert.equal(report.project.cad.originalUnits,multiFaceStudy?'mm':'in')
    const viewer=page.getByRole('region',{name:'3D design model'})
    const selectedFaces=JSON.parse(await viewer.getAttribute('data-datum-faces'))
    const section=page.getByRole('region',{name:'Datum faces'})
    async function renderedPixelCounts(){
      const png=await viewer.locator('canvas').screenshot()
      return page.evaluate(async encoded=>{
        const image=new Image();image.src='data:image/png;base64,'+encoded;await image.decode()
        const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height
        const context=canvas.getContext('2d');context.drawImage(image,0,0)
        const {data}=context.getImageData(0,0,canvas.width,canvas.height)
        const palette=[[239,186,103],[125,172,255],[214,154,242]]
        return palette.map(color=>{
          let count=0
          for(let i=0;i<data.length;i+=4)if(color.every((n,c)=>Math.abs(data[i+c]-n)<9))count++
          return count
        })
      },png.toString('base64'))
    }
    for(const label of labels){
      const expected=benchmark.datums[label]
      const viewerIds=expected.expectedGreenOSFaceKeys??[expected.expectedGreenOSFaceKey]
      const [x0,y0,x1,y1]=expected.scan.tagBoxNormalizedXyxy
      const x=(x0+x1)/2,y=(y0+y1)/2
      const symbol=report.gdtScan.datumSymbols.find(a=>{
        const [l,t,w,h]=a.box
        return a.page===1&&a.raw===label&&a.method==='ocr'&&Math.hypot(l+w/2-x,t+h/2-y)<.014
      })
      assert.ok(symbol,`OCR must recover datum ${label} in the correct drawing cell (${version}).`)
      const card=section.getByRole('button',{name:'Datum '+label,exact:true})
      if(geometryOnly){
        assert.deepEqual(selectedFaces,{})
        assert.deepEqual(report.cadEvidence.pmi.datums,[])
        await expect(card).toContainText('STEP face unresolved')
        continue
      }
      assert.deepEqual([...selectedFaces[label]].sort(),[...viewerIds].sort(),`Automatic highlight must use exact faces for ${label}.`)
      const link=report.cadEvidence.pmi.datums.find(d=>d.label===label)
      assert.deepEqual([...link.faceIds].sort(),[...viewerIds].sort())
      assert.deepEqual([...link.stepFaces].sort(),expected.expectedStepFaceEntityIds.map(id=>'#'+id).sort())
      assert.equal(link.status,'matched')
      const checkedFaces=viewerIds.map(id=>report.cadEvidence.faces.find(face=>face.id===id))
      assert.ok(checkedFaces.every(Boolean))
      for(const reference of expected.geometry.faces??[]){
        const face=checkedFaces.find(row=>row.id===reference.greenOSFaceKey)
        if(reference.boundsMillimetersMinMax){
          const [min,max]=reference.boundsMillimetersMinMax
          assert.ok(min.every((n,i)=>Math.abs(n-face.bounds.min[i])<.065))
          assert.ok(max.every((n,i)=>Math.abs(n-face.bounds.max[i])<.065))
        }
        assert.ok(reference.centroidMillimeters.every((v,i)=>v>=face.bounds.min[i]-.065&&v<=face.bounds.max[i]+.065))
      }
      const bounds={
        min:[0,1,2].map(i=>Math.min(...checkedFaces.map(face=>face.bounds.min[i]))),
        max:[0,1,2].map(i=>Math.max(...checkedFaces.map(face=>face.bounds.max[i]))),
      }
      if(!multiFaceStudy&&expected.geometry.type==='plane'){
        const z=expected.geometry.planePointInches[2]*benchmark.step.millimetersPerInch
        assert.ok([bounds.min[2],bounds.max[2]].every(ends=>Math.abs(ends-z)<.065))
      }else if(expected.geometry.axisPointMillimeters){
        const {axisPointMillimeters,diameterMillimeters,zExtentMillimeters}=expected.geometry
        for(const i of [0,1]){
          assert.ok(Math.abs((bounds.min[i]+bounds.max[i])/2-axisPointMillimeters[i])<.065)
          assert.ok(Math.abs(bounds.max[i]-bounds.min[i]-diameterMillimeters)<.065)
        }
        assert.ok([bounds.min[2],bounds.max[2]].every((p,i)=>Math.abs(p-zExtentMillimeters[i])<.065))
      }
      for(const id of viewerIds)await expect(card).toContainText(id)
      await card.click()
      const focused=JSON.parse(await viewer.getAttribute('data-datum-faces'))
      assert.deepEqual(Object.keys(focused),[label])
      assert.deepEqual([...focused[label]].sort(),[...viewerIds].sort())
      await expect(page.locator('button.di-annotation.selected[title="'+label+'"]')).toHaveCount(1)
      await expect.poll(async()=>(await renderedPixelCounts())[labels.indexOf(label)],{message:`Datum ${label} must be visible on the rendered model.`})
        .toBeGreaterThan(24)
    }
    if(!geometryOnly){
      await section.getByRole('button',{name:'Show all datum faces',exact:true}).click()
      await expect.poll(async()=>(await renderedPixelCounts()).filter(n=>n>24).length).toBeGreaterThanOrEqual(1)
    }
    if(process.argv.includes('--preview')){
      await page.getByRole('button',{name:'Fit page',exact:true}).click()
      await page.locator('.di-view-grid').evaluate(el=>el.scrollIntoView({block:'start'}))
      await page.screenshot({path:fileURLToPath(new URL(`preview-${version}.png`,assets))})
    }
    assert.deepEqual(errors,[])
    assert.deepEqual(offOrigin,[])
    console.log(geometryOnly?`${benchmark.case} geometry-only control: A/B/C recovered by OCR with no inferred face links.`
      :`${benchmark.case} ${version}: OCR A/B/C verified at their source cells, exact AP242 faces and visible 3D rendering.`)
    await page.close()
  }
}finally{await browser.close()}
