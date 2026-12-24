import {AnnotationMode, type PDFPageProxy} from 'pdfjs-dist'
import type {Annotation, Bounds2} from './designContracts'
import {declaredDrawingUnits} from './designImport'
import type {PdfDrawing} from './designPdf'
import type {DatumBox,DrawingPoint,GdtFrame} from './designGdtTypes'
import type {RasterGdtFrame} from './designGdtRaster'
import {localDrawingOcr} from './designGdtOcr'
import {gdtCellModelId} from './designGdtCellModel'
import {findLeaderTarget,pdfLeaders} from './designGdtLeader'
import {parseGdtText,vectorGdtFrames} from './designGdtVector'
import GdtWorker from './designGdt.worker?worker&inline'

export type GdtScanResult={frames:GdtFrame[];pages:number;imageFailures:number[];ocrPages:number[];ocrFailures:number[];
  ocrAnnotations:Annotation[];datumSymbols:Annotation[];truncated:boolean}
const center=(b:Bounds2):[number,number]=>[b[0]+b[2]/2,b[1]+b[3]/2]
function inside([x,y]:[number,number],box:Bounds2,pad=0){
  return x>=box[0]-pad&&x<=box[0]+box[2]+pad&&y>=box[1]-pad&&y<=box[1]+box[3]+pad
}

function inspectImage(worker:Worker,image:ImageData,signal:AbortSignal,localized=false):Promise<{frames:RasterGdtFrame[];datumBoxes:DatumBox[]}>{
  signal.throwIfAborted()
  return new Promise((resolve,reject)=>{
    const cleanup=()=>{clearTimeout(timer);worker.onmessage=null;worker.onerror=null;signal.removeEventListener('abort',cancel)}
    const cancel=()=>{cleanup();reject(signal.reason)}
    const timer=setTimeout(()=>{cleanup();reject(Error('Image analysis exceeded the page budget.'))},12000)
    worker.onmessage=({data}:{data:{frames?:RasterGdtFrame[];datumBoxes?:DatumBox[];error?:string}})=>{
      cleanup();if(data.frames)resolve({frames:data.frames,datumBoxes:data.datumBoxes??[]});else reject(Error(data.error??'Image analysis failed.'))
    }
    worker.onerror=()=>{cleanup();reject(Error('GD&T image worker failed.'))}
    signal.addEventListener('abort',cancel,{once:true})
    worker.postMessage({pixels:image.data,width:image.width,height:image.height,localized},[image.data.buffer])
  })
}

async function rasterPage(page:PDFPageProxy,canvas:HTMLCanvasElement,context:CanvasRenderingContext2D,signal:AbortSignal,maxSide:number){
  const natural=page.getViewport({scale:1})
  const viewport=page.getViewport({scale:Math.min(3,maxSide/Math.max(natural.width,natural.height))})
  canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height)
  const render=page.render({canvas,viewport,annotationMode:AnnotationMode.DISABLE,background:'#ffffff'})
  const cancel=()=>render.cancel()
  signal.addEventListener('abort',cancel,{once:true})
  try{await render.promise;signal.throwIfAborted();return context.getImageData(0,0,canvas.width,canvas.height)}
  finally{signal.removeEventListener('abort',cancel)}
}

const datumPattern=/^[A-Z]{1,2}(?:\s*-\s*[A-Z]{1,2})?(?:\s*(?:Ⓜ|Ⓛ|Ⓢ|\([MLS]\)|MMC|LMC|RFS))?$/u
const toleranceEvidence=(value:string)=>{
  const parsed=parseGdtText('position | '+value,true)
  return !!parsed&&parsed.tolerance!==null&&!parsed.datumRefs.length&&!parsed.notes.some(n=>n.startsWith('Unparsed'))
}
type CellReads=Map<RasterGdtFrame,(string|null)[]>

