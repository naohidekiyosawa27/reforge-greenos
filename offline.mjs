import {cpSync,readdirSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
const root=resolve('dist')
let html=readFileSync(resolve(root,'index.html'),'utf8')
html=html.replace(/<script[^>]+src="([^"]+)"[^>]*><\/script>/,(_,src)=>'<script type="module">'+readFileSync(resolve(root,src),'utf8').replace(/<\/script/gi,'<\\/script')+'</script>')
html=html.replace(/<link[^>]+href="([^"]+\.css)"[^>]*>/,(_,src)=>{let css=readFileSync(resolve(root,src),'utf8').replace(/url\(([^)]+)\)/g,(full,url)=>{url=url.replace(/["']/g,'');if(url.startsWith('data:'))return full;return 'url(data:font/woff2;base64,'+readFileSync(resolve(dirname(resolve(root,src)),url)).toString('base64')+')'});return '<style>'+css+'</style>'})
html=html.replace(/(<img class="startup-logo" src=")([^"]+)(")/,(_,before,src,after)=>
  before+'data:image/jpeg;base64,'+readFileSync(resolve(root,src)).toString('base64')+after)
const visuals=Object.fromEntries(readdirSync(resolve(root,'industrial'))
  .filter(file=>/\.(jpg|png|glb)$/.test(file)).map(file=>{
    const mime=file.endsWith('.glb')?'model/gltf-binary':file.endsWith('.png')?'image/png':'image/jpeg'
    return [file,`data:${mime};base64,${readFileSync(resolve(root,'industrial',file)).toString('base64')}`]
  }))
const assets=readdirSync(resolve(root,'assets'))
const ocr=Object.fromEntries([
  ['worker',/^worker\.min-.*\.js$/],
  ['core',/^tesseract-core-lstm\.wasm-.*\.js$/],
].map(([key,pattern])=>{
  const file=assets.find(name=>pattern.test(name))
  if(!file)throw Error('Missing OCR build asset: '+key)
  return [key,readFileSync(resolve(root,'assets',file)).toString('base64')]
}))
ocr.language=readFileSync(resolve(root,'assets','ocr','eng.traineddata.gz')).toString('base64')
const datumSamples=Object.fromEntries([
  ['original',/^FTC-08-[A-Za-z0-9_-]{8}\.pdf$/],
  ['scan',/^FTC-08-raster-[A-Za-z0-9_-]{8}\.pdf$/],
  ['step',/^FTC-08-[A-Za-z0-9_-]{8}\.step$/],
].map(([key,pattern])=>{
  const file=assets.find(name=>pattern.test(name))
  if(!file)throw Error('Missing NIST datum sample: '+key)
  return [key,readFileSync(resolve(root,'assets',file)).toString('base64')]
}))
html=html.replace('</body>',`<script type="application/json" id="industrial-visuals-data">${JSON.stringify(visuals)}</script><script type="application/json" id="design-ocr-assets">${JSON.stringify(ocr)}</script><script type="application/json" id="nist-datum-sample-assets">${JSON.stringify(datumSamples)}</script></body>`)
writeFileSync('Buka-GreenOS.html',html)
cpSync('THIRD-PARTY.txt',resolve(root,'THIRD-PARTY.txt'))
cpSync('design-licenses',resolve(root,'design-licenses'),{recursive:true})
cpSync('ml/final-alpha/step/MFCAD-LICENSE.txt',resolve(root,'design-licenses','MFCAD-LICENSE.txt'))
cpSync('ml/final-alpha/CADSY-LICENSE.txt',resolve(root,'design-licenses','CADSY-LICENSE.txt'))
cpSync('node_modules/tesseract.js/LICENSE.md',resolve(root,'design-licenses','Tesseract.js-LICENSE.md'))
cpSync('node_modules/tesseract.js-core/LICENSE',resolve(root,'design-licenses','Tesseract-core-LICENSE.txt'))
const headers=JSON.parse(readFileSync('hosting-headers.json','utf8'))
writeFileSync(resolve(root,'_headers'),'/*\n'+Object.entries(headers).map(([name,value])=>'  '+name+': '+value).join('\n')+'\n')

