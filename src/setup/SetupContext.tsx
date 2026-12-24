import {bilingualText,translateInterface,type Language} from '../app/locale'
import type {SetupTransfer} from './setupTransfer'

export function SetupContext({request,tab,language}:{request:SetupTransfer;tab:number;language:Language}){
 const t=(en:string,ja:string)=>bilingualText(language,en,ja)
 const events=request.setupEvents??[]
 const kwh=request.setupEnergyKWh
 return <section className="panel pad"><div className="panelhead plain"><h2>{request.setupId} · r{request.setupRevision}</h2><small>{t('Synthetic setup','合成データ')}</small></div>
 <p>{t('This setup revision requires fresh path and fixture verification.','段取り変更後の工具経路は要検証。')}</p>
 {tab===6&&<div className="row">{t('Modelled setup energy / batch','段取りの推定電力量 / バッチ')}<b>{typeof kwh==='number'?kwh.toFixed(4)+' kWh':'N/A'}</b></div>}
 {tab===2&&<details><summary>{t('Setup event log','段取りイベント')} · {events.length}</summary>{events.map(event=><div className="row" key={event.id}>{translateInterface(language,event.type)}<b>{event.startS.toFixed(1)}–{event.endS.toFixed(1)} s · {event.machinePowerKw??'N/A'} kW</b></div>)}</details>}
 {tab===3&&<><p>{t('Stock dimensions','素材寸法')} · {request.stockDimensionsMm.join(' × ')} mm · {request.material}</p>
 {request.remnant&&<div className="row">{t('Geometric remnant candidate','幾何学上の残材候補')}<b>{request.remnant.width.toFixed(1)} × {request.remnant.height.toFixed(1)} mm</b></div>}
 <p>{t('Reuse credit requires verified grade, thickness, condition and traceability.','材質、板厚、状態、トレーサビリティを確認して再利用を記録してください。')}</p></>}
 </section>
}
