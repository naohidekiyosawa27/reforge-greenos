/// <reference types="vite/client" />
import {profiles,type Mode,type route} from '../path/engine'
import {bilingualText,presentation,type Language} from './locale'
import type {compareConsumables} from '../path/weldConsumables'
import originalBrief from './REFORGE_Resource_AI_Rangkuman.tex?raw'

type Run=ReturnType<typeof route>
export const resourceDefaults={flow:30,valvePercent:50,gasPrice:10000,toolMinutes:90,toolPrice:180000}
type Inputs=typeof resourceDefaults
export function resourceEstimate(mode:Mode,run:Run,inputs:Inputs){
 const distance=Number(run.moves.reduce((sum,m)=>sum+(m.work?m.mm:0),0).toFixed(9))
 const cuttingSeconds=distance/profiles[mode].feed
 const engagedMinutes=cuttingSeconds/60
 if(mode==='Laser'){
  const quantity=inputs.flow*(cuttingSeconds+run.air*inputs.valvePercent/100)/3600
  return {quantity,costIdr:quantity*inputs.gasPrice,unit:'Nm³'}
 }
 const quantity=engagedMinutes/inputs.toolMinutes
 return {quantity,costIdr:quantity*inputs.toolPrice,unit:'tool equivalents'}
}

export function ResourceAI({language,mode,job,original,candidate,inputs,update,jobs,welding}:{
 language:Language,mode:Mode,job:string,original:Run,candidate:Run,inputs:Inputs,update:(v:Inputs)=>void,jobs:number,welding:ReturnType<typeof compareConsumables>|null
}){
 const {t,money,currency,costInput,toIdr}=presentation(language)
 const label=(en:string,ja:string)=>bilingualText(language,en,ja)
 const a=resourceEstimate(mode,original,inputs),b=resourceEstimate(mode,candidate,inputs)
 function field(key:keyof Inputs,title:string,price=false,min=0,max=1e8){
  return <label className="field">{title}<input type="number" step="any" min={min} max={max} value={price?costInput(inputs[key]):inputs[key]} onChange={e=>{
   const v=Math.min(max,Math.max(min,Number(e.target.value)));update({...inputs,[key]:price?toIdr(v):v})
  }}/></label>
 }
 const laser=mode==='Laser'
 return <><section className="panel pad"><div className="panelhead plain"><h2>{t(job)}</h2><small>{label('PHYSICS-BASED SCENARIO','物理モデルによる試算')}</small></div>
 {welding?<><p>{label('TIG uses valve time for argon, seam length for filler and arc time for tungsten wear. Edit these assumptions in Path studio.','TIG ではガス流出時間からアルゴン、溶接長から溶加材、アーク時間からタングステンの消耗を試算します。条件はツールパススタジオで編集できます。')}</p>
 {welding.rows.map(r=><div className="row" key={r.name}>{t(r.name)} · {t(r.unit)}<b>{r.original.toFixed(3)} → {r.candidate.toFixed(3)}</b></div>)}</>:
 <><h3>{laser?label('Laser assist gas','レーザーアシストガス'):label('CNC tool consumption','切削工具の消耗')}</h3><p>{laser?
 label('Gas flows during cutting and the selected share of travel. Set travel flow to 0% to model a closed valve. Pierce and idle gas require additional event logs.','切断中と指定割合の空走中にガスが流れる想定です。空走中に弁が閉じる場合は 0% を指定します。穴あけ・待機時の消費には追加の記録が必要です。'):
 label('Tool usage equals engaged cutting minutes divided by assumed tool life. Shorter travel alone gives zero tool savings.','工具消耗量は切削時間を想定工具寿命で割って算出します。空走だけを短縮した場合、工具の削減量はゼロです。')}</p>
 <div className="fields">{laser?<>{field('flow',label('Gas flow','ガス流量')+' · Nm³/h')}{field('valvePercent',label('Travel with gas on','空走中のガス流出割合')+' · %',false,0,100)}{field('gasPrice',label('Gas price','ガス単価')+' · '+currency+'/Nm³',true)}</>:<>{field('toolMinutes',label('Tool life · cutting minutes','工具寿命 · 切削分'),false,1)}{field('toolPrice',label('Replacement cost','交換費用')+' · '+currency,true)}</>}</div>
 <div className="row">{label('Usage per job · original → candidate','ジョブあたりの使用量 · 元 → 候補')}<b>{a.quantity.toFixed(5)} → {b.quantity.toFixed(5)} {laser?'Nm³':label('tools','本相当')}</b></div>
 <div className="row">{label('Resource cost per job','ジョブあたりの資源費用')}<b>{money(a.costIdr)} → {money(b.costIdr)}</b></div></>}
 <div className="row">{label('Estimated resource savings / month','月間資源費削減見込み')} · {jobs.toLocaleString()} {label('jobs','ジョブ')}<b>{money(welding?welding.monthlySavingsRp:(a.costIdr-b.costIdr)*jobs)}</b></div></section>
 <section className="panel pad"><div className="panelhead plain"><h2>{label('Engineering brief','技術概要')}</h2><small>REV. 01 · 2026-12-03</small></div>
 <p>{label('The brief covers gas flow, filler mass balance, electrode and tool wear, total manufacturing cost and a proposed Kiyometa KK validation protocol.','技術概要ではガス流量、溶加材の質量収支、電極・工具の摩耗、総製造費用、Kiyometa KK での検証案を扱います。')}</p>
 <details><summary>{label('Wear and remaining useful life','摩耗と残存寿命')}</summary><p>{label('Tungsten degradation depends on current exposure, starts, contamination and regrinding. Laser nozzle wear depends on pierces, cutting time, impacts and thermal exposure. Protective windows need optical or inspection records. Taylor’s CNC tool-life model Vc × Tⁿ = C requires calibration for each tool and material.','タングステンの劣化は電流履歴、起動回数、汚染、再研磨に依存します。ノズルでは穴あけ回数、切断時間、衝撃、熱負荷を記録し、保護窓では光学測定や点検記録を用います。テイラーの工具寿命式 Vc × Tⁿ = C は工具・材料ごとに校正が必要です。')}</p></details>
 <details><summary>{label('Validation and circularity','検証と資源循環')}</summary><p>{label('Compare equal material, geometry, accepted output and quality. Record meter readings, valve states, inspections, replacements, rework and actual remnant reuse. Calibrated RUL, residual ML and TinyML are proposed research stages.','同じ材料・形状・良品数・品質条件で比較します。メーター値、バルブ状態、点検、交換、手直し、端材の実再利用量を記録します。校正済みの残存寿命予測、残差学習、TinyML は今後の研究段階です。')}</p></details>
 <p><a className="compact" download="REFORGE_Resource_AI_Rangkuman.tex" href={'data:application/x-tex;charset=utf-8,'+encodeURIComponent(originalBrief)}>{label('Download complete Indonesian brief (.tex)','インドネシア語の技術概要全文（.tex）をダウンロード')}</a></p></section></>
}
