import {useState} from 'react'
import reference from './reference.json'
import {library} from '../path/library'
import type {Mode} from '../path/engine'

const groups={geometry:'Geometry recipes',machines:'Machine & tool profiles',formulas:'Formula registry',datasets:'Dataset registry',samples:'Synthetic samples'}
type Group=keyof typeof groups
const headings={geometry:'name',machines:'exact_model',formulas:'name',datasets:'dataset',samples:'sample_id'}
const evidence={geometry:'Parametric recipe',machines:'Datasheet reference',formulas:'Equation contract',datasets:'Source metadata',samples:'Synthetic example'}

export default function DataLab({openJob,t}:{t:(key:string)=>string,openJob:(mode:Mode,id:string)=>void}){
 const [group,setGroup]=useState<Group>('geometry'),[query,search]=useState(''),[chosen,choose]=useState('')
 const entries=reference[group] as unknown as Record<string,unknown>[]
 const matches=entries.filter(row=>JSON.stringify(row).toLowerCase().includes(query.trim().toLowerCase()))
 const id=(row:Record<string,unknown>)=>String(row.id??row.sample_id)
 const row=matches.find(r=>id(r)===chosen)??matches[0]
 const mode=row&&(Object.keys(library) as Mode[]).find(m=>library[m].some(recipe=>recipe.id===row.id))
 return <section className="panel pad lab"><div className="panelhead plain"><h2>{t("Technical package v1.0")}</h2><small>{t("OFFLINE REGISTRY")}</small></div>
 <div className="registry-tabs">{(Object.keys(groups) as Group[]).map(key=><button aria-pressed={key===group} key={key} onClick={()=>{setGroup(key);search('');choose('')}}>{t(groups[key])} <b>{reference[key].length}</b></button>)}</div>
 <div className="labcontrols"><label>{t("Search registry")}<input value={query} onChange={e=>search(e.target.value)} placeholder={t("ID, name or process")}/></label><label>{t("Matching records")} · {matches.length}<select disabled={!matches.length} value={row?id(row):''} onChange={e=>choose(e.target.value)}>{matches.map(r=><option key={id(r)} value={id(r)}>{id(r)} · {String(r[headings[group]])}</option>)}</select></label></div>
 {row?<><div className="recordtitle"><small>{t(evidence[group])} · {id(row)}</small><h2>{String(row[headings[group]])}</h2>{group==='geometry'&&(mode?<button className="compact" onClick={()=>openJob(mode,id(row))}>{t("Open in Path studio")} →</button>:<small>{t("Reference recipe only")}</small>)}</div><dl>{Object.entries(row).filter(([key])=>key!==headings[group]&&key!=='id').map(([key,value])=><div key={key}><dt>{key.replaceAll('_',' ')}</dt><dd>{typeof value==='string'&&value.startsWith('https://')?<a href={value} target="_blank" rel="noreferrer">{t("View cited source")} ↗</a>:typeof value==='object'?JSON.stringify(value):String(value)}</dd></div>)}</dl></>:<p>{t("No records match your search.")}</p>}
 <p>{t("Data Lab reference records use their source language.")}</p><footer>{t("Source: supplied technical package, SHA-256 checked at import. Machine profiles are reference envelopes. Sample readings and quality labels are synthetic.")}</footer></section>
}
