import {useInterfaceText} from '../app/locale'
import {useEffect,useRef,useState} from 'react'
import {AnnotationMode,type RenderTask} from 'pdfjs-dist'
import {Hand,Minus,Plus,ScanLine} from 'lucide-react'
import type {Annotation,Bounds2} from './designContracts'
import type {DxfSheet} from './designImport'
import type {PdfDrawing} from './designPdf'
import type {DrawingPoint} from './designGdtTypes'

type Props={pdf:PdfDrawing|null;dxf:DxfSheet|null;annotations:Annotation[];selected:Set<string>;page:number;setPage:(page:number)=>void;
  onSelect:(a:Annotation)=>void;onBox:(box:Bounds2)=>void;onPoint?:(point:DrawingPoint)=>void;markers?:(DrawingPoint|null)[]}
export function DesignDrawing({pdf,dxf,annotations,selected,page,setPage,onSelect,onBox,onPoint,markers}:Props){
  const ui=useInterfaceText()

  const [zoom,Z]=useState(1),[mode,M]=useState<'pan'|'box'>('pan'),[size,S]=useState<[number,number]>([612,792]),[err,E]=useState('')
  const [draft,D]=useState<Bounds2|null>(null),[layer,L]=useState('')
  const scroll=useRef<HTMLDivElement>(null),surface=useRef<HTMLDivElement>(null),canvas=useRef<HTMLCanvasElement>(null)
  const drag=useRef<{x:number;y:number;left:number;top:number}|null>(null)
  useEffect(()=>{Z(1);L('');E('')},[pdf,dxf])
  const selectedKey=[...selected].join(',')
  useEffect(()=>{
    const host=scroll.current, mark=surface.current?.querySelector('button.di-annotation.selected')
    if(!host||!mark)return
    const view=host.getBoundingClientRect(),box=mark.getBoundingClientRect()
    if(box.top<view.top||box.bottom>view.bottom)host.scrollTop+=box.top-view.top-view.height*.42
    if(box.left<view.left||box.right>view.right)host.scrollLeft+=box.left-view.left-view.width*.42
  },[selectedKey,page,size])
  useEffect(()=>{
    if(!pdf||!canvas.current)return
    const element=canvas.current
    let cancelled=false,render:RenderTask|undefined
    void (async()=>{
      try{
        const p=await pdf.doc.getPage(page)
        if(cancelled)return
        const natural=p.getViewport({scale:1})
        const scale=Math.min(2,1260/Math.max(natural.width,natural.height))
        const viewport=p.getViewport({scale})
        S([natural.width,natural.height])
        element.width=Math.ceil(viewport.width);element.height=Math.ceil(viewport.height)
        render=p.render({canvas:element,viewport,annotationMode:AnnotationMode.DISABLE,background:'#ffffff'})
        await render.promise
      }catch(e){if(!cancelled)E(e instanceof Error?e.message:'PDF render failed.')}
    })()
    return ()=>{cancelled=true;render?.cancel()}
  },[pdf,page])
  const locate=(x:number,y:number):DrawingPoint=>{
    const b=surface.current!.getBoundingClientRect()
    return [Math.min(1,Math.max(0,(x-b.x)/b.width)),Math.min(1,Math.max(0,(y-b.y)/b.height))]
  }
  const rect=(x:number,y:number,otherX:number,otherY:number):Bounds2=>{
    const [a,b]=locate(x,y),[c,d]=locate(otherX,otherY)
    return [Math.min(a,c),Math.min(b,d),Math.abs(a-c),Math.abs(b-d)]
  }
  if(!pdf&&!dxf)return <div className="di-empty">{ui("Load a PDF or DXF drawing, or choose a paired benchmark.")}</div>
  const maxPage=pdf?.source.pageCount??1
  const layers=[...new Set(dxf?[...dxf.shapes.map(s=>s.layer),...dxf.annotations.map(a=>a.layer??'0')]:[])]
  function fitPage(){
    const host=scroll.current!
    const aspect=pdf?size[0]/size[1]:dxf!.bounds[2]/dxf!.bounds[3]
    Z(Math.min(1,Math.max(.35,(host.clientHeight-24)*aspect/(host.clientWidth-24))))
    host.scrollTo(0,0)
  }
  return <>
    <div className="di-view-toolbar">
      <button className="compact" aria-label={ui("Zoom drawing out")} onClick={()=>Z(Math.max(.5,zoom-.25))}><Minus size={14}/></button>
      <button className="compact" aria-label={ui("Zoom drawing in")} onClick={()=>Z(Math.min(3,zoom+.25))}><Plus size={14}/></button>
      <button className="compact" onClick={()=>Z(1)}>{Math.round(zoom*100)}%</button>
      <button className="compact" onClick={fitPage}>{ui("Fit page")}</button>
      <button className="compact" aria-pressed={mode==='pan'} onClick={()=>M('pan')}><Hand size={14}/> {ui("Pan")}</button>
      <button className="compact" aria-pressed={mode==='box'} onClick={()=>M('box')}><ScanLine size={14}/> {ui("Draw box")}</button>
      {maxPage>1&&<select aria-label={ui("Drawing page")} value={page} onChange={e=>setPage(Number(e.target.value))}>
        {Array.from({length:maxPage},(_,i)=><option key={i+1} value={i+1}>{ui("Page")} {i+1}</option>)}
      </select>}
      {layers.length>0&&<select aria-label={ui("DXF layer")} value={layer} onChange={e=>L(e.target.value)}><option value="">{ui("All layers")}</option>{layers.map(l=><option key={l}>{l}</option>)}</select>}
    </div>
    <div className={'di-paper-scroll '+(mode==='pan'&&!onPoint?'pan':'box')} ref={scroll}>
      <div className="di-paper relative" ref={surface} style={{width:zoom*100+'%',aspectRatio:pdf?size[0]/size[1]:dxf!.bounds[2]/dxf!.bounds[3]}}
        onPointerDown={e=>{
          if(!onPoint&&(e.target as HTMLElement).closest('button'))return
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current={x:e.clientX,y:e.clientY,left:scroll.current!.scrollLeft,top:scroll.current!.scrollTop}
        }}
        onPointerMove={e=>{
          if(!drag.current||onPoint)return
          const d=drag.current
          if(mode==='pan'){scroll.current!.scrollLeft=d.left+d.x-e.clientX;scroll.current!.scrollTop=d.top+d.y-e.clientY}
          else D(rect(d.x,d.y,e.clientX,e.clientY))
        }}
        onPointerCancel={()=>{drag.current=null;D(null)}}
        onPointerUp={e=>{
          if(!drag.current)return
          const d=drag.current;drag.current=null
          if(onPoint&&Math.hypot(d.x-e.clientX,d.y-e.clientY)<12)onPoint(locate(e.clientX,e.clientY))
          else if(!onPoint&&mode==='box'){const bounds=rect(d.x,d.y,e.clientX,e.clientY);if(bounds[2]>.005&&bounds[3]>.005)onBox(bounds)}
          D(null)
        }}>
        {pdf?<canvas ref={canvas} className="di-document-canvas" aria-label={'PDF page '+page}/>:dxf&&<svg className="di-document-canvas" viewBox={dxf.bounds.join(' ')} role="img" aria-label={ui("DXF drawing")}>
          <g transform={'translate(0 '+(2*dxf.bounds[1]+dxf.bounds[3])+') scale(1 -1)'}>
            {dxf.shapes.filter(s=>!layer||s.layer===layer).map((s,i)=><polyline key={i} fill="none" stroke="#263746" strokeWidth=".8" vectorEffect="non-scaling-stroke"
              points={(s.closed?[...s.points,s.points[0]]:s.points).map(p=>p.join(',')).join(' ')}/>)}
          </g>
          {dxf.annotations.filter(a=>!layer||a.layer===layer).map(a=><text key={a.id} x={dxf.bounds[0]+a.box[0]*dxf.bounds[2]}
            y={dxf.bounds[1]+(a.box[1]+a.box[3]) * dxf.bounds[3]} fontSize={Math.max(1,a.box[3]*dxf.bounds[3])} fill="#263746">{a.raw}</text>)}
        </svg>}
        {annotations.filter(a=>a.page===page&&(!layer||!a.layer||a.layer===layer)).map(a=><button key={a.id} type="button" className={'di-annotation '+(a.type==='GD&T frame'?'di-drawing-gdt ':'')+(selected.has(a.id)?'selected':'')}
          aria-label={ui("Drawing annotation")+" "+a.raw} title={a.raw} onClick={()=>{if(!onPoint)onSelect(a)}}
          tabIndex={onPoint?-1:undefined}
          style={{left:a.box[0]*100+'%',top:a.box[1]*100+'%',width:a.box[2]*100+'%',height:a.box[3]*100+'%'}}/>)}
        {markers?.map((point,i)=>point&&<span key={i} className="di-gdt-marker" aria-hidden="true" style={{left:point[0]*100+'%',top:point[1]*100+'%'}}>{i<2?i+1:'+'}</span>)}
        {draft&&<div className="di-annotation selected" style={{left:draft[0]*100+'%',top:draft[1]*100+'%',width:draft[2]*100+'%',height:draft[3]*100+'%'}}/>}
      </div>
    </div>
    {pdf?.emptyPages.includes(page)&&<p className="di-view-footer di-warn">{ui("Image-only page. The local reader covers a subset of boxed GD&T frames.")}</p>}
    {dxf&&<p className="di-view-footer">{dxf.units??'Source units unresolved'} {ui("· Layers retain source names. Process meaning requires review.")}</p>}
    {err&&<p role="alert">{err}</p>}
  </>
}
