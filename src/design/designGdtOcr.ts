import {createWorker,OEM,PSM,type Worker as OcrWorker} from 'tesseract.js'
import workerAsset from '../../node_modules/tesseract.js/dist/worker.min.js?url&no-inline'
import coreAsset from '../../node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js?url&no-inline'
import languageAsset from '../../node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url&no-inline'
import type {Annotation,Bounds2} from './designContracts'
import {isDiameterGlyph} from './designGdtShapes'
import type {DatumBox} from './designGdtTypes'

type Assets={worker:string;core:string;language:string}
const decode=(data:string)=>Uint8Array.from(atob(data),char=>char.charCodeAt(0))

function diameterEnd(canvas:HTMLCanvasElement,left:number,top:number,right:number,bottom:number){
  const context=canvas.getContext('2d')!
  const width=right-left,height=bottom-top
  if(width<7||width>230||height<6||height>120)return null
  const {data}=context.getImageData(left,top,width,height)
  const ink=(x:number,y:number)=>data[(y*width+x)*4]<172
  const hasInk=(x:number)=>Array.from({length:height},(_,i)=>i).some(y=>ink(x,y))
  let start=0
  while(start<width&&!hasInk(start))start++
  let end=start
  while(end<width&&hasInk(end))end++
  if(end+4>=width)return null
  let low=height,high=0
  for(let x=start;x<end;x++)for(let y=0;y<height;y++)if(ink(x,y)){low=Math.min(low,y);high=Math.max(high,y+1)}
  return isDiameterGlyph(end-start,high-low,(x,y)=>ink(start+x,low+y))?left+end:null
}

function singleDatumGlyph(canvas:HTMLCanvasElement){
  const {width,height}=canvas
  const {data}=canvas.getContext('2d')!.getImageData(0,0,width,height)
  let cols=0,groups=0,active=false,top=height,bottom=0
  for(let x=0;x<width;x++){
    let ink=false
    for(let y=0;y<height;y++)if(data[(y*width+x)*4]<165){
      ink=true;top=Math.min(top,y);bottom=Math.max(bottom,y+1)
    }
    if(ink){cols++;if(!active)groups++}
    active=ink
  }
  return groups===1&&cols>=4&&cols<=1.12*(bottom-top)
}

