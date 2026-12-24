import {useEffect,useState} from 'react'
import {Download,Radio} from 'lucide-react'
import {CartesianGrid,Line,LineChart,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts'
import type {Language} from './locale'
import {edgeTraceCsv} from './physicalAi'

type Snapshot={
  schemaVersion:1;source:'controller-simulator';access:'read-only'
  connection:{state:'connecting'|'connected'|'reconnecting';lastContactUtc:string|null;error:string|null;failures:number}
  machine:{id:string;type:string;sampleIntervalS:number}|null
  job:{id:string;runId:string;program:string;startUtc:string}|null
  observations:{sequence:number;elapsedS:number;sourceUtc:string;execution:'running'|'complete';
    operationId:string|null;phase:'rapid'|'cutting'|'tool-change'|'finished';spindleRpm:number;powerKw:number|null}[]
  summary:{durationS:number;coveredS:number;coverage:number|null;energyKWh:number|null;complete:boolean}
}
const words={
  title:['CNC controller connection','Koneksi controller CNC','CNC コントローラー接続'],
  scope:['Controller simulator · read-only','Simulator controller · baca-saja','コントローラーシミュレーター · 読み取り専用'],
  connecting:['Connecting to adapter','Menghubungkan ke adapter','アダプターに接続中'],
  connected:['Adapter connected','Adapter terhubung','アダプター接続済み'],
  reconnecting:['Controller disconnected · retrying','Controller terputus · mencoba ulang','コントローラー切断 · 再接続中'],
  unavailable:['Dashboard API unavailable','API dashboard tidak tersedia','ダッシュボード API に接続できません'],
  waiting:['Waiting for simulated job','Menunggu job simulasi','模擬ジョブを待機中'],
  running:['Running','Sedang berjalan','運転中'],
  complete:['Complete','Selesai','完了'],
  stale:['Latest saved readings','Pembacaan terakhir tersimpan','最後に保存された測定値'],
  machine:['Machine','Mesin','機械'],
  program:['Program','Program','プログラム'],
  sample:['Sequence','Urutan sampel','サンプル連番'],
  operation:['Operation','Operasi','工程'],
  seconds:['Cycle time','Waktu siklus','サイクル時間'],
  energy:['Observed energy','Energi observasi','観測電力量'],
  coverage:['Signal coverage','Cakupan sinyal','信号カバー率'],
  spindle:['Spindle','Spindel','主軸'],
  power:['Active power','Daya aktif','有効電力'],
  last:['Last controller contact','Kontak controller terakhir','コントローラーの最終応答'],
  export:['Export controller evidence','Ekspor bukti controller','コントローラー検証データを出力'],
  csv:['Export simulator CSV','Ekspor CSV simulator','シミュレーター CSV を出力'],
  rapid:['Rapid','Gerak cepat','早送り'],
  cutting:['Cutting','Pemotongan','切削'],
  'tool-change':['Tool change','Ganti pahat','工具交換'],
  finished:['Finished','Selesai','完了'],
  replay:['Use Path Studio replay','Gunakan replay Path Studio','ツールパスの再生に切り替える'],
} as const
const langIndex={en:0,id:1,ja:2} as const

export function ControllerLabPanel({language,onReplay}:{language:Language;onReplay:()=>void}){
  const t=(key:keyof typeof words)=>words[key][langIndex[language]]
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null)
  const [unavailable,setUnavailable]=useState(false)
  useEffect(()=>{
    let stopped=false,timer=0
    const stop=new AbortController()
    async function refresh(){
      try{
        const response=await fetch('/api/edge/status',{cache:'no-store',
          signal:AbortSignal.any([stop.signal,AbortSignal.timeout(2000)])})
        if(!response.ok)throw Error('Dashboard API unavailable')
        const value:Snapshot=await response.json()
        if(value.schemaVersion!==1||value.source!=='controller-simulator'||value.access!=='read-only'||
          !Array.isArray(value.observations)||!value.connection||!value.summary)throw Error('Unexpected telemetry schema')
        if(!stopped){setSnapshot(value);setUnavailable(false)}
      }catch{
        if(!stopped)setUnavailable(true)
      }
      if(!stopped)timer=window.setTimeout(refresh,350)
    }
    void refresh()
    return ()=>{stopped=true;stop.abort();window.clearTimeout(timer)}
  },[])
  const latest=snapshot?.observations.at(-1)
  const status=unavailable?'unavailable':snapshot?.connection.state??'connecting'
  const fmt=(n:number|null|undefined,digits=1)=>n==null?'—':n.toLocaleString(language,{maximumFractionDigits:digits})
  function download(name:string,data:string,type:string){
    const url=URL.createObjectURL(new Blob([data],{type}))
    const link=document.createElement('a')
    link.href=url;link.download=name;link.click()
    window.setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  return <section className="panel pad physical-ai" aria-label={t('title')}>
    <div className="physical-head"><h2><Radio size={18}/> {t('title')}</h2><small className="physical-source">{t('scope')}</small></div>
    <div className="physical-lineage">
      <strong role="status" className={status==='connected'?undefined:'physical-warning'}>{t(status)}</strong>
      {status!=='connected'&&latest&&<span>{t('stale')}</span>}
      {snapshot?.machine&&<span>{t('machine')} · {snapshot.machine.id}</span>}
      {snapshot?.job&&<span title={snapshot.job.runId}>{snapshot.job.id} · {t('program')} {snapshot.job.program}</span>}
      <button className="compact" onClick={onReplay}>{t('replay')}</button>
    </div>
    <div className="physical-kpis">
      <div><small>{t('operation')}</small><strong>{latest?.operationId??t(latest?.execution??'waiting')}</strong>
        {latest&&<small>{t(latest.phase)} · {t('spindle')} {fmt(latest.spindleRpm,0)} RPM</small>}</div>
      <div><small>{t('seconds')}</small><strong>{fmt(snapshot?.summary.durationS)} s</strong>
        {latest&&<small>{t(latest.execution)} · {t('sample')} #{latest.sequence}</small>}</div>
      <div><small>{t('energy')}</small><strong>{fmt(snapshot?.summary.energyKWh,5)} kWh</strong></div>
      <div><small>{t('coverage')}</small><strong>{fmt(snapshot?.summary.coverage==null?null:100*snapshot.summary.coverage)}%</strong></div>
    </div>
    {latest&&<div className="physical-chart">
      <ResponsiveContainer width="100%" height={235}>
        <LineChart data={snapshot?.observations} margin={{left:0,right:16,top:12,bottom:8}}>
          <CartesianGrid vertical={false} stroke="#303237"/>
          <XAxis dataKey="elapsedS" type="number" domain={['dataMin','dataMax']} unit=" s" tick={{fill:'#ced2d7',fontSize:12}}/>
          <YAxis unit=" kW" width={62} tick={{fill:'#ced2d7',fontSize:12}}/>
          <Tooltip labelFormatter={value=>fmt(Number(value))+' s'} contentStyle={{background:'#191a1d',borderColor:'#45474c'}}/>
          <Line dataKey="powerKw" name={t('power')} type="stepAfter" stroke="#e9eef5" strokeWidth={1.8} dot={false} isAnimationActive={false}/>
        </LineChart>
      </ResponsiveContainer>
    </div>}
    <div className="physical-actions">
      <button className="outline" onClick={()=>download('REFORGE-CNC-connection-evidence.json',
        JSON.stringify({...snapshot,dashboardConnection:status},null,2),'application/json')} disabled={!latest}>
        <Download size={15}/> {t('export')}</button>
      <button className="compact" disabled={!snapshot?.machine||snapshot.observations.length<2} onClick={()=>{
        if(!snapshot?.machine)return
        download('REFORGE-CNC-simulator.csv',edgeTraceCsv({machineId:snapshot.machine.id,mode:'Milling',source:'synthetic',
          sampleIntervalS:snapshot.machine.sampleIntervalS,
          samples:snapshot.observations.map(item=>({seconds:item.elapsedS,powerKw:item.powerKw})),
        }),'text/csv;charset=utf-8')
      }}>{t('csv')}</button>
      {snapshot?.connection.lastContactUtc&&<small>{t('last')} · {snapshot.connection.lastContactUtc}</small>}
    </div>
  </section>
}