function readStackRows(drawing:PdfDrawing,page:number,text:Annotation[],raster:RasterGdtFrame[],ocr:CellReads,localized=false):GdtFrame[]{
  const groups=new Map<string,RasterGdtFrame[]>()
  for(const image of raster){
    if(!image.stack)continue
    const key=image.stack.box.join(',')
    const group=groups.get(key)??[]
    group.push(image);groups.set(key,group)
  }
  const output:GdtFrame[]=[]
  const cellText=(box:Bounds2)=>text.filter(a=>inside(center(a.box),box))
    .sort((a,b)=>a.box[0]-b.box[0]).map(a=>a.raw).join(' ')
    .replace(/[\uE000-\uF8FF\uFFFD]/g,' ').trim()
  for(const [groupIndex,group] of [...groups.values()].entries()){
    const stack=group[0].stack!
    if(group.length!==stack.total||new Set(group.map(f=>f.stack!.row)).size!==stack.total||
      output.some(f=>inside(center(stack.symbolBox),f.stack!.box)))continue
    const symbolText=cellText(stack.symbolBox)
    const nativeSymbol=parseGdtText(symbolText,true)
    const characteristic=nativeSymbol?.characteristic??group[0].characteristic
    const parse=(value:string)=>parseGdtText(`${characteristic??'position'} | ${value}`,true)!
    const rows=group.map(image=>{
      const {row,total,box,cells,values,learned,inkDiameter}=image.stack!
      const native=cells.map(cellText)
      const fromNative=[toleranceEvidence(native[0])]
      native.slice(1).forEach(value=>fromNative.push(datumPattern.test(value)&&parse(`1 | ${value}`).datumRefs.length===1))
      const read=ocr.get(image)??[]
      const usedColumns:number[]=[]
      let disagreement=false
      const tokens=native.map((value,index)=>{
        if(fromNative[index])return value
        if(localized&&read[index]&&learned[index]){
          const observed=index===0?parse(read[index]!).tolerance:parse(`1 | ${read[index]}`).datumRefs[0]
          const predicted=index===0?parse(learned[index]!).tolerance:parse(`1 | ${learned[index]}`).datumRefs[0]
          if(observed!==predicted){disagreement=true;return null}
        }
        if(read[index]&&!(localized&&index===0&&learned[index]?.includes('Ⓜ')&&
          parse(read[index]!).tolerance===parse(learned[index]!).tolerance))return read[index]
        if(learned[index]){usedColumns.push(index);return learned[index]}
        return values[index]
      })
      if(inkDiameter&&tokens[0]&&/^\s*[\d.,]/.test(tokens[0]))tokens[0]='⌀ '+tokens[0]
      const parsed=parse(tokens[0]??'')
      const datumRefs:string[]=[],modifierTokens=[...parsed.modifierTokens]
      for(const datum of tokens.slice(1)){
        if(!datum)continue
        const ref=parse(`1 | ${datum}`)
        datumRefs.push(...ref.datumRefs);modifierTokens.push(...ref.modifierTokens)
      }
      const fromVector=!!nativeSymbol&&fromNative.every(Boolean)
      const unresolved=!characteristic||tokens.some(v=>!v)
      const id=`GDT-STACK-${page}-${groupIndex+1}`
      return {...parsed,characteristic,kind:characteristic?parsed.kind:'unsupported-fcf',datumRefs,modifierTokens,
        notes:[...parsed.notes,...(unresolved?['One or more cells are unresolved.']:[]),
          ...(disagreement?['OCR and the learned cell reader disagree. Check the selected frame.']:[]),
          ...(!fromVector?['Image-based reading requires confirmation.']:[])],
        source:fromVector?'vector':'image',
        stack:{id,box,row,total},
        cellModel:{id:gdtCellModelId,candidates:learned,usedColumns},
        annotation:{id:`${id}-${row}`,sourceId:drawing.source.id,raw:[symbolText||characteristic||'?',...tokens.map(v=>v??'?')].join(' | '),
          method:fromVector?'vector':read.some(Boolean)?'ocr':'raster-model',type:'GD&T frame',box:image.box,page,confidence:null,viewId:null},
      } satisfies GdtFrame
    })
    // Rectangular cells alone can also be a table. Require a readable control
    // and tolerance before replacing the independent text/image detections.
    if(characteristic&&rows.some(row=>row.tolerance!==null))output.push(...rows)
  }
  return output
}

