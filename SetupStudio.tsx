import {optimizeSetupAsync} from './setupSearch'
import {useEffect, useMemo, useRef, useState} from 'react'
import {createPortal} from 'react-dom'
import {CalendarDays, Download, Printer, Redo2, Save, Undo2, Upload} from 'lucide-react'
import {bilingualText,translateInterface,type Language} from './locale'
import {configureFixture, fixtureCatalog, resolveFixturePreset} from './fixtureCatalog'
import {SetupViewer} from './SetupViewer'
import {SetupBench} from './SetupBench'
import {withLocalWrite} from './localWrite'
import {readSetupLibrary, readSetupPair, saveSetupSnapshot, setupStorageKey, type SetupPair} from './setupLibrary'
import {
  createDemoSetup, createPathRequest, createSetupSheet, evaluateSetup, geometryChoices, makePose, setupWatermark,
  type Pose, type Setup, type SetupProcess,
} from './setupEngine'
import './setup.css'

type StudioProps = {
  language: Language; onPath: (request: ReturnType<typeof createPathRequest>) => void; onInvalidate?: () => void
  onSchedule: (key: string) => void; requestedSetup: {key: string} | null
  designSetup: Setup|null; onManufacturing: (setup:Setup)=>void
}
type History = {past: SetupPair[]; present: SetupPair; future: SetupPair[]}
type Run = Awaited<ReturnType<typeof optimizeSetupAsync>>
const descriptionsJa:Record<string,string>={
  'Stock corners':'素材の頂点','Machine-frame AABB':'機械座標系の軸平行境界ボックス',
  'Stock must fit the generic bed and vertical travel':'素材全体がベッドと垂直軸の可動範囲に収まること',
  'P0 planar placement':'平面配置','Quaternion roll/pitch components':'四元数のロール・ピッチ成分',
  'Only yaw about machine Z is supported':'機械Z軸回りの回転に対応',
  'Work geometry':'加工形状','Local coordinate bounds':'ローカル座標の境界',
  'Operation centerlines must stay inside the stock volume':'工程の中心線が素材の内側に収まること',
  'Fixture selection':'治具選択','Enabled instances':'有効な治具数','At least one component required':'少なくとも1個の治具が必要',
  'Fixture compatibility':'治具の互換性','Catalog lookup':'カタログ照合','Fixture bounds':'治具の境界','World AABB':'機械座標系の軸平行境界ボックス',
  'Generic table mount':'テーブルへの取付','XY grid and zero mounting elevation':'XY取付格子および取付面高さゼロとの照合',
  'Scenario inventory':'仮定した在庫','Count by preset':'治具形式別の数量','Scenario quantities only':'シナリオ上の数量',
  'Fixture pairs':'治具同士の干渉','Conservative AABB':'境界ボックスによる保守的な判定','Reject intersecting fixture boxes':'治具の境界ボックスが交差する配置を除外',
  'Fixture placement proxy':'治具配置の簡易判定','World AABB contact or intersection':'機械座標系の境界ボックスの接触・交差',
  'A fixture envelope must reach the workpiece; exact contact and holding forces unverified':'治具包絡体がワークに届くこと。実接触と保持力は未確認',
  'Continuous segment bounding boxes expanded by tool radius':'連続線分の境界を工具半径分拡張',
  'Working segments vs modeled keep-outs; approach and retract unverified':'加工線分と禁止領域を比較。進入・退避は未確認',
  'TCP points':'工具先端点','Spherical reach-envelope proxy':'球状の到達範囲による簡易判定','Robot base at machine origin; IK unverified':'ロボット基部を機械原点に設定。逆運動学は未確認',
  'Robot joints, links, torch orientation and WPS':'関節、リンク、トーチ姿勢、溶接施工要領','No industrial robot or WPS supplied':'実機モデル・溶接施工要領の入力なし',
  'Engineer verification required':'技術者による確認が必要','Holder, approach and retract':'ホルダー・進入・退避',
  'Unmodeled swept volume':'掃引体積は未モデル化','Missing holder envelope':'ホルダー包絡形状が未入力',
  'Holder radius alone does not define a swept volume':'ホルダー半径のみでは掃引体積を確定できません',
  'Contact, capacity, stock restraint and tolerances':'接触、耐荷重、素材拘束および公差','No measured load cases':'実測荷重条件の入力なし',
  'Contact normals, ratings and machine-specific safety require approval':'接触法線・定格・実機安全条件は承認が必要',
  'Laser profiles':'レーザー切断輪郭','Closed planar rectangle check':'平面上の閉じた長方形を検査','P0 supports rectangular profiles only':'このモデルは長方形の輪郭に対応',
  'Stock perimeter':'素材外周','Rectangle containment':'長方形の包含判定','Profiles inside edge margin':'輪郭が縁の余白内に収まること',
  'Profile pairs':'輪郭の組み合わせ','Rectangle separation':'長方形間の離隔','Check overlap and inter-part margin':'重なりと部品間の余白を検査',
  'Pre-cut sheet support proxy':'切断前の板材支持の簡易判定','Slat centers under stock bounding box':'素材境界ボックス直下のスラット中心',
  'Post-cut tipping and heat effects unverified':'切断後の転倒・熱影響は未確認','Sheet support':'板材支持',
  'No axis-aligned parallel slat bed':'軸に沿う平行スラットベッドなし','Review stock support':'素材支持の確認が必要',
  'Remnant grade, thickness and quality':'残材の材種・厚さ・品質','Synthetic scenario':'合成シナリオ',
  'No traceable stock or reusable material credit':'トレーサビリティ未確認のため再使用量は未計上',
  'Bounded grid enumeration; lexicographic setup time, remnant area, clearance':'範囲を限定した格子探索（段取り時間、残材面積、隙間の優先順）',
  loading:'搬入',mounting:'治具取付',alignment:'位置合わせ',probing:'測定',verification:'確認',
}
const fixtureNamesJa:Record<string,string[]> = {
  C:['標準マシンバイス','低床バイス','ダブルステーションバイス','直角アングルプレート','可変角度治具','T溝モジュラーベース','格子穴ベースプレート','ストラップクランプとステップブロック','トークランプ','スイングクランプ','丸形位置決めピン','ダイヤピン','レストボタン','調整ねじ式サポート','90度Vブロック','ソフトジョー','マンドレル治具','ゼロポイントパレット','ロータリーテーブル','多個取り治具'],
  W:['モジュラー溶接テーブル','L形ストッパー','直線ガイド','縦型トグルクランプ','横型トグルクランプ','旋回退避クランプ','ねじ式クランプ','マグネット直角定規','高さ調整台','溶接用Vブロック','パイプサドル','管端ストッパー','フレーム角位置決め治具','長方形フレーム治具','T継手治具','突合せ継手治具','重ね継手治具','主軸回転ポジショナー','両端支持ポジショナー','傾斜回転ポジショナー'],
  L:['平行スラットベッド','高密度スラット','低密度スラット','鋸歯状スラット','交換式スラット','端面ストッパー','コーナーストッパー','長方形残材キャリア','不定形残材サポート','パレット基準治具'],
}
const initial = (baseline: Setup): SetupPair => ({baseline, candidate: structuredClone(baseline)})
const emptyHistory = (present: SetupPair): History => ({past: [], present, future: []})

