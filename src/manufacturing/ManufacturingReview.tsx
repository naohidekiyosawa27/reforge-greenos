import {useInterfaceText} from '../app/locale'
import {useEffect,useMemo,useState} from 'react'
import {Download,Play,Pause} from 'lucide-react'
import type {DesignHandoff} from '../design/designContracts'
import {bilingualText,type Language} from '../app/locale'
import {CncViewer} from '../cnc/CncViewer'
import {retrieveCases,manufacturingVersion,laserPanel,weldHeat,weldGasLiters,processScopes,type ManufacturingResult,type SetupOptions} from './manufacturingEngine'
import ManufacturingWorker from './manufacturing.worker?worker&inline'
import './manufacturingReview.css'

function download(name:string,data:unknown){
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
  const anchor=document.createElement('a');anchor.href=url;anchor.download=name;anchor.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
const format=(value:number|null,d=2)=>value===null?'N/A':value.toFixed(d)
const defaultOptions:SetupOptions={scenario:'clearance',friction:.25,acceptedParts:null}

export function ManufacturingReview({packet,language,onDesign,onPath}:{packet:DesignHandoff|null;language:Language;onDesign:()=>void;onPath:(mode:'Laser'|'Welding')=>void}){
  const ui=useInterfaceText()

  const t=(en:string,ja:string)=>bilingualText(language,en,ja)
  const [options,setOptions]=useState(defaultOptions),[search,searchCases]=useState('')
  const [view,setView]=useState<'baseline'|'candidate'>('candidate'),[time,setTime]=useState(0),[playing,play]=useState(false)
  const [completed,finish]=useState<{key:string;data?:ManufacturingResult;error?:string}|null>(null)
  const key=packet?packet.snapshot.id+'|'+JSON.stringify(options):''
  const result=completed?.key===key?completed.data:undefined
  const error=completed?.key===key?completed.error:undefined
  const cases=useMemo(()=>retrieveCases('',packet),[packet])
  const query=search.trim().toLocaleLowerCase(language)
  const reports=cases.filter(record=>
    [record.id,record.name,ui(record.name),record.process,ui(record.process)].join(' ').toLocaleLowerCase(language).includes(query))
  const laser=useMemo(laserPanel,[])
  useEffect(()=>{
    if(!packet)return
    let active=true
    let worker:Worker
    try{
      worker=new ManufacturingWorker()
      worker.onmessage=({data})=>{if(active)finish({key,data:data.result,error:data.error})}
      worker.onerror=()=>{if(active)finish({key,error:'The local simulation worker could not start.'})}
      worker.postMessage({packet,options})
    }catch{finish({key,error:'The local simulation worker could not start.'});return}
    return ()=>{active=false;worker.terminate()}
  },[packet,key,options])
  const program=result?.result?.[view==='baseline'?'baseline':'optimized']
  const job=result?.job
  const run=job?.[view]
  const elapsed=program?Math.min(time,program.time):0
  const activeEvent=run?.events.find(e=>elapsed<e.t1_s)??run?.events.at(-1)
  useEffect(()=>{
    if(!playing||!program)return
    const handle=window.setInterval(()=>setTime(s=>Math.min(program.time,s+.75)),55)
    return ()=>clearInterval(handle)
  },[playing,program])
  useEffect(()=>{if(program&&time>=program.time)play(false)},[time,program])
  const edit=(patch:Partial<SetupOptions>)=>{play(false);setTime(0);setOptions({...options,...patch})}
  const chooseView=(next:typeof view)=>{play(false);setTime(0);setView(next)}
  return <div className="mf-review">
    <section className="panel pad">
      <div className="mf-head"><h2>{t('Approved design','承認済み設計')}</h2><small>{manufacturingVersion}</small></div>
      <p>{packet?packet.snapshot.projectId+' · r'+packet.snapshot.version+' · '+packet.snapshot.reviewer+' · '+packet.snapshot.sourceKind:
        ui("Approve the DI-01 plate or DI-12 pocket in Design Studio, then select Send review to Manufacturing Review.")}</p>
      <button className="compact" onClick={onDesign}>{t('Open Design Studio','設計スタジオを開く')}</button>
      {packet&&!result&&!error&&<p role="status">{ui("Evaluating the approved snapshot…")}</p>}
      {error&&<p role="alert">{ui(error)}</p>}
      {result&&!job&&<p role="alert">{result.reasons.filter((reason):reason is string=>Boolean(reason)).map(ui).join(' · ')}{ui(". This snapshot remains available in Design Studio for manual review.")}</p>}
      {result?.result?.valid==='FAIL'&&<p role="status">{ui("No candidate passed the modeled gates. The baseline replay is retained as evidence.")}</p>}
    </section>

    {job&&program&&run&&result.result&&<>
      <div className="mf-grid">
        <section className="panel">
          <div className="panelhead"><h2>{ui("Stock and toolpath replay")}</h2><small>1 mm Z-map · {ui(view==='baseline'?'Baseline':'Candidate')}</small></div>
          <div className="mf-viewport"><CncViewer program={program} seconds={elapsed} capacity={12} paths reset={0} neutral/></div>
          <div className="mf-tools">
            <button className="compact" onClick={()=>{if(time>=program.time)setTime(0);play(!playing)}} aria-label={ui(playing?'Pause replay':'Play replay')}>{playing?<Pause size={14}/>:<Play size={14}/>}</button>
            <input aria-label={ui("Manufacturing timeline")} type="range" min={0} max={program.time} step="any" value={elapsed} onChange={e=>{play(false);setTime(Number(e.target.value))}}/>
            <button className="compact" aria-pressed={view==='baseline'} onClick={()=>chooseView('baseline')}>{ui("Baseline")}</button>
            <button className="compact" aria-pressed={view==='candidate'} onClick={()=>chooseView('candidate')}>{ui("Candidate")}</button>
          </div>
          <div className="mf-event"><span>{format(elapsed)} / {format(program.time)} s</span><span>{ui("Event")} {activeEvent?.id} · {activeEvent&&ui(activeEvent.kind)} · {activeEvent?.toolId??ui('No active tool')}</span></div>
        </section>
        <section className="panel pad">
          <h2>{ui("Setup and assumptions")}</h2>
          <div className="mf-tools mf-start">
            <label className="field">{ui("Fixture scenario")}<select value={options.scenario} onChange={e=>edit({scenario:e.target.value as SetupOptions['scenario']})}>
              <option value="clearance">{ui("Clearance envelope")}</option><option value="interference">{ui("Obstructed envelope")}</option></select></label>
            <label className="field">{ui("Friction coefficient")}<select value={options.friction??''} onChange={e=>edit({friction:e.target.value?Number(e.target.value):null})}>
              <option value="">{ui("Unknown")}</option><option value="0.1">0.10</option><option value="0.25">0.25</option><option value="0.35">0.35</option></select></label>
            <label className="field">{ui("Accepted parts assumption")}<select value={options.acceptedParts??''} onChange={e=>edit({acceptedParts:e.target.value===''?null:Number(e.target.value)})}>
              <option value="">{ui("Unmeasured")}</option><option value="0">{ui("0 scenario")}</option><option value="1">{ui("1 scenario")}</option></select></label>
          </div>
          <div className="row">{ui("Blank · mm")}<b>{job.initialStock&&[job.initialStock.width,job.initialStock.depth,job.initialStock.height].join(' × ')}</b></div>
          <div className="row">{ui("Locator rank")}<b>{job.setups[0].rank} / 6</b></div>
          <div className="row">{ui("Friction capacity / demand")}<b>{format(job.setups[0].friction.availableN,1)} / {job.setups[0].lateralN} N</b></div>
          <div className="row">{ui("Overturning / resisting moment")}<b>{format(job.setups[0].loadMomentNm)} / {format(job.setups[0].restoringMomentNm)} N·m</b></div>
          <details className="mf-details"><summary>{ui("3-2-1 contact sheet")}</summary>
            {job.setups[0].contacts.map((c,i)=><div className="row" key={i}>{ui("Contact")} {i+1} <b>({c.pointLocalMm.map(n=>n.toFixed(1)).join(', ')}) · normal ({c.normalLocal.join(', ')})</b></div>)}
            <p>{ui("Reference strip deflection")} {format(job.setups[0].referenceStrip.deflectionMm,5)} {ui("mm under the synthetic beam load.")}</p>
          </details>
        </section>
      </div>
      <div className="mf-grid">
        <section className="panel pad"><h2>{ui("Process plan")}</h2>
          <small>{result.result.evaluated} {ui("evaluated ·")} {result.result.rejected} {ui("rejected")}</small>
          {run.operations.map(op=><div className="row" key={op.id}><span>{op.id} · {op.ruleId}<small className="mf-line">{op.requirementIds.join(', ')||ui('Datum preparation')} {ui("· after")} {op.predecessors.join(', ')||ui('start')}</small></span>
            <b>{op.toolId}<small className="mf-line">{format(op.stockBeforeMm3,0)} → {format(op.stockAfterMm3,0)} mm³</small></b></div>)}
          {job.rejectedAlternatives.length>0&&<details className="mf-details" open><summary>{ui("Rejected alternatives")}</summary>{job.rejectedAlternatives.map((x,i)=><p key={i}>{x.order.join(' → ')} · {x.reasons.map(ui).join(', ')}</p>)}</details>}
        </section>
        <section className="panel pad"><h2>{ui("Resource comparison")}</h2>
          {(['cycle','energy','removed','specific'] as const).map(field=>{
            const a=job.metrics[0][field],b=job.metrics[1][field]
            return <div className="row" key={field}><span>{ui({cycle:'Cycle time',energy:'Electricity',removed:'Removed stock',specific:'Specific energy'}[field])}<small className="mf-line">{ui(b.origin)} · {b.unit}</small></span><b>{format(a.value,field==='energy'||field==='specific'?4:2)} → {format(b.value,field==='energy'||field==='specific'?4:2)}</b></div>
          })}
          <small>{ui("Baseline → candidate. Energy excludes setup and rework. Uncertainty and measured quality are unavailable.")}</small>
        </section>
      </div>
      <section className="panel pad"><h2>{ui("Verification and RMIR events")}</h2>
        {job.checks.map(check=><div className="row" key={check.id}><span>{ui(check.id.replaceAll('_',' '))}<small className="mf-line">{ui(check.reason)}</small></span><b>{ui(check.status.toUpperCase())}</b></div>)}
        <details className="mf-details"><summary>{ui("Event at playhead")}</summary><pre>{JSON.stringify(activeEvent,null,2)}</pre></details>
        <div className="mf-tools mf-start"><button className="outline" onClick={()=>download(job.id+'-manufacturing-review.json',job)}><Download size={14}/> {ui("Export manufacturing review")}</button>
          <button className="compact" disabled>{ui("Machine export locked")}</button></div>
      </section>
    </>}

    <section className="panel pad"><div className="mf-head"><h2>{ui("Manufacturing Memory")}</h2><small>{ui("Deterministic retrieval · synthetic cases")}</small></div>
      <label className="field">{ui("Search cases")}<input className="mf-search" value={search} onChange={e=>searchCases(e.target.value)} placeholder={ui("Part, process or benchmark ID")}/></label>
      <div className="mf-memory">{reports.map(r=><div className="row" key={r.id}><span>{r.id} · {ui(r.name)}<small className="mf-line">{r.process} · r{r.revision}</small></span>
        <b>{ui(r.reason??r.routeStatus)}{r.distance!==null&&<small className="mf-line">{ui("Distance")} {format(r.distance,3)}</small>}</b></div>)}
        {!reports.length&&<p>{ui("No matching cases.")}</p>}</div>
      <small>{ui("Approved designs can retrieve comparable geometry. Matching never transfers material, fixture or operator approval.")}</small>
    </section>
    <section className="panel pad">
      <h2>{ui("Laser and welding scope")}</h2>
      <div className="mf-grid">
        <div><strong>{ui("Laser panel and rectangular remnant")}</strong><p>{ui(processScopes.laser)}</p>
          <svg className="mf-laser" viewBox="0 0 160 90" role="img" aria-label={ui("Laser panel cut outline and enclosed inner cut")}>
            <rect width="160" height="90" fill="#141517" stroke="#73777d"/>
            {laser.contours.map(c=><polyline key={c.id} points={c.points.map(p=>p.slice(0,2).join(',')).join(' ')} fill="none" stroke="#dae0e7" strokeWidth="1"/>)}
          </svg>
          <div className="row">{ui("Enclosing blank utilization")}<b>{format(100*laser.utilization,1)}%</b></div>
          <div className="row">{ui("Gas-on piercing and cutting")}<b>{format(laser.gas,4)} Nm³</b></div>
          <div className="mf-tools mf-start"><button className="compact" onClick={()=>onPath('Laser')}>{ui("Open Laser playback")}</button>
          <button className="compact" onClick={()=>download('reforge-laser-review.json',{...laser,reviewOnly:true,modelVersion:manufacturingVersion})}>{ui("Export laser events")}</button></div>
        </div>
        <div><strong>{ui("Welding heat and gas example")}</strong><p>{ui(processScopes.weld)}</p>
          <div className="row">{ui("Heat: 20 V · 100 A · 0.8 · 5 mm/s")}<b>{weldHeat(20,100,.8,5)} J/mm</b></div>
          <div className="row">{ui("Argon: 12 L/min · 30 s")}<b>{weldGasLiters(12,30)} L</b></div>
          <button className="compact" onClick={()=>onPath('Welding')}>{ui("Open Welding playback")}</button>
        </div>
      </div>
    </section>
    <section className="panel pad"><h2>{ui("Model provenance")}</h2>
      <p>{ui("Physics and deterministic rules only. Learning models, model accuracy and industrial measurements are unavailable.")}</p>
      <div className="row">{ui("Case labels")}<b>{ui("Original synthetic CAD, drawing and fixture scenarios")}</b></div>
      <div className="row">{ui("Machine integration")}<b>{ui("Offline · review only")}</b></div>
    </section>
  </div>
}
