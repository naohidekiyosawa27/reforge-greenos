import {useInterfaceText} from '../app/locale'
import type {CADMesh,DesignProject,Feature,Requirement,RequirementKind,SourceFile} from './designContracts'
import {geometricControls,internalBonus,position2D,requirementIssues,sizeInterval,flatnessAlong} from './designEngine'

const kinds:RequirementKind[]=['diameter','width','depth','size',...geometricControls,'weld','angle','note','unsupported-fcf']
export const num=(text:string)=>text.trim()===''?null:Number.isFinite(Number(text))?Number(text):null
export function SourceIdentity({label,source,onChange}:{label:string;source:SourceFile|null;onChange:(patch:Partial<SourceFile>)=>void}){
  const ui=useInterfaceText()

  if(!source)return <small>{ui(label)} {ui("· awaiting file")}</small>
  return <div className="di-source">
    <strong>{ui(label)} · {source.name}</strong>
    <small className="di-mono">{source.sha256.slice(0,16)}… · {source.importerVersion}</small>
    <div className="di-fields">
      <label>{ui(label)} {ui("part")}<input value={source.partNumber??''} placeholder={ui("Unknown")} maxLength={60}
        onChange={e=>onChange({partNumber:e.target.value.trim()||null})}/></label>
      <label>{ui(label)} {ui("revision")}<input value={source.revision??''} placeholder={ui("Unknown")} maxLength={20}
        onChange={e=>onChange({revision:e.target.value.trim()||null})}/></label>
      <label>{ui(label)} {ui("source units")}<select value={source.originalUnits??''} disabled={source.type==='stl'||source.type==='step'&&!!source.originalUnits}
        onChange={e=>onChange({originalUnits:e.target.value||null,transform:{...source.transform,scaleToMm:e.target.value==='in'?25.4:e.target.value==='mm'?1:null}})}>
        <option value="">{ui("Unknown")}</option><option value="mm">mm</option><option value="in">{ui("inch")}</option>
        {source.originalUnits==='m'&&<option value="m">m</option>}
      </select></label>
    </div>
    {!!source.warnings.length&&<details><summary>{source.warnings.length} {ui("importer notes")}</summary>{source.warnings.map((w,i)=><p key={i}>{w}</p>)}</details>}
  </div>
}
export function RequirementEditor({record,project,reviewer,onEdit,onApprove,remove}:{record:Requirement;project:DesignProject;reviewer:string;
  onEdit:(patch:Partial<Requirement>)=>void;onApprove:()=>void;remove:()=>void}){
  const ui=useInterfaceText()

  const sizing=['diameter','width','depth','size','angle'].includes(record.kind)
  const toleranced=geometricControls.includes(record.kind)
  const issues=requirementIssues(project,record)
  const editable={nominal:'Nominal',minus:'Lower deviation',plus:'Upper deviation',tolerance:'Zone tolerance'} as const
  return <section className="di-inspector" aria-label={ui("Requirement inspector")}>
    <div className="di-row"><strong>{record.id}</strong><span className={record.reviewState==='approved'?'di-good':'di-warn'}>{ui(record.reviewState)}</span></div>
    <div className="di-evidence"><span className="di-kicker">{ui("RAW EVIDENCE")}</span>
      <p>{record.source?.raw||'Manually boxed evidence has no vector text.'}</p>
      {record.source&&<small>{ui("Page")} {record.source.page} {ui("· normalized box")} {record.source.box.map(n=>n.toFixed(3)).join(', ')} · {ui(record.source.method)}</small>}
    </div>
    <label className="di-field">{ui("Reviewed description")}<input value={record.description} maxLength={300} onChange={e=>onEdit({description:e.target.value})}/></label>
    <div className="di-fields">
      <label>{ui("Kind")}<select value={record.kind} onChange={e=>onEdit({kind:e.target.value as RequirementKind})}>{kinds.map(k=><option key={k} value={k}>{ui(k)}</option>)}</select></label>
      <label>{ui("Unit")}<select value={record.unit??''} onChange={e=>onEdit({unit:(e.target.value||null) as Requirement['unit']})}><option value="">{ui("Unknown")}</option>
        <option value="mm">mm</option><option value="in">{ui("inch")}</option><option value="deg">deg</option></select></label>
      {(sizing?(['nominal','minus','plus'] as const):toleranced?(['tolerance'] as const):[]).map(k=><label key={k}>{ui(editable[k])}
        <input type="number" step="any" value={record[k]??''} placeholder={ui("Unknown")} onChange={e=>onEdit({[k]:num(e.target.value)})}/></label>)}
      <label>{ui("Standard / edition")}<input value={record.standardEdition??''} placeholder={project.standardEdition??'Unknown'}
        onChange={e=>onEdit({standardEdition:e.target.value||null})}/></label>
      <label>{ui("Ordered datums")}<input value={record.datumRefs.join(',')} placeholder="A,B,C"
        onChange={e=>onEdit({datumRefs:e.target.value.split(',')})}
        onBlur={()=>{
          const datumRefs=record.datumRefs.map(label=>label.trim().toUpperCase()).filter(Boolean)
          if(datumRefs.join(',')!==record.datumRefs.join(','))onEdit({datumRefs})
        }}/></label>
      {record.kind==='position'&&<label>Modifier<select value={record.modifier??''} onChange={e=>onEdit({modifier:e.target.value==='MMC'?'MMC':null})}>
        <option value="">{ui("None stated")}</option><option value="MMC">MMC</option></select></label>}
    </div>
    {toleranced&&record.datumRefs.filter(Boolean).length>0&&project.features.some(f=>f.datumLabel)&&
      <p className="di-datums">{[...new Set(record.datumRefs.filter(Boolean))].map(label=>{
        const match=project.features.find(f=>f.datumLabel===label.trim().toUpperCase())
        return <span key={label}>{match?ui(match.label):label+' · '+ui('unresolved datum')}</span>
      })}</p>}
    <label className="di-check"><input type="checkbox" checked={record.critical} onChange={e=>onEdit({critical:e.target.checked})}/> {ui("Manufacturing-critical")}</label>
    <fieldset><legend>{ui("Feature associations")}</legend>
      {project.features.length===0&&<small>{ui("No features available. Import CAD or add a manual feature.")}</small>}
      <div className="di-link-list">
        {project.features.map(f=><label key={f.id} className="di-check"><input type="checkbox" checked={record.featureIds.includes(f.id)} onChange={e=>{
          onEdit({featureIds:e.target.checked?[...record.featureIds,f.id]:record.featureIds.filter(i=>i!==f.id),
            linkMethod:'manual',linkReview:'pending'})
        }}/>{f.id} · {ui(f.label)}</label>)}
      </div>
      <button className="compact" disabled={!record.featureIds.length||record.linkReview==='confirmed'}
        onClick={()=>onEdit({linkReview:'confirmed',linkMethod:record.linkMethod??'manual'})}>{ui("Confirm selected links")}</button>
    </fieldset>
    <div className="di-controls">
      <button className="compact" disabled={!!issues.length||!reviewer.trim()||record.reviewState==='approved'} onClick={onApprove}>{ui("Approve requirement")}</button>
      <button className="compact" onClick={remove}>{ui("Remove requirement")}</button>
    </div>
    {issues.map(issue=><small className="di-warn" key={issue}>{ui(issue)}</small>)}
  </section>
}
export function FeatureList({features,mesh,selected,onSelect,onManual}:{features:Feature[];mesh:CADMesh|null;selected:Set<string>;
  onSelect:(f:Feature)=>void;onManual:()=>void}){
  const ui=useInterfaceText()

  return <section className="di-inspector" aria-label={ui("Feature graph")}>
    <div className="di-row"><strong>{ui("Feature graph")}</strong><button className="compact" onClick={onManual}>{ui("Add feature manually")}</button></div>
    <div className="di-feature-list">{features.map(f=><button key={f.id} className="di-feature" onClick={()=>onSelect(f)}
      aria-pressed={selected.has(f.id)}>
      <span><b>{f.id}</b> · {ui(f.label)}</span><small>{ui(f.type)} · {f.faceIds.join(', ')||f.instanceId||'unbound'}</small>
      {f.sizeMm!==null&&<small>{f.type==='tapered-cavity'?'Draft '+f.sizeMm+'°':'Nominal reference '+f.sizeMm+' mm'}</small>}
    </button>)}</div>
    {mesh&&<small>{ui("Selected component")} {mesh.id} · {mesh.name}</small>}
    <small>{ui("Face groups are selectable. Uploaded model measurements come from tessellated geometry and require kernel or metrology confirmation.")}</small>
  </section>
}
export function ToleranceBench(){
  const ui=useInterfaceText()

  return <details className="di-section"><summary>{ui("Dimensional and GD&T equation checks")}</summary>
    <p>{ui("Numeric reference examples in mm. Use a documented measurement procedure and the selected standard for acceptance.")}</p>
    <div className="di-math-grid">
      <div><small>{ui("Size 20 +0.021 / 0")}</small><b>{sizeInterval(20,0,.021).map(n=>n.toFixed(3)).join(' – ')} mm</b></div>
      <div><small>{ui("2D position · Δx 0.025, Δy 0.015")}</small><b>{position2D(.025,.015).toFixed(5)} mm</b></div>
      <div><small>{ui("Explicit internal MMC · Dm 20.015")}</small><b>{internalBonus(20,0,.021,20.015,.05,'MMC')?.toFixed(3)} mm</b></div>
      <div><small>{ui("Coplanar sample · fixed normal along Z")}</small><b>{flatnessAlong([[0,0,2],[1,0,2],[0,1,2]],[0,0,1]).toFixed(3)} mm</b></div>
    </div>
    <small>{ui("Fixed-normal thickness is not a minimum-zone solver. Position and MMC calculations cover only the stated examples.")}</small>
  </details>
}