function Numeric({label,value,onChange,min,max,disabled}: {
  label: string; value: number; onChange: (value: number) => void; min?: number; max?:number; disabled?: boolean
}) {
  const shown=String(Number(value.toPrecision(12)))
  const [draft, setDraft] = useState(shown)
  useEffect(() => setDraft(shown), [shown])
  return <label className="su-field">{label}
    <input type="number" step="any" min={min} max={max} disabled={disabled} value={draft}
      onChange={e=>setDraft(e.currentTarget.value)}
      onKeyDown={e=>{if(e.key==='Enter') e.currentTarget.blur()}}
      onBlur={e=>{
        const n=e.currentTarget.valueAsNumber
        setDraft(shown)
        if(Number.isFinite(n) && e.currentTarget.validity.valid && n!==Number(shown) && Math.abs(n)<=1e6) onChange(n)
      }}/>
  </label>
}

export function SetupStudio({language,onPath,onInvalidate,onSchedule,requestedSetup,designSetup,onManufacturing}: StudioProps) {
  const t=(en:string,ja:string)=>bilingualText(language,en,ja)
  const local=(s:string)=>language==='ja'?descriptionsJa[s]??s.replace(/^Operation (\d+)$/,'工程 $1'):translateInterface(language,s)
  const [history,setHistory]=useState(()=>emptyHistory(initial(createDemoSetup('cnc'))))
  const {baseline,candidate}=history.present
  const [view,setView]=useState<'baseline'|'candidate'>('candidate')
  const [selectedId,select]=useState('workpiece')
  const [run,setRun]=useState<Run|null>(null)
  const [progress,setProgress]=useState<[number,number]|null>(null)
  const [notice,setNotice]=useState<[string,string]>(['',''])
  const [seed,setSeed]=useState(42)
  const controller=useRef<AbortController|null>(null)
  const epoch=useRef(0)
  const serial=useRef(1)
  const file=useRef<HTMLInputElement>(null)
  useEffect(()=>()=>{controller.current?.abort(); epoch.current++},[])
  const setup=history.present[view], locked=view==='baseline'
  const fixture=setup.fixtures.find(f=>f.instanceId===selectedId)
  const preset=useMemo(()=>fixture?resolveFixturePreset(fixture):undefined,[fixture])
  const pose=fixture?.pose??setup.workpiecePose
  const key=fixture?.instanceId??'workpiece'
  const baseEval=useMemo(()=>evaluateSetup(baseline),[baseline])
  const candidateEval=useMemo(()=>evaluateSetup(candidate),[candidate])
  const evaluation=locked?baseEval:candidateEval
  const linked=designSetup?.jobId===setup.jobId && designSetup.id===setup.id
  const presets=fixtureCatalog.filter(p=>p.process===setup.process)
  const presetLabel=(p:typeof presets[number])=>language==='ja'?
    fixtureNamesJa[p.id[0]]?.[Number(p.id.slice(1))-1]??p.name:translateInterface(language,p.name)
  const fmt=(n:number|null|undefined,d=2)=>typeof n==='number'&&Number.isFinite(n)
    ? n.toLocaleString(language==='ja'?'ja-JP':language==='id'?'id-ID':'en-US',{maximumFractionDigits:d}) : 'N/A'
  const invalidate=()=>{
    epoch.current++
    controller.current?.abort()
    controller.current=null
    setProgress(null); setRun(null); setNotice(['','']); onInvalidate?.()
  }
  function replace(next:SetupPair, preserveRevision = false) {
    invalidate()
    serial.current=Math.max(serial.current,next.baseline.revision,next.candidate.revision)
    const pair = preserveRevision ? next : {...next,candidate:{...next.candidate,revision:++serial.current}}
    setHistory(emptyHistory(pair))
    select('workpiece'); setView('candidate')
  }
  useEffect(() => {
    if (!requestedSetup) return
    try {
      const saved = readSetupLibrary(localStorage).find(s => s.key === requestedSetup.key)
      if (!saved) throw Error('Missing saved setup')
      replace(readSetupPair(JSON.stringify(saved)), true)
      setNotice(['Setup loaded.','段取りを読み込みました。'])
    } catch {
      setNotice(['Invalid setup file or unavailable storage.','ファイル形式またはストレージを確認してください。'])
    }
  }, [requestedSetup])
  useEffect(()=>{
    if(designSetup)replace(initial(designSetup))
  },[designSetup])
  function commit(next: SetupPair) {
    invalidate()
    const present={...next,candidate:{...next.candidate,revision:++serial.current}}
    setHistory(h=>({past:[...h.past.slice(-49),h.present],present,future:[]}))
  }
  const edit=(patch:Partial<Setup>)=>{if(!locked) commit({baseline,candidate:{...candidate,...patch}})}
  function changePose(id:string,next:Pose) {
    if(id==='workpiece') edit({workpiecePose:next})
    else edit({fixtures:candidate.fixtures.map(f=>f.instanceId===id?{...f,pose:next}:f)})
  }
  function travel(back:boolean) {
    const list=back?history.past:history.future
    const next=list.at(-1)
    if(!next) return
    invalidate()
    const present={...next,candidate:{...next.candidate,revision:++serial.current}}
    setHistory(back?{past:list.slice(0,-1),present,future:[...history.future,history.present]}
      :{past:[...history.past,history.present],present,future:list.slice(0,-1)})
    setView('candidate')
  }
  async function optimize() {
    controller.current?.abort()
    const task=new AbortController()
    controller.current=task
    setProgress([0,0]); setRun(null); setNotice(['',''])
    try {
      const result=await optimizeSetupAsync(candidate,{seed,signal:task.signal,
        onProgress:(n,total)=>{if(!task.signal.aborted)setProgress([n,total])}})
      if(task.signal.aborted) return
      controller.current=null
      if(result.candidate&&!result.noImprovement) commit({baseline,candidate:result.candidate})
      setView('candidate'); setRun(result)
    } catch {
      if(!task.signal.aborted) setNotice(['Search could not finish.','探索を完了できませんでした。'])
    } finally {if(controller.current===task||!controller.current) {controller.current=null;setProgress(null)}}
  }
  function payload() {
    return {...createSetupSheet(baseline,candidate,run??undefined),baseline,candidate}
  }
  async function save(download:boolean) {
    try {
      const sheet = payload()
      if(!download) {
        const key = await withLocalWrite(setupStorageKey, () => saveSetupSnapshot(localStorage, sheet))
        setNotice(['Saved on this device.','この端末に保存しました。'])
        return key
      }
      const json=JSON.stringify(sheet,null,2)
      const url=URL.createObjectURL(new Blob([json],{type:'application/json'}))
      const link=document.createElement('a'); link.href=url; link.download=candidate.id+'-r'+candidate.revision+'.json'
      link.click(); window.setTimeout(()=>URL.revokeObjectURL(url),1000)
    } catch {setNotice(['Could not save the setup.','段取りを保存できませんでした。'])}
  }
  async function load(upload?:File) {
    const current=++epoch.current
    try {
      if(upload&&upload.size>8000000) throw Error()
      const json=upload?await upload.text():localStorage.getItem(setupStorageKey)
      if(current!==epoch.current) return
      if(!json){setNotice(['No setup saved on this device.','この端末に保存された段取りはありません。']);return}
      replace(readSetupPair(json));setNotice(['Setup loaded.','段取りを読み込みました。'])
    } catch {if(current===epoch.current)setNotice(['Invalid setup file or unavailable storage.','ファイル形式またはストレージを確認してください。'])}
  }
  const statuses={pass:t('PASS','合格'),fail:t('FAIL','不合格'),unknown:t('UNKNOWN','未確認'),na:t('N/A','対象外')}
  const metrics: [string,keyof typeof evaluation.metrics,number?][]=[
    [t('Setup time · min/batch','段取り時間 · 分/バッチ'),'setupMakespanS',60],
    [t('Setups','段取り回数'),'setupCount'],[t('Repositions','再配置回数'),'repositionCount'],
    [t('Reachable operations · proxy','到達可能な工程 · 簡易判定'),'checkedReachableOperations'],
    [t('Operations checked','検査工程数'),'checkedOperations'],[t('Minimum clearance · mm','最小隙間 · mm'),'minClearanceMm'],
    [t('Setup energy · kWh/batch','段取り電力量 · kWh/バッチ'),'energyKWh'],
    [t('Modelled motion cycle · s/job','推定加工サイクル · 秒/ジョブ'),'cycleTimeS'],
    [t('Modelled motion energy · kWh/job','推定加工電力量 · kWh/ジョブ'),'processEnergyKWh'],
    [t('Maximum deflection · mm','最大たわみ · mm'),'maxDeflectionMm'],
  ]
  if(setup.process==='laser') metrics.push([t('Sheet utilization · %','板材利用率 · %'),'utilizationPct'],
    [t('Largest remnant · mm²','最大残材面積 · mm²'),'largestRemnantAreaMm2'],
    [t('Supporting slats · proxy','支持スラット数 · 簡易判定'),'slatSupportCount'])
  const comparison=<table className="su-table"><thead><tr><th>{t('Metric','指標')}</th><th>{t('Baseline','基準')}</th><th>{t('Candidate','候補')}</th></tr></thead><tbody>
    {metrics.map(([label,k,div=1])=><tr key={k}><td>{label}</td>{[baseEval,candidateEval].map((e,i)=>{
      const n=e.metrics[k]; return <td key={i}>{fmt(typeof n==='number'?n/div:null, k.toLowerCase().includes('energy')?4:2)}</td>
    })}</tr>)}</tbody></table>
  const checks=<table className="su-table"><thead><tr><th>{t('Status','判定')}</th><th>{t('Scope / method','対象 / 手法')}</th><th>{t('Finding','結果')}</th></tr></thead><tbody>
    {evaluation.constraints.map(c=><tr key={c.id}><td><span className="su-status" data-status={c.status.toUpperCase()}>{statuses[c.status]}</span></td><td>{local(c.scope)}<br/><small>{local(c.method)}</small></td><td>{local(c.reason)}{c.value!==null&&<div>{fmt(c.value)} {c.unit}</div>}</td></tr>)}</tbody></table>
  const events=<table className="su-table"><thead><tr><th>{t('Assembly sequence','組付け順序')}</th><th>{t('Start · s','開始 · 秒')}</th><th>{t('End · s','終了 · 秒')}</th></tr></thead><tbody>
    {evaluation.events.map(e=><tr key={e.id}><td>{local(e.type)}<br/><small>{e.notes}</small></td><td>{fmt(e.startS)}</td><td>{fmt(e.endS)}</td></tr>)}</tbody></table>
  const xyz=pose.translationMm
  const [qx,qy,qz,qw]=pose.quaternionXYZW
  const yaw=Math.atan2(2*(qw*qz+qx*qy),1-2*(qy*qy+qz*qz))*180/Math.PI
  const objectLabel=t('Workpiece','ワーク')
  const eventLabels:Record<keyof Setup['eventSeconds'],string>={
    loading:t('Loading','搬入'),mounting:t('Mounting','取付'),alignment:t('Alignment','位置合わせ'),
    probing:t('Probing','測定'),verification:t('Verification','確認'),clamping:t('Clamping','固定')}
  return <div className="setup-studio" lang={language}>
    <div className="su-heading"><div className="su-kicker">{t('PRE-PRODUCTION','生産準備')}</div>
      <span className="su-ref">{setup.id} / R{setup.revision}</span></div>
    <section className="su-card su-pad"><div className="su-fields">
      <label className="su-field">{t('Process','加工方式')}<select aria-label={t('Process','加工方式')} value={setup.process} onChange={e=>replace(initial(createDemoSetup(e.target.value as SetupProcess)))}>
        <option value="cnc">{t('CNC milling','CNCフライス加工')}</option><option value="laser">{t('Laser cutting','レーザー切断')}</option><option value="welding">{t('Robotic welding','ロボット溶接')}</option></select></label>
      <label className="su-field">{t('Demo geometry','デモ形状')}<select aria-label={t('Demo geometry','デモ形状')} value={setup.geometryId}
        onChange={e=>replace(initial(createDemoSetup(setup.process,e.target.value)))}>
        {!geometryChoices[setup.process].some(([id])=>id===setup.geometryId)&&<option value={setup.geometryId}>{setup.geometryId}</option>}
        {geometryChoices[setup.process].map(([id,en,ja])=><option key={id} value={id}>{t(en,ja)}</option>)}
      </select></label>
      <div className="su-field">{t('Machine profile','機械プロファイル')}<b>{setup.machineProfileId} / R{setup.machineProfileRevision}</b></div>
      <div className="su-field">{t('Stock · mm','素材寸法 · mm')}<b>{setup.stockDimensionsMm.join(' × ')}</b></div>
    </div>{linked&&<div className="su-controls">
      <button className="su-btn su-primary" disabled={locked||evaluation.constraints.some(check=>check.status==='fail')}
        onClick={()=>onManufacturing(setup)}>{t('Send setup to Manufacturing Review','段取りを製造レビューへ送る')}</button>
    </div>}</section>
    <div className="su-grid"><section className="su-card min-w-0"><div className="su-bar"><h2>{t('Fixture builder','治具配置')}</h2>
      <div className="su-controls">{(['baseline','candidate'] as const).map(k=><button className="su-btn" aria-pressed={view===k} key={k} onClick={()=>setView(k)}>{k==='baseline'?t('Baseline','基準'):t('Candidate','候補')}</button>)}</div></div>
      <div className="su-stage"><SetupViewer setup={setup} evaluation={evaluation} baseline={locked?undefined:baseline}
        selectedId={key} selectedFixturePreset={preset} formatPresetName={presetLabel}
        onSelect={select} onPoseChange={changePose} readOnly={locked} language={language}/></div>
      <div className="su-pad"><div className="su-controls"><button className="su-btn" disabled={!history.past.length} onClick={()=>travel(true)}><Undo2 size={14}/>{t('Undo','元に戻す')}</button>
        <button className="su-btn" disabled={!history.future.length} onClick={()=>travel(false)}><Redo2 size={14}/>{t('Redo','やり直す')}</button>
        <button className="su-btn" disabled={locked} onClick={()=>commit({baseline,candidate:structuredClone(baseline)})}>{t('Reset to baseline','基準に戻す')}</button>
        <button className="su-btn" disabled={locked} onClick={()=>commit(initial(candidate))}>{t('Use as baseline','基準として使用')}</button></div>
        <p>{t('Synthetic geometry · 2.5D envelope checks · engineer review required','合成形状 · 2.5D包絡線検査 · 技術者による確認が必要')}</p></div>
    </section><section className="su-card su-inspector"><h2>{t('Properties','プロパティ')}</h2>
      <label className="su-field">{t('Selected object','選択中のオブジェクト')}<select aria-label={t('Selected object','選択中のオブジェクト')} value={key} onChange={e=>select(e.target.value)}>
        <option value="workpiece">{objectLabel}</option>{setup.fixtures.map(f=><option key={f.instanceId} value={f.instanceId}>{f.instanceId} · {f.presetId}</option>)}</select></label>
      {fixture&&<label className="su-field">{t('Fixture preset','治具プリセット')}<select aria-label={t('Fixture preset','治具プリセット')} value={fixture.presetId} disabled={locked}
        onChange={e=>edit({fixtures:setup.fixtures.map(f=>f===fixture?{...f,presetId:e.target.value,parameters:undefined}:f)})}>
        {!preset&&<option value={fixture.presetId}>{fixture.presetId} · {t('Missing preset','未登録の治具')}</option>}
        {presets.map(p=><option key={p.id} value={p.id}>{p.id} · {presetLabel(p)}</option>)}</select></label>}
      <div className="su-axes">{['X','Y','Z'].map((axis,i)=><Numeric key={key+axis} disabled={locked} label={axis+' · mm'} value={xyz[i]} onChange={v=>{
        const translationMm:Pose['translationMm']=[...xyz];translationMm[i]=v;changePose(key,{...pose,translationMm})
      }}/>)}
      <Numeric disabled={locked||Math.abs(qx)+Math.abs(qy)>1e-8} label={t('Yaw · °','Z軸回転 · °')} value={Number(yaw.toFixed(5))}
        onChange={v=>changePose(key,makePose(...xyz,v))}/></div>
      {fixture&&preset&&<details><summary>{t('Fixture dimensions','治具寸法')}</summary><div className="su-axes">
        {Object.entries(preset.parameters).map(([name,value])=><Numeric key={fixture.presetId+name} disabled={locked}
          label={({widthMm:t('Width · mm','幅 · mm'),heightMm:t('Height · mm','高さ · mm'),depthMm:t('Depth · mm','奥行 · mm')} as Record<string,string>)[name]??name}
          value={Number(value.toFixed(5))} onChange={v=>{
            const parameters={...fixture.parameters,[name]:v}
            try {
              configureFixture(fixture.presetId,parameters)
              edit({fixtures:setup.fixtures.map(f=>f===fixture?{...f,parameters}:f)})
            } catch {setNotice(['Dimension outside the preset range.','治具寸法が設定範囲外です。'])}
          }}/>)}
        </div><small>{preset.sourceRef} · {t('Load rating unknown','定格荷重は未確認')}</small></details>}
      <details><summary>{t('Fixture inventory','治具の追加と削除')}</summary><div className="su-fields">
        <label className="su-field">{t('Add fixture','治具を追加')}<select disabled={locked||setup.fixtures.length>=100} value="" onChange={e=>{
          const presetId=e.target.value
          let n=1;while(setup.fixtures.some(f=>f.instanceId==='fixture-'+n))n++
          const instanceId='fixture-'+n
          edit({fixtures:[...setup.fixtures,{instanceId,presetId,pose:makePose(),enabled:true}]}); select(instanceId)
        }}><option value="">{t('Select a preset','治具を選択')}</option>{presets.map(p=><option key={p.id} value={p.id}>{p.id} · {presetLabel(p)}</option>)}</select></label>
        {fixture&&<button className="su-btn" disabled={locked} onClick={()=>{edit({fixtures:setup.fixtures.filter(f=>f!==fixture)});select('workpiece')}}>{t('Remove selected fixture','選択した治具を削除')}</button>}</div></details>
      <details><summary>{t('Model assumptions','モデルの仮定')}</summary><div className="su-axes">
        <Numeric disabled={locked} label={t('Clearance · mm','必要隙間 · mm')} min={0} value={setup.clearanceMm} onChange={clearanceMm=>edit({clearanceMm})}/>
        <Numeric disabled={locked} label={t('Tool radius · mm','工具半径 · mm')} min={0.001} value={setup.toolRadiusMm} onChange={toolRadiusMm=>edit({toolRadiusMm})}/>
        <Numeric disabled={locked} label={t('Grid pitch · mm','格子ピッチ · mm')} min={1} value={setup.gridMm} onChange={gridMm=>edit({gridMm})}/>
        {setup.process==='laser'&&<>
          <Numeric disabled={locked} label={t('Sheet edge margin · mm','板端余白 · mm')} min={0} value={setup.edgeMarginMm} onChange={edgeMarginMm=>edit({edgeMarginMm})}/>
          <Numeric disabled={locked} label={t('Part separation · mm','部品間隔 · mm')} min={0} value={setup.partMarginMm} onChange={partMarginMm=>edit({partMarginMm})}/>
        </>}
        {setup.process==='welding'&&<Numeric disabled={locked} label={t('Reach proxy radius · mm','簡易到達半径 · mm')} min={1} value={setup.reachRadiusMm} onChange={reachRadiusMm=>edit({reachRadiusMm})}/>}
        {(Object.keys(eventLabels) as (keyof Setup['eventSeconds'])[]).map(k=><Numeric disabled={locked} key={k} label={eventLabels[k]+' · s'} min={0}
          value={setup.eventSeconds[k]??0} onChange={v=>edit({eventSeconds:{...setup.eventSeconds,[k]:v}})}/>)}</div></details>
    </section></div>
    <section className="su-card su-pad"><div className="su-heading"><h2>{t('Auto Position','自動配置')}</h2><div className="su-controls">
      <Numeric label={t('Search seed','探索シード')} value={seed} onChange={v=>setSeed(Math.min(2147483647,Math.round(v)))} min={0} disabled={!!progress}/>
      {progress?<button className="su-btn" onClick={()=>{controller.current?.abort();controller.current=null;setProgress(null);setNotice(['Search cancelled.','探索を中止しました。'])}}>{t('Cancel','中止')}</button>:
        <button className="su-btn su-primary" onClick={optimize}>{t('Run Auto Position','自動配置を実行')}</button>}</div></div>
      <div aria-live="polite">{progress?<span>{t('Evaluating placements','配置を評価中')} {progress.join(' / ')}</span>:run&&<p>{local(run.solver)} · {t('seed','シード')} {run.seed} · {t('evaluated','評価数')} {run.evaluatedCount} · {t('feasible','適合数')} {run.feasibleCount} · {t('rejected','除外数')} {run.rejectedCount} · {fmt(run.runtimeMs)} ms<br/>
        {run.feasibleCount===0?t('No feasible candidate.','適合する候補がありません。'):run.noImprovement?t('No improvement found.','改善する候補はありません。'):t('Candidate ready for review.','候補を確認できます。')}</p>}</div>
      {run&&run.candidateSetups.length>1&&<details><summary>{t('Alternative placements','別の配置候補')}</summary>
        {run.candidateSetups.map((alternative,i)=><div className="row" key={alternative.setup.id}><span>
          {t('Rank','順位')} {i+1} · {fmt(alternative.metrics.minClearanceMm)} mm {t('clearance','隙間')}
          {alternative.metrics.largestRemnantAreaMm2!==null&&' · '+fmt(alternative.metrics.largestRemnantAreaMm2)+' mm²'}
        </span><button className="su-btn" onClick={()=>{commit({baseline,candidate:alternative.setup});setView('candidate');setRun(run)}}>
          {t('Inspect placement','配置を確認')}</button></div>)}
      </details>}
    </section>
    <div className="su-grid"><section className="su-card su-pad"><h2>{t('Setup comparison','段取り比較')}</h2>
      <p>{t('Calculated from this scene and the demo event, feed and power assumptions. Motion estimates use the listed operation order.','表示した形状とデモの工程時間・送り・電力を使った計算です。工具経路は表示順で試算します。')}</p>
      <div className="su-table-wrap">{comparison}</div></section>
      <section className="su-card su-pad"><h2>{t('Setup sequence','段取り手順')}</h2><div className="su-table-wrap">{events}</div></section></div>
    <section className="su-card su-pad"><h2>{t('Constraint report','制約レポート')}</h2><div className="su-table-wrap">{checks}</div></section>
    <SetupBench language={language} baseline={baseEval.metrics} candidate={candidateEval.metrics}/>
    <section className="su-card su-pad"><h2>{t('Setup sheet','段取り表')}</h2><div className="su-controls">
      <button className="su-btn" onClick={()=>save(false)}><Save size={14}/>{t('Save setup','段取りを保存')}</button>
      <button className="su-btn" onClick={async ()=>{const key=await save(false); if(key) onSchedule(key)}}>
        <CalendarDays size={14}/>{t('Save candidate and schedule','候補を保存して日程を設定')}</button>
      <button className="su-btn" onClick={()=>load()}>{t('Load saved setup','保存済み段取りを開く')}</button>
      <button className="su-btn" onClick={()=>file.current?.click()}><Upload size={14}/>{t('Import JSON','JSONを読み込む')}</button>
      <input hidden ref={file} type="file" accept=".json,application/json" aria-label={t('Import setup file','段取りファイルの読込')} onChange={e=>{
        const item=e.target.files?.[0];e.target.value='';if(item) void load(item)
      }}/>
      <button className="su-btn" onClick={()=>save(true)}><Download size={14}/>{t('Export JSON','JSONを書き出す')}</button>
      <button className="su-btn" onClick={()=>window.print()}><Printer size={14}/>{t('Print setup sheet','段取り表を印刷')}</button>
      <button className="su-btn" onClick={()=>onPath(createPathRequest(setup))}>{t('Send to Path AI','Path AIに送る')}</button></div>
      <div className="su-notice" role="status">{t(...notice)}</div></section>
    {createPortal(<article className="su-print-sheet" lang={language}><strong>{setupWatermark}</strong>
      <h1>{t('Setup review sheet','段取り確認表')}</h1><p>{new Date().toLocaleDateString(language)} · {setup.jobId} / {setup.id} / R{setup.revision} · {view}</p>
      <p>{setup.machineProfileId} / R{setup.machineProfileRevision} · {setup.geometryId} · {setup.material} · {setup.stockDimensionsMm.join(' × ')} mm</p>
      <h2>{t('Datum and mounting coordinates','データムと取付座標')}</h2><p>{t('Base frame B · XYZ in mm · quaternion XYZW','基準座標系 B · XYZ（mm）· 四元数 XYZW')}</p>
      <table><tbody>{[{id:objectLabel,pose:setup.workpiecePose},...setup.fixtures.map(f=>({id:f.instanceId+' / '+f.presetId,pose:f.pose}))].map(o=><tr key={o.id}><th>{o.id}</th><td>{o.pose.translationMm.map(n=>fmt(n)).join(', ')}</td><td>{o.pose.quaternionXYZW.map(n=>fmt(n,5)).join(', ')}</td></tr>)}</tbody></table>
      <h2>{t('Assumptions and scope','仮定と適用範囲')}</h2><p>{t('Synthetic profile and assumed event times. 2.5D geometry checks. Load ratings, deformation and production validation require engineer review.','合成プロファイルと仮定した工程時間を使用。2.5D形状検査のみ。定格荷重、変形および生産条件は技術者による確認が必要です。')}</p>
      <p>{t('Required clearance','必要隙間')} {fmt(setup.clearanceMm)} mm · {t('Tool radius','工具半径')} {fmt(setup.toolRadiusMm)} mm · {t('Assumed power','仮定電力')} {fmt(setup.setupPowerKw)} kW</p>
      {events}{comparison}<h2>{t('Constraint report','制約レポート')}</h2>{checks}
      <h2>{t('Keep-out volumes · mm','干渉禁止領域 · mm')}</h2>{evaluation.keepOutVolumes.map((v,i)=><p key={i}>{JSON.stringify(v)}</p>)}
      <p>□ {t('Check datum and alignment','データムと位置合わせの確認')}　□ {t('Review clearance and fixture ratings','隙間と治具定格の確認')}</p>
      <p>{t('Review pending · Engineer signature','要確認 · 技術者署名')} __________________　{t('Date','日付')} __________</p>
    </article>,document.body)}
  </div>
}