function mergePage(drawing:PdfDrawing,page:number,vector:GdtFrame[],text:Annotation[],raster:RasterGdtFrame[],ocr:CellReads,localized=false){
  const stacked=readStackRows(drawing,page,text,raster,ocr,localized)
  const isStackCell=(box:Bounds2)=>stacked.some(row=>inside(center(box),row.stack!.box))
  const all=[...vector.filter(frame=>!isStackCell(frame.annotation.box)),...stacked]
  for(const [index,image] of raster.entries()){
    if(image.stack||isStackCell(image.box))continue
    const existing=all.find(frame=>inside(center(frame.annotation.box),image.box,.0015))
    if(existing){existing.annotation={...existing.annotation,box:image.box};continue}
    const nearby=text.filter(a=>inside(center(a.box),image.box,.0008)).sort((a,b)=>a.box[0]-b.box[0])
    const nativeText=nearby.map(a=>a.raw).join(' ').replace(/[\uE000-\uF8FF\uFFFD]/g,' ').trim()
    const native=nativeText?parseGdtText(nativeText,true):null
    const combined=image.characteristic&&nativeText?parseGdtText(`${image.characteristic} | ${nativeText}`,true):null
    const reads=ocr.get(image)??[]
    const rawTolerance=reads[0]??image.toleranceText
    const count=(image.valueBoxes?.length??1)-1
    const imageDatums=Array.from({length:count},(_,i)=>reads[i+1]??(i===0?image.datumRefs[0]:null)).filter(d=>d!==null)
    const imageText=image.characteristic?[image.characteristic,rawTolerance,...imageDatums].filter(Boolean).join(' | '):''
    const parsedImage=imageText?parseGdtText(imageText,true):null
    const parsed=native?.tolerance!==null&&native?.tolerance!==undefined?native
      :combined?.tolerance!==null&&combined?.tolerance!==undefined?combined:parsedImage??native
    const fromVector=parsed!==null&&parsed===native&&(parsed.tolerance!==null||!image.toleranceText)
    const raw=fromVector?nativeText:[reads.some(Boolean)?imageText:image.raw||imageText,nativeText!==imageText?nativeText:''].filter(Boolean).join(' · ')
      ||'Unresolved boxed frame'
    const imageValue=rawTolerance?parseGdtText('position | '+rawTolerance,true)?.tolerance??NaN:NaN
    const tolerance=parsed?.tolerance??(Number.isFinite(imageValue)&&imageValue>0?imageValue:null)
    const zone=parsed?.zone??(tolerance===null?null:image.toleranceText?.startsWith('⌀')?'diameter':'plain')
    const datumRefs=fromVector?parsed?.datumRefs??[]:parsed?.datumRefs.length?parsed.datumRefs:imageDatums
    all.push({characteristic:parsed?.characteristic??null,kind:parsed?.kind??'unsupported-fcf',
      tolerance,zone,datumRefs,modifierTokens:parsed?.modifierTokens??[],
      unit:parsed?.unit,
      notes:[...(parsed?.notes??[]),...(!fromVector?['Image-based reading requires confirmation.']:[]),
        ...(!image.complete&&(!tolerance||imageDatums.length!==count)&&!native?.tolerance&&!combined?.tolerance?['One or more cells are unresolved.']:[])],
      source:fromVector?'vector':'image',annotation:{id:`GDT-IMG-${page}-${index+1}`,sourceId:drawing.source.id,
        raw,method:fromVector?'vector':reads.some(Boolean)?'ocr':'raster-model',type:'GD&T frame',box:image.box,page,confidence:null,viewId:null}})
  }
  return all.sort((a,b)=>a.annotation.box[1]-b.annotation.box[1]||a.annotation.box[0]-b.annotation.box[0])
}

