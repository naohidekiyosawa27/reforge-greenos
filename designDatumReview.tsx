import type {Annotation,StepDatumBinding} from './designContracts'
import type {Language} from './locale'

export type DatumReviewRow={label:string;evidence:Annotation;definition:boolean;binding:StepDatumBinding|undefined}
export type DatumHighlight={label:string;faceIds:string[];color:string;viewDirection?:StepDatumBinding['viewDirection']}
const datumColors=['#efba67','#7dacff','#d69af2']
export const datumColor=(label:string)=>datumColors[(label.charCodeAt(0)-65)%datumColors.length]??datumColors[0]

export function matchDrawingDatums(definitions:Annotation[],refs:string[],reference:Annotation|undefined,bindings:StepDatumBinding[],
  sourceConflict:boolean,page:number):DatumReviewRow[]{
  const evidence=new Map<string,{source:Annotation;definition:boolean}>()
  for(const symbol of definitions){
    if(!evidence.has(symbol.raw)||symbol.page===page)evidence.set(symbol.raw,{source:symbol,definition:true})
  }
  if(reference)for(const label of refs){
    if(/^[A-Z]{1,2}$/.test(label)&&!evidence.has(label))evidence.set(label,{source:reference,definition:false})
  }
  return [...evidence].sort(([a],[b])=>a.localeCompare(b)).map(([label,{source,definition}])=>({
    label,evidence:source,definition,binding:sourceConflict?undefined:bindings.find(row=>row.label===label),
  }))
}

export function DesignDatumReview({language,rows,selected,allVisible,onSelect,loading,hasCad}:{language:Language;rows:DatumReviewRow[];
  selected:string;allVisible:boolean;onSelect:(label:string)=>void;loading:boolean;hasCad:boolean}){
  const t=(en:string,id:string,ja:string)=>language==='id'?id:language==='ja'?ja:en
  const heading=t('Datum faces','Muka datum','データム面')
  return <section className="panel pad di-panel" aria-label={heading}>
    <div className="di-row"><h2>{heading}</h2>{rows.length>0&&<button type="button" className="compact"
      aria-pressed={allVisible} onClick={()=>onSelect('')}>{t('Show all datum faces','Tampilkan semua muka datum','全データム面を表示')}</button>}</div>
    {rows.length===0?<p>{loading?t('Reading drawing symbols…','Membaca simbol drawing…','図面記号を読み取り中…'):
      t('Select a GD&T reference or scan a drawing with boxed datum symbols.',
        'Pilih referensi GD&T atau pindai drawing yang memiliki simbol datum dalam kotak.',
        '幾何公差の参照を選ぶか、枠付きデータム記号のある図面をスキャンしてください。')}</p>:
      <div className="di-datum-list">{rows.map(({label,evidence,definition,binding})=><button type="button" className="di-feature"
        key={label} aria-label={`Datum ${label}`} aria-pressed={selected===label} onClick={()=>onSelect(label)}>
        <b><i aria-hidden="true" style={{background:datumColor(label)}}/> Datum {label}</b>
        <small>{t('Page','Halaman','ページ')} {evidence.page} · {definition?t('OCR datum symbol','Simbol datum dari OCR','OCR データム記号'):
          t('GD&T reference','Referensi GD&T','幾何公差の参照')}</small>
        <small>{binding?.status==='matched'?binding.faceIds.join(', '):binding?.status==='ambiguous'?
          t('Ambiguous STEP link','Tautan STEP ambigu','STEP の対応が曖昧'):
          hasCad?t('STEP face unresolved','Muka STEP belum cocok','STEP 面未特定'):t('Import a matching STEP','Impor STEP pasangannya','対応する STEP を読み込む')}</small>
      </button>)}</div>}
    {rows.some(row=>row.binding?.status==='matched')&&<p><small>{t('Highlights use matching datum labels and explicit STEP AP242 face links. Review against the drawing.',
      'Sorotan memakai label datum yang sama dan tautan muka eksplisit dari STEP AP242. Cocokkan ulang dengan drawing.',
      '同じデータム記号と STEP AP242 の明示的な面リンクで強調表示します。図面と照合してください。')}</small></p>}
  </section>
}
