/// <reference types="vite/client" />
import expected from '../../design-fixtures/expected.json'
import complex from '../../design-fixtures/expected-complex.json'
import type {Annotation,Box,LengthUnit,Process,RequirementKind} from './designContracts'
import type {FixtureFeature} from './designFeatures'
const bytes=import.meta.glob('../../design-fixtures/*.{pdf,step}',{eager:true,query:'?raw',import:'default'}) as Record<string,string>
type Demo = {id:string;name:string;partNumber:string;cadRevision:string;drawingRevision:string;standard:string;volumeMm3:number;
  study?:'complex-gdt';
  process:Process;bounds:Box;hashes:Record<string,string>;features:FixtureFeature[];
  requirements:{id:string;kind:RequirementKind;featureIds:string[];description:string;nominal:number|null;minus:number|null;plus:number|null;
    tolerance:number|null;datumRefs:string[];unit:LengthUnit|'deg';raw:string}[]}
export const designDemos=[...expected.fixtures,...complex.fixtures] as unknown as Demo[]
export const fixtureBytes=(id:string,extension:'pdf'|'step')=>new TextEncoder().encode(bytes['../../design-fixtures/'+id+'.'+extension])
export const findFixtureEvidence=(raw:string,annotations:Annotation[])=>annotations.find(a=>a.raw.replace(/\s+/g,' ').trim()===raw)

const names=['Rectangular plate','Disk flange','Stepped shaft','Washer','Simple bracket','Spacer','Key plate','Cover','Triangle tab','Angle plate',
  'Counterbore block','Pocket block','Countersunk cover','Blind hole block','Bearing housing','Tapered pocket','Slotted flange','Threaded block','Two-level plate','Gusset bracket',
  'Manifold','Tapered cavity','Multi-pocket plate','Precision bore pair','Cross-drilled shaft','T-slot block','Dovetail slide','Ribbed housing','Fan grille','Panel cutouts',
  'Freeform mold','Welded T-joint plates','Frame assembly','Welded corner plates','Tube-to-plate','Sheet metal enclosure','Irregular nest job','Perforated panel','Multi-datum housing',
  'Ribbed angle weldment','Impeller proxy','Turbine blade proxy','Helical channel','Complex die','Chassis weldment','Pipe manifold','Laser lattice','Revision conflict','Unit conflict','Dense assembly']
const originalRegistry=names.map((name,i)=>{
  const id='DI-'+String(i+1).padStart(2,'0')
  const ready=designDemos.find(x=>x.id===id)
  return {id,name:ready?.name??name,status:ready?'paired fixture':'planned'}
})
export const designRegistry=[...originalRegistry,...designDemos.filter(d=>!originalRegistry.some(r=>r.id===d.id))
  .map(({id,name})=>({id,name,status:'paired fixture'}))]
