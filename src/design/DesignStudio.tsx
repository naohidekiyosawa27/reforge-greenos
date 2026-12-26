import {useInterfaceText} from '../app/locale'
/// <reference types="vite/client" />
import {useEffect,useMemo,useRef,useState} from 'react'
import {Check,Download,FileUp,GitMerge,Layers3,Trash2,X} from 'lucide-react'
import {DesignDrawing} from './DesignDrawing'
import {DesignCad} from './DesignCad'
import {datumColor,DesignDatumReview,matchDrawingDatums} from './designDatumReview'
import {datumSample,datumSampleBytes,identifyDatumSample} from './designDatumSamples'
import {createRegistration,DesignGdtReview,type GdtAlignment,type GdtPick} from './DesignGdtReview'
import {scanPdfGdt,type GdtScanResult} from './designGdtScan'
import {suggestGdtLinks} from './designGdtLinks'
import type {DrawingPoint,GdtFrame,GdtLinkResult} from './designGdtTypes'
import {FeatureList,RequirementEditor,SourceIdentity,ToleranceBench,num} from './DesignReview'
import {approvalSummary,designSources} from './designSources'
import nistMetrics from '../../ml/nist-pairs/run/metrics.json'
import gdtMetrics from '../../ml/gdt-run/metrics.json'
import gdtFields from '../../ml/gdt-run/fields/metrics.json'
import mfcadMetrics from '../../ml/mfcad-run/metrics.json'
import {bindFixtureFeatures,discoverFaces} from './designFeatures'
import {designDemos,designRegistry,findFixtureEvidence,fixtureBytes} from './designFixtures'
import {approveSnapshot,buildPlan,designVersion,draftRequirement,newProject,projectIssues,requirementIssues,revise} from './designEngine'
import {checkSignature,decideKind,mediaLimit,type DxfSheet,type WorkerInput,type WorkerResult} from './designImport'
import {readPdf,type PdfDrawing} from './designPdf'
import type {Annotation,ApprovedSnapshot,Authority,Bounds2,CADFace,CADModel,DesignHandoff,DesignProject,Feature,FeatureType,LengthUnit,PlanInputs,Process,Requirement,SourceFile} from './designContracts'
import {bilingualText,type Language} from '../app/locale'
import ParseWorker from './design.worker?worker&inline'
import './designStudio.css'

