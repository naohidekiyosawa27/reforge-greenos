import {useInterfaceText} from './locale'
/// <reference types="vite/client" />
import {useEffect,useMemo,useRef,useState} from 'react'
import {Box,ChartNoAxesColumn,Download,Pause,Play,RotateCcw} from 'lucide-react'
import {Bar,BarChart,CartesianGrid,Legend,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts'
import {Canvas} from '@react-three/fiber'
import {OrbitControls} from '@react-three/drei'
import {CncViewer,ToolMesh} from './CncViewer'
import {customProfile,machineProfiles,machineTypes,operations,strategies,supportedStrategies,tools,type MachineProfile,type MachineType,type Strategy} from './cncCatalog'
import {cursor,jobs,simulateCnc,type CncInputs,type CncResults} from './cncEngine'
import {inspectCncCrashes} from './crashDetection'
import {geometryCatalog,runnableGeometry} from './cncGeometry'
import {fixtureBoxesAtStock} from './cncSetup'
import {summarizeBatch,type BatchAssumptions} from './cncPhysics'
import {bilingualText,presentation,type Language} from './locale'
import type {SetupTransfer} from './setupTransfer'
import datasetRegistry from './cnc-datasets.json'
import CncWorker from './cnc.worker?worker&inline'
import './cncStudio.css'

const defaults:Omit<CncInputs,'machine'>={job:jobs[0],strategy:'Zig-zag',endMill:'T06',
  cuttingSpeed:130,chipLoad:.045,specificForce:700,efficiency:.8,stepping:.5,densityKgM3:2700}
const customKey='reforge.cnc.custom.v1'
function initialCustom():MachineProfile {
  try{
    const data=JSON.parse(localStorage.getItem(customKey)??'null')
    if(data?.machine_id==='custom' && machineTypes.includes(data.machine_type))return {...customProfile(data.machine_type),...data}
  }catch{/* A fresh profile uses explicit unknowns. */}
  return customProfile(machineTypes[0])
}
const fmt=(n:number|null|undefined,d=2)=>n==null||!Number.isFinite(n)?'N/A':n.toLocaleString(undefined,{maximumFractionDigits:d})
const changed = (a:string,b:string)=>a===b?a:a+' → '+b

function NumberField({label,value,onValue,min=0,max=1e6,step='any',optional=false}:{
  label:string;value:number|null;onValue:(n:number|null)=>void;min?:number;max?:number;step?:'any'|number;optional?:boolean
}){
  const ui=useInterfaceText()

  const [draft,setDraft]=useState(value===null?'':String(value))
  useEffect(()=>setDraft(value===null?'':String(value)),[value])
  return <label className="cnc-field">{label}<input type="number" value={draft} step={step} min={min} max={max}
    placeholder={optional?ui("Unknown"):undefined} onChange={e=>setDraft(e.currentTarget.value)}
    onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}} onBlur={e=>{
      if(draft===''&&optional){onValue(null);return}
      const n=e.currentTarget.valueAsNumber
      if(e.currentTarget.validity.valid&&Number.isFinite(n))onValue(n)
      else setDraft(value===null?'':String(value))
    }}/></label>
}
function CustomEditor({profile,update}:{profile:MachineProfile;update:(p:MachineProfile)=>void}){
  const ui=useInterfaceText()

  const patch=(fields:Partial<MachineProfile>)=>update({...profile,...fields})
  const [invalid,setInvalid]=useState('')
  const jsonFields=[
    ['Power curve · [rpm,kW]','spindle_power_curve'],['Torque curve · [rpm,N·m]','spindle_torque_curve'],
    ['Fixture AABB · min / max XYZ mm','fixture_envelope'],
  ] as const
  const numeric=[
    ['Rapid · mm/min','rapid_velocity_mm_min',1,100000],['Acceleration proxy · mm/s²','axis_acceleration_mm_s2',1,20000],
    ['Jerk metadata · mm/s³','axis_jerk_mm_s3',1,1e6],['Tool change · s','tool_change_duration_s',.1,120],
    ['Idle power · kW','machine_idle_power_kw',0,100],['Auxiliary power · kW','auxiliary_power_kw',0,100],
    ['Magazine pockets','tool_magazine_capacity',1,100],
  ] as const
  return <details className="cnc-details"><summary>{ui("Custom Machine Profile")}</summary><div className="cnc-fields">
    {(['manufacturer','model','controller','axis_configuration','machine_coordinate_system'] as const).map(key=>
      <label className="cnc-field" key={key}>{key.replaceAll('_',' ')}<input maxLength={100} value={profile[key]??''}
        onChange={e=>patch({[key]:e.target.value})}/></label>)}
    <label className="cnc-field">{ui("Machine category")}<select value={profile.machine_type} onChange={e=>patch({machine_type:e.target.value as MachineType})}>
      {machineTypes.map(type=><option key={type}>{type}</option>)}</select></label>
    {numeric.map(([label,key,min,max])=><NumberField key={key} label={label} value={profile[key]} optional min={min} max={max}
      step={key==='tool_magazine_capacity'?1:'any'} onValue={val=>patch({[key]:val})}/>)}
    {['Minimum rpm','Maximum rpm'].map((label,i)=><NumberField key={label} label={label} value={profile.spindle_speed_min_max_rpm[i]} optional min={1} max={100000}
      onValue={v=>{const rpm=[...profile.spindle_speed_min_max_rpm] as MachineProfile['spindle_speed_min_max_rpm'];rpm[i]=v;patch({spindle_speed_min_max_rpm:rpm})}}/>)}
  </div><p>{ui("Measurements and controller limits need separate verification. Empty fields remain unknown.")}</p>
  <label className="cnc-field">{ui("Axis travel XYZ · mm · comma-separated")}
    <input key={profile.axis_travel_mm?.join(',')??'empty'} defaultValue={profile.axis_travel_mm?.join(', ')??''}
      onBlur={e=>{const s=e.currentTarget.value.trim(),n=s.split(',').map(Number)
        if(!s)patch({axis_travel_mm:null})
        else if(n.length===3&&n.every(v=>Number.isFinite(v)&&v>0&&v<=100000))patch({axis_travel_mm:n as [number,number,number]})
        else e.currentTarget.value=profile.axis_travel_mm?.join(', ')??''
      }}/></label>
  <details className="cnc-details"><summary>{ui("Engineering metadata and fixture envelope")}</summary>
    <p>{ui("Enter arrays of [rpm,value] or an object with min and max coordinate arrays. Curves are profile metadata.")}</p>
    <p>{ui("Enter the fixture bounds in stock-origin XYZ millimetres, with +Z pointing away from the stock.")}</p>
    <div className="cnc-fields">{jsonFields.map(([label,key])=><label key={key} className="cnc-field">{label}
      <input defaultValue={profile[key]===null?'':JSON.stringify(profile[key])} placeholder={ui("Unknown")} onBlur={e=>{
        try{
          const raw=e.currentTarget.value.trim()
          const p=raw===''?null:JSON.parse(raw)
          const isVector=(v:unknown,length:number)=>Array.isArray(v)&&v.length===length&&v.every(n=>Number.isFinite(n)&&Math.abs(n)<=1e6)
          const valid=key==='fixture_envelope'?p&&isVector(p.min,3)&&isVector(p.max,3)&&p.min.every((n:number,i:number)=>n<p.max[i]):
            Array.isArray(p)&&p.length>0&&p.length<=100&&p.every((pair,i)=>isVector(pair,2)&&pair[0]>0&&pair[1]>=0&&(i===0||p[i-1][0]<pair[0]))
          if(p!==null&&!valid)throw Error('Invalid shape')
          patch({[key]:p});setInvalid('')
        }catch{setInvalid(label+' is invalid. The previous field value is still in use.')}
      }}/>
    </label>)}</div>{invalid&&<p role="alert">{invalid}</p>}
  </details></details>
}