export async function scanRectifiedFrame(drawing:PdfDrawing,pageNumber:number,corners:[DrawingPoint,DrawingPoint,DrawingPoint],
  signal:AbortSignal,key:string):Promise<GdtFrame[]>{
  const page=await drawing.doc.getPage(pageNumber)
  const raster=document.createElement('canvas')
  const source=raster.getContext('2d',{willReadFrequently:true})
  if(!source)throw Error('Drawing canvas unavailable.')
  const view=page.getViewport({scale:4})
  raster.width=Math.ceil(view.width);raster.height=Math.ceil(view.height)
  signal.throwIfAborted()
  const render=page.render({canvas:raster,viewport:view,annotationMode:AnnotationMode.DISABLE,background:'#ffffff'})
  const cancel=()=>render.cancel()
  signal.addEventListener('abort',cancel,{once:true})
  try{await render.promise;signal.throwIfAborted()}
  finally{signal.removeEventListener('abort',cancel)}
  const [[x0,y0],[x1,y1],[x2,y2]]=corners.map(([x,y])=>[x*raster.width,y*raster.height])
  const ux=x1-x0,uy=y1-y0,vx=x2-x0,vy=y2-y0
  const det=ux*vy-uy*vx
  const u=Math.hypot(ux,uy),v=Math.hypot(vx,vy)
  if(det<.35*u*v||u<24||v<12||u/raster.width>.75||v/raster.height>.65)
    throw Error('Choose the top-left, top-right and bottom-left frame corners in order.')
  const image=document.createElement('canvas')
  const pad=16,w=Math.min(1500,Math.max(200,Math.round(u*1.65))),h=Math.min(640,Math.max(65,Math.round(v*1.65)))
  image.width=w+pad*2;image.height=h+pad*2
  const context=image.getContext('2d',{willReadFrequently:true})
  if(!context)throw Error('Rectification canvas unavailable.')
  context.fillStyle='#ffffff';context.fillRect(0,0,image.width,image.height)
  context.save()
  context.beginPath();context.rect(pad-4,pad-4,w+8,h+8);context.clip()
  const a=w*vy/det,b=-h*uy/det,c=-w*vx/det,d=h*ux/det
  context.setTransform(a,b,c,d,pad-a*x0-c*y0,pad-b*x0-d*y0)
  context.drawImage(raster,0,0)
  context.restore()
  const worker=new GdtWorker()
  const ocr=localDrawingOcr(signal)
  try{
    const detected=await inspectImage(worker,context.getImageData(0,0,image.width,image.height),signal,true)
    const jobs=detected.frames.flatMap(frame=>frame.characteristic?(frame.valueBoxes??[]).map((box,index)=>({
      frame,index,box,mode:(index?'datum':'tolerance') as 'datum'|'tolerance',
    })):[]).slice(0,30)
    const reads=jobs.length?await ocr.readCells(image,jobs):[]
    const cells:CellReads=new Map()
    for(const [i,{frame,index,mode}] of jobs.entries()){
      const token=reads[i]
      if(!token||!(mode==='tolerance'?toleranceEvidence(token):datumPattern.test(token)))continue
      const row=cells.get(frame)??Array<string|null>(frame.valueBoxes!.length).fill(null)
      row[index]=token;cells.set(frame,row)
    }
    const mapBox=([x,y,width,height]:Bounds2):Bounds2=>{
      const sourcePoints=[[x,y],[x+width,y],[x,y+height],[x+width,y+height]].map(([s,t])=>{
        const u=(s*image.width-pad)/w,v=(t*image.height-pad)/h
        return [Math.max(0,Math.min(1,(x0+ux*u+vx*v)/raster.width)),Math.max(0,Math.min(1,(y0+uy*u+vy*v)/raster.height))]
      })
      const xs=sourcePoints.map(p=>p[0]),ys=sourcePoints.map(p=>p[1]),minX=Math.min(...xs),minY=Math.min(...ys)
      return [minX,minY,Math.max(...xs)-minX,Math.max(...ys)-minY]
    }
    return mergePage(drawing,pageNumber,[],[],detected.frames,cells,true).map((frame,i)=>({...frame,
      rectification:corners, target:undefined,stack:frame.stack?{...frame.stack,id:key+'-'+frame.stack.id,box:mapBox(frame.stack.box)}:undefined,
      annotation:{...frame.annotation,id:key+'-'+i,box:mapBox(frame.annotation.box)},
    }))
  }finally{worker.terminate();ocr.dispose();image.width=1;raster.width=1}
}

