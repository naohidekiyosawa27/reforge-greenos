import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {chromium,expect} from '@playwright/test'

const here=new URL('./',import.meta.url)
const path=name=>fileURLToPath(new URL(name,here))
const json=async name=>JSON.parse(await readFile(path(name),'utf8'))
const root=resolve(path('dist/'))
const origin='https://greenos.local.test'
const offline=process.argv.includes('--offline')
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
try{
  const page=await browser.newPage({viewport:{width:1500,height:1100},acceptDownloads:true})
  const errors=[],outbound=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.on('request',request=>{
    const url=new URL(request.url())
    if(/^https?:$/.test(url.protocol)&&(offline||url.origin!==origin))outbound.push(url.href)
  })
  if(!offline){
    const headers=await json('hosting-headers.json')
    await page.context().route('**/*',async route=>{
      const url=new URL(route.request().url())
      const asset=resolve(root,'.'+(url.pathname==='/'?'/index.html':decodeURIComponent(url.pathname)))
      if(url.origin!==origin||!asset.startsWith(root+sep))return route.abort()
      await route.fulfill({path:asset,headers})
    })
  }
  await page.goto((offline?new URL('Buka-GreenOS.html',here).href:origin+'/')+'?view=design&lang=en')
  const intake=async (label,name)=>{
    await page.getByLabel(label,{exact:true}).setInputFiles(path(name))
    await expect(page.getByText('Local source loaded · '+name.split('/').at(-1),{exact:true})).toBeVisible({timeout:35000})
  }
  await intake('Upload drawing','ml/final-alpha/step/sample-drawing.pdf')
  const alpha=page.getByRole('region',{name:'STEP Alpha'})
  const pair=await json('ml/final-alpha/step/sample-pair.json')
  const reference=await json('ml/final-alpha/step-confidence/sample-predictions.json')
  const policy=await json('ml/final-alpha/step-confidence/policy.json')
  async function checkSample(filename,expected){
    await intake('Upload CAD',filename)
    await expect(alpha.getByText(/Face candidates/)).toBeVisible()
    const exported=page.waitForEvent('download')
    await page.getByRole('button',{name:'Export design JSON',exact:true}).click()
    const report=JSON.parse(await readFile(await (await exported).path(),'utf8'))
    assert.equal(report.project.drawing.sha256,pair.pdfSha256)
    assert.equal(report.project.cad.sha256,expected.sha256)
    const predicted=report.cadEvidence.stepAlpha
    assert.equal(predicted.modelId,reference.modelId)
    assert.equal(predicted.modelSha256,reference.modelSha256)
    assert.equal(predicted.scorePolicyId,reference.policyId)
    assert.equal(predicted.threshold,policy.threshold)
    assert.equal(predicted.inputFrame,'dominant-orthogonal-normals-v1')
    assert.equal(predicted.faces.length,expected.faces.length)
    assert.equal(new Set(predicted.faces.map(face=>face.faceId)).size,expected.faces.length)
    for(const actual of predicted.faces){
      const golden=expected.faces.find(face=>face.stepEntity===actual.stepEntity)
      assert.equal(actual.label,golden.label)
      if(actual.label)assert.equal(actual.label,golden.publishedLabel)
      assert.ok(Math.abs(actual.score-golden.score)<.0001,JSON.stringify({actual,golden}))
      assert.ok(Math.abs(actual.rawScore-golden.rawScore)<.0001,JSON.stringify({actual,golden}))
    }
    return predicted
  }
  const original=await checkSample('ml/mfcad-run/sample.step',reference.original)
  const rotated=await checkSample('ml/final-alpha/stock-frame/sample-rotated.step',reference.rotated)
  const labels=records=>Object.fromEntries(records.faces.map(face=>[face.stepEntity,face.label]))
  assert.deepEqual(labels(rotated),labels(original))
  const feature=rotated.faces.find(face=>face.label&&face.label!=='stock face')
  assert.ok(feature)
  await alpha.getByLabel('STEP Alpha face').selectOption(feature.faceId)
  await expect(page.getByRole('region',{name:'3D design model'})).toHaveAttribute('data-highlighted-faces',feature.faceId)
  if(process.argv.includes('--preview')){
    await alpha.evaluate(element=>element.scrollIntoView({block:'end'}))
    await page.screenshot({path:path('../evidence/final-ai/design-alpha-rotated.png')})
  }
  await intake('Upload CAD','design-fixtures/DI-51.step')
  await expect(alpha.getByText(/outside the planar model scope/)).toBeVisible()
  await expect(page.getByRole('region',{name:'3D design model'}).locator('canvas')).toBeVisible()
  assert.deepEqual(errors,[])
  assert.deepEqual(outbound,[])
  const evidence=process.env.REFORGE_STEP_VERIFY_DIR
  const build=offline?'offline':'static'
  if(evidence){
    await mkdir(evidence,{recursive:true})
    await writeFile(join(evidence,build+'-upload-verification.json'),JSON.stringify({
      build,original,rotated,highlightedFace:feature.faceId,outsideDomain:'DI-51',pageErrors:errors,
    },null,2)+'\n')
  }
  console.log(`${build} PDF/STEP upload verified: ${reference.original.faces.length} labels and scores match Python before and after rotation. Highlighting and complex CAD import work.`)
}finally{await browser.close()}