function CrashDetectionReview({run,language,fromSetup,onSeek}:{
  run:CncResults['optimized'];language:Language;fromSetup:boolean;onSeek:(seconds:number)=>void
}){
  const t=(en:string,ja:string)=>bilingualText(language,en,ja)
  const {checkedSegments,fixtureCount,contacts,uncheckedSegments,invalidFixtureNumbers}=useMemo(()=>inspectCncCrashes(run),[run])
  const [visible,setVisible]=useState(12)
  const reasonLabels={motion:t('Unsupported motion','未対応の動作'),orientation:t('Unsupported tool axis','未対応の工具軸'),tool:t('Missing or unsupported tool envelope','工具外形が未設定または未対応')}
  return <div className="grid gap-3">
    <p>{t('3-axis milling simulation only. The check sweeps fixed +Z tool and holder cylinders along the displayed program chords in stock-origin XYZ (mm).',
      '3軸フライス加工のシミュレーション専用。ストック原点のXYZ座標（mm）で、+Z方向に固定した工具とホルダーの円柱を表示経路の線分に沿って検査します。')}</p>
    <p>{t('Proxy contacts can overstate physical contact. The cylinders use nominal stick-out and tool length. Fixture boxes can include empty space. Actual machine motion, tool-changer hardware, inverse kinematics and certification are outside this check.',
      '円柱と禁止領域のボックスは実機より広く、干渉を過大に検出する場合があります。円柱の寸法は公称突出し量と工具長に基づきます。実機の動作、工具交換機構、逆運動学、認証は対象外です。')}</p>
    {fixtureCount===0&&<p aria-live="polite"><strong>{run.fixtures.length===0?
      t('No fixture boxes supplied. Apply a matching Setup Studio handoff or enter a custom profile fixture.',
        '治具領域がありません。対応するセットアップを適用するか、カスタムプロファイルに治具を入力してください。'):
      t('No valid fixture boxes to check.','検査できる有効な治具領域がありません。')}</strong></p>}
    {fixtureCount>0&&<>
      <p>{fromSetup?t('Setup keep-outs','セットアップの禁止領域'):t('Profile fixture boxes','プロファイルの治具領域')} · {fixtureCount} · {t('Segments checked','検査済み区間')} {checkedSegments}</p>
      <p aria-live="polite"><strong>{contacts.length>0?`${t('Potential proxy contacts','干渉の可能性')} · ${contacts.length}`:checkedSegments>0?
        t('No proxy contacts in the checked segments.','検査済み区間で近似外形の干渉は検出されませんでした。'):
        t('No mounted-tool segments could be checked.','検査できる工具装着区間がありませんでした。')}</strong></p>
    </>}
    {invalidFixtureNumbers.length>0&&<p>{t('Invalid fixture boxes skipped','無効な治具領域を除外しました')} · {invalidFixtureNumbers.join(', ')}</p>}
    {uncheckedSegments.length>0&&<details className="cnc-entry">
      <summary>{t('Unsupported segments','未対応の区間')} · {uncheckedSegments.length}</summary>
      {uncheckedSegments.slice(0,visible).map(({segmentId,operationId,startS,reason})=><div className="row flex-wrap" key={segmentId}>
        <span>#{segmentId} · {operationId} · {reasonLabels[reason]}</span><span>{fmt(startS,3)} s</span>
      </div>)}
    </details>}
    {contacts.length>0&&<ul className="m-0 list-none p-0">
      {contacts.slice(0,visible).map(contact=>{
        const from=fmt(contact.startS,3),to=fmt(contact.endS,3)
        return <li className="row flex-wrap" key={`${contact.segmentId}-${contact.fixtureNumber}-${contact.part}`}>
          <div className="grid gap-1">
            <strong>{contact.part==='tool'?t('Tool','工具'):t('Holder','ホルダー')} {contact.toolId} · {fromSetup?t('Keep-out','禁止領域'):t('Fixture','治具')} #{contact.fixtureNumber}</strong>
            <span>{t('Segment','区間')} #{contact.segmentId} · {contact.operationId} · {contact.phase??contact.motion}</span>
            <small>{from===to?from:`${from}–${to}`} s · {t('Tip XYZ','先端XYZ')} ({contact.pointMm.map(x=>fmt(x,2)).join(', ')}) mm</small>
          </div>
          <button type="button" className="compact" aria-label={`${t('Jump to contact','干渉時刻へ移動')} · #${contact.segmentId} · ${from} s`}
            onClick={()=>onSeek(contact.reviewS)}>{t('Jump to contact','干渉時刻へ移動')}</button>
        </li>
      })}
    </ul>}
    {Math.max(contacts.length,uncheckedSegments.length)>visible&&<div className="cnc-actions">
      <button type="button" className="compact" onClick={()=>setVisible(n=>n+12)}>{t('Show more results','さらに表示')}</button>
    </div>}
  </div>
}

