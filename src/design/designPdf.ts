/// <reference types="vite/client" />
import {getDocument,PDFWorker,Util,version,type PDFDocumentProxy} from 'pdfjs-dist'
import PdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker&inline'
import {detectIdentity,sourceFile} from './designImport'
import type {Annotation,Bounds2,SourceFile} from './designContracts'

export type PdfDrawing={doc:PDFDocumentProxy;annotations:Annotation[];source:SourceFile;standard:string|null;emptyPages:number[];dispose:()=>void}
export async function readPdf(bytes:Uint8Array<ArrayBuffer>,name:string,signal:AbortSignal):Promise<PdfDrawing>{
  const source=await sourceFile('pdf',bytes,name,'pdfjs-dist@'+version)
  if(signal.aborted)throw new DOMException('Import cancelled','AbortError')
  const port=new PdfWorker()
  const worker=PDFWorker.create({port})
  const task=getDocument({data:bytes,worker,isEvalSupported:false,enableXfa:false,disableAutoFetch:true,disableStream:true,
    useWasm:false,useSystemFonts:true,useWorkerFetch:false,maxImageSize:24_000_000,stopAtErrors:true})
  let stopped=false
  const dispose=()=>{if(stopped)return;stopped=true;signal.removeEventListener('abort',dispose);port.terminate();worker.destroy();void task.destroy().catch(()=>{})}
  const timeout=setTimeout(dispose,45000)
  signal.addEventListener('abort',dispose,{once:true})
  try{
    const doc=await task.promise
    if(doc.numPages>120)throw Error('PDF page limit is 120.')
    const annotations:Annotation[]=[],emptyPages:number[]=[]
    for(let pg=1;pg<=doc.numPages;pg++){
      signal.throwIfAborted()
      const page=await doc.getPage(pg), view=page.getViewport({scale:1})
      if(view.width*view.height>20_000_000)throw Error('PDF page is too large to render.')
      const contents=await page.getTextContent({disableNormalization:false})
      const start=annotations.length
      for(const item of contents.items){
        if(!('str' in item)||!item.str.trim())continue
        if(annotations.length>=50000)throw Error('PDF text span limit exceeded.')
        const transform=Util.transform(view.transform,item.transform)
        const height=Math.hypot(transform[2],transform[3])||item.height||1
        const width=item.width||height*.5
        const theta=Math.atan2(transform[1],transform[0]), cos=Math.cos(theta),sin=Math.sin(theta)
        const x=transform[4],y=transform[5]
        const dx=[0,width*cos,height*sin,width*cos+height*sin]
        const dy=[0,width*sin,-height*cos,width*sin-height*cos]
        const box:Bounds2=[(x+Math.min(...dx))/view.width,(y+Math.min(...dy))/view.height,
          (Math.max(...dx)-Math.min(...dx))/view.width,(Math.max(...dy)-Math.min(...dy))/view.height]
        if(box.every(Number.isFinite))
          annotations.push({id:'PDF-'+pg+'-'+(annotations.length-start+1),sourceId:source.id,page:pg,box,raw:item.str.slice(0,2000),
            method:'vector',type:'vector text',confidence:null,viewId:null})
      }
      if(annotations.length===start)emptyPages.push(pg)
    }
    const identity=detectIdentity(annotations.map(a=>a.raw))
    source.originalUnits=identity.unit;source.transform.scaleToMm=identity.unit==='in'?25.4:identity.unit==='mm'?1:null
    source.partNumber=identity.part;source.revision=identity.rev;source.pageCount=doc.numPages
    if(emptyPages.length)source.warnings.push('No usable vector text on pages '+emptyPages.join(', ')+'. Image recognition covers a limited boxed-frame subset.')
    return {doc,annotations,source,standard:identity.standard,emptyPages,dispose}
  }catch(error){dispose();throw error}finally{clearTimeout(timeout)}
}
