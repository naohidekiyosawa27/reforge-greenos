import {LocateFixed,ScanLine} from 'lucide-react'
import type {Annotation,Feature,LengthUnit} from './designContracts'
import type {GdtScanResult} from './designGdtScan'
import type {DrawingPoint,GdtFrame,GdtLinkResult,GdtRegistration} from './designGdtTypes'
import type {Language} from './locale'

export type GdtPick='first'|'second'|'target'
export type GdtAnchor={featureId:string;point:DrawingPoint|null}
export type GdtAlignment={page:number;axes:'XY'|'XZ'|'YZ';first:GdtAnchor;second:GdtAnchor}

export function createRegistration(alignment:GdtAlignment|null,features:Feature[]):GdtRegistration|undefined{
  if(!alignment)return
  const {page,axes,first,second}=alignment
  const a=features.find(f=>f.id===first.featureId)?.centerMm,b=features.find(f=>f.id===second.featureId)?.centerMm
  if(!a||!b||!first.point||!second.point)return
  const [horizontal,vertical]=({XY:[0,1],XZ:[0,2],YZ:[1,2]} as const)[axes]
  const du=b[horizontal]-a[horizontal],dv=b[vertical]-a[vertical]
  const dx=second.point[0]-first.point[0],dy=second.point[1]-first.point[1]
  if(Math.abs(du)<.01||Math.abs(dv)<.01||Math.abs(dx)<.008||Math.abs(dy)<.008)return
  const scale:DrawingPoint=[dx/du,dy/dv]
  const offset:DrawingPoint=[first.point[0]-scale[0]*a[horizontal],first.point[1]-scale[1]*a[vertical]]
  return {page,horizontal,vertical,scale,offset,radius:.013}
}

interface Props {
  language:Language;state:GdtScanResult|null;progress:[number,number]|null;error:string;unit:LengthUnit|null
  selected:GdtFrame|undefined;link:GdtLinkResult|undefined;features:Feature[];pickedFeature:Feature|undefined
  onScan:()=>void;onStop:()=>void;onSelect:(f:GdtFrame)=>void;onCandidate:(id:string)=>void;onAdd:()=>void;existing:boolean
  alignment:GdtAlignment;registered:boolean;pick:GdtPick|null;onAlign:(next:GdtAlignment)=>void;onPick:(target:GdtPick|null)=>void
  page:number;onOcrText:(annotation:Annotation)=>void
  tierDatums?:{label:string;faceIds:string[]}[];onDatum:(label:string)=>void
}

const kindNames:Record<string,[string,string]>={position:['Posisi','位置度'],flatness:['Kerataan','平面度'],
  perpendicularity:['Ketegaklurusan','直角度'],parallelism:['Kesejajaran','平行度'],cylindricity:['Kesilindrisan','円筒度'],
  circularity:['Kebulatan','真円度'],'profile of a surface':['Profil permukaan','面の輪郭度'],
  'circular runout':['Runout melingkar','円周振れ'],runout:['Runout','振れ'],straightness:['Kelurusan','真直度']}