export function CncStudio({language,setup}:{language:Language;setup?:SetupTransfer|null}){
  const ui=useInterfaceText()

  const t=(en:string,ja:string)=>bilingualText(language,en,ja)
  const [machineId,setMachine]=useState('demo-vmc'),[custom,setCustom]=useState(initialCustom)
  const [settings,setSettings]=useState(defaults)
  const [appliedSetup,applySetup]=useState(false),[target,showTarget]=useState(false),[alpha,setAlpha]=useState(1),[clip,setClip]=useState(false)
  const [batch,setBatch]=useState<BatchAssumptions>({attempts:1,accepted:null,setupSeconds:null,setupEnergyKWh:null,
    reworkSeconds:null,reworkEnergyKWh:null,electricityIdrKWh:null,materialIdr:null,laborIdr:null,reworkIdr:null,setupIdr:null})
  const display=presentation(language)
  const machine=machineId==='custom'?custom:machineProfiles.find(p=>p.machine_id===machineId)!
  const geometry=runnableGeometry.find(g=>g.name===settings.job)!
  const compatibleSetup=setup?.process==='cnc'&&geometry.stock&&[geometry.stock.width,geometry.stock.depth,geometry.stock.height]
    .every((length,i)=>Math.abs(length-setup.stockDimensionsMm[i])<1e-7)
  const input=useMemo(()=>({...settings,machine,setup:appliedSetup&&compatibleSetup&&setup?{
    id:setup.setupId,revision:setup.setupRevision,setupEnergyKWh:setup.setupEnergyKWh,fixtures:fixtureBoxesAtStock(setup),
  }:undefined}),[settings,machine,appliedSetup,compatibleSetup,setup])
  const [result,setResult]=useState<CncResults|null>(null),[fault,setFault]=useState('')
  const [time,setTime]=useState(0),[program,setProgram]=useState<'baseline'|'optimized'>('optimized')
  const [playing,play]=useState(false),[speed,setSpeed]=useState(12),[paths,showPaths]=useState(true),[reset,setReset]=useState(0)
  const [filter,setFilter]=useState(''),[viewTool,setViewTool]=useState('T06'),[preview,setPreview]=useState(false)
  const [crashOpen,setCrashOpen]=useState(false)
  const playbackSlider=useRef<HTMLInputElement>(null)
  const elapsed=useRef(0)
  useEffect(()=>{
    setResult(null);setFault('');play(false);elapsed.current=0;setTime(0)
    let stale=false,worker:Worker|undefined
    function fallback(){try{if(!stale)setResult(simulateCnc(input))}catch(error){if(!stale)setFault(String(error).replace(/^Error: /,''))}}
    const timer=window.setTimeout(()=>{
      try{
        worker=new CncWorker()
        worker.onmessage=({data})=>{if(!stale){if(data.error)setFault(data.error);else setResult(data.result)}}
        worker.onerror=()=>{worker?.terminate();fallback()}
        worker.postMessage(input)
      }catch{fallback()}
    },35)
    return ()=>{stale=true;clearTimeout(timer);worker?.terminate()}
  },[input])
  const run=result?.[program]
  const batchInputs={...batch,setupEnergyKWh:input.setup?input.setup.setupEnergyKWh:batch.setupEnergyKWh}
  const batchResult=run?summarizeBatch({time:run.time,energyKWh:run.energyKWh,
    toolingIdr:run.wear.every(w=>w.estimate?.costIdr!=null)?run.wear.reduce((sum,w)=>sum+w.estimate!.costIdr!,0):null},batchInputs):null
  useEffect(()=>{
    if(!playing||!run)return
    let id=0,last=performance.now()
    function tick(now:number){
      elapsed.current=Math.min(run!.time,elapsed.current+(now-last)/1000*speed)
      last=now;setTime(elapsed.current)
      if(elapsed.current<run!.time)id=requestAnimationFrame(tick)
      else play(false)
    }
    id=requestAnimationFrame(tick)
    return ()=>cancelAnimationFrame(id)
  },[playing,run,speed])
  function seek(seconds:number){elapsed.current=seconds;setTime(seconds)}
  function switchRun(key:'baseline'|'optimized'){
    if(!run||!result||key===program)return
    const previous=cursor(run.segments,time).segment
    const pair=(sections:typeof run.segments)=>sections.filter(s=>s.operation_id===previous.operation_id)
    const original=pair(run.segments),next=pair(result[key].segments)
    const start=original[0].startS,end=original.at(-1)!.endS
    const progress=Math.max(0,Math.min(1,(time-start)/(end-start)))
    setProgram(key);play(false);seek(next[0].startS+(next.at(-1)!.endS-next[0].startS)*progress)
  }
  function updateCustom(p:MachineProfile){
    setCustom(p)
    try{localStorage.setItem(customKey,JSON.stringify(p))}catch{/* session editing still works */}
  }
  function exportStudy(form:'json'|'csv'){
    if(!result)return
    const {geometry,valid,warnings,sourceKind,modelVersion}=result
    const usedTools=new Set([...result.baseline.order,...result.optimized.order].map(op=>op.toolId))
    const json=JSON.stringify({schemaVersion:2,reviewOnly:true,sourceKind,modelVersion,valid,warnings,units:{distance:'mm',duration:'s',power:'kW',energy:'kWh',cost:'IDR'},
      inputs:input,batchInputs,batchProgram:program,batchResult,geometry,
      toolDefinitions:tools.filter(tool=>usedTools.has(tool.id)).map(({id,diameterMm})=>({id,diameterMm})),
      method:result.method,evaluated:result.evaluated,baseline:{...result.baseline,finalHeights:Array.from(result.baseline.finalHeights)},
      optimized:{...result.optimized,finalHeights:Array.from(result.optimized.finalHeights)}},null,2)
    const csv=[
      ['source_kind','model_version','valid','review_only','warnings','assumptions','program','operation','motion','tool','start_mm','end_mm','duration_s','energy_kWh','removed_mm3','status'],
      ...(['baseline','optimized'] as const).flatMap(program=>result[program].segments.map(seg=>
        [sourceKind,modelVersion,valid,'true',warnings.join(' | '),JSON.stringify(input),program,seg.operation_id,seg.motion_type,
          seg.tool_id,seg.start_position.join(' '),seg.end_position.join(' '),seg.estimated_duration_s,seg.estimated_energy_kwh,
          seg.removed_volume_mm3,seg.collision_check_status]))
    ].map(row=>row.map(value=>'"'+String(value??'').replaceAll('"','""')+'"').join(',')).join('\r\n')
    const url=URL.createObjectURL(new Blob([form==='json'?json:csv],{type:form==='json'?'application/json':'text/csv'}))
    const a=document.createElement('a');a.href=url;a.download='reforge-cnc-study.'+form;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  const state=run?cursor(run.segments,time):null
  const active=state?.segment
  const showOp=(value:string)=>value.toLowerCase().includes(filter.trim().toLowerCase())
  const demoOnly=machine.machine_type!==machineTypes[0]
  return <div className="cnc-studio">
    <section className="panel pad cnc-controls">
      <div className="panelhead plain"><h2>{t('Machining scenario','加工シナリオ')}</h2><small>{t('ENGINEERING SIMULATION','工学シミュレーション')}</small></div>
      <div className="cnc-fields">
        <label className="cnc-field">{t('Machine profile','機械プロファイル')}<select value={machineId} onChange={e=>setMachine(e.target.value)}>
          {machineProfiles.map(p=><option key={p.machine_id} value={p.machine_id}>{p.machine_id==='demo-vmc'?ui(p.model):p.manufacturer+' '+p.model}</option>)}
          <option value="custom">{t('Custom machine','カスタム機械')}</option></select></label>
        <label className="cnc-field">{t('Workpiece','ワーク')}<select value={settings.job} onChange={e=>setSettings({...settings,job:e.target.value,
          strategy:settings.strategy==='Helical'&&e.target.value!=='Circular pocket'?'Zig-zag':settings.strategy})}>
          {runnableGeometry.map(g=><option key={g.id} value={g.name}>{g.id} · {ui(g.name)}</option>)}</select></label>
        <label className="cnc-field">{t('Pocket strategy','ポケット戦略')}<select value={settings.strategy} onChange={e=>setSettings({...settings,strategy:e.target.value as Strategy})}>
          {strategies.map(s=><option key={s} value={s} disabled={!supportedStrategies.has(s)||s==='Helical'&&geometry.id!=='C03'}>
            {ui(s)}{s==='Helical'&&geometry.id!=='C03'?' · '+ui('C03 only'):supportedStrategies.has(s)?'':' · '+ui('reference')}</option>)}</select></label>
        <label className="cnc-field">{t('Pocket tool','ポケット工具')}<select value={settings.endMill} onChange={e=>setSettings({...settings,endMill:e.target.value as CncInputs['endMill']})}>
          {tools.filter(tool=>['T02','T06'].includes(tool.id)).map(tool=><option key={tool.id} value={tool.id}>{ui(tool.name)} · Ø{tool.diameterMm}</option>)}</select></label>
      </div>
      <p>{ui(machine.machine_type)} · {ui(machine.provenance)} · {ui(machine.validation_status)}{machine.source_url&&<> · <a href={machine.source_url} target="_blank" rel="noreferrer">{ui("Source ↗")}</a></>}</p>
      {!!setup&&<div>
        <p>{ui("Setup handoff")} {setup.setupId} · r{setup.setupRevision} · {setup.stockDimensionsMm.join(' × ')} mm</p>
        {compatibleSetup?<label><input type="checkbox" checked={appliedSetup} onChange={e=>applySetup(e.target.checked)}/> {ui("Use this fixture envelope in the stock frame")}</label>:
          <p>{ui("Choose a stock-matched CNC preset to use this fixture handoff.")}</p>}
      </div>}
      {machineId==='custom'&&<CustomEditor profile={custom} update={updateCustom}/>}
      <details className="cnc-details"><summary>{t('Engineering inputs','工学的な入力値')}</summary>
        <div className="cnc-fields">
          <NumberField label={ui("Cutting speed · m/min")} value={settings.cuttingSpeed} min={1} max={1000} onValue={n=>setSettings({...settings,cuttingSpeed:n!})}/>
          <NumberField label={ui("Chip load · mm/tooth")} value={settings.chipLoad} min={.001} max={1} onValue={n=>setSettings({...settings,chipLoad:n!})}/>
          <NumberField label={ui("Specific cutting force · N/mm²")} value={settings.specificForce} min={10} max={5000} onValue={n=>setSettings({...settings,specificForce:n!})}/>
          <NumberField label={ui("Power efficiency · fraction")} value={settings.efficiency} min={.1} max={1} onValue={n=>setSettings({...settings,efficiency:n!})}/>
          <NumberField label={ui("Pocket stepover · diameter fraction")} value={settings.stepping} min={.15} max={.5} onValue={n=>setSettings({...settings,stepping:n!})}/>
          <NumberField label={ui("Material density · kg/m³")} value={settings.densityKgM3??2700} min={1} max={30000}
            onValue={n=>setSettings({...settings,densityKgM3:n!})}/>
        </div>
        <p>{ui("Synthetic material, tool and electrical assumptions. Linear rest-to-rest timing when acceleration is configured, constant-velocity timing otherwise.")}</p>
        <label><input type="checkbox" checked={!!settings.taylor} onChange={e=>setSettings({...settings,
          taylor:e.target.checked?{exponent:.25,constant:300,replacementIdr:null}:null})}/> {ui("Enable Taylor tool-life scenario")}</label>
        {settings.taylor&&<div className="cnc-fields">
          <NumberField label={ui("Taylor exponent n")} value={settings.taylor.exponent} min={.01} max={1} onValue={n=>setSettings({...settings,taylor:{...settings.taylor!,exponent:n!}})}/>
          <NumberField label={ui("Taylor constant C")} value={settings.taylor.constant} min={1} max={5000} onValue={n=>setSettings({...settings,taylor:{...settings.taylor!,constant:n!}})}/>
          <NumberField label={'Replacement cost assumption · '+display.currency+' per tool'} value={settings.taylor.replacementIdr===null?null:display.costInput(settings.taylor.replacementIdr)}
            optional max={1e9} onValue={n=>setSettings({...settings,taylor:{...settings.taylor!,replacementIdr:n===null?null:display.toIdr(n)}})}/>
          <small>{ui("Illustrative common coefficients. RUL requires wear history and a replacement criterion.")}</small>
        </div>}
      </details>
      <details className="cnc-details"><summary>{t('View machine record','機械の仕様を表示')}</summary><pre>{JSON.stringify(machine,null,2)}</pre></details>
    </section>
    {fault?<section className="panel pad" role="status"><h2>{demoOnly?t('Reference profile','参照プロファイル'):t('Missing or invalid assumptions','入力値を確認してください')}</h2><p>{fault}</p></section>:
      !run||!result?<section className="panel pad" role="status">{t('Calculating both toolpaths…','工具経路を計算中…')}</section>:<>
      <div className="cnc-grid">
        <section className="panel">
          <div className="panelhead"><h2><Box/>{t('Stock removal & tool changer','材料除去と工具交換')}</h2>
            <div className="cnc-actions">{(['baseline','optimized'] as const).map(key=><button type="button" key={key} className="compact" aria-pressed={program===key}
              onClick={()=>switchRun(key)}>{key==='baseline'?t('Baseline','基準'):t('Optimized','最適化')}</button>)}</div></div>
          <div className="cnc-viewport"><CncViewer program={run} seconds={time} paths={paths} capacity={machine.tool_magazine_capacity!} reset={reset} alpha={alpha} target={target} clip={clip}/></div>
          <div className="cnc-player">
            <button type="button" className="compact" onClick={()=>{if(time>=run.time)seek(0);play(!playing)}}>
              {playing?<Pause size={15}/>:<Play size={15}/>} {playing?t('Pause','一時停止'):t('Play','再生')}</button>
            <input ref={playbackSlider} aria-label={t('Simulation time','シミュレーション時間')} type="range" min={0} max={run.time} step="any" value={Math.min(time,run.time)} onChange={e=>{
              const value=Number(e.target.value)
              seek(run.time-value<1e-8?run.time:value)
            }}/>
            <small>{fmt(time,1)} / {fmt(run.time,1)} s</small>
            <label><span className="sr-only">{ui("Playback speed")}</span><select value={speed} onChange={e=>setSpeed(Number(e.target.value))}>
              {[1,6,12,24,48].map(n=><option key={n} value={n}>{n}×</option>)}</select></label>
            <button type="button" className="compact" title={ui("Reset camera")} onClick={()=>setReset(reset+1)}><RotateCcw size={15}/></button>
          </div>
          <div className="cnc-viewfoot"><label><input type="checkbox" checked={paths} onChange={e=>showPaths(e.target.checked)}/> {t('Toolpath','工具経路')}</label>
            <label><input type="checkbox" checked={target} onChange={e=>showTarget(e.target.checked)}/> {t('Result ghost','加工後の形状')}</label>
            <label><input type="checkbox" checked={clip} onChange={e=>setClip(e.target.checked)}/> {t('Stock cutaway','断面表示')}</label>
            <label>{ui("Stock opacity")} <input type="range" min={.2} max={1} step={.05} value={alpha} onChange={e=>setAlpha(Number(e.target.value))}/></label>
            <span>{t('Stock grid','ストックの格子')} {run.grid.cell} mm · XYZ</span></div>
          {paths&&<div className="cnc-viewfoot">{ui("Cyan · cutting Slate · rapid/retract Mint · plunge Amber · ramp/helix")}</div>}
          <details className="cnc-details px-3 pb-3" open={crashOpen} onToggle={e=>setCrashOpen(e.currentTarget.open)}>
            <summary>{t('Crash Detection','干渉チェック')}</summary>
            {crashOpen&&<CrashDetectionReview key={program} run={run} language={language} fromSetup={!!input.setup}
              onSeek={seconds=>{play(false);seek(seconds);playbackSlider.current?.focus()}}/>}
          </details>
        </section>
        <section className="panel pad cnc-status">
          <h2>{t('Machine state','機械の状態')}</h2>
          <strong role="status">{active?.phase??active?.motion_type} · {active?.operation_id}</strong>
          <div className="row">{t('Spindle tool','主軸工具')} <b>{state?.mountedTool??'—'}</b></div>
          <div className="row">{t('Queued tool','次の工具')} <b>{active?.nextTool??'—'}</b></div>
          <div className="row">{ui("Spindle")} <b>{fmt(active?.spindle_speed_rpm,0)} rpm</b></div>
          <div className="row">{ui("Feed")} <b>{fmt(active?.feed_rate_mm_min,1)} mm/min</b></div>
          <div className="row">{ui("Nominal MRR")} <b>{fmt(active?.cutting_engagement?.nominalRemovalMm3Min,0)} mm³/min</b></div>
          <div className="row">{ui("Nominal cutting power")} <b>{fmt(active?.cutting_engagement?.nominalCuttingPowerKw,3)} kW</b></div>
          <div className="row">{ui("Stock-based cutting power")} <b>{fmt(active?.modeled_cut_power_kw,3)} kW</b></div>
          <div className="row">{ui("Nominal torque")} <b>{fmt(active?.cutting_engagement?.nominalTorqueNm,3)} N·m</b></div>
          <div className="row">{ui("Segment review")} <b>{active?.collision_check_status}</b></div>
          <p>{ui("Machine-specific trajectory, holder clearance and actual spindle load require verification.")}</p>
        </section>
      </div>
      <section className="panel pad cnc-review">
        <div className="panelhead plain"><h2><ChartNoAxesColumn size={17}/>{t('Baseline vs optimized','基準と最適化の比較')}</h2>
          <div className="cnc-actions"><button className="outline" type="button" onClick={()=>exportStudy('json')}><Download size={15}/> {t('Export study JSON','解析JSONを保存')}</button>
          <button className="outline" type="button" onClick={()=>exportStudy('csv')}>{ui("Export CSV")}</button></div></div>
        <div className="cnc-grid"><div>
          <div className="row">{ui("Cycle time · s")} <b>{changed(fmt(result.baseline.time),fmt(result.optimized.time))}</b></div>
          <div className="row">{ui("Tool loads incl. initial")} <b>{changed(fmt(result.baseline.cycles),fmt(result.optimized.cycles))}</b></div>
          <div className="row">{ui("Tool changing · s")} <b>{changed(fmt(result.baseline.changeSeconds),fmt(result.optimized.changeSeconds))}</b></div>
          <div className="row">{ui("Removed material · mm³")} <b>{changed(fmt(result.baseline.removedMm3,0),fmt(result.optimized.removedMm3,0))}</b></div>
          <div className="row">{ui("Electricity estimate · kWh")} <b>{changed(fmt(result.baseline.energyKWh,4),fmt(result.optimized.energyKWh,4))}</b></div>
          <div className="row">{ui("Estimated chips · kg")} <b>{fmt(run.chipMassKg,5)}</b></div>
          {input.setup&&<div className="row">{ui("Setup energy · kWh per batch")} <b>{fmt(input.setup.setupEnergyKWh,5)}</b></div>}
          <div className="row">{ui("Travel/envelope flags")} <b>{changed(fmt(result.baseline.flaggedSegments),fmt(result.optimized.flaggedSegments))}</b></div>
        </div><div className="cnc-chart"><ResponsiveContainer width="100%" height="100%"><BarChart layout="vertical" data={
          [{name:t('Baseline','基準'),motion:result.baseline.time-result.baseline.changeSeconds,atc:result.baseline.changeSeconds},
            {name:t('Optimized','最適化'),motion:result.optimized.time-result.optimized.changeSeconds,atc:result.optimized.changeSeconds}]}>
          <CartesianGrid stroke="#303133"/><YAxis type="category" dataKey="name" tick={{fill:'#d5d9df',fontSize:11}} width={74}/>
          <XAxis type="number" tick={{fill:'#a8a9ab',fontSize:11}} unit=" s"/><Tooltip formatter={v=>fmt(Number(v))+' s'} contentStyle={{background:'#181a1d'}}/>
          <Legend/><Bar dataKey="motion" name="Motion" fill="#747d8a" stackId="total"/><Bar dataKey="atc" name="Tool change" fill="#dbe0e6" stackId="total"/>
        </BarChart></ResponsiveContainer></div></div>
        <p>{result.evaluated}/{result.availableOrders} {ui("DAG orders simulated ·")} {result.rejected} {ui("rejected ·")} {result.valid}{ui(". Candidate must reproduce the same stock grid.")}</p>
        {result.warnings.map(warning=><p key={warning}>{warning}</p>)}
        <details className="cnc-details"><summary>{ui("Batch time, specific energy and cost scenario")}</summary>
          <p>{ui("Quantities refer to the chosen program. Enter known zero values explicitly. Setup and rework are batch-level and machining is multiplied by attempts.")}</p>
          <p>{t('Enter setup and rework costs excluding electricity, which the tariff already covers.','電気代は単価から計算されるため、段取りと手直しの費用には含めないでください。')}</p>
          <div className="cnc-fields">
            <NumberField label={ui("Batch attempts")} value={batch.attempts} min={1} max={100000} step={1}
              onValue={n=>setBatch({...batch,attempts:n!,accepted:batch.accepted!==null&&batch.accepted>n!?null:batch.accepted})}/>
            <NumberField label={ui("Assumed accepted parts")} value={batch.accepted} max={batch.attempts} step={1} optional onValue={n=>setBatch({...batch,accepted:n})}/>
            {([['setupSeconds','Setup · s'],['setupEnergyKWh','Setup energy · kWh'],['reworkSeconds','Rework · s'],
              ['reworkEnergyKWh','Rework energy · kWh'],['electricityIdrKWh','Electricity per kWh'],['materialIdr','Material per batch'],
              ['laborIdr','Labor per batch'],['reworkIdr','Rework cost per batch'],['setupIdr','Setup cost per batch']] as const)
              .filter(([key])=>key!=='setupEnergyKWh'||!input.setup)
              .map(([key,label])=>{
                const money=key.includes('Idr'), value=batch[key]
                return <NumberField key={key} label={money?label+' · '+display.currency:label}
                  value={money&&value!==null?display.costInput(value):value} optional max={1e9}
                  onValue={n=>setBatch({...batch,[key]:money&&n!==null?display.toIdr(n):n})}/>
              })}
          </div>
          <div className="row">{ui("Batch time · s")} <b>{fmt(batchResult?.timeSeconds,2)}</b></div>
          <div className="row">{ui("Batch electricity · kWh")} <b>{fmt(batchResult?.energyKWh,5)}</b></div>
          <div className="row">{ui("Electricity per accepted part · kWh")} <b>{fmt(batchResult?.secKWh,5)}</b></div>
          <div className="row">{ui("Batch cost")} <b>{batchResult?.costIdr==null?'N/A':display.money(batchResult.costIdr)}</b></div>
        </details>
        {settings.taylor&&<details className="cnc-details"><summary>{ui("Taylor tool-life estimates · assumed")}</summary>
          {run.wear.map(({toolId,estimate})=><div className="row" key={toolId}>{toolId} {ui("· estimated life")} {fmt(estimate?.lifeMinutes,1)} min
            <b>{ui("Damage")} {fmt(estimate?.damage,7)} {ui("· RUL N/A")}</b></div>)}</details>}
        <details className="cnc-details" open><summary>{t('Operation sequence and tool changes','工程順と工具交換')}</summary>
          <div className="cnc-timeline">
            {run.order.map(f=>{
              const start=run.segments.find(s=>s.operation_id===f.id)?.startS??0
              return <button type="button" className="compact" key={f.id} onClick={()=>{play(false);seek(start)}}>{f.id} · {f.toolId}</button>
            })}
          </div>
          {run.segments.filter(s=>s.phase).map(s=><div className="row" key={s.segment_id}>
            <button type="button" className="compact" onClick={()=>{play(false);seek((s.startS+s.endS)/2)}}>{s.phase}</button>
            <b>{s.nextTool} · {fmt(s.startS,1)} s</b>
          </div>)}
        </details>
      </section>
    </>}
    <section className="panel pad cnc-review">
      <h2>{t('Manufacturing libraries','加工ライブラリ')}</h2>
      <label className="cnc-field">{t('Search operations or tools','工程・工具を検索')}<input value={filter} onChange={e=>setFilter(e.target.value)} placeholder={ui("M03, drill, T06…")}/></label>
      <details className="cnc-details"><summary>{operations.length} {ui("operations ·")} {operations.filter(o=>o.implemented).length} {ui("simulated")}</summary>
        {operations.filter(o=>showOp(o.id+' '+o.name+' '+o.toolIds.join(' '))).map(o=><details className="cnc-entry" key={o.id}>
          <summary>{o.id} · {o.name} <small>{o.implemented?'Simulated · 3-axis':'Reference'}</small></summary>
          <p>{o.geometry} · {o.removal} · {o.parameters}</p><p>{o.precedence} · {o.toolIds.join(', ')||'Tool unspecified'}</p><small>{o.machines.join(' / ')}</small>
        </details>)}
      </details>
      <details className="cnc-details" onToggle={e=>setPreview(e.currentTarget.open)}><summary>{tools.length} {ui("parametric tools")}</summary>
        <div className="cnc-grid">
          <div><label className="cnc-field">{ui("Tool geometry")}<select value={viewTool} onChange={e=>setViewTool(e.target.value)}>
            {tools.filter(o=>showOp(o.id+' '+o.name)||o.id===viewTool).map(o=><option key={o.id} value={o.id}>{o.id} · {o.name}</option>)}</select></label>
            <pre>{JSON.stringify({...tools.find(item=>item.id===viewTool),compatibleOperations:operations.filter(o=>o.toolIds.includes(viewTool)).map(o=>o.id)},null,2)}</pre></div>
          {preview&&<div className="cnc-tool-preview"><Canvas camera={{position:[47,40,45],fov:42}} fallback={<p>{ui("WebGL unavailable.")}</p>}>
            <color attach="background" args={['#101114']}/><ambientLight intensity={1.6}/><directionalLight position={[35,50,20]} intensity={2}/>
            <OrbitControls target={[0,14,0]}/><ToolMesh tool={tools.find(item=>item.id===viewTool)!}/>
          </Canvas></div>}
        </div>
      </details>
      <details className="cnc-details"><summary>{strategies.length} {ui("toolpath strategies")}</summary>
        {strategies.map(s=><div className="row" key={s}>{s} <b>{supportedStrategies.has(s)?'Numerical 2.5D path':'Reference'}</b></div>)}
      </details>
      <details className="cnc-details"><summary>{geometryCatalog.length} {ui("geometry recipes and references")}</summary>
        {geometryCatalog.filter(g=>showOp(g.id+' '+g.name)).map(g=><div className="row" key={g.id}>{g.id} · {g.name}
          {g.status==='Implemented'?<button className="compact" type="button" onClick={()=>setSettings({...settings,job:g.name,strategy:g.id==='C03'?'Helical':'Zig-zag'})}>{ui("Load preset")}</button>:
            <b>{ui("Preview · no geometry solver")}</b>}</div>)}</details>
      <details className="cnc-details"><summary>{ui("Dataset registry and model provenance")}</summary>
        <p>{ui("Physics-only active. No trained model or measured partner data is loaded.")}</p>
        {datasetRegistry.datasets.map(d=><div className="row" key={d.id}>{d.id} · {d.title}
          <b>{d.url?<a href={d.url} target="_blank" rel="noreferrer">{d.access}</a>:d.access}</b></div>)}
      </details>
    </section>
  </div>
}
