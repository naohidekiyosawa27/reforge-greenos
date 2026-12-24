import {useInterfaceText} from './locale'
import {DesignStudio} from './DesignStudio'
import {ManufacturingReview} from './ManufacturingReview'
import {PhysicalAiPanel} from './PhysicalAiPanel'
import {ControllerLabPanel} from './ControllerLabPanel'
import {createEdgePlan,type EdgePlan} from './physicalAi'
import {DesignHandoffPanel} from './DesignHandoffPanel'
import type {DesignHandoff} from './designContracts'
import {createManufacturingSetup} from './manufacturingEngine'
import type {Setup} from './setupEngine'
import {parseCncRmir} from './cncRmir'
import {createNcPreview} from './rmirPreview'
import {CncStudio} from './CncStudio'
import kiyometaMark from './kiyometa-mark.png?inline'
import {inspectSetupMotion} from './setupMotion'
import {SetupContext} from './SetupContext'
import {SetupStudio} from './SetupStudio'
import {SchedulePlanner} from './SchedulePlanner'
import {NestingReview} from './NestingReview'
import {setupRecipe,type SetupTransfer} from './setupTransfer'
import {ResourceAI,resourceDefaults,resourceEstimate} from './ResourceAI'
import {bilingualText,InterfaceLanguage,presentation,useLanguage} from './locale'
import {compareConsumables,weldDefaults,type WeldAssumptions} from './weldConsumables'
import DataLab from './DataLab'
import {verifyRun,bundle,pathEventSeries,segmentState} from './audit'
import {library} from './library'
import {useState,useEffect,useMemo,useCallback} from 'react'
import {createRoot} from 'react-dom/client'
import {Activity,Boxes,Box,CalendarDays,ChevronRight,Download,Layers3,Route,ScanLine,Radio,Recycle,Code2,Play,Pause,RotateCcw,SplitSquareHorizontal,Clock3,Zap,Leaf,SlidersHorizontal,Cpu,Hexagon,GitBranch} from 'lucide-react'
import {BarChart,Bar,XAxis,YAxis,Tooltip,ResponsiveContainer,CartesianGrid} from 'recharts'
import Viewer from './Viewer'
import {IndustrialVisuals,type IndustrialScene} from './IndustrialVisuals'
import {demo,optimize,route,current,profiles,parseNC,sample,pathOptimizer,type Mode} from './engine'
import '@fontsource/barlow-condensed/700.css'
import '@fontsource/dm-sans/400.css'
import '@fontsource/dm-sans/600.css'
import './style.css'
const tabs=['Path studio','Universal Compiler','Edge telemetry','Circular materials','Data lab','Verification','Resource AI','Setup Studio','CNC Studio','Design Studio','Manufacturing Review','Schedule Planner'] as const,icons=[Route,Code2,Radio,Recycle,Boxes,ScanLine,Leaf,Layers3,Cpu,Hexagon,GitBranch,CalendarDays],modes=Object.keys(profiles) as Mode[]
const scheduleTab = tabs.indexOf('Schedule Planner')
const viewTabs = new Map([['edge',2],['circular',3],['resources',6],['setup',7],['cnc',8],['design',9],['manufacturing',10],['schedule',scheduleTab]])
const processVisual:Record<Mode,IndustrialScene>={Milling:'milling',Lathe:'lathe',Laser:'laser',Welding:'welding'}
const studioVisual:Partial<Record<number,IndustrialScene>>={2:'edge',3:'circular',7:'fixtures',8:'tools',9:'design',10:'design'}
const fmt=(n:number,d=1)=>n.toLocaleString('en-US',{maximumFractionDigits:d,minimumFractionDigits:d})
const sec=(n:number)=>Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0')
function Numeric({name,v,set,min=0,max=1e9}:{name:string,v:number,set:(n:number)=>void,min?:number,max?:number}){return <label className="field">{name}<input type="number" step="any" min={min} max={max} value={v} onChange={e=>set(Math.min(max,Math.max(min,Number(e.target.value))))}/></label>}
const weldFields: [keyof WeldAssumptions,string,number?,number?][] = [
 ['argonFlow','Argon flow · L/min'],
 ['preFlow','Pre-flow · s / start'],
 ['postFlow','Post-flow · s / stop'],
 ['extraPurge','Extra purge · % of unshielded travel',0,100],
 ['fillerGramsPerMeter','Filler · g/m of weld'],
 ['tungstenArcMinutes','Tungsten life · arc min/electrode',1],
]
function Consumables({result,update,display}:{result:ReturnType<typeof compareConsumables>,update:(assumptions:WeldAssumptions)=>void,display:ReturnType<typeof presentation>}){
 const {t,money,currency,costInput,toIdr}=display
 const pricingUnits={argonRpPerM3:'m³',fillerRpPerKg:'kg',tungstenRpPerElectrode:t('electrode')}
 const pricingNames={argonRpPerM3:'Argon',fillerRpPerKg:'Filler',tungstenRpPerElectrode:'Tungsten'}
 return <section className="panel pad consumables">
  <div className="panelhead plain"><h2>{t("Welding consumables")}</h2><small>{t("TIG / GTAW · DEMO ASSUMPTIONS")}</small></div>
  <p>{t("Compare argon, filler and tungsten for the same welds. Prices and process inputs are editable estimates.")}</p>
  <div className="consumable-scroll"><table><thead><tr><th>{t("Consumable")}</th><th>{t("Original / job")}</th><th>{t("Candidate / job")}</th><th>{t("Saved / month")}</th><th>{t("Savings / month")}</th></tr></thead>
  <tbody>{result.rows.map(row=><tr key={row.name}><th scope="row">{t(row.name)}<small> · {t(row.unit)}</small></th><td>{fmt(row.original,3)}</td><td>{fmt(row.candidate,3)}</td><td>{fmt(row.savedPerMonth,2)} {t(row.unit)}</td><td>{money(row.monthlySavingsRp)}</td></tr>)}</tbody></table></div>
  <div className="row">{t('Estimated consumable savings / month')} <b>{money(result.monthlySavingsRp)}</b></div>
  <p>{t("Argon includes time with the arc on, pre-flow, post-flow and assumed extra purge during travel. Filler follows weld length. Tungsten reflects wear allocated by arc time. Resequencing preserves weld length and arc time.")}</p>
  <details><summary>{t("Adjust consumable assumptions")}</summary><div className="fields">{weldFields.map(([key,label,min,max])=><Numeric key={key} name={t(label)} v={result.assumptions[key]} min={min} max={max} set={v=>update({...result.assumptions,[key]:v})}/>)}
  {Object.entries(pricingUnits).map(([id,unit])=>{
   const key=id as keyof typeof pricingUnits
   return <Numeric key={key} name={t(pricingNames[key])+' · '+currency+'/'+unit} v={costInput(result.assumptions[key])} set={v=>update({...result.assumptions,[key]:toIdr(v)})}/>
  })}</div></details>
 </section>
}
function Compiler({language}:{language:ReturnType<typeof useLanguage>['language']}){
  const ui=useInterfaceText()
const {t}=presentation(language);const [src,set]=useState(sample),[extended,X]=useState(false);const [exportError,setExportError]=useState(false)
let valid=false,output='';try{output=JSON.stringify(extended?parseCncRmir(src):parseNC(src),null,2);valid=true}catch(e){
 const message=e instanceof Error?e.message:String(e)
 const line=message.match(/^Line (\d+) · (.*)$/)
 const detail=line?.[2]??message
 if(language==='en')output=String(e)
 else {
  const colon=detail.indexOf(': ')
  const localized=colon<0?t(detail):t(detail.slice(0,colon))+' · '+detail.slice(colon+2)
  output=line?(language==='ja'?line[1]+' 行目':'Baris '+line[1])+' · '+localized:localized
 }
}
async function exportPreview(){
  setExportError(false)
  try {
    const preview=await createNcPreview(src,extended?'extended':'basic')
    const url=URL.createObjectURL(new Blob([JSON.stringify(preview,null,2)],{type:'application/json'}))
    const link=document.createElement('a')
    link.href=url
    link.download='reforge-rmir-preview.json'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(url),1000)
  } catch {
    setExportError(true)
  }
}
return <section className="panel pad"><h2>{t("NC → RMIR inspector")}</h2><p>{t("Declare G21 (mm) and G90 (absolute), then G0 or G1 with space-separated X Y Z words. Positive F on G1 sets modal feed in mm/min. Semicolon starts a comment. Other instructions reject the entire input.")}</p><label><input type="checkbox" checked={extended} onChange={e=>X(e.target.checked)}/> {ui("Extended RMIR · inch/mm, incremental, IJK arcs and tool state")}</label>{extended&&<p>{ui("Preview origin [0,0,0]. Explicit G17/G18/G19 required for arcs. Work offsets and machine-specific cycles require external verification.")} {ui("Declare G20/G21 before the first F block. On unit changes, F uses the previous units.")}</p>}<div className="twocol"><label>{t("NC input")}<textarea value={src} onChange={e=>set(e.target.value)} spellCheck={false}/></label><label>{t("Parser result")}<pre>{output}</pre></label></div><small>{t("Inspection only · imported motion is never reordered.")}</small><div className="actions"><button className="outline" disabled={!valid} onClick={exportPreview}><Download size={15}/> {ui("Export RMIR preview")}</button></div>{exportError&&<p role="alert">{ui("RMIR export is unavailable in this browser context.")}</p>}</section>}
function Remnants({t,blank}:{t:(key:string)=>string,blank?:number[]}){const [x,X]=useState(blank?.[0]??140),[y,Y]=useState(blank?.[1]??70),[mat,M]=useState('Aluminium');const stock=[{id:'AL-17',mat:'Aluminium',w:160,h:90},{id:'AL-28',mat:'Aluminium',w:210,h:120},{id:'ST-04',mat:'Steel',w:100,h:200}];const match=stock.filter(s=>(!blank||blank[2]===4)&&s.mat===mat&&(s.w>=x&&s.h>=y||s.w>=y&&s.h>=x)).sort((a,b)=>a.w*a.h-b.w*b.h)
return <section className="panel pad"><h2>{t("Remnant matching")}</h2><p>{t("Smallest rectangular demo offcut that fits the blank, allowing a quarter turn. Dimensions include your process allowance. All stock assumes 4 mm thickness.")}</p><div className="fields"><Numeric name={t("Blank length · mm")} v={x} set={X} min={1}/><Numeric name={t("Blank width · mm")} v={y} set={Y} min={1}/><label className="field">{t("Material")}<select value={mat} onChange={e=>M(e.target.value)}><option value="Aluminium">{t("Aluminium")}</option><option value="Steel">{t("Steel")}</option></select></label></div>{stock.map(s=><p className="row" key={s.id}>{s.id} · {t(s.mat)} <b>{s.w} × {s.h} mm</b></p>)}<strong>{match[0]?t('Best fit')+' · '+match[0].id+' / '+fmt(100*x*y/(match[0].w*match[0].h))+'% '+t('area utilization'):t('No matching stock')}</strong></section>}
function App(){

const {language,changeLanguage}=useLanguage()
const display=presentation(language)
const {t,money,amount,currency,costInput,toIdr,currencyNote}=display
const canOpenCncLab=location.hostname==='127.0.0.1'&&new URLSearchParams(location.search).get('source')==='controller'
const [cncLab,openCncLab]=useState(canOpenCncLab)
const [handoff,setHandoff]=useState<SetupTransfer|null>(null)
// Undefined selects the standalone review. Null means a linked job is waiting for its setup.
const [setupLink,setSetupLink]=useState<Setup|null|undefined>(undefined)
const [designSetup,setDesignSetup]=useState<Setup|null>(null)
const invalidateSetup=useCallback(()=>{
  setHandoff(null)
  setSetupLink(link=>link?null:link)
},[])
const [opened,setOpened]=useState(false)
const [plannerSetup,setPlannerSetup]=useState<string|null>(null)
const [requestedSetup,setRequestedSetup]=useState<{key:string}|null>(null)
const [designOpened,setDesignOpened]=useState(false)
const [designPacket,setDesignPacket]=useState<DesignHandoff|null>(null)
const [reviewedEdge,setReviewedEdge]=useState<{plan:EdgePlan;design:DesignHandoff['snapshot'];setup:Setup}|null>(null)
const invalidateDesign=useCallback(()=>{
  setDesignPacket(null)
  setDesignSetup(null)
  setSetupLink(undefined)
},[])
const [tab,T]=useState(()=>viewTabs.get(new URLSearchParams(location.search).get('view')??'')??0),[mode,M]=useState<Mode>('Milling'),[compare,C]=useState(false),[variant,V]=useState(true),[timePosition,S]=useState(0),[play,P]=useState(false),[speed,F]=useState(1),[reset,R]=useState(0),[settings,A]=useState(false)
const [jobs,J]=useState(2000),[rate,E]=useState(1500),[factor,G]=useState(.8),[yieldPct,Y]=useState(95),[investment,I]=useState(1500000)
const [selected,selectGeometry]=useState<Record<Mode,string>>({Milling:'default',Lathe:'LAT-01',Laser:'default',Welding:'default'})
const setupSeed=useMemo(()=>designPacket?createManufacturingSetup(designPacket):null,[designPacket])
useEffect(()=>{if(tab===7)setOpened(true);if(tab===9)setDesignOpened(true);if(tab!==scheduleTab)setPlannerSetup(null)},[tab])
const attached=useMemo(()=>handoff?setupRecipe(handoff):null,[handoff])
const recipe=(selected[mode]===attached?.id?attached:null)??library[mode].find(item=>item.id===selected[mode])
const geometryName=recipe?.name??profiles[mode].job
const geometryId=recipe?.id??(profiles[mode].code+'-008')
const {ops,sorted,a,b}=useMemo(()=>{const ops=recipe?.ops??demo(mode),origin=recipe?.home,sorted=optimize(ops,mode,origin);return {ops,sorted,a:route(ops,mode,origin),b:route(sorted,mode,origin)}},[mode,recipe])
const pathEdgePlan=useMemo(()=>createEdgePlan(geometryId,mode,b.moves),[geometryId,mode,b.moves])
const currentReviewedEdge=reviewedEdge&&reviewedEdge.design===designPacket?.snapshot&&reviewedEdge.setup===setupLink?reviewedEdge.plan:null
const inReviewedEdge=tab===2&&reviewedEdge!==null
const inCncLab=tab===2&&cncLab
const pathAudit=useMemo(()=>handoff&&recipe===attached&&handoff.keepOutVolumes.length>0&&Number.isFinite(handoff.toolRadiusMm+handoff.clearanceMm)
 ?inspectSetupMotion(b.moves,handoff.keepOutVolumes,handoff.toolRadiusMm+handoff.clearanceMm):null,[handoff,recipe,attached,b])
const [travel,showTravel]=useState(true)
const info=profiles[mode],end=tab!==2&&(compare||!variant)?a.time:b.time,save=(a.kwh-b.kwh)*jobs*rate,pct=(1-b.rapid/a.rapid)*100
const elapsed=Math.min(timePosition,end)
useEffect(()=>{if(!play)return;let id=0,prev=performance.now(),time=timePosition;const frame=(now:number)=>{time=Math.min(end,time+(now-prev)/1000*speed);prev=now;S(time);if(time>=end)P(false);else id=requestAnimationFrame(frame)};id=requestAnimationFrame(frame);return ()=>cancelAnimationFrame(id)},[play,speed,end])
function change(m:Mode){M(m);S(0);P(false);R(reset+1)}
function usePathEdge(){openCncLab(false);setReviewedEdge(null);S(0);P(false)}
const kpis=[
 {name:'Travel distance',unit:'mm',original:a.rapid,optimized:b.rapid},
 {name:'Cycle time',unit:'s',original:a.time,optimized:b.time},
 {name:'Energy / accepted part',unit:'kWh',original:a.kwh*100/yieldPct,optimized:b.kwh*100/yieldPct},
].map(row=>({...row,index:100*row.optimized/row.original}))
const [weldAssumptions,setWeldAssumptions]=useState(weldDefaults)
const consumables=useMemo(()=>mode==='Welding'?compareConsumables(a.moves,b.moves,weldAssumptions,jobs):null,[mode,a,b,weldAssumptions,jobs])
const [resourceInputs,setResourceInputs]=useState(resourceDefaults)
const resOriginal=resourceEstimate(mode,a,resourceInputs),resCandidate=resourceEstimate(mode,b,resourceInputs)
const resourceSavings=consumables?.monthlySavingsRp??((resOriginal.costIdr-resCandidate.costIdr)*jobs)
const totalSaving=save+resourceSavings
const checks=useMemo(()=>({Original:verifyRun(a,ops,mode),Candidate:verifyRun(b,sorted,mode)}),[a,b,ops,sorted,mode])
const [exportError,setExportError]=useState('')
const activeRun=variant||compare?b:a
const segment=activeRun.moves.find(m=>m.t1>=timePosition)??activeRun.moves.at(-1)!
async function download(asBundle=false) {
 setExportError('')
 try {
  const weldingConsumables=consumables&&{
   original:consumables.original,candidate:consumables.candidate,
   process:t(consumables.process),
   provenance:t(consumables.provenance),
   currency,
   assumptions:{
    argonFlow:weldAssumptions.argonFlow,
    preFlow:weldAssumptions.preFlow,
    postFlow:weldAssumptions.postFlow,
    extraPurge:weldAssumptions.extraPurge,
    fillerGramsPerMeter:weldAssumptions.fillerGramsPerMeter,
    tungstenArcMinutes:weldAssumptions.tungstenArcMinutes,
    argonPricePerM3:amount(weldAssumptions.argonRpPerM3),
    fillerPricePerKg:amount(weldAssumptions.fillerRpPerKg),
    tungstenPricePerElectrode:amount(weldAssumptions.tungstenRpPerElectrode),
    ...(currency==='IDR'?weldAssumptions:{}),
   },
   rows:consumables.rows.map(({name,unit,price,monthlySavingsRp,...quantities})=>({
    name:t(name),unit:t(unit),...quantities,price:amount(price),monthlySavings:amount(monthlySavingsRp),
    ...(currency==='IDR'?{monthlySavingsRp}:{}),
   })),
   monthlySavings:amount(consumables.monthlySavingsRp),
   ...(currency==='IDR'?{monthlySavingsRp:consumables.monthlySavingsRp}:{}),
 }
 const report={
  setupReview:recipe===attached?handoff:null,setupMotionReview:pathAudit,
  title:t('REFORGE GreenOS · simulation report'), language, currency,
  idrPerJpy:display.exchangeRateIdrPerJpy, currencyNote,
  mode,geometry:{id:geometryId,name:t(geometryName),difficulty:recipe?.difficulty&&t(recipe.difficulty)},
  pilot:t('Kiyometa KK · controller unverified · no measured data'),
  method:t(pathOptimizer(ops.length)==='exact-fixed-direction-tour'?'Exact search for independent fixed-direction operations':'Independent fixed-direction operations, nearest neighbor + 2-opt'),
  originalOrder:ops.map(o=>o.id),optimizedOrder:sorted.map(o=>o.id),
  assumptions:{
   jobsPerMonth:jobs,electricityPerKwh:amount(rate),kgCO2ePerKwh:factor,acceptedPercent:yieldPct,
   investment:amount(investment),...info,name:t(info.name),job:t(geometryName),
   ...(currency==='IDR'?{rupiahPerKwh:rate,investmentRp:investment}:{}),
  },
  jobs:[a,b].map(({time,rapid,air,kwh},i)=>({
   variant:i?'optimized':'original',cycleSeconds:time,travelMm:rapid,travelSeconds:air,
   kWhPerJob:kwh,kWhPerAcceptedPart:kwh*100/yieldPct,kgCO2ePerAcceptedPart:kwh*100/yieldPct*factor,
  })),
  kpiIndices:{baseline:100,formula:t('Simulated index = 100 × optimized value / original value.'),rows:kpis.map(row=>({...row,name:t(row.name)}))},
  resourceAI:consumables?{model:'TIG scenario',monthlySavings:amount(resourceSavings)}:{model:mode==='Laser'?'assist gas scenario':'cutting time / tool life',unit:resOriginal.unit,original:resOriginal.quantity,candidate:resCandidate.quantity,monthlySavings:amount(resourceSavings),currency,assumptions:mode==='Laser'?{flowNm3h:resourceInputs.flow,travelValvePercent:resourceInputs.valvePercent,pricePerNm3:amount(resourceInputs.gasPrice)}:{lifeMinutes:resourceInputs.toolMinutes,replacementCost:amount(resourceInputs.toolPrice)}},
  monthlySavings:amount(totalSaving),electricityMonthlySavings:amount(save),weldingConsumables,
  ...(currency==='IDR'?{monthlySavingRp:totalSaving,electricityMonthlySavingsRp:save}:{}),
  annualSimpleRoiPercent:investment>0?(12*totalSaving-investment)/investment*100:null,
  paybackMonths:totalSaving>0?investment/totalSaving:null,
  safety:t('Operator approval and independent machine safety validation required.'),
 }
 const output=asBundle?await bundle(geometryId,mode,ops,sorted,a,b,report):
  new Blob([JSON.stringify({...report,eventSeries:pathEventSeries(geometryId,mode,a,b)},null,2)],{type:'application/json'})
 const url=URL.createObjectURL(output)
 const link=document.createElement('a')
 link.href=url
 link.download='GreenOS-'+mode+'-'+geometryId+(asBundle?'-audit.zip':'-simulation.json')
 link.click()
 setTimeout(()=>URL.revokeObjectURL(url),1000)
 } catch(error) { setExportError(String(error)) }
}
const playback=<div className="transport"><button title={t(play?'Pause':'Play')} onClick={()=>{if(elapsed>=end)S(0);P(!play)}}>{play?<Pause size={15}/>:<Play size={15}/>}</button><span>{sec(elapsed)}</span><input aria-label={t("Playback timeline")} type="range" min="0" max={end} step=".05" value={elapsed} onChange={e=>{P(false);S(+e.target.value)}}/><span>{sec(end)}</span><select aria-label={t("Playback speed")} value={speed} onChange={e=>F(+e.target.value)}>{[.5,1,2,4,8].map(s=><option key={s} value={s}>{s}×</option>)}</select></div>
const edgeState=tab===2&&!inReviewedEdge&&!inCncLab?current(b.moves,elapsed):null
return <InterfaceLanguage.Provider value={language}><div className="shell"><aside><div className="brand"><Layers3 size={33}/><div>REFORGE<small>AI GREENOS</small></div></div><div className="navtitle">{t("WORKSPACE")}</div>{tabs.map((n,i)=>{const Icon=icons[i];return <button key={n} className={'nav '+(tab===i?'sel':'')} onClick={()=>T(i)}><Icon size={17}/>{t(n)}</button>})}<div className="pilot"><img className="pilot-logo" src={kiyometaMark} alt="" width={28} height={28}/><div>Kiyometa KK <span className="pilot-local-name" lang="ja">/ (株)キヨメタ</span><small>{t("Pilot workspace")}</small></div></div></aside><main><header><div className="crumb">{t("Workspace")} <ChevronRight size={13}/> <b>{t(tabs[tab])}</b></div><div className="header-controls"><div className="language-switch" role="group" aria-label={t('Language')}>
 <button type="button" lang="en" aria-pressed={language==='en'} onClick={()=>changeLanguage('en')}>EN</button>
 <button type="button" lang="ja" aria-pressed={language==='ja'} onClick={()=>changeLanguage('ja')}>日本語</button>
 <button type="button" lang="id" aria-pressed={language==='id'} onClick={()=>changeLanguage('id')}>ID</button>
 </div></div></header><article><div className="eyebrow"><span/> {t("Minimum Viable Product")} <em>V 2.0</em></div><div className="heading"><h1>{t(tabs[tab])}</h1>{tab<7&&!inReviewedEdge&&!inCncLab&&<button className="outline" onClick={()=>download()}><Download size={15}/> {t("Export report")}</button>}</div><p className="subtitle">{t(['Explore toolpaths and compare the impact of optimized motion.','Inspect source motion and its intermediate representation.',inCncLab?'Read job data from a CNC controller simulator through the local Edge adapter.':'Replay a synthetic power signal from the optimized job.','Find a usable offcut in the simulated stock inventory.','Explore the technical references and inspect their evidence limits.','Check the active job and download its reproducible analysis bundle.',language==='ja'?'ジョブごとの資源使用量を比較し、試算条件を調整します。':'Compare resource use per job and adjust the model assumptions.',language==='ja'?'治具の位置と段取りを比較します。':'Plan fixture placement and compare setup candidates.',language==='ja'?'複数工程の切削と工具交換をシミュレーションします。':'Plan multiple operations, replay stock removal and compare tool-change sequences.',language==='ja'?'図面とCADを照合し、製造要件を確認します。':'Pair a drawing with CAD, review requirements and prepare a manufacturing handoff.',language==='ja'?'承認した設計から工程と資源のシミュレーションを比較します。':'Compare process plans and resource estimates from one approved design snapshot.','Schedule parts, assign machines, and link each operation to a saved setup revision.'][tab])}</p>
{exportError&&<p role="alert">{exportError}</p>}{(tab===0||tab===2||tab===6)&&!inReviewedEdge&&!inCncLab&&<div className="machines">{modes.map((m,i)=>{const Icon=[Box,RotateCcw,ScanLine,Cpu][i];return <button className={mode===m?'active':''} key={m} onClick={()=>change(m)}><Icon size={17}/>{t(profiles[m].name)}</button>})}</div>}
{tab===2&&canOpenCncLab&&!inCncLab&&<button className="outline" onClick={()=>{openCncLab(true);P(false)}}>{t("Open CNC connection lab")}</button>}{tab!==scheduleTab&&!inCncLab&&<div className="industrial-entry"><IndustrialVisuals language={language} initial={studioVisual[tab]??processVisual[mode]}/></div>}
{(designOpened||tab===9)&&<div hidden={tab!==9}><DesignStudio language={language} onInvalidate={invalidateDesign} onHandoff={(packet,dest)=>{
  if(designPacket?.snapshot!==packet.snapshot){
    setDesignSetup(null)
    setSetupLink(undefined)
  }
  setDesignPacket(packet);T(dest)
}}/></div>}
{designPacket&&[0,6,7].includes(tab)&&<DesignHandoffPanel packet={designPacket} tab={tab} onBack={()=>T(9)}
  onPrepare={tab===7&&setupSeed?()=>{setDesignSetup(structuredClone(setupSeed));setSetupLink(null)}:undefined}/>}
{(opened||tab===7)&&<div hidden={tab!==7}><SetupStudio language={language} onInvalidate={invalidateSetup}
  requestedSetup={requestedSetup} onSchedule={key=>{setPlannerSetup(key);T(scheduleTab)}} designSetup={designSetup}
  onManufacturing={setup=>{
    if(designPacket?.snapshot.id!==setup.jobId||designSetup?.jobId!==setup.jobId)return
    setSetupLink(structuredClone(setup));T(10)
  }}
  onPath={(request:SetupTransfer)=>{const m=request.process==='cnc'?'Milling':request.process==='laser'?'Laser':'Welding';setHandoff(request);change(m);selectGeometry({...selected,[m]:setupRecipe(request).id});T(0)}}/></div>}
{tab===scheduleTab&&<SchedulePlanner language={language} initialSetup={plannerSetup} onOpenSetup={key=>{setRequestedSetup({key});T(7)}}/>}
{handoff&&attached&&recipe===attached&&tab!==7&&tab!==scheduleTab&&<SetupContext request={handoff} tab={tab} language={language}/>}
{(tab===0||tab===5)&&pathAudit&&<details className="panel pad" open={pathAudit.hits.length>0}>
  <summary>{language==='ja'?'干渉検出':language==='id'?'Deteksi Tabrakan':'Crash Detection'} · {pathAudit.hits.length} / {pathAudit.checkedSegments}</summary>
  <p>{language==='ja'?'最適化経路の工具先端を、段取り治具の拡張境界で連続検査します。':language==='id'?'Ujung alat di lintasan optimal diperiksa sepanjang geraknya terhadap batas fixture dari Setup Studio.':'Continuous optimized-path tip check against expanded fixture bounds from Setup Studio.'}</p>
  {pathAudit.hits.length>0&&<ul className="iv-crash-hits">{pathAudit.hits.slice(0,10).map(hit=><li key={hit.segment}>
    <button type="button" className="compact" onClick={()=>{T(0);P(false);V(true);S(hit.seconds)}}>
      #{hit.segment} · {hit.fixture} · {hit.seconds.toFixed(2)} s
    </button></li>)}</ul>}
</details>}
{tab===1&&attached&&<details className="panel pad"><summary>{language==='ja'?'段取りの中間表現':t("Setup motion records · mm")}</summary><pre>{JSON.stringify(attached.ops.map(op=>({featureId:op.id,motions:op.points.slice(1).map((to,i)=>({from:op.points[i],to,motion:'linear',feedMmMin:null}))})),null,2)}</pre></details>}
{tab===scheduleTab?null:tab===10?<ManufacturingReview key={designPacket?.snapshot.id??'empty'} packet={designPacket} setupLink={setupLink} language={language} electricityIdrKWh={rate} onSetup={()=>T(7)} onDesign={()=>T(9)} onPath={process=>{change(process);T(0)}} onEdge={plan=>{if(designPacket&&setupLink){setReviewedEdge({plan,design:designPacket.snapshot,setup:setupLink});openCncLab(false);P(false);T(2)}}}/>:tab===9?null:tab===8?<CncStudio language={language} setup={handoff}/>:tab===7?null:tab===6?<ResourceAI language={language} mode={mode} job={geometryName} original={a} candidate={b} inputs={resourceInputs} update={setResourceInputs} jobs={jobs} welding={consumables}/>:tab===4?<DataLab t={t} openJob={(m,id)=>{change(m);selectGeometry({...selected,[m]:id});T(0)}}/>:tab===5?<section className="panel pad"><div className="eyebrow">{t('JOB VERIFICATION')} · {geometryId}</div><h2>{t(geometryName)}</h2><p>{t("Recomputed from segment endpoints using the active simulation profile.")}</p><div className="twocol">{Object.entries(checks).map(([name,result])=><div key={name}><h2>{t(name)}</h2>{Object.entries(result).map(([key,ok])=><div className="row" key={key}>{language==='en'?key.replaceAll('_',' '):t(key)}<b>{t(ok?'Pass':'Failed')}</b></div>)}</div>)}</div><p>{t("Uncertainty unavailable. Controller configuration, collisions, robot kinematics and operator approval remain unverified.")}</p><button className="outline" onClick={()=>download(true)}><Download size={16}/> {t('Download audit ZIP')}</button></section>:tab===1?<Compiler language={language}/>:tab===3?<>
  <Remnants key={attached?.id} t={t} blank={recipe===attached&&handoff?.process==='laser'?handoff.stockDimensionsMm:undefined}/>
  <NestingReview language={language}/>
</>:inCncLab?<ControllerLabPanel language={language} onReplay={usePathEdge}/>:inReviewedEdge?(currentReviewedEdge?<PhysicalAiPanel key={currentReviewedEdge.binding?.runId} plan={currentReviewedEdge} language={language} onPathReplay={usePathEdge}/>:<section className="panel pad"><p role="alert">{t("The Edge reference expired after a design or setup change.")}</p><button className="outline" onClick={()=>T(10)}>{t("Return to Manufacturing Review")}</button> <button className="compact" onClick={usePathEdge}>{t("Use Path Studio replay")}</button></section>):edgeState?<><section className="panel pad"><div className="eyebrow">{t('VIRTUAL EDGE')} / {info.code}</div><h2>{t(info.name)} {t('power trace')}</h2><p>{t("Modelled draw follows travel and process segments on the optimized path. Playback uses the job clock.")}</p><h1>{fmt(edgeState.done?0:edgeState.work?info.active:info.idle)} kW</h1><p>{t(edgeState.done?'Job complete':edgeState.work?'Processing':'Travel')} · {sec(elapsed)} {t('elapsed')}</p>{playback}</section>
<PhysicalAiPanel key={mode+'|'+geometryId} plan={pathEdgePlan} elapsed={elapsed}
  language={language} onSeek={seconds=>{P(false);S(seconds)}}/></>:<>
<div className="geometry-picker"><label htmlFor="geometry">{t("Geometry")}</label><select id="geometry" value={selected[mode]} onChange={e=>{selectGeometry({...selected,[mode]:e.target.value});S(0);P(false)}}>{attached&&handoff&&({cnc:'Milling',laser:'Laser',welding:'Welding'}[handoff.process]===mode)&&<option value={attached.id}>{attached.name}</option>}{mode!=='Lathe'&&<option value="default">{t(profiles[mode].job)}</option>}{library[mode].map(item=><option key={item.id} value={item.id}>{item.difficulty?t(item.difficulty)+' · ':''}{t(item.name)}</option>)}</select><small>{geometryId} · {ops.length} {t('operations')}</small></div>{mode==='Lathe'&&<p className="lathe-note">{t("2-axis turning · X radial (radius) · Z axial · Finished part with illustrative finishing passes")}</p>}<div className="workspace"><section className="panel view"><div className="panelhead"><h2><Box/> {t('Toolpath viewer')}</h2><button className={'compact '+(compare?'on':'')} onClick={()=>{C(!compare);S(0);P(false)}}><SplitSquareHorizontal size={14}/> {t('Compare')}</button></div><div className={'stage '+(compare?'split':'')}>{(compare?[false,true]:[variant]).map(opt=><div className="scene" key={String(opt)}><Viewer recipe={recipe} moves={opt?b.moves:a.moves} t={timePosition} mode={mode} reset={reset} travel={travel} hits={opt?pathAudit?.hits:undefined}/><span className="stamp">{t(opt?'OPTIMIZED PATH':'ORIGINAL PATH')}</span></div>)}<button title={t("Reset camera")} className="reset" onClick={()=>R(reset+1)}><RotateCcw size={15}/></button><div className="legend"><span>━ {t(mode==='Welding'?'Weld':'Cutting')}</span><button aria-pressed={travel} title={t("Toggle travel paths")} onClick={()=>showTravel(!travel)}>{travel?"┄ "+t("Travel"):t("Travel hidden")}</button></div></div>{playback}<div className="viewfoot"><span>{geometryId} · {t(geometryName)}</span><button disabled={compare} onClick={()=>{V(!variant);S(0);P(false)}}>{t(variant?'View original':'View optimized')} →</button></div></section>
<section className="panel impact"><div className="panelhead"><h2><Activity/> {t('Job impact')}</h2><small>{t("MODEL · SYNTHETIC")}</small></div>{[[Route,'Travel reduction',pct,'%',fmt(a.rapid-b.rapid)+' '+t('mm saved')],[Clock3,'Cycle time saved',a.time-b.time,'s',sec(a.time)+' → '+sec(b.time)],[Zap,'Energy per accepted part',b.kwh*100/yieldPct,'kWh',t('Original')+' '+fmt(a.kwh*100/yieldPct,3)+' kWh']].map(([Icon,label,val,unit,sub],idx)=>{const Ico=Icon as typeof Route;return <div className="metric" key={idx}><div><Ico size={14}/>{t(String(label))}</div><strong>{fmt(Number(val),idx===2?3:1)} <small>{String(unit)}</small></strong><p>{String(sub)}</p></div>})}</section></div>
<details className="panel pad inspector"><summary>{t('Inspect current segment')} · {segmentState(segment.work,mode)}</summary><p>{t(variant||compare?'Candidate':'Original')} · {t('Operation')} {segment.id} · {fmt(segment.t0,2)}–{fmt(segment.t1,2)} s</p><div className="row">{t(mode==='Lathe'?'From → to (X radius, Z axial · mm)':'From → to (X, Y, Z · mm)')}<b>{(mode==='Lathe'?[segment.a[2],segment.a[0]]:segment.a).map(v=>fmt(v)).join(', ')} → {(mode==='Lathe'?[segment.b[2],segment.b[0]]:segment.b).map(v=>fmt(v)).join(', ')}</b></div></details><section className="panel pad indices"><h2><Activity/> {t("KPI indices")}</h2><p>{t("Original path = 100. Lower values indicate less travel, time or electricity for the same job.")}</p><div className="indexgrid">{kpis.map(row=><div key={row.name}><span>{t(row.name)}</span><strong>{fmt(row.index,1)}</strong><progress aria-label={t(row.name)+" "+t("index")} value={row.index} max={100}/><small>{fmt(row.original,row.unit==="kWh"?4:1)} → {fmt(row.optimized,row.unit==="kWh"?4:1)} {row.unit}</small></div>)}</div><small>{t("Simulated index = 100 × optimized value / original value.")}</small></section>
<div className="lower"><section className="panel pad"><div className="panelhead plain"><h2><Activity/> {t("Motion breakdown")}</h2><small>{t("SECONDS / JOB")}</small></div><ResponsiveContainer width="100%" height={116}><BarChart layout="vertical" data={[{name:t('Original'),Process:a.time-a.air,Travel:a.air},{name:t('Optimized'),Process:b.time-b.air,Travel:b.air}]} margin={{left:0,right:18,top:12,bottom:0}}><CartesianGrid horizontal={false} stroke="#303133"/><XAxis type="number" tick={{fontSize:10,fill:'#b0b1b3'}}/><YAxis type="category" dataKey="name" width={language==='ja'?82:68} tick={{fontSize:11,fill:'#cdced0'}}/><Tooltip cursor={false} contentStyle={{background:'#202123'}} formatter={v=>fmt(Number(v))+' s'}/><Bar name={t("Process")} dataKey="Process" stackId="a" fill="#dbe0e6" barSize={13}/><Bar name={t("Travel")} dataKey="Travel" stackId="a" fill="#737d8c"/></BarChart></ResponsiveContainer><small>{t("Light silver · process　 Slate · travel")} ({fmt(a.air)} → {fmt(b.air)} s)</small></section>
<section className="panel pad"><div className="panelhead plain"><h2><Leaf/> {t('Monthly outlook')}</h2><button title={t("Adjust assumptions")} onClick={()=>A(!settings)}><SlidersHorizontal size={16}/></button></div><strong className="money">{money(totalSaving)}</strong><p>{t((consumables||mode==='Laser')?"Estimated electricity + consumable savings / month":"Estimated electricity savings / month")}</p>{consumables&&<div className="row">{t("Electricity savings / month")} <b>{money(save)}</b></div>}<div className="row">{t("CO₂e per accepted part")} <b>{fmt(b.kwh*factor*100/yieldPct,3)} kg</b></div><div className="row">{t("Simple payback")} <b>{totalSaving>0?fmt(investment/totalSaving)+' '+t('months'):'—'}</b></div><div className="row">{t("12-month net ROI")} <b>{investment>0?fmt((12*totalSaving-investment)/investment*100)+"%":"—"}</b></div><small className="currency-note">{currencyNote}</small></section></div>
{consumables&&<Consumables result={consumables} update={setWeldAssumptions} display={display}/>}
{settings&&<section className="panel pad"><h2>{t("Scenario assumptions")}</h2><div className="fields">{[['Jobs / month',jobs,J,0],['kg CO₂e / kWh',factor,G,0],['Accepted yield %',yieldPct,Y,1]].map(([label,v,set,min],i)=><Numeric key={i} name={t(String(label))} v={Number(v)} set={set as (n:number)=>void} min={Number(min)} max={i===2?100:1e9}/>)}
 <Numeric name={t('Electricity rate')+' · '+currency+'/kWh'} v={costInput(rate)} set={v=>E(toIdr(v))}/>
 <Numeric name={t('Investment')+' · '+currency} v={costInput(investment)} set={v=>I(toIdr(v))}/>
 </div></section>}
<section className="panel pad"><h2><Route/> {t("Path AI · operation order")}</h2><p>{t(pathOptimizer(ops.length)==='exact-fixed-direction-tour'?
  'Exact search over the independent operation order. The route keeps each operation’s geometry, direction and clearance moves.':
  'Deterministic nearest-neighbor + 2-opt. Each independent operation retains its internal geometry, direction and clearance moves.')}</p><div className="row">{t("Original")} <b>{ops.map(o=>o.id).join(' → ')}</b></div><div className="row">{t("Optimized")} <b>{sorted.map(o=>o.id).join(' → ')}</b></div></section></>}
<footer>{t("Sustainable Industry Hack 2026 · Synthetic job data · Controller unconfirmed. Process-tip visualization only. Machine safety checks and operator approval required.")}</footer></article></main></div></InterfaceLanguage.Provider>}
function Startup(){
 useEffect(()=>{
  const overlay=document.getElementById('startup')
  const root=document.getElementById('root')
  if(!overlay||!root)return
  const bar=overlay.querySelector('[role="progressbar"]')
  const language=document.documentElement.lang
  bar?.setAttribute('aria-label',language==='id'?'Memuat REFORGE GreenOS':language==='ja'?'REFORGE GreenOS を読み込み中':'Loading REFORGE GreenOS')
  let fade=0
  // Keep the initial mark visible for at least one short transition on a warm load.
  const timer=window.setTimeout(()=>{
   bar?.setAttribute('aria-valuenow','100')
   root.inert=false
   root.removeAttribute('aria-busy')
   overlay.classList.add('is-ready')
   fade=window.setTimeout(()=>{overlay.hidden=true},matchMedia('(prefers-reduced-motion: reduce)').matches?0:190)
  },Math.max(0,430-performance.now()))
  return ()=>{clearTimeout(timer);clearTimeout(fade)}
 },[])
 return <App/>
}
createRoot(document.getElementById('root')!).render(<Startup/>)