export function localDrawingOcr(signal:AbortSignal){
  let engine:Promise<OcrWorker>|null=null
  let active:OcrWorker|null=null
  let disposed=false
  const urls:string[]=[]
  function dispose(){
    disposed=true
    if(active)void active.terminate()
    for(const url of urls)URL.revokeObjectURL(url)
  }
  async function initialize(){
    signal.throwIfAborted()
    const embedded=document.getElementById('design-ocr-assets')?.textContent
    const assets=embedded?JSON.parse(embedded) as Assets:null
    // A file:// page has an opaque origin. Load both scripts in the same worker
    // so the OCR worker never has to import a second, opaque-origin Blob.
    const localLangPath='https://reforge-ocr.invalid/'
    const offlineLoader=assets?`
      const drawingOcrFetch = self.fetch.bind(self);
      self.fetch = (url, options) => url === ${JSON.stringify(localLangPath+'eng.traineddata.gz')}
        ? Promise.resolve(new Response(Uint8Array.from(atob(${JSON.stringify(assets.language)}), c => c.charCodeAt(0))))
        : drawingOcrFetch(url, options);
    `:''
    const workerPath=assets?URL.createObjectURL(new Blob([offlineLoader,decode(assets.core),'\n',decode(assets.worker)],{type:'text/javascript'})):workerAsset
    if(assets)urls.push(workerPath)
    const langPath=assets?localLangPath:new URL('.',new URL(languageAsset,location.href)).href
    let errorHandler:(error:unknown)=>void=()=>{}
    const failed=new Promise<never>((_,reject)=>{errorHandler=error=>reject(Error(String(error)))})
    const worker=await Promise.race([failed,createWorker('eng',OEM.LSTM_ONLY,{
      workerPath,corePath:assets?workerPath+'#core.js':coreAsset,langPath,workerBlobURL:false,cacheMethod:'none',errorHandler,
    })])
    if(disposed||signal.aborted){void worker.terminate();throw new DOMException('OCR closed','AbortError')}
    active=worker
    return worker
  }
  async function withBudget<T>(work:()=>Promise<T>,budget:number,operation:string):Promise<T>{
    signal.throwIfAborted()
    if(disposed)throw Error('OCR worker is closed.')
    let timer:ReturnType<typeof setTimeout>|undefined
    let cancel:()=>void=()=>{}
    try{
      return await Promise.race([work(),new Promise<never>((_,reject)=>{
        timer=setTimeout(()=>{dispose();reject(Error(operation+' exceeded its local OCR time budget.'))},budget)
        cancel=()=>{dispose();reject(signal.reason)}
        signal.addEventListener('abort',cancel,{once:true})
      })])
    }finally{clearTimeout(timer);signal.removeEventListener('abort',cancel)}
  }
  const worker=()=>engine??=initialize()
  const crop=document.createElement('canvas')
  function recognize(ocr:OcrWorker,canvas:HTMLCanvasElement,output?:Parameters<OcrWorker['recognize']>[2]){
    signal.throwIfAborted()
    if(disposed)throw Error('OCR worker is closed.')
    // Encode before dispatch. Tesseract's asynchronous canvas loader can finish
    // after cancellation and try to send the result to a terminated worker.
    return ocr.recognize(canvas.toDataURL('image/png'),{},output)
  }
  function prepareCrop(canvas:HTMLCanvasElement,x:number,y:number,width:number,height:number){
    const scale=Math.max(1,72/height)
    crop.width=Math.ceil(width*scale)+32;crop.height=Math.ceil(height*scale)+28
    const context=crop.getContext('2d')!
    context.fillStyle='white'
    context.fillRect(0,0,crop.width,crop.height)
    context.drawImage(canvas,x,y,width,height,16,14,width*scale,height*scale)
  }
  return {
    dispose,
    async readDatumSymbols(canvas:HTMLCanvasElement,boxes:DatumBox[]){
      return withBudget(async()=>{
        const ocr=await worker()
        const result:(string|null)[]=[]
        for(const {quad} of boxes){
          signal.throwIfAborted()
          const points=quad.map(([x,y])=>[x*canvas.width,y*canvas.height])
          const candidates:{label:string;score:number}[]=[]
          for(const offset of [0,1,3]){
            const [x0,y0]=points[offset],[x1,y1]=points[(offset+1)%4],[x3,y3]=points[(offset+3)%4]
            const ux=x1-x0,uy=y1-y0,vx=x3-x0,vy=y3-y0,det=ux*vy-uy*vx
            if(Math.abs(det)<22||(offset!==0&&(ux<Math.hypot(ux,uy)*.28||vy<Math.hypot(vx,vy)*.28)))continue
            crop.width=116;crop.height=116
            const context=crop.getContext('2d')!
            context.fillStyle='white'
            context.fillRect(0,0,116,116)
            context.save()
            context.beginPath()
            context.rect(20,20,76,76)
            context.clip()
            // Rectify the symbol's parallelogram while excluding the frame and leader.
            const a=100*vy/det,b=-100*uy/det,c=-100*vx/det,d=100*ux/det
            context.setTransform(a,b,c,d,8-a*x0-c*y0,8-b*x0-d*y0)
            context.drawImage(canvas,0,0)
            context.restore()
            if(!singleDatumGlyph(crop))continue
            const whitelist='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
            const readLabel=({text,confidence}:Awaited<ReturnType<OcrWorker['recognize']>>['data'])=>{
              const token=text.trim().toUpperCase()
              if(/^[A-Z]$/.test(token))return {label:token,score:confidence}
              // An isolated outlined glyph can be segmented into overlapping copies.
              if(/^([A-Z])\1$/.test(token))return {label:token[0],score:confidence-5}
            }
            await ocr.setParameters({tessedit_pageseg_mode:PSM.SINGLE_CHAR,tessedit_char_whitelist:whitelist})
            let reading=readLabel((await recognize(ocr,crop)).data)
            if(!reading||reading.score<72){
              // Blue vector lettering can be faint after affine resampling.
              const pixels=context.getImageData(0,0,crop.width,crop.height)
              for(let i=0;i<pixels.data.length;i+=4){
                const color=pixels.data[i]<165?0:255
                pixels.data[i]=color;pixels.data[i+1]=color;pixels.data[i+2]=color
              }
              context.putImageData(pixels,0,0)
              const contrast=readLabel((await recognize(ocr,crop)).data)
              if(contrast&&(!reading||contrast.score>reading.score))reading=contrast
            }
            if(!reading||reading.score<65){
              await ocr.setParameters({tessedit_pageseg_mode:PSM.SINGLE_WORD})
              const retry=readLabel((await recognize(ocr,crop)).data)
              if(retry&&(!reading||retry.score>reading.score))reading=retry
            }
            if(reading&&reading.score>=58)candidates.push(reading)
            if(offset===0&&candidates[0]?.score>=88)break
          }
          candidates.sort((a,b)=>b.score-a.score)
          const [best]=candidates,competing=candidates.find(c=>c.label!==best.label)
          result.push(best&&(!competing||best.score-competing.score>=9)?best.label:null)
        }
        return result
      },30000,'Datum symbol reading')
    },
    async scanPage(canvas:HTMLCanvasElement,page:number,sourceId:string):Promise<Annotation[]>{
      return withBudget(async()=>{
        const ocr=await worker()
        await ocr.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT,tessedit_char_whitelist:''})
        const {data}=await recognize(ocr,canvas,{text:false,blocks:true})
        const text=data.blocks?.flatMap(block=>block.paragraphs.flatMap(p=>p.lines))??[]
        const result:Annotation[]=[]
        const add=(raw:string,{x0,y0,x1,y1}:typeof text[number]['bbox'])=>result.push({
          id:`PDF-OCR-${page}-${result.length+1}`,sourceId,page,
          box:[x0/canvas.width,y0/canvas.height,(x1-x0)/canvas.width,(y1-y0)/canvas.height],
          raw:raw.trim().slice(0,500),method:'ocr',type:'OCR text',confidence:null,viewId:null,
        })
        let nominalChecks=0
        for(const line of text){
          const raw=line.text.trim()
          if(!raw)continue
          if(line.confidence>=78&&/[a-z0-9]/i.test(raw)||line.confidence>=65&&/\bUNITS?\s*[:=]?\s*(?:mm|inches|in)\b/i.test(raw))add(raw,line.bbox)
          if(nominalChecks>=16||/[Ø⌀∅]/u.test(raw))continue
          for(const [i,word] of line.words.entries()){
            if(!/^\d+(?:[.,]\d+)?$/.test(word.text))continue
            const {x0,y0,x1,y1}=word.bbox
            const before=line.words[i-1]
            const left=Math.max(before?.bbox.x1??0,x0-(y1-y0),0)
            const start=diameterEnd(canvas,left,y0,x1,y1)
            if(start===null)continue
            nominalChecks++
            prepareCrop(canvas,start,y0-2,x1-start+2,y1-y0+4)
            await ocr.setParameters({tessedit_pageseg_mode:PSM.SINGLE_WORD,tessedit_char_whitelist:'0123456789.,'})
            const check=(await recognize(ocr,crop)).data
            if(check.confidence>=68&&check.text.trim()===word.text){
              const quantity=before&&/^\d+[x×]$/i.test(before.text)?before.text+' ':''
              add(quantity+'Ø'+word.text,{x0:quantity?before.bbox.x0:left,y0,x1,y1})
            }
          }
        }
        return result
      },40000,'Full-page text reading')
    },
    async readCells(canvas:HTMLCanvasElement,cells:{box:Bounds2;mode:'tolerance'|'datum'}[]){
      return withBudget(async()=>{
        const ocr=await worker(),read:(string|null)[]=[]
        for(const {box:[x,y,w,h],mode} of cells){
          signal.throwIfAborted()
          prepareCrop(canvas,x*canvas.width,y*canvas.height,w*canvas.width,h*canvas.height)
          const single=mode==='datum'&&singleDatumGlyph(crop)
          await ocr.setParameters({tessedit_pageseg_mode:single?PSM.SINGLE_CHAR:mode==='datum'?PSM.SINGLE_WORD:PSM.SINGLE_LINE,
            tessedit_char_whitelist:mode==='tolerance'?'0123456789.,Ø⌀∅DIA()MLSⓂⓁⓈ ': 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-()ⓂⓁⓈ '})
          let {data}=await recognize(ocr,crop)
          if(single&&(data.confidence<65||!data.text.trim())){
            await ocr.setParameters({tessedit_pageseg_mode:PSM.SINGLE_WORD})
            data=(await recognize(ocr,crop)).data
          }
          let token=(mode==='datum'?data.text.toUpperCase():data.text).trim().replace(/\s+/g,' ')
          if(single&&/^([A-Z])\1$/.test(token))token=token[0]
          read.push(data.confidence>=65&&token?token:null)
        }
        return read
      },26000,'GD&T cell reading')
    },
  }
}