const emptyInputs:PlanInputs={machineProfile:'',fixture:'',mat:'',capabilityMm:null,evidence:''}
const fineType:FeatureType[]=['unknown','through-hole','blind-hole','pocket','slot','datum-candidate','chamfer','shaft-od','tapered-cavity','weld-seam']
const draftingFields:Partial<Requirement>={reviewState:'pending',reviewer:null,reviewedAt:null}
const destinations=[['Setup Studio',7],['Path studio',0],['Resource AI',6],['Manufacturing Review',10]] as const
const emptyAlignment=(page:number):GdtAlignment=>({page,axes:'XY',first:{featureId:'',point:null},second:{featureId:'',point:null}})
function parseLocal(input:WorkerInput,signal:AbortSignal):Promise<WorkerResult>{
  return new Promise((resolve,reject)=>{
    if(signal.aborted){reject(new DOMException('Import cancelled','AbortError'));return}
    const worker=new ParseWorker()
    function cleanup(){clearTimeout(timeout);worker.terminate();signal.removeEventListener('abort',cancel)}
    function cancel(){cleanup();reject(new DOMException('Import cancelled','AbortError'))}
    const timeout=window.setTimeout(()=>{cleanup();reject(Error('Geometry import exceeded the local time limit.'))},20000)
    signal.addEventListener('abort',cancel,{once:true})
    worker.onmessage=({data})=>{cleanup();if(data.error)reject(Error(data.error));else resolve(data.result)}
    worker.onerror=()=>{cleanup();reject(Error('Geometry worker did not start. Try a current browser on localhost or HTTPS.'))}
    worker.postMessage(input,[input.bytes.buffer])
  })
}
function exportFile(content:string|Uint8Array<ArrayBuffer>,name:string,kind='application/json'){
  const url=URL.createObjectURL(new Blob([content],{type:kind}))
  const link=document.createElement('a');link.href=url;link.download=name;link.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
function errorText(error:unknown){return error instanceof Error?error.message:String(error)}

export function DesignStudio({language,onHandoff,onInvalidate}:{language:Language;onHandoff:(data:DesignHandoff,tab:number)=>void;onInvalidate:()=>void}){
  const ui=useInterfaceText()

  const t=(en:string,ja:string)=>bilingualText(language,en,ja)
  const [project,P]=useState(()=>newProject()),[pdf,D]=useState<PdfDrawing|null>(null),[dxf,XF]=useState<DxfSheet|null>(null)
  const [cad,C]=useState<CADModel|null>(null),[annotations,AN]=useState<Annotation[]>([])
  const [demo,DM]=useState('DI-01'),[page,PG]=useState(1),[units,U]=useState<LengthUnit|''>('')
  const [select,Q]=useState(''),[feature,F]=useState(''),[hit,H]=useState<{face:CADFace|undefined;meshId:string}|null>(null)
  const [annotation,AO]=useState<Annotation|null>(null),[reviewer,R]=useState(''),[inputs,I]=useState(emptyInputs)
  const [snapshot,S]=useState<ApprovedSnapshot|null>(null),[notice,N]=useState(''),[error,E]=useState(''),[busy,B]=useState('')
  const [split,SP]=useState(50),[loadingManual,LM]=useState(false),[manualType,MT]=useState<FeatureType>('unknown')
  const [manualLabel,ML]=useState(''),[identityNote,IN]=useState(''),[filter,FL]=useState('')
  const [confirmDelete,CD]=useState(false)
  const [gdtScan,GS]=useState<GdtScanResult|null>(null),[gdtProgress,GP]=useState<[number,number]|null>(null),[gdtError,GE]=useState('')
  const [focusedDatum,FD]=useState('')
  const [gdtId,GI]=useState(''),[gdtFeature,GF]=useState<Record<string,string>>({}),[gdtTargets,GT]=useState<Record<string,DrawingPoint>>({})
  const [gdtAlignment,GA]=useState<GdtAlignment|null>(null),[gdtPick,GK]=useState<GdtPick|null>(null)
  const abort=useRef<AbortController|null>(null),livePdf=useRef<PdfDrawing|null>(null)
  const gdtAbort=useRef<AbortController|null>(null)
  const migration=useRef(0)
  const panel=useRef<HTMLDivElement>(null)
  const drawingInput=useRef<HTMLInputElement>(null),cadInput=useRef<HTMLInputElement>(null)
  const requirement=project.requirements.find(r=>r.id===select)
  const loadedStudy=project.sourceKind==='synthetic'
    ?designDemos.find(d=>d.study==='complex-gdt'&&d.id===project.drawing?.partNumber)
    :undefined
  const activeFeature=project.features.find(f=>f.id===feature)
  const gdtFrame=gdtScan?.frames.find(f=>f.annotation.id===gdtId)
  const drawingUnit=gdtFrame?.unit??(project.drawing?.originalUnits==='mm'||project.drawing?.originalUnits==='in'?project.drawing.originalUnits:null)
  const gdtLinkId=gdtFrame?.stack?.id??gdtId
  const manualGdtFeature=gdtFeature[gdtLinkId]
  const alignment=gdtAlignment?.page===page?gdtAlignment:emptyAlignment(page)
  const registration=createRegistration(alignment,project.features)
  const sourceConflict=!!(project.drawing?.partNumber&&project.cad?.partNumber&&project.drawing.partNumber.toUpperCase()!==project.cad.partNumber.toUpperCase())
    ||!!(project.drawing?.revision&&project.cad?.revision&&project.drawing.revision.toUpperCase()!==project.cad.revision.toUpperCase())
  const gdtLink=useMemo<GdtLinkResult|undefined>(()=>{
    if(!gdtFrame)return
    if(manualGdtFeature)return {status:'candidate',featureIds:[manualGdtFeature],reason:'registered-view'}
    if(sourceConflict)return {status:'unmatched',featureIds:[],reason:'needs-registration'}
    return suggestGdtLinks({...gdtFrame,target:gdtTargets[gdtLinkId]??gdtFrame.target},
      [...annotations,...(gdtScan?.ocrAnnotations??[])],project.features,drawingUnit,registration)
  },[gdtFrame,manualGdtFeature,sourceConflict,gdtTargets,gdtLinkId,annotations,gdtScan?.ocrAnnotations,project.features,drawingUnit,registration])
  const selectedFeatures=new Set(requirement?.featureIds??(feature?[feature]:gdtLink?.featureIds??[]))
  const selectedFaces=new Set(project.features.filter(f=>selectedFeatures.has(f.id)).flatMap(f=>f.faceIds))
  const datumRows=matchDrawingDatums(gdtScan?.datumSymbols??[],gdtFrame?.datumRefs??[],gdtFrame?.annotation,
    cad?.pmi.datums??[],sourceConflict,page)
  const datumHighlights=datumRows.flatMap(({label,binding})=>binding?.status==='matched'&&(!focusedDatum||focusedDatum===label)?
    [{label,faceIds:binding.faceIds,color:datumColor(label),viewDirection:binding.viewDirection}]:[])
  if(hit?.face)selectedFaces.add(hit.face.id)
  const chosenAnnotations=new Set(project.requirements.filter(r=>r.id===select||!requirement&&r.featureIds.includes(feature))
    .flatMap(r=>r.source?[r.source.id]:[]))
  if(annotation)chosenAnnotations.add(annotation.id)
  if(gdtFrame)chosenAnnotations.add(gdtFrame.annotation.id)
  if(focusedDatum){const datum=datumRows.find(row=>row.label===focusedDatum);if(datum)chosenAnnotations.add(datum.evidence.id)}
  const shownAnnotations=[...annotations,...(gdtScan?.frames.map(f=>f.annotation)??[]),...(gdtScan?.datumSymbols??[]),...(annotation?.type==='OCR text'?[annotation]:[])]
  const issues=useMemo(()=>projectIssues(project),[project])
  const plan=useMemo(()=>snapshot?buildPlan(snapshot,project.version,inputs):null,[snapshot,project.version,inputs])
  useEffect(()=>()=>{abort.current?.abort();gdtAbort.current?.abort();livePdf.current?.dispose()},[])
  useEffect(()=>{GF({});GT({});GA(null);GK(null);FD('')},[pdf,cad])
  useEffect(()=>{GK(null)},[page])
  function invalidate(){S(null);onInvalidate()}
  function edit(patch:Parameters<typeof revise>[1],event:string,reset=true){
    P(old=>revise(old,patch,event,reset));invalidate()
  }
  function replacePdf(next:PdfDrawing|null){
    gdtAbort.current?.abort();gdtAbort.current=null;GS(null);GP(null);GE('');GI('')
    if(livePdf.current&&livePdf.current!==next)livePdf.current.dispose()
    livePdf.current=next;D(next)
  }
  function begin(label:string){
    abort.current?.abort()
    const task=new AbortController()
    abort.current=task;B(label);E('');N('')
    return task
  }
  function finish(task:AbortController,error?:unknown){
    if(abort.current!==task)return
    abort.current=null;B('')
    if(error&&!task.signal.aborted)E(errorText(error))
  }
  function resetView(){
    PG(1);Q('');F('');H(null);AO(null);LM(false);GK(null)
  }
  async function runGdt(drawing:PdfDrawing){
    gdtAbort.current?.abort()
    const task=new AbortController();gdtAbort.current=task;GE('');GP([0,drawing.doc.numPages])
    try{
      const result=await scanPdfGdt(drawing,task.signal,(done,total)=>{if(gdtAbort.current===task)GP([done,total])})
      if(gdtAbort.current!==task)return
      GS(result)
      if(result.frames.length) GI(old=>result.frames.some(f=>f.annotation.id===old)?old:result.frames[0].annotation.id)
    }catch(err){if(gdtAbort.current===task&&!task.signal.aborted)GE(errorText(err))}
    finally{if(gdtAbort.current===task){gdtAbort.current=null;GP(null)}}
  }
  function handleFile(event:React.ChangeEvent<HTMLInputElement>,side:'drawing'|'cad'){
    const file=event.currentTarget.files?.[0]
    event.currentTarget.value=''
    if(file)void openFile(file,side)
  }
  async function openFile(file:File,side:'drawing'|'cad'){
    const task=begin('Opening '+file.name)
    let pendingPdf:PdfDrawing|null=null
    try{
      const kind=decideKind(file.name)
      if((kind==='pdf'||kind==='dxf')!==(side==='drawing'))throw Error('Choose the matching Drawing or CAD input.')
      if(/^(?:text\/html|application\/(?:javascript|x-msdownload))$/i.test(file.type))throw Error('Unsafe file media type.')
      if(file.size>mediaLimit[kind])throw Error('File exceeds the published local size limit.')
      if(kind==='stl'&&!units)throw Error('Choose mm or inch before importing STL.')
      const bytes=new Uint8Array(await file.arrayBuffer());checkSignature(kind,bytes)
      if(task.signal.aborted)return
      let source:SourceFile
      if(kind==='pdf'){
        pendingPdf=await readPdf(bytes,file.name,task.signal)
        if(task.signal.aborted){pendingPdf.dispose();return}
        source=identifyDatumSample(pendingPdf.source)
        replacePdf(pendingPdf);pendingPdf=null;XF(null);AN(livePdf.current!.annotations)
        edit({drawing:source,requirements:[],standardEdition:livePdf.current!.standard,sourceKind:'user'},'Drawing import')
        void runGdt(livePdf.current!)
      }else{
        const imported=await parseLocal({kind,name:file.name,bytes,units:kind==='dxf'?undefined:units||undefined},task.signal)
        if(task.signal.aborted)return
        source=identifyDatumSample(imported.source)
        if(imported.dxf){
          replacePdf(null);XF(imported.dxf);AN(imported.dxf.annotations)
          edit({drawing:source,requirements:[],standardEdition:imported.dxf.identity.standard,sourceKind:'user'},'DXF import')
        }else if(imported.model){
          C(imported.model)
          edit({cad:source,features:discoverFaces(imported.model),sourceKind:'user',
            requirements:project.requirements.map(r=>({...r,featureIds:[],linkReview:'pending',linkMethod:null}))},'CAD import')
        }
      }
      resetView();N('Local source loaded · '+source.name)
    }catch(e){pendingPdf?.dispose();finish(task,e);return}
    finally{finish(task)}
  }
  async function loadDemo(){
    const entry=designDemos.find(d=>d.id===demo)!
    const task=begin('Opening '+entry.id+' synthetic pair')
    let temp:PdfDrawing|null=null
    try{
      temp=await readPdf(fixtureBytes(entry.id,'pdf'),entry.id+'.pdf',task.signal)
      const out=await parseLocal({kind:'step',name:entry.id+'.step',bytes:fixtureBytes(entry.id,'step')},task.signal)
      if(task.signal.aborted){temp.dispose();return}
      if(temp.source.sha256!==entry.hashes[entry.id+'.pdf']||out.source.sha256!==entry.hashes[entry.id+'.step'])throw Error('Fixture hash mismatch.')
      const managed=bindFixtureFeatures(entry.features,out.model!)
      const records:Requirement[]=entry.requirements.map(({raw,...values})=>({...draftRequirement(values.id,findFixtureEvidence(raw,temp!.annotations)??null),
        ...values,standardEdition:entry.standard,linkMethod:'verified-fixture',linkReview:'pending'}))
      out.model!.topologyValidation='tested fixture'
      const featureList=managed.map(f=>({...f,access:f.faceIds.length?f.access:'unverified' as const}))
      P(revise(newProject(entry.id+'-'+(++migration.current),'synthetic'),{
        drawing:{...temp.source,partNumber:entry.partNumber,revision:entry.drawingRevision},
        cad:{...out.source,partNumber:entry.partNumber,revision:entry.cadRevision},process:entry.process,
        requirements:records,features:featureList,standardEdition:entry.standard,
      },'Synthetic pair imported and hash verified'))
      replacePdf(temp);AN(temp.annotations);temp=null;XF(null);C(out.model!);invalidate();resetView()
      I(emptyInputs);N(entry.id+' · two local fixture hashes verified')
    }catch(e){temp?.dispose();finish(task,e);return}
    finally{finish(task)}
  }
  async function loadDatumSample(version:'original'|'scan'){
    const task=begin('Opening NIST FTC-08')
    let drawing:PdfDrawing|null=null
    try{
      const [pdfBytes,stepBytes]=await Promise.all([datumSampleBytes(version,task.signal),datumSampleBytes('step',task.signal)])
      drawing=await readPdf(pdfBytes,datumSample[version].name,task.signal)
      const imported=await parseLocal({kind:'step',name:datumSample.step.name,bytes:stepBytes},task.signal)
      task.signal.throwIfAborted()
      if(drawing.source.sha256!==datumSample[version].sha256||imported.source.sha256!==datumSample.step.sha256)
        throw Error('NIST sample hash mismatch.')
      if(!imported.model)throw Error('NIST sample STEP geometry unavailable.')
      const loadedDrawing=drawing
      replacePdf(loadedDrawing);drawing=null;AN(loadedDrawing.annotations);XF(null);C(imported.model)
      P(revise(newProject('nist-ftc-08-'+(++migration.current),'user'),{
        drawing:identifyDatumSample(loadedDrawing.source),cad:identifyDatumSample(imported.source),
        requirements:[],features:discoverFaces(imported.model),standardEdition:loadedDrawing.standard,
      },'NIST FTC-08 public test pair imported and hash verified'))
      invalidate();resetView();I(emptyInputs);N('NIST FTC-08 · '+(version==='scan'?'raster OCR sample':'original drawing sample'))
      void runGdt(loadedDrawing)
    }catch(error){drawing?.dispose();finish(task,error)}
    finally{finish(task)}
  }
  function removeProject(){
    abort.current?.abort();abort.current=null;replacePdf(null);XF(null);C(null);AN([])
    P(newProject('design-project-'+(++migration.current)));I(emptyInputs);invalidate();resetView()
    CD(false);E('');B('');N('Project cleared from this session.')
    R('');IN('')
  }
  function editSource(side:'drawing'|'cad',patch:Partial<SourceFile>){
    const old=project[side];if(!old)return
    if((patch.revision!==undefined||patch.partNumber!==undefined)&&!identityNote.trim()){E('Add a source verification note before changing part or revision.');return}
    E('')
    // Hashes and original evidence stay attached to the same imported bytes.
    edit({[side]:{...old,...patch}},'Reviewed '+side+' source metadata'+(identityNote?' · '+identityNote.trim():''))
  }
  function editRequirement(patch:Partial<Requirement>){
    if(!requirement)return
    edit({requirements:project.requirements.map(r=>r.id===requirement.id?{...r,...patch,...draftingFields}:r)},'Requirement edited',false)
  }
  function selectAnnotation(a:Annotation){
    if(a.type==='datum symbol'){FD(a.raw);PG(a.page);return}
    const frame=gdtScan?.frames.find(f=>f.annotation.id===a.id)
    if(frame){selectGdt(frame);return}
    GI('')
    AO(a);PG(a.page);F('');H(null);Q(project.requirements.find(r=>r.source?.id===a.id)?.id??'')
  }
  function selectGdt(frame:GdtFrame){
    GI(frame.annotation.id);PG(frame.annotation.page);Q('');F('');H(null);AO(null);FD('')
  }
  function selectDatum(label:string){
    FD(label)
    const record=datumRows.find(row=>row.label===label)
    if(record)PG(record.evidence.page)
  }
  function addGdtRequirement(){
    if(!gdtFrame)return
    const existing=project.requirements.find(r=>r.source?.id===gdtFrame.annotation.id)
    if(existing){Q(existing.id);return}
    let n=1
    while(project.requirements.some(r=>r.id===`REQ-GDT-${n}`))n++
    const id=`REQ-GDT-${n}`
    const links=gdtLink?.status==='candidate'?gdtLink.featureIds:[]
    const modifier=gdtFrame.modifierTokens.some(token=>/^(?:Ⓜ|\(M\)|MMC)$/i.test(token))?'MMC' as const:null
    const unresolvedModifier=gdtFrame.modifierTokens.some(token=>!/^(?:Ⓜ|\(M\)|MMC)$/i.test(token))
    const record:Requirement={...draftRequirement(id,gdtFrame.annotation),description:gdtFrame.annotation.raw,unit:drawingUnit,
      kind:unresolvedModifier?'unsupported-fcf':gdtFrame.kind,tolerance:gdtFrame.tolerance,datumRefs:gdtFrame.datumRefs,modifier,
      standardEdition:project.standardEdition,featureIds:links,linkMethod:links.length?(manualGdtFeature?'manual':'suggested'):null,
      compositeSegment:gdtFrame.stack?{id:gdtFrame.stack.id,row:gdtFrame.stack.row,total:gdtFrame.stack.total}:undefined}
    edit({requirements:[...project.requirements,record]},'GD&T draft registered from page '+gdtFrame.annotation.page,false)
    Q(id);F('');H(null);AO(null)
  }
  function pickDrawingPoint(point:DrawingPoint){
    if(!gdtPick)return
    if(gdtPick==='target'&&gdtLinkId){GT(previous=>({...previous,[gdtLinkId]:point}));GF(previous=>({...previous,[gdtLinkId]:''}))}
    else if(gdtPick!=='target') GA({...alignment,[gdtPick]:{...alignment[gdtPick],point}})
    GK(null)
  }
  function selectFeature(f:Feature){
    F(f.id);Q('');H(null);AO(null)
    const linked=project.requirements.find(r=>r.featureIds.includes(f.id)&&r.source)
    if(linked?.source)PG(linked.source.page)
  }
  function pickFace(face:CADFace|undefined,meshId:string){
    const associated=project.features.find(f=>face&&f.faceIds.includes(face.id))
    if(associated)selectFeature(associated)
    else {Q('');AO(null);F('')}
    H({face,meshId})
  }
  function manualBox(box:Bounds2){
    if(!project.drawing)return
    const raw=annotations.filter(a=>a.page===page&&a.box[0]+a.box[2]>=box[0]&&a.box[0]<=box[0]+box[2]&&a.box[1]+a.box[3]>=box[1]&&a.box[1]<=box[1]+box[3])
      .map(a=>a.raw).join(' ').slice(0,500)
    const mark:Annotation={id:'BOX-'+(++migration.current),page,sourceId:project.drawing.id,box,raw,
      method:'manual',type:'manual selection',confidence:null,viewId:null}
    AN(old=>[...old,mark]);selectAnnotation(mark);invalidate();P(old=>revise(old,{},'Manual evidence box added',false))
  }
  function createRequirement(){
    if(!annotation)return
    let n=1
    while(project.requirements.some(r=>r.id==='REQ-'+String(n).padStart(2,'0')))n++
    const id='REQ-'+String(n).padStart(2,'0')
    const r={...draftRequirement(id,annotation),description:annotation.raw,unit:project.drawing?.originalUnits==='mm'?'mm' as const:
      project.drawing?.originalUnits==='in'?'in' as const:null}
    edit({requirements:[...project.requirements,r]},'Requirement registered',false);Q(id);F('');H(null)
  }
  function addManual(){
    if(!cad||!manualLabel.trim()||!hit)return
    const record:Feature={id:'F-MAN-'+(++migration.current),label:manualLabel.trim(),type:manualType,
      faceIds:hit.face?[hit.face.id]:[],instanceId:hit.meshId,sizeMm:null,depthMm:null,
      axis:null,centerMm:null,method:'manual',access:'unverified',note:'Manual review required. Geometry and tool access were not inferred.'}
    edit({features:[...project.features,record]},'Manual feature linked to selected component',false)
    LM(false);ML('');selectFeature(record)
  }
  function review(){
    if(!requirement||!reviewer.trim()||requirementIssues(project,requirement).length)return
    edit({requirements:project.requirements.map(r=>r.id===requirement.id?{...r,reviewState:'approved',reviewer:reviewer.trim(),reviewedAt:new Date().toISOString()}:r)},'Requirement approved',false)
  }
  function approve(){
    try{S(approveSnapshot(project,reviewer,cad?.bounds??null));N('Review snapshot pinned to revision '+project.version+'.');E('')}
    catch(err){E(errorText(err))}
  }
  function jsonReport(){
    exportFile(JSON.stringify({schemaVersion:1,modelVersion:designVersion,scope:'engineering review only',units:{length:'mm',angle:'degrees on input'},
      assumptions:['Uploaded features are unverified candidates.', 'Entered capability is a reviewer declaration.',
        'This report contains no measured results or executable instructions.'],
      project,annotations,snapshot,plan,gdtScan,gdtAlignment,gdtTargets,gdtFeature,datumRows,bounds:cad?.bounds??null,cadEvidence:cad?{kind:cad.kind,hierarchy:cad.hierarchy,pmi:cad.pmi,
        topologyValidation:cad.topologyValidation,faces:cad.meshes.flatMap(m=>m.faces)}:null},null,2),project.projectId+'-design-review.json')
  }
  function textReport(){
    const info=approvalSummary(project,snapshot,plan)
    exportFile(info,project.projectId+'-design-review.md','text/markdown')
  }
  return <div className="design-studio">
    <section className="panel pad di-panel">
      <div className="di-row"><div><span className="di-kicker">{t('DESIGN REVIEW','設計レビュー')}</span><h2>{ui("Project intake")}</h2></div>
        <span className="di-tag">{project.sourceKind==='synthetic'?ui("Synthetic benchmark"):ui("Session-local project")} · v{project.version}</span></div>
      <div className="di-controls di-intake">
        <label>{ui("Benchmark case")}<select aria-label={ui("Benchmark case")} value={demo} disabled={!!busy} onChange={e=>DM(e.target.value)}>
          <optgroup label={t('Complex GD&T studies','複雑形状の幾何公差事例')}>
            {designDemos.filter(d=>d.study).map(d=><option key={d.id} value={d.id}>{d.id} · {ui(d.name)}</option>)}
          </optgroup>
          <optgroup label={t('Verification fixtures','検証用サンプル')}>
            {designDemos.filter(d=>!d.study).map(d=><option key={d.id} value={d.id}>{d.id} · {ui(d.name)}</option>)}
          </optgroup></select></label>
        <button className="di-primary" disabled={!!busy} onClick={loadDemo}>{ui("Load benchmark")}</button>
        <button className="compact" disabled={!!busy} onClick={()=>drawingInput.current?.click()}><FileUp size={15}/> PDF / DXF</button>
        <button className="compact" disabled={!!busy} onClick={()=>cadInput.current?.click()}><Layers3 size={15}/> STEP / STL</button>
        <input ref={drawingInput} type="file" aria-label={ui("Upload drawing")} hidden accept=".pdf,.dxf" onChange={e=>handleFile(e,'drawing')}/>
        <input ref={cadInput} type="file" aria-label={ui("Upload CAD")} hidden accept=".step,.stp,.stl" onChange={e=>handleFile(e,'cad')}/>
        <label>{ui("Unit if STL")}<select value={units} onChange={e=>U(e.target.value as LengthUnit|'')}>
          <option value="">{ui("Select explicitly")}</option><option value="mm">mm</option><option value="in">{ui("inch")}</option></select></label>
        <button className="compact" aria-label={ui("Clear session project")} onClick={()=>CD(true)}><Trash2 size={15}/></button>
      </div>
      <p>{ui("Files stay in this browser session. STEP/STP, STL and PDF up to 12 MB, ASCII DXF up to 5 MB. Export a review before closing to keep a record.")}</p>
      <div className="di-controls di-study">
        <strong>NIST FTC-08</strong>
        <button className="compact" disabled={!!busy} onClick={()=>void loadDatumSample('original')}>
          {language==='id'?'Muat PDF asli + STEP':t('Load original PDF + STEP','原本 PDF + STEP を読み込む')}</button>
        <button className="compact" disabled={!!busy} onClick={()=>void loadDatumSample('scan')}>
          {language==='id'?'Muat sampel OCR + STEP':t('Load OCR sample + STEP','OCR サンプル + STEP を読み込む')}</button>
      </div>
      {confirmDelete&&<div className="di-alert"><span>{ui("Clear the in-memory project, files and review?")}</span>
        <button className="compact" onClick={removeProject}>{ui("Clear now")}</button><button className="compact" onClick={()=>CD(false)}>{ui("Keep project")}</button></div>}
      {busy&&<div className="di-alert" role="status"><span>{ui(busy)}</span><button className="compact" onClick={()=>{abort.current?.abort();abort.current=null;B('');N('Import cancelled.')}}><X size={14}/> {ui("Cancel import")}</button></div>}
      {notice&&<small role="status" className="di-good">{ui(notice)}</small>}
      {loadedStudy&&<div className="di-controls di-study">
        <strong>{loadedStudy.id} · {ui(loadedStudy.name)}</strong>
        <button className="compact" onClick={()=>PG(1)}>{t('Sheet 1 · Model views','シート1 · 投影図')}</button>
        <button className="compact" onClick={()=>PG(2)}>{t('Sheet 2 · GD&T and datums','シート2 · 幾何公差とデータム')}</button>
        <button className="compact" onClick={()=>exportFile(fixtureBytes(loadedStudy.id,'pdf'),loadedStudy.id+'.pdf','application/pdf')}>{t('Download PDF','PDFを保存')}</button>
        <button className="compact" onClick={()=>exportFile(fixtureBytes(loadedStudy.id,'step'),loadedStudy.id+'.step','model/step')}>{t('Download STEP','STEPを保存')}</button>
      </div>}
      {error&&<p role="alert" className="di-warn">{ui(error)}</p>}
      <details className="di-section"><summary>{ui("File capability and source metadata")}</summary>
        <p>{language==='id'?'PDF hingga 120 halaman. Teks PDF dan OCR drawing hasil scan diproses lokal. Pembacaan GD&T mendukung sebagian frame horizontal, termasuk frame bertingkat dengan satu sel simbol bersama. STEP menyediakan muka 3D yang bisa dipilih. STL menyediakan mesh untuk tinjauan.'
          :t('PDF up to 120 pages. PDF text and scanned drawing OCR are processed locally. GD&T reading supports a subset of horizontal frames, including composite frames with a shared symbol cell. STEP provides selectable faces. STL supplies a review mesh.',
            'PDF は 120 ページまで。PDF テキストとスキャンの OCR はローカルで処理されます。一部の水平公差枠と共通記号の複合公差枠に対応します。STEP は面選択、STL はメッシュ確認に対応します。')}</p>
        <label className="di-field">{ui("Source verification note")}<input value={identityNote} onChange={e=>IN(e.target.value)}
          placeholder={ui("Required when correcting the source identity")} maxLength={150}/></label>
        <div className="di-sides"><SourceIdentity label={ui("Drawing")} source={project.drawing} onChange={patch=>editSource('drawing',patch)}/>
          <SourceIdentity label="CAD" source={project.cad} onChange={patch=>editSource('cad',patch)}/></div>
      </details>
    </section>
    <div ref={panel} className="di-view-grid" style={{'--di-split':split+'%'} as React.CSSProperties}>
      <section className="panel di-view-card"><div className="panelhead"><h2>{ui("Drawing")}</h2>
        <small>{project.drawing?.type.toUpperCase()??'NO FILE'} · {project.drawing?.revision??'REV UNKNOWN'}</small></div>
        <DesignDrawing pdf={pdf} dxf={dxf} annotations={shownAnnotations} selected={chosenAnnotations} page={page} setPage={PG} onSelect={selectAnnotation} onBox={manualBox}
          onPoint={gdtPick?pickDrawingPoint:undefined} markers={[alignment.first.point,alignment.second.point,
            gdtFrame?.annotation.page===page?gdtTargets[gdtLinkId]??gdtFrame.target??null:null]}/>
        {annotation&&<div className="di-selection"><span>{annotation.raw||'Manual crop'}</span><button className="compact" onClick={createRequirement}>{ui("Add selected requirement")}</button></div>}
      </section>
      <div className="di-divider" role="separator" aria-orientation="vertical" aria-label={ui("Drawing and CAD split")} aria-valuemin={32} aria-valuemax={68} aria-valuenow={split} tabIndex={0}
        onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();SP(v=>Math.max(32,Math.min(68,v+(e.key==='ArrowLeft'?-3:3))))}}}
        onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={e=>{
          if(!e.currentTarget.hasPointerCapture(e.pointerId))return
          const b=panel.current!.getBoundingClientRect()
          SP(Math.max(32,Math.min(68,Math.round((e.clientX-b.x)/b.width*100))))
        }}/>
      <section className="panel di-view-card"><div className="panelhead"><h2>{ui("CAD model")}</h2>
        <small>{project.cad?.type.toUpperCase()??'NO FILE'} · {project.cad?.revision??'REV UNKNOWN'}</small></div>
        <DesignCad model={cad} selection={selectedFaces} datums={datumHighlights} focusedDatum={focusedDatum}
          gdtSelection={!!gdtFrame&&!hit&&!feature&&(!requirement||requirement.source?.id===gdtFrame.annotation.id)} features={project.features} onPick={pickFace}/>
        {cad&&<div className="di-view-footer"><span>{ui("PMI token indicators ·")} {cad.pmi.detectedTokens}</span><span>{cad.pmi.semantic==='datum-face-subset'
          ?(language==='id'?'Tautan datum AP242':t('AP242 datum links','AP242 データムリンク')):ui("Graphic / semantic association unavailable")}</span></div>}
      </section>
    </div>
    {pdf&&project.sourceKind==='user'&&<DesignDatumReview language={language} rows={datumRows} selected={focusedDatum}
      loading={!!gdtProgress} onSelect={selectDatum} hasCad={!!cad}/>}
    {pdf&&project.sourceKind==='user'&&<DesignGdtReview language={language} state={gdtScan} progress={gdtProgress} error={gdtError}
      page={page} onOcrText={selectAnnotation}
      unit={drawingUnit} selected={gdtFrame} link={gdtLink} features={project.features} pickedFeature={hit?activeFeature:undefined}
      onScan={()=>void runGdt(pdf)} onStop={()=>{gdtAbort.current?.abort();gdtAbort.current=null;GP(null)}} onSelect={selectGdt}
      onCandidate={id=>{GF(prev=>({...prev,[gdtLinkId]:id}));F('');Q('');H(null)}} onAdd={addGdtRequirement}
      existing={!!gdtFrame&&project.requirements.some(r=>r.source?.id===gdtFrame.annotation.id)} alignment={alignment}
      registered={!!registration} pick={gdtPick} onAlign={GA} onPick={GK}/>}
    <div className="di-sides">
      <section className="panel pad di-panel">
        <div className="di-row"><h2>{ui("Requirement register")}</h2><span className="di-tag">{project.requirements.length} {ui("records")}</span></div>
        {project.requirements.length===0?<p>{ui("Select text or draw a box on the drawing to record evidence.")}</p>:<div className="di-register">
          {project.requirements.map(r=><button key={r.id} className="di-feature" aria-pressed={r.id===select} onClick={()=>{
            Q(r.id);F('');H(null);AO(r.source);if(r.source)PG(r.source.page)
          }}><span><b>{r.id}</b> · {r.description||r.kind}</span><small>{ui(r.reviewState)} · {r.featureIds.join(', ')||'unlinked'}</small></button>)}
        </div>}
        {requirement&&<RequirementEditor key={requirement.id} record={requirement} project={project} reviewer={reviewer} onEdit={editRequirement}
          onApprove={review} remove={()=>{edit({requirements:project.requirements.filter(r=>r.id!==select)},'Requirement removed',false);Q('')}}/>}
      </section>
      <section className="panel pad di-panel">
        <div className="di-row"><h2>{ui("Associations & review")}</h2><GitMerge size={18}/></div>
        <FeatureList features={project.features} selected={selectedFeatures} mesh={cad?.meshes.find(m=>m.id===(hit?.meshId??activeFeature?.instanceId))??null}
          onSelect={selectFeature} onManual={()=>LM(!loadingManual)}/>
        {loadingManual&&<div className="di-fields">
          <label>{ui("Manual feature label")}<input value={manualLabel} onChange={e=>ML(e.target.value)} maxLength={100}/></label>
          <label>{ui("Manual feature type")}<select value={manualType} onChange={e=>MT(e.target.value as FeatureType)}>{fineType.map(type=><option key={type} value={type}>{ui(type)}</option>)}</select></label>
          <button className="compact" disabled={!hit||!manualLabel.trim()} onClick={addManual}>{ui("Link selected CAD face")}</button>
          <small>{hit?hit.face?.id??hit.meshId:ui("Pick a 3D face or mesh first.")}</small>
        </div>}
        <div className="di-fields">
          <label>{ui("Reviewer name")}<input value={reviewer} onChange={e=>{R(e.target.value);invalidate()}} maxLength={80}/></label>
          <label>{ui("Project authority")}<select value={project.authority??''} onChange={e=>edit({authority:(e.target.value||null) as Authority|null},'Authority policy changed')}>
            <option value="">{ui("Unresolved")}</option><option value="drawing">{ui("Drawing")}</option><option value="model">{ui("CAD model")}</option><option value="customer-contract">{ui("Customer contract")}</option></select></label>
          <label>{ui("Governing standard / edition")}<input value={project.standardEdition??''} onChange={e=>edit({standardEdition:e.target.value||null},'Standard changed')} placeholder={ui("e.g. ASME Y14.5-2018")}/></label>
          <label>{ui("Intended process")}<select value={project.process} onChange={e=>edit({process:e.target.value as Process},'Process changed')}>
            <option value="cnc">{ui("CNC 3-axis")}</option><option value="laser">{ui("Laser preview")}</option><option value="weld">{ui("Welding preview")}</option></select></label>
        </div>
        <div className="di-conflicts" aria-label={ui("Conflict queue")}>
          <div className="di-row"><strong>{ui("Conflict queue")}</strong><span className={issues.length?'di-warn':'di-good'}>{issues.length?issues.length+' open':ui("Clear for review approval")}</span></div>
          {issues.length>0&&<ul>{issues.map((issue,i)=><li key={i}>{ui(issue)}</li>)}</ul>}
        </div>
        <button className="di-primary" disabled={!!issues.length||!reviewer.trim()||!!snapshot} onClick={approve}><Check size={15}/> {ui("Approve design snapshot")}</button>
        {snapshot&&<small className="di-good">{ui("Approved snapshot ·")} {snapshot.id}</small>}
      </section>
    </div>
    <section className="panel pad di-panel">
      <div className="di-row"><h2>{ui("Process plan · review only")}</h2><span className="di-tag">{ui(plan?.state??'waiting for snapshot')}</span></div>
      <p>{ui("Plan records can travel with blocker flags. Feed, spindle commands and measured results require separate engineering inputs.")}</p>
      <div className="di-fields">
        {([['machineProfile','Reviewed machine profile'],['fixture','Reviewed fixture / setup ID'],['mat','Material grade'],['evidence','Capability evidence']] as const).map(([key,label])=>
          <label key={key}>{ui(label)}<input value={inputs[key]} onChange={e=>{I({...inputs,[key]:e.target.value});onInvalidate()}} maxLength={120}/></label>)}
        <label>{ui("Minimum demonstrated tolerance band · mm")}<input type="number" min={0} step="any" value={inputs.capabilityMm??''}
          onChange={e=>{I({...inputs,capabilityMm:num(e.target.value)});onInvalidate()}} placeholder={ui("Unknown")}/></label>
        {project.process==='weld'&&<label>{ui("Approved WPS reference")}<input value={project.wpsRef??''}
          onChange={e=>edit({wpsRef:e.target.value||null},'WPS reference updated')} placeholder={ui("Unknown")}/></label>}
      </div>
      {plan&&<>
        {!!plan.reasons.length&&<ul className="di-warn">{plan.reasons.map(reason=><li key={reason}>{ui(reason)}</li>)}</ul>}
        <div className="di-register">{plan.operations.map(op=><div className="di-plan-node" key={op.id}>
          <strong>{op.operationId??'Review'} · {op.capability}</strong><small>{op.toolId??'tool unknown'} · {op.featureId} · {op.requirementIds.join(', ')}</small>
          <small>{op.requires.length?'After '+op.requires.join(', ')+' · ':''}{op.inspection}</small></div>)}</div>
        <div className="di-controls">{destinations.map(([label,tab])=><button className="compact" key={tab}
          onClick={()=>onHandoff({schemaVersion:1,snapshot:snapshot!,plan,stock:cad?.bounds??null},tab)}>{ui("Send review to")} {ui(label)}</button>)}</div>
      </>}
      <div className="di-controls">
        <button className="outline" onClick={jsonReport} disabled={!project.drawing&&!project.cad}><Download size={15}/> {ui("Export design JSON")}</button>
        <button className="outline" onClick={textReport} disabled={!project.drawing&&!project.cad}>{ui("Export review report")}</button>
      </div>
      <ToleranceBench/>
      <details className="di-section"><summary>{designRegistry.length}{ui("-case geometry registry")}</summary><label className="di-field">{ui("Filter benchmark registry")}
        <input value={filter} onChange={e=>FL(e.target.value)} placeholder={ui("DI-01 or pocket")}/></label>
        <div className="di-register">{designRegistry.filter(d=>[d.id,d.name,ui(d.name)].join(' ').toLocaleLowerCase(language).includes(filter.trim().toLocaleLowerCase(language)))
          .map(d=><div className="di-row" key={d.id}><span>{d.id} · {ui(d.name)}</span><small>{ui(d.status)}</small></div>)}</div>
      </details>
      <details className="di-section"><summary>{ui("Dataset provenance and model status")}</summary>
        <p>{language==='id'?'Review gambar dan toleransi di sini memakai aturan deterministik. Model pencocokan siluet PDF dan STEP NIST dilatih dan diuji secara offline.'
          :t('Drawing and tolerance review uses deterministic rules. The NIST PDF-to-STEP silhouette model was trained and evaluated offline.',
            '図面と公差のレビューは決定論的なルールで動作します。NIST の PDF と STEP のシルエット照合モデルはオフラインで学習・評価しました。')}</p>
        <div className="di-row"><span>{language==='id'?'Pencocokan CAD peringkat pertama · uji NIST':t('First-ranked CAD match · NIST test','CAD 照合の第1候補 · NIST 評価')}</span>
          <strong>{nistMetrics.splits.test.model.correctTop1} / {nistMetrics.splits.test.cases.length}</strong></div>
        <div className="di-row"><span>{language==='id'?'Pembanding tumpang tindih siluet':t('Silhouette overlap baseline','シルエット重なりのベースライン')}</span>
          <strong>{nistMetrics.splits.test.bestSilhouetteIoU.correctTop1} / {nistMetrics.splits.test.cases.length}</strong></div>
        <small>{language==='id'?'Pencocokan siluet diuji pada kelompok kecil kandidat NIST.'
          :t('Silhouette matching was evaluated on a small NIST candidate pool.','シルエット照合は少数の NIST 候補で評価しました。')}</small>
        <div className="di-row"><span>{language==='id'?'Pengenalan frame GD&T dari potongan gambar · latih Cadsy sintetis':t('GD&T frame crop classification · synthetic Cadsy training','幾何公差枠の切り出し画像分類 · 合成 Cadsy データ')}</span>
          <strong>{new Intl.NumberFormat(language).format(gdtMetrics.cadsy_training.crop_instances)} {language==='id'?'potongan latih':t('training crops','学習画像')}</strong></div>
        <div className="di-row"><span>{language==='id'?'Frame NIST terdeteksi setelah koreksi kemiringan manual':t('NIST frames recognized after manual rectification','手動補正後に認識した NIST 公差枠')}</span>
          <strong>{gdtMetrics.evaluation.nist_rectified.metrics.pixels.confusion.tp} / {gdtMetrics.evaluation.nist_rectified.counts_by_type.feature_control_frame}</strong></div>
        <div className="di-row"><span>{language==='id'?'Simbol, toleransi, dan datum terbaca persis · uji Cadsy':t('Exact symbol, tolerance and datum fields · Cadsy test','記号・公差・データムの完全一致 · Cadsy 評価')}</span>
          <strong>{gdtFields.test.allFieldsExact} / {gdtFields.test.total}</strong></div>
        <small>{language==='id'?'Pembaca offline dilatih untuk potongan frame satu baris dengan kosakata terbatas. Pencarian frame pada lembar penuh dan transkripsi NIST belum dievaluasi.'
          :t('The offline reader handles single-row crops with a fixed vocabulary. Full-sheet detection and NIST transcription remain unevaluated.',
            'オフラインの読み取りは固定語彙の単一行画像が対象です。図面全体での検出と NIST の文字読み取りは未評価です。')}</small>
        <div className="di-row"><span>{language==='id'?'Pengenalan fitur STEP 3D · MFCAD sintetis':t('3D STEP feature recognition · synthetic MFCAD','3D STEP 加工特徴認識 · 合成 MFCAD')}</span>
          <strong>{new Intl.NumberFormat(language).format(mfcadMetrics.data.train.faces)} {language==='id'?'permukaan latih':t('training faces','学習面')}</strong></div>
        <div className="di-row"><span>{language==='id'?'Macro F1 pada model CAD yang dipisahkan untuk uji':t('Macro F1 on held-out CAD models','未学習の CAD モデルでのマクロ F1')}</span>
          <strong>{new Intl.NumberFormat(language,{style:'percent',maximumFractionDigits:2}).format(mfcadMetrics.metrics.test.model.macroF1)}</strong></div>
        {designSources.map(d=><div className="di-row" key={d.id}><span>{d.title} · {d.purpose}</span>
          {d.url?<a href={d.url} target="_blank" rel="noreferrer">{d.access} ↗</a>:<small>{d.access}</small>}</div>)}
      </details>
    </section>
  </div>
}