export function DesignGdtReview(props:Props){
  const {language,state,progress,error,selected,link,features,pickedFeature,unit}=props
  const t=(en:string,id:string,ja:string)=>language==='id'?id:language==='ja'?ja:en
  const name=(f:GdtFrame)=>{
    if(!f.characteristic)return t('Unresolved frame','Frame belum terbaca','未解決の公差枠')
    const labels=kindNames[f.characteristic]
    return labels?t(f.characteristic,labels[0],labels[1]):f.characteristic
  }
  const value=(f:GdtFrame)=>f.tolerance===null?'—':`${f.zone==='diameter'?'⌀ ':''}${f.tolerance}${f.unit?' '+f.unit:f===selected&&unit?' '+unit:''}`
  const tier=(f:GdtFrame)=>f.stack?`${t('Tier','Tingkat','段')} ${f.stack.row}/${f.stack.total}`:null
  const stackCount=new Set(state?.frames.flatMap(f=>f.stack?[f.stack.id]:[])).size
  const scanText=state?.ocrAnnotations.filter(a=>a.page===props.page)??[]
  const anchors=features.filter(f=>f.centerMm&&f.faceIds.length)
  const {alignment,onAlign,pick,onPick,registered}=props
  function mark(field:'first'|'second',featureId:string){onAlign({...alignment,[field]:{featureId,point:null}})}
  return <section className="panel pad di-panel di-gdt" aria-label={t('Automatic GD&T','GD&T Otomatis','幾何公差の自動読取')}>
    <div className="di-row"><h2>{t('Automatic GD&T','GD&T Otomatis','幾何公差の自動読取')}</h2>
      {progress?<button className="compact" onClick={props.onStop}>{t('Stop scan','Hentikan pemindaian','スキャンを停止')}</button>
        :<button className="compact" onClick={props.onScan}><ScanLine size={15}/> {t('Scan PDF','Pindai PDF','PDFをスキャン')}</button>}
    </div>
    {progress&&<p role="status">{t('Scanning pages','Memindai halaman','ページをスキャン中')} · {progress[0]} / {progress[1]}</p>}
    {error&&<p className="di-warn" role="alert">{error}</p>}
    {state&&<p role="status">{state.pages} {t('pages scanned','halaman dipindai','ページを確認済み')} · {state.frames.length} {t('frame candidates','kandidat frame','公差枠候補')}
      {stackCount>0&&<> · {stackCount} {t('composite frames','frame bertingkat','複合公差枠')}</>}
      {!!state.ocrPages.length&&<> · {t('OCR pages','Halaman OCR','OCR ページ')} {state.ocrPages.join(', ')}</>}
      {!!state.ocrFailures.length&&<> · {t('OCR unavailable on pages','OCR gagal di halaman','OCR 未処理ページ')} {state.ocrFailures.join(', ')}</>}
      {state.imageFailures.length>0&&<> · {t('Image scan unavailable on pages','Pemindaian gambar gagal di halaman','画像認識を利用できなかったページ')} {state.imageFailures.join(', ')}</>}
      {state.truncated&&<> · {t('Result limit reached','Batas hasil tercapai','結果の上限に達しました')}</>}</p>}
    {state?.frames.length===0&&<p>{t('No supported frames found. Use Draw box to record an annotation for review.',
      'Belum ada frame yang bisa dibaca. Gunakan Gambar kotak untuk mencatat anotasi yang perlu ditinjau.',
      '対応する公差枠を検出できませんでした。範囲選択で注記を記録できます。')}</p>}
    {!!state?.frames.length&&<div className="di-sides">
      <div className="di-register di-gdt-list">{state.frames.map(f=><button className="di-feature" type="button" key={f.annotation.id}
        aria-pressed={selected?.annotation.id===f.annotation.id} onClick={()=>props.onSelect(f)}>
        <b>{name(f)} · {value(f)}</b><small>{t('Page','Halaman','ページ')} {f.annotation.page} · {f.datumRefs.join(' → ')||'—'}{f.stack&&<> · {tier(f)}</>}</small>
      </button>)}</div>
      {selected&&<div className="di-gdt-readout">
        <strong>{name(selected)} · {value(selected)}</strong>
        {selected.stack&&<p>{t('Composite frame','Frame bertingkat','複合公差枠')} · {tier(selected)}<br/><small>
          {t('The tiers share one symbol and feature link. Review composite requirements together.',
            'Semua tingkat berbagi satu simbol dan tautan fitur. Tinjau persyaratan komposit secara utuh.',
            '各段で記号と形状の対応を共有します。複合公差枠は全体をレビューしてください。')}</small></p>}
        <p>{t('Ordered datums','Urutan datum','データムの順序')} · {selected.datumRefs.join(' → ')||'—'}
          {selected.modifierTokens.length>0&&<> · {selected.modifierTokens.join(', ')}</>}</p>
        {props.tierDatums?.some(d=>d.faceIds.length)&&<div className="di-controls">
          {props.tierDatums.map((d,i)=><button className="compact" key={i} disabled={!d.faceIds.length} onClick={()=>props.onDatum(d.label)}>
            {d.label} · {d.faceIds.join(', ')||t('Unresolved','Belum terhubung','未解決')}
          </button>)}
        </div>}
        <p><small>{selected.source==='vector'?t('PDF text','Teks PDF','PDFテキスト'):
          selected.annotation.method==='ocr'?t('OCR and symbol recognition','OCR dan pengenalan simbol','OCR と記号認識'):
          t('Image-assisted reading','Pembacaan dari gambar','画像を使用した読み取り')} · {selected.annotation.raw}</small></p>
        {!!selected.cellModel?.usedColumns.length&&<p><small>{t('Learned cell reading','Pembacaan sel dengan model','学習モデルによるセル認識')} · {selected.cellModel.id}</small></p>}
        {selected.notes.map(note=><p key={note} className="di-warn"><small>{note}</small></p>)}
        {selected.tolerance!==null&&!unit&&<p className="di-warn">{t('Confirm the drawing unit in source metadata.','Konfirmasi satuan drawing pada metadata sumber.','ソース情報で図面の単位を確認してください。')}</p>}
        {link&&<p className={link.status==='candidate'?'di-good':'di-warn'}>{link.status==='candidate'
          ?t('STEP candidate highlighted. Confirm before approval.','Kandidat STEP disorot. Konfirmasi sebelum menyetujui.','STEP の候補を強調表示しています。承認前に確認してください。')
          :link.status==='ambiguous'?t('Several features match. Choose a candidate or align the view.','Beberapa fitur cocok. Pilih kandidat atau selaraskan tampak.','候補が複数あります。候補を選ぶか投影図を合わせてください。')
            :t('A unique STEP match is still unresolved.','Padanan STEP belum dapat ditentukan.','一意の STEP 対応先が見つかりません。')}</p>}
        {!!link?.stepControlId&&<p><small>{t('Matching AP242 control','Toleransi AP242 yang cocok','対応する AP242 公差')} {link.stepControlId} · {link.directFaceIds?.join(', ')}</small></p>}
        {!!link?.featureIds.length&&<div className="di-controls">{link.featureIds.slice(0,12).map(id=><button className="compact" type="button" key={id} onClick={()=>props.onCandidate(id)}>{id}</button>)}</div>}
        <div className="di-controls">
          {pickedFeature&&<button className="compact" type="button" onClick={()=>props.onCandidate(pickedFeature.id)}>{t('Use selected CAD face','Gunakan muka CAD terpilih','選択中の CAD 面を使用')}</button>}
          <button className="di-primary" type="button" onClick={props.onAdd}>{props.existing?t('Open review record','Buka catatan tinjauan','レビュー項目を開く'):
            t('Add to review','Tambahkan ke tinjauan','レビューに追加')}</button>
        </div>
      </div>}
    </div>}
    {!!scanText.length&&<details className="di-section">
      <summary>{t('OCR text on this page','Teks OCR di halaman ini','このページの OCR テキスト')} · {scanText.length}</summary>
      <div className="di-register di-gdt-list">{scanText.map(a=><button type="button" className="di-feature" key={a.id}
        onClick={()=>props.onOcrText(a)}>{a.raw}</button>)}</div>
    </details>}
    {anchors.length>=2&&selected&&<details className="di-section">
      <summary><LocateFixed size={14}/> {t('Align an orthographic view','Selaraskan tampak ortografis','投影図を合わせる')}</summary>
      <p>{t('Choose two diagonal CAD features with identifiable centers. Mark the same centers on this sheet, then mark the leader endpoint if needed.',
        'Pilih dua fitur CAD dengan pusat yang berbeda pada kedua sumbu. Tandai kedua pusat pada drawing, lalu tandai ujung leader bila diperlukan.',
        '両軸で異なる 2 つの CAD 形状中心を選び、図面上で対応する位置を指定します。必要なら引出線の先端も指定します。')}</p>
      <div className="di-controls"><label>{t('CAD axes','Sumbu CAD','CAD 軸')} <select value={alignment.axes}
        onChange={e=>onAlign({...alignment,axes:e.target.value as GdtAlignment['axes']})}>
        <option>XY</option><option>XZ</option><option>YZ</option></select></label>
        {(['first','second'] as const).map((field,i)=><div className="di-controls" key={field}>
          <select aria-label={`${t('CAD anchor','Acuan CAD','CAD 基準点')} ${i+1}`} value={alignment[field].featureId}
            onChange={e=>mark(field,e.target.value)}><option value="">{t('Choose feature','Pilih fitur','形状を選択')}</option>
            {anchors.map(f=><option key={f.id} value={f.id}>{f.id} · {f.label}</option>)}</select>
          <button className="compact" type="button" aria-pressed={pick===field} disabled={!alignment[field].featureId}
            onClick={()=>onPick(field)}>{t('Mark point','Tandai titik','点を指定')} {i+1}{alignment[field].point?' ✓':''}</button>
        </div>)}
        <button type="button" className="compact" aria-pressed={pick==='target'} onClick={()=>onPick('target')} disabled={!registered}>
          {t('Mark leader endpoint','Tandai ujung leader','引出線の先端を指定')}</button>
      </div>
      {pick&&<p role="status">{t('Click the point on the drawing above.','Klik titik pada drawing di atas.','上の図面上の点をクリックしてください。')}</p>}
      {alignment.first.point&&alignment.second.point&&<p>{registered?t('View aligned on page','Tampak selaras pada halaman','投影図を位置合わせ済み')+' '+alignment.page
        :t('Use anchors separated across both axes.','Gunakan acuan yang terpisah pada kedua sumbu.','両軸で離れた基準点を選択してください。')}</p>}
    </details>}
  </section>
}