export async function scanPdfGdt(drawing:PdfDrawing,signal:AbortSignal,onPage:(done:number,total:number)=>void):Promise<GdtScanResult>{
  const result:GdtScanResult={frames:[],pages:drawing.doc.numPages,imageFailures:[],ocrAnnotations:[],datumSymbols:[],ocrPages:[],ocrFailures:[],truncated:false}
  const canvas=document.createElement('canvas')
  const context=canvas.getContext('2d',{willReadFrequently:true})
  const vector=vectorGdtFrames(drawing.annotations)
  let worker:Worker|null=null
  const session:{ocr:ReturnType<typeof localDrawingOcr>|null}={ocr:null}
  try{
    try{worker=new GdtWorker()}catch{worker=null}
    for(let pg=1;pg<=result.pages;pg++){
      signal.throwIfAborted()
      const page=await drawing.doc.getPage(pg)
      let image:RasterGdtFrame[]=[]
      let datumBoxes:DatumBox[]=[]
      try{
        if(!worker||!context)throw Error('Image worker is unavailable.')
        const read=await inspectImage(worker,await rasterPage(page,canvas,context,signal,2480),signal)
        image=read.frames
        datumBoxes=read.datumBoxes.filter(box=>!image.some(frame=>inside(center(box.box),frame.stack?.box??frame.box))).slice(0,36)
      }catch{
        signal.throwIfAborted()
        result.imageFailures.push(pg)
        worker?.terminate()
        try{worker=new GdtWorker()}catch{worker=null}
      }
      const text=drawing.annotations.filter(a=>a.page===pg)
      const scanText=drawing.emptyPages.includes(pg)&&!result.imageFailures.includes(pg)
      const cellReads:CellReads=new Map()
      let ocrText:Annotation[]=[]
      const jobs=image.flatMap(frame=>frame.characteristic&&(scanText||frame.stack)?(frame.valueBoxes??[]).flatMap((box,index)=>{
        if(text.some(a=>inside(center(a.box),box)))return []
        return [{frame,index,box,mode:(index?'datum':'tolerance') as 'datum'|'tolerance'}]
      }):[]).slice(0,40)
      let usedOcr=false,failedOcr=false
      async function runOcr<T>(work:(engine:ReturnType<typeof localDrawingOcr>)=>Promise<T>):Promise<T|undefined>{
        try{
          const engine=session.ocr??=localDrawingOcr(signal)
          const value=await work(engine)
          usedOcr=true
          return value
        }catch(error){
          signal.throwIfAborted()
          console.warn('Drawing OCR could not finish:',error)
          failedOcr=true
          session.ocr?.dispose();session.ocr=null
        }
      }
      if(datumBoxes.length){
        const labels=await runOcr(engine=>engine.readDatumSymbols(canvas,datumBoxes))
        for(const [index,box] of datumBoxes.entries()){
          const label=labels?.[index]
          if(!label)continue
          result.datumSymbols.push({id:`DATUM-${pg}-${index+1}`,sourceId:drawing.source.id,page:pg,
            box:box.box,raw:label,method:'ocr',type:'datum symbol',confidence:null,viewId:null})
        }
      }
      if(scanText){
        ocrText=await runOcr(engine=>engine.scanPage(canvas,pg,drawing.source.id))??[]
        result.ocrAnnotations.push(...ocrText)
      }
      if(jobs.length){
        const reads=await runOcr(engine=>engine.readCells(canvas,jobs))
        for(const [i,{frame,index,mode}] of jobs.entries()){
          const token=reads?.[i]
          if(!token||!(mode==='tolerance'?toleranceEvidence(token):datumPattern.test(token)))continue
          const cells=cellReads.get(frame)??Array<string|null>(frame.valueBoxes!.length).fill(null)
          cells[index]=token
          cellReads.set(frame,cells)
        }
      }
      if(usedOcr)result.ocrPages.push(pg)
      if(failedOcr)result.ocrFailures.push(pg)
      const frames=mergePage(drawing,pg,vector.filter(frame=>frame.annotation.page===pg),text,image,cellReads)
      const units=declaredDrawingUnits([...text,...ocrText].map(a=>a.raw))
      if(units.length===1)for(const frame of frames)frame.unit??=units[0]
      if(frames.length){
        try{
          const paths=await pdfLeaders(page,page.getViewport({scale:1}))
          const stackTargets=new Map<string,GdtFrame['target']>()
          for(const frame of frames){
            if(!frame.stack){frame.target=findLeaderTarget(frame.annotation.box,paths);continue}
            const {id,box}=frame.stack
            if(!stackTargets.has(id))stackTargets.set(id,findLeaderTarget(box,paths))
            frame.target=stackTargets.get(id)
          }
        }catch{signal.throwIfAborted()}
      }
      signal.throwIfAborted()
      if(result.frames.length+frames.length>1800)result.truncated=true
      result.frames.push(...frames.slice(0,1800-result.frames.length))
      onPage(pg,result.pages)
    }
    return result
  }finally{worker?.terminate();session.ocr?.dispose();canvas.width=1;canvas.height=1}
}
