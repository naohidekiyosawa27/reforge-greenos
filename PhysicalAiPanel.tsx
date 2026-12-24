import {useEffect,useMemo,useRef,useState} from 'react'
import {Download,Pause,Play,Radio,Upload} from 'lucide-react'
import {CartesianGrid,Legend,Line,LineChart,ReferenceLine,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts'
import type {Language} from './locale'
import {edgeRecordingJson,edgeTraceCsv,inspectEdgeTrace,maxEdgeCsvBytes,parseEdgeCsv,parseEdgeRecording,simulateEdgeTrace,
  type EdgePlan,type EdgeScenario,type EdgeTrace} from './physicalAi'
import './physicalAi.css'

const copy={
  title:['Physical AI · Edge observer','Physical AI · Pemantau Edge','Physical AI · エッジモニター'],
  synthetic:['Synthetic replay','Replay sintetis','合成データ再生'],
  imported:['Imported recording','Rekaman impor','読み込んだデータ'],
  importedDemo:['Imported synthetic trace','Rekaman sintetis impor','読み込んだ合成データ'],
  pilot:['Recorded power needs machine-specific calibration and job alignment for state inference.',
    'Inferensi kondisi memerlukan kalibrasi per mesin dan penyelarasan waktu job.',
    '状態推定には、実機ごとの校正とジョブ時刻の照合が必要です。'],
  demo:['Estimate the load state from power samples and compare it with the optimized job.',
    'Estimasi kondisi beban dari sampel daya dan bandingkan dengan job optimasi.',
    '電力サンプルから負荷状態を推定し、最適化後のジョブと比較します。'],
  scenario:['Sensor scenario','Skenario sensor','センサーシナリオ'],
  nominal:['Nominal signal','Sinyal nominal','通常信号'],
  'excess-load':['Excess load','Beban berlebih','負荷増加'],
  'packet-loss':['Missing samples','Sampel hilang','サンプル欠落'],
  'clock-offset':['Clock offset','Selisih jam','時計オフセット'],
  upload:['Import telemetry CSV','Impor CSV telemetri','テレメトリ CSV を読み込む'],
  export:['Export Edge evidence','Ekspor bukti Edge','エッジ検証データを出力'],
  template:['Download CSV template','Unduh templat CSV','CSV テンプレートを取得'],
  return:['Back to job replay','Kembali ke replay job','ジョブ再生に戻る'],
  fileError:['Check the telemetry CSV format.','Periksa format CSV telemetri.','テレメトリ CSV の形式を確認してください。'],
  trace:['Power at the cursor','Daya pada posisi pemutaran','再生位置の電力'],
  planned:['Planned','Rencana','計画'],
  observed:['Observed','Observasi','観測'],
  phase:['Estimated load state','Estimasi kondisi beban','推定負荷状態'],
  standby:['Standby-like','Mirip siaga','待機相当'],
  travel:['Travel-like','Mirip gerak tanpa proses','空走相当'],
  process:['Process-like','Mirip proses aktif','加工相当'],
  unknown:['Unknown','Belum dapat ditentukan','判定不能'],
  coverage:['Signal coverage','Cakupan sinyal','信号カバー率'],
  observedEnergy:['Observed energy','Energi observasi','観測電力量'],
  plannedEnergy:['Planned on observed intervals','Rencana pada interval teramati','観測区間の計画電力量'],
  difference:['Observed − planned energy','Selisih energi observasi − rencana','観測 − 計画の電力量'],
  findings:['Findings for review','Temuan untuk ditinjau','レビュー項目'],
  none:['No deviations flagged in this replay.','Belum ada penyimpangan terdeteksi pada replay ini.','この再生では逸脱を検出していません。'],
  'signal-gap':['Signal gap','Sinyal terputus','信号欠落'],
  'above-reference':['Above planned load band','Di atas kisaran beban rencana','計画負荷帯を上回る'],
  'below-reference':['Below planned load band','Di bawah kisaran beban rencana','計画負荷帯を下回る'],
  model:['Model and signal assumptions','Asumsi model dan sinyal','モデルと信号の前提'],
  methodology:['Load bands are fitted on labeled synthetic samples. A persistent deviation needs two valid samples.',
    'Kisaran beban dipelajari dari sampel sintetis berlabel. Temuan deviasi memerlukan dua sampel valid berturut-turut.',
    '負荷帯はラベル付き合成サンプルから学習します。逸脱は有効な連続二点で判定します。'],
  gaps:['Energy uses valid samples. Gaps are excluded.',
    'Energi dihitung dari sampel valid. Interval yang hilang dikeluarkan.','電力量は有効サンプルから計算し、欠落区間を除きます。'],
  seek:['Telemetry position','Posisi telemetri','テレメトリ再生位置'],
  linked:['Reviewed CNC candidate','Kandidat CNC dari review','レビュー済み CNC 候補'],
  linkedDemo:['Compare sensor replay against the exact machining events approved for review.',
    'Bandingkan replay sensor dengan event pemesinan dari kandidat yang ditinjau.',
    'センサー再生をレビュー対象の加工イベントと比較します。'],
  linkedFile:['Recording aligned by declared job ID and clock. Use the comparison as review evidence.',
    'Rekaman dicocokkan melalui ID job dan waktu yang dideklarasikan. Gunakan hasilnya sebagai bukti review.',
    '宣言されたジョブ ID と時刻で照合します。比較結果はレビュー資料として使用します。'],
  importLinked:['Import recording','Impor rekaman','記録を読み込む'],
  linkedTemplate:['Download paired JSON','Unduh JSON pasangan','対応 JSON を取得'],
  linkedFileError:['Check the format and job revisions.','Periksa format dan revisi job.','形式とジョブの改訂版を確認してください。'],
  pathSource:['Use Path Studio replay','Gunakan replay Path Studio','ツールパスの再生に切り替える'],
  play:['Play observation','Putar observasi','観測を再生'],
  pause:['Pause observation','Jeda observasi','観測を一時停止'],
  pairStatus:['Comparison at cursor','Status perbandingan','比較状態'],
  transition:['Timing uncertainty near an event boundary','Ketidakpastian waktu di batas event','イベント境界の時刻不確かさ'],
  aligned:['Inside reference window','Dalam jendela rencana','参照範囲内'],
  missing:['Sample unavailable','Sampel tidak tersedia','サンプルなし'],
  unlinked:['Recording without a job reference','Rekaman tanpa referensi job','ジョブ参照なし'],
  'outside-reference':['Outside nominal cycle','Di luar siklus rencana','公称サイクル範囲外'],
  operation:['Operation','Operasi','工程'],
  setup:['Setup revision','Revisi setup','治具の改訂'],
  run:['Run','Run','実行 ID'],
  matchedEnergy:['Matched observed energy','Energi observasi pada interval sebanding','比較可能区間の観測電力量'],
  referenceCoverage:['Reference time covered','Cakupan waktu rencana','参照時間のカバー率'],
  cycleDelta:['Declared cycle − plan','Siklus deklarasi − rencana','宣言サイクル − 計画'],
  trainingResidual:['A residual band learned from synthetic power fluctuations is applied away from event boundaries.',
    'Kisaran deviasi dipelajari dari fluktuasi daya sintetis dan diterapkan di luar batas transisi event.',
    '合成電力変動から学習した残差帯をイベント境界外で適用します。'],
  transitions:['Samples near boundaries','Sampel dekat batas event','イベント境界付近のサンプル'],
  more:['Show all findings','Tampilkan semua temuan','すべての検出を表示'],
} as const
const languageIndex={en:0,id:1,ja:2} as const
const scenarios=['nominal','excess-load','packet-loss'] as const

function download(name:string,body:string,type:string){
  const url=URL.createObjectURL(new Blob([body],{type}))
  const link=document.createElement('a')
  link.href=url
  link.download=name
  link.click()
  window.setTimeout(()=>URL.revokeObjectURL(url),1000)
}

function chartRows(report:ReturnType<typeof inspectEdgeTrace>){
  const points=report.points
  const spans=report.reference?.spans??[]
  const start=points[0]?.seconds??0,end=points.at(-1)?.seconds??0
  const times=new Set(points.map(point=>point.seconds))
  for(const span of spans)if(span.startS>start&&span.startS<end)times.add(span.startS)
  if(report.reference&&report.reference.durationS>start&&report.reference.durationS<end)times.add(report.reference.durationS)
  for(let i=1;i<points.length;i++){
    if(points[i].missingBefore)times.add((points[i-1].seconds+points[i].seconds)/2)
  }
  let observedIndex=0,planIndex=0
  return [...times].sort((a,b)=>a-b).map(seconds=>{
    while(points[observedIndex+1]&&points[observedIndex+1].seconds<=seconds)observedIndex++
    while(spans[planIndex]&&spans[planIndex].endS<=seconds)planIndex++
    const observed=points[observedIndex],next=points[observedIndex+1],span=spans[planIndex]
    return {seconds,observed:observed&&(observed.seconds===seconds||next&&!next.missingBefore)?observed.powerKw:null,
      planned:span&&span.startS<=seconds?span.powerKw:null}
  })
}

export function PhysicalAiPanel({plan,elapsed,onSeek,onPathReplay,language}:{
  plan:EdgePlan;elapsed?:number;onSeek?:(seconds:number)=>void;onPathReplay?:()=>void;language:Language
}){
  const t=(key:keyof typeof copy)=>copy[key][languageIndex[language]]
  const [scenario,chooseScenario]=useState<EdgeScenario>('nominal')
  const [file,setFile]=useState<EdgeTrace|null>(null)
  const [localTime,setLocalTime]=useState(0)
  const [playing,play]=useState(false)
  const [showAll,seeAll]=useState(false)
  const [error,setError]=useState('')
  const requestId=useRef(0)
  const demo=useMemo(()=>simulateEdgeTrace(plan,scenario),[plan,scenario])
  const trace=file??demo
  const report=useMemo(()=>inspectEdgeTrace(trace,file&&!file.job?null:plan,file?'uploaded file':'built-in synthetic replay'),
    [trace,file,plan])
  const chart=useMemo(()=>chartRows(report),[report])
  const last=trace.samples.at(-1)?.seconds??0
  const first=trace.samples[0]?.seconds??0
  const local=!!(file||plan.binding)
  const cursor=local?localTime:(elapsed??0)
  const next=report.points.findIndex(point=>point.seconds>cursor)
  const at=next<0?report.points.at(-1):report.points[next-1]
  const current=at&&cursor-at.seconds<=trace.sampleIntervalS*1.5?at:null
  const seek=(seconds:number)=>{
    if(local){play(false);setLocalTime(seconds)}
    else onSeek?.(seconds)
  }
  useEffect(()=>{
    if(!playing)return
    let request=0,previous=performance.now()
    const frame=(now:number)=>{
      const dt=(now-previous)/1000
      previous=now
      setLocalTime(seconds=>Math.min(last,seconds+dt))
      request=requestAnimationFrame(frame)
    }
    request=requestAnimationFrame(frame)
    return ()=>cancelAnimationFrame(request)
  },[playing,last])
  useEffect(()=>{if(playing&&localTime>=last)play(false)},[last,localTime,playing])
  const format=(n:number|null,digits=2)=>n===null?'—':n.toLocaleString(language,{maximumFractionDigits:digits,minimumFractionDigits:digits})
  async function upload(input:File){
    const request=++requestId.current
    try{
      if(input.size>maxEdgeCsvBytes)throw Error('Telemetry file is too large.')
      const content=await input.text()
      const parsed=input.name.toLowerCase().endsWith('.json')||content.trimStart().startsWith('{')?
        parseEdgeRecording(content,plan):parseEdgeCsv(content)
      if(request!==requestId.current)return
      setFile(parsed)
      setLocalTime(parsed.samples[0].seconds)
      play(false)
      seeAll(false)
      setError('')
    }catch(cause){
      if(request===requestId.current)setError(cause instanceof Error?cause.message:'')
    }
  }

  return <section className="panel pad physical-ai" aria-label={t('title')}>
    <div className="physical-head"><h2><Radio size={17}/> {t('title')}</h2>
      <small className="physical-source">{t(file?(file.source==='recorded'?'imported':'importedDemo'):'synthetic')} · {trace.machineId}</small></div>
    {plan.binding&&<div className="physical-lineage">
      <strong>{t('linked')} · {plan.jobId}</strong>
      <span>{t('setup')} · {plan.binding.setupId} R{plan.binding.setupRevision}</span>
      <span title={plan.binding.runId}>{t('run')} · {plan.binding.runId.slice(0,12)}</span>
      {onPathReplay&&<button className="compact" onClick={onPathReplay}>{t('pathSource')}</button>}
    </div>}
    <p>{t(file?(file.job?'linkedFile':'pilot'):plan.binding?'linkedDemo':'demo')}</p>
    <div className="physical-actions">
      {file?<button className="compact" onClick={()=>{requestId.current++;setFile(null);setError('');setLocalTime(0);play(false);seeAll(false)}}>{t('return')}</button>:
        <label className="field">{t('scenario')}<select value={scenario} onChange={event=>{chooseScenario(event.target.value as EdgeScenario);seeAll(false)}}>
          {scenarios.map(value=><option key={value} value={value}>{t(value)}</option>)}
          {plan.binding&&<option value="clock-offset">{t('clock-offset')}</option>}
        </select></label>}
      <label className="outline physical-upload"><Upload size={15}/>{t(plan.binding?'importLinked':'upload')}
        <input type="file" accept={plan.binding?'.csv,text/csv,.json,application/json':'.csv,text/csv'}
          aria-label={t(plan.binding?'importLinked':'upload')} onChange={event=>{
          const input=event.currentTarget.files?.[0]
          event.currentTarget.value=''
          if(input)void upload(input)
        }}/>
      </label>
      {plan.binding?<button className="compact" onClick={()=>download('reforge-paired-telemetry.json',
        edgeRecordingJson(demo),'application/json')}>{t('linkedTemplate')}</button>:
        <button className="compact" onClick={()=>download('reforge-telemetry-template.csv',
          edgeTraceCsv({...demo,samples:demo.samples.slice(0,16)}),'text/csv;charset=utf-8')}>{t('template')}</button>}
      <button className="outline" onClick={()=>download('reforge-edge-evidence.json',
        JSON.stringify({...report,replayScenario:file?null:scenario},null,2),
        'application/json')}><Download size={15}/>{t('export')}</button>
    </div>
    {error&&<p className="physical-warning" role="alert">{t(plan.binding?'linkedFileError':'fileError')} {error}</p>}
    <div className="physical-kpis">
      <div><small>{t('trace')}</small><strong>{format(current?.powerKw??null)} kW</strong></div>
      <div><small>{t(plan.binding?'pairStatus':'phase')}</small>
        <strong className={plan.binding&&current?.deviation?'physical-warning':undefined}>
          {t(plan.binding?(current?.deviation??current?.comparison??'missing'):(current?.phase??'unknown'))}
        </strong>
        {plan.binding&&current?.operationId!=null&&<small>{t('operation')} {current.operationId} · #{current.eventId}</small>}</div>
      <div><small>{t('coverage')}</small><strong>{format(report.energy.coverage*100,1)}%</strong></div>
      <div><small>{t('observedEnergy')}</small><strong>{format(report.energy.observedKWh,4)} kWh</strong></div>
    </div>
    <div className="physical-chart">
      <ResponsiveContainer width="100%" height={225}>
        <LineChart data={chart} margin={{left:0,right:16,top:12,bottom:8}}>
          <CartesianGrid vertical={false} stroke="#303237"/>
          <XAxis type="number" dataKey="seconds" domain={['dataMin','dataMax']} unit=" s"
            tickFormatter={value=>Number(value).toLocaleString(language,{maximumFractionDigits:1})} tick={{fill:'#ced2d7',fontSize:12}}/>
          <YAxis unit=" kW" tick={{fill:'#ced2d7',fontSize:12}} width={62}/>
          <Tooltip labelFormatter={value=>format(Number(value),1)+' s'} formatter={value=>format(Number(value),3)+' kW'}
            contentStyle={{background:'#191a1d',borderColor:'#45474c',color:'#f0f2f4'}}/>
          {report.reference&&<Line type="stepAfter" dataKey="planned" name={t('planned')} stroke="#aeb5c2" strokeDasharray="5 4" dot={false} isAnimationActive={false}/>}
          <Line type="stepAfter" dataKey="observed" name={t('observed')} stroke="#e9eef5" strokeWidth={1.7} dot={false} isAnimationActive={false}/>
          <Legend iconType="plainline" wrapperStyle={{fontSize:12}}/>
          <ReferenceLine x={cursor} stroke="#e8b86d"/>
        </LineChart>
      </ResponsiveContainer>
    </div>
    {local&&<div className="physical-transport">
      <button className="compact" type="button" aria-label={t(playing?'pause':'play')} onClick={()=>{
        if(!playing&&localTime>=last)setLocalTime(first)
        play(!playing)
      }}>{playing?<Pause size={15}/>:<Play size={15}/>}</button>
      <label className="field">{t('seek')} · {format(cursor,2)} / {format(last,2)} s
        <input aria-label={t('seek')} type="range" value={cursor} min={first} max={last}
          step="any" onChange={event=>seek(Number(event.target.value))}/>
      </label>
    </div>}
    {report.reference&&<div className={'physical-totals'+(plan.binding?' physical-linked-totals':'')}>
      <span>{t('plannedEnergy')} <b>{format(report.energy.plannedForObservedKWh,4)} kWh</b></span>
      <span>{t('difference')} <b>{format(report.energy.deltaKWh,4)} kWh</b></span>
      {plan.binding&&<>
        <span>{t('matchedEnergy')} <b>{format(report.energy.matchedObservedKWh,4)} kWh</b></span>
        <span>{t('referenceCoverage')} <b>{format((report.energy.referenceCoverage??0)*100,1)}%</b></span>
        <span>{t('cycleDelta')} <b>{format(report.timing.cycleDeltaS,2)} s</b></span>
      </>}
    </div>}
    <div className="physical-findings">
      <h3>{t('findings')} · {report.findings.length}</h3>
      {report.findings.length===0?<p>{t('none')}</p>:
        report.findings.slice(0,showAll?undefined:8).map((finding,i)=><button type="button" className="compact physical-warning"
          onClick={()=>seek(finding.startS)} key={i}>{t(finding.kind)} · {format(finding.startS,1)}–{format(finding.endS,1)} s
          {finding.operationId!=null&&plan.binding?' · '+t('operation')+' '+finding.operationId:''}
          {finding.peakDeltaKw!==null?' · Δ '+format(finding.peakDeltaKw,2)+' kW':''}</button>)}
      {!showAll&&report.findings.length>8&&<button className="compact" onClick={()=>seeAll(true)}>{t('more')}</button>}
    </div>
    <details className="physical-details"><summary>{t('model')}</summary>
      {report.model?.kind==='load-bands'&&<><p>{t('methodology')}</p><div className="physical-bands">
        {report.model.bands.map(band=><div className="row" key={band.phase}>{t(band.phase)}
          <b>{format(band.minKw,2)}–{format(band.maxKw,2)} kW · n={band.samples}</b></div>)}
      </div></>}
      {report.model?.kind==='event-residual'&&<p>{t('trainingResidual')}</p>}
      {plan.binding&&<div className="row">{t('transitions')} <b>{report.timing.transitionSamples}</b></div>}
      <p>{t('gaps')}</p>
    </details>
  </section>
}
