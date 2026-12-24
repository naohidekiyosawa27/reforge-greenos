import {useInterfaceText} from './locale'
import type {DesignHandoff} from './designContracts'
export function DesignHandoffPanel({packet,tab,onBack,onPrepare}:{packet:DesignHandoff;tab:number;onBack:()=>void;onPrepare?:()=>void}){
  const ui=useInterfaceText()

  const {snapshot,plan,stock}=packet
  const destination=tab===7?'Setup':tab===6?'Resource':'Path'
  return <section className="panel pad di-panel">
    <div className="di-row"><h2>{ui("Design review ·")} {ui(destination)}</h2><span className="di-tag">{ui(plan.state)}</span></div>
    <p>{snapshot.id} · {ui(snapshot.authority)} {ui("authority ·")} {snapshot.standardEdition} · {ui(snapshot.sourceKind)}</p>
    {plan.reasons.length>0&&<ul className="di-warn">{plan.reasons.map(r=><li key={r}>{ui(r)}</li>)}</ul>}
    {tab===7&&stock&&<div className="row">{ui("Reviewed CAD bounds · mm")} <b>{stock.max.map((n,i)=>(n-stock.min[i]).toFixed(2)).join(' × ')}</b></div>}
    {tab===0&&<details open><summary>{plan.operations.length} {ui("reviewed planning nodes")}</summary>
      {plan.operations.map(op=><div className="row" key={op.id}>{op.id} · {op.capability}<b>{op.requires.join(', ')||'No prerequisite'}</b></div>)}</details>}
    {tab===6&&<div className="row">{ui("Energy estimate from design handoff")} <b>{ui("N/A · motion/event log required")}</b></div>}
    <p>{ui("Review context alongside the current workspace job.")}</p>
    <div className="di-controls">
      {onPrepare&&<button className="outline" onClick={onPrepare}>{ui("Prepare setup from CAPP")}</button>}
      <button className="compact" onClick={onBack}>{ui("Return to Design Studio")}</button>
    </div>
  </section>
}
