import {spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {extname,join,resolve,sep} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const [destination,...requested]=process.argv.slice(2)
if(!destination)throw Error('Use: node benchmarks/alpha/acceptance-browser.mjs EVIDENCE_DIR [case IDs]')
const root=fileURLToPath(new URL('../../',import.meta.url)),output=resolve(destination)
const dist=resolve(root,'dist')
const digest=async name=>createHash('sha256').update(await readFile(join(root,name))).digest('hex')
const build={offline:await digest('Buka-GreenOS.html'),static:await digest('dist/index.html')}
const offline=pathToFileURL(join(root,'Buka-GreenOS.html')).href
const headers=JSON.parse(await readFile(join(root,'hosting-headers.json'),'utf8'))
const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json',
  '.png':'image/png','.jpg':'image/jpeg','.glb':'model/gltf-binary','.pdf':'application/pdf',
  '.woff':'font/woff','.woff2':'font/woff2','.gz':'application/gzip'}

const server=createServer(async (request,response)=>{
  try{
    const path=new URL(request.url,'http://localhost').pathname
    const file=resolve(dist,'.'+(path==='/'?'/index.html':decodeURIComponent(path)))
    if(!file.startsWith(dist+sep))throw Error('Outside static root')
    const body=await readFile(file)
    response.writeHead(200,{...headers,'Content-Type':types[extname(file)]??'application/octet-stream'})
    response.end(request.method==='HEAD'?undefined:body)
  }catch{
    if(!response.headersSent)response.writeHead(404)
    response.end()
  }
})
await new Promise((listening,fail)=>{
  server.once('error',fail)
  server.listen(0,'127.0.0.1',listening)
})
const site='http://127.0.0.1:'+server.address().port+'/'
const endpoint=(base,view,lang='en')=>base+'?view='+view+'&lang='+lang
const cases=[
  ['workspace-offline','smoke.mjs',[],{GREENOS_SMOKE_URL:offline}],
  ['workspace-static','smoke.mjs',[],{GREENOS_SMOKE_URL:site}],
  ['edge-clock-offline','edgeBrowser.mjs'],
  ['edge-clock-static','edgeBrowser.mjs',[],{GREENOS_EDGE_URL:endpoint(site,'path')}],
  ['integrated-offline','integratedAlphaBrowser.mjs'],
  ['integrated-static','integratedAlphaBrowser.mjs',['--static']],
  ['manufacturing-offline','manufacturingBrowser.mjs'],
  ['manufacturing-static','manufacturingBrowser.mjs',['--static']],
  ['setup-offline','setupBrowser.mjs'],
  ['setup-static','setupBrowser.mjs',['--static']],
  ['cnc-offline','cncBrowser.mjs'],
  ['cnc-static','cncBrowser.mjs',[],{GREENOS_CNC_URL:endpoint(site,'cnc')}],
  ['schedule-offline','scheduleBrowser.mjs'],
  ['schedule-static','scheduleBrowser.mjs',[],{SCHEDULE_TEST_URL:site}],
  ['nesting-offline','nestingBrowser.mjs'],
  ['nesting-static','nestingBrowser.mjs',[],{GREENOS_NESTING_URL:endpoint(site,'circular')}],
  ['visuals-offline','industrialBrowser.mjs'],
  ['visuals-static','industrialBrowser.mjs',[],{GREENOS_VISUAL_URL:endpoint(site,'path')}],
  ['language-startup','localeBrowser.mjs'],
  ['design-offline','designBrowser.mjs'],
  ['design-static','designBrowser.mjs',['--static']],
  ['design-gdt','designGdtBrowser.mjs'],
  ['composite-vector','designGdtCompositeBrowser.mjs'],
  ['composite-ocr','designGdtCompositeBrowser.mjs',['--ocr','--static']],
  ['datum-vector','designDatumBrowser.mjs',['--original']],
  ['datum-ocr','designDatumBrowser.mjs',['--scan']],
  ['datum-tilt-mismatch','designDatumBrowser.mjs',['--original','--upload','--static','--tilted']],
  ['datum-ctc-vector','designDatumBrowser.mjs',['--ctc03','--original']],
  ['datum-ctc-ocr','designDatumBrowser.mjs',['--ctc03','--scan']],
  ['datum-geometry-only','designDatumBrowser.mjs',['--ctc03','--scan','--geometry-only']],
  ['model-offline','designAlphaBrowser.mjs',['--offline']],
  ['model-static','designAlphaBrowser.mjs'],
  ['economics-offline','benchmarks/alpha/capture-event-reports.mjs',[join(output,'events-offline'),'offline']],
  ['economics-static','benchmarks/alpha/capture-event-reports.mjs',[join(output,'events-static'),'static']],
]
const selected=cases.filter(([id])=>!requested.length||requested.includes(id))
try{
  if(requested.some(id=>!cases.some(([name])=>id===name)))throw Error('Unknown case ID')
  await mkdir(output,{recursive:true})
  async function run([id,script,args=[],overrides={}]){
    const cwd=join(output,id)
    await mkdir(cwd,{recursive:true})
    const manufacturing=script==='manufacturingBrowser.mjs'
    const eventDir=join(output,id.endsWith('-static')?'events-static':'events-offline')
    if(manufacturing)await mkdir(eventDir,{recursive:true})
    const started=Date.now()
    const parts=[]
    const child=spawn(process.execPath,[join(root,script),...args],{cwd,windowsHide:true,
      env:{...process.env,REFORGE_ALPHA_EVIDENCE_DIR:cwd,
        ...(manufacturing?{REFORGE_CAPP_EVIDENCE:join(cwd,'capp.json'),REFORGE_EVENT_EXPORT_DIR:eventDir}:{}),...overrides}})
    child.stdout.on('data',data=>parts.push(data))
    child.stderr.on('data',data=>parts.push(data))
    const timer=setTimeout(()=>child.kill(),240_000)
    const exit=await new Promise(done=>{
      child.once('close',(code,signal)=>done({code,signal}))
      child.once('error',error=>done({code:null,error:error.message}))
    })
    clearTimeout(timer)
    const passed=exit.code===0
    await writeFile(join(cwd,'browser.log'),Buffer.concat(parts))
    console.log((passed?'PASS ':'FAIL ')+id)
    return {id,script,args,log:id+'/browser.log',passed,seconds:Math.round((Date.now()-started)/1000),...exit}
  }
  const results=[]
  // Avoid contention between OCR and software WebGL browser runs.
  for(let i=0;i<selected.length;i+=2)results.push(...await Promise.all(selected.slice(i,i+2).map(run)))
  const summary={build,node:process.version,count:results.length,passed:results.filter(row=>row.passed).length,results}
  await writeFile(join(output,'browser-matrix.json'),JSON.stringify(summary,null,2)+'\n')
  if(summary.passed!==summary.count)process.exitCode=1
}finally{server.close()}
