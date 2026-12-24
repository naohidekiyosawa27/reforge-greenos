import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { Edges, Line, OrbitControls, TransformControls } from '@react-three/drei'
import type { OrbitControls as Orbit } from 'three-stdlib'
import * as THREE from 'three'
import { fixtureCatalog, getFixturePreset, resolveFixturePreset, type FixturePreset, type Vec3 } from './fixtureCatalog'
import { SetupFixtureMesh } from './SetupFixtureMesh'
import type { Pose, Setup, evaluateSetup } from './setupEngine'
import { bilingualText, type Language } from '../app/locale'

export interface SetupViewerProps {
  setup:Setup
  baseline?:Setup
  selectedId:string|null
  onSelect:(id:string)=>void
  onPoseChange:(id:string,pose:Pose)=>void
  readOnly?:boolean
  language?:Language
  selectedFixturePreset?:FixturePreset
  formatPresetName?:(preset:FixturePreset)=>string
  /** Engine-reported operation IDs, when available. */
  blockedOperationIds?:readonly number[]
  evaluation?:Pick<ReturnType<typeof evaluateSetup>,'constraints'|'keepOutVolumes'|'remnant'>
}
type View='iso'|'top'|'front'
type Mode='translate'|'rotate'
const colors={fixture:'#858d94',stock:'#aab4bd',path:'#50dcf5',danger:'#ff655e'}
function Box({size,position,color,edges=false}:{size:Vec3;position:Vec3;color:string;edges?:boolean}){
  return <mesh position={position}><boxGeometry args={size}/><meshStandardMaterial color={color} roughness={.68} metalness={.22}/>
    {edges&&<Edges color="#d3dde3" threshold={20}/>}</mesh>
}
function Outline({min,max,color,fill=false}:{min:Vec3;max:Vec3;color:string;fill?:boolean}){
  const size=max.map((n,i)=>n-min[i]) as Vec3, center=size.map((n,i)=>min[i]+n/2) as Vec3
  return <mesh position={center} raycast={()=>{}}><boxGeometry args={size}/>
    <meshBasicMaterial color={color} transparent opacity={fill?.09:0} depthWrite={false}/>
    <Edges color={color}/></mesh>
}
function differs(a:Pose,b?:Pose){
  if(!b) return true
  const dot=a.quaternionXYZW.reduce((sum,n,i)=>sum+n*b.quaternionXYZW[i],0)
  return a.translationMm.some((v,i)=>Math.abs(v-b.translationMm[i])>1e-6)||1-Math.abs(dot)>1e-10
}
type Gizmo={mode:Mode;snap:number;enabled:boolean}
function Editable({id,pose,children,selectedId,onSelect,onPoseChange,gizmo}:
  Pick<SetupViewerProps,'selectedId'|'onSelect'|'onPoseChange'>&{id:string;pose:Pose;children:ReactNode;gizmo:Gizmo}){
  const ref=useRef<THREE.Group>(null!)
  const active=selectedId===id && gizmo.enabled
  const {invalidate}=useThree()
  useLayoutEffect(()=>{
    ref.current.position.fromArray(pose.translationMm)
    ref.current.quaternion.fromArray(pose.quaternionXYZW)
    invalidate()
  },[pose,invalidate,active])
  function commit(){
    const edited:Pose={frameId:'B',translationMm:ref.current.position.toArray(),quaternionXYZW:ref.current.quaternion.clone().normalize().toArray()}
    if(differs(edited,pose))onPoseChange(id,edited)
  }
  return <><group ref={ref} onClick={e=>{if(e.delta<4){e.stopPropagation();onSelect(id)}}}>{children}</group>
    {active&&<TransformControls object={ref} space="world" mode={gizmo.mode} size={.78}
      translationSnap={gizmo.snap||null} rotationSnap={gizmo.snap?Math.PI/12:null} onMouseUp={commit}/>}</>
}
function CameraRig({width,depth,view,reset,inspectionBounds}:{
  width:number;depth:number;view:View;reset:number;inspectionBounds?:FixturePreset['collisionProxy']
}){
  const controls=useRef<Orbit>(null!)
  const {camera,size,invalidate}=useThree()
  useLayoutEffect(()=>{
    const c=camera as THREE.OrthographicCamera
    const direction=new THREE.Vector3(...(view==='iso'?[1,-1,.85]:view==='front'?[0,-1,.00001]:[0,-.00001,1]) as Vec3).normalize()
    const target=new THREE.Vector3(width/2,depth/2,0)
    let span=Math.hypot(width,depth)
    let zoom=Math.min(size.width/(span*1.16),size.height/(span*(view==='iso'?.82:1.12)))
    if(inspectionBounds){
      const lo=new THREE.Vector3(...inspectionBounds.min), hi=new THREE.Vector3(...inspectionBounds.max)
      target.addVectors(lo,hi).multiplyScalar(.5)
      const extent=hi.sub(lo)
      span=extent.length()
      // Fit the projected envelope in each view, including long slats and tall jigs.
      const right=new THREE.Vector3().crossVectors(c.up,direction).normalize()
      const up=new THREE.Vector3().crossVectors(direction,right)
      const projected=(v:THREE.Vector3)=>Math.abs(v.x)*extent.x+Math.abs(v.y)*extent.y+Math.abs(v.z)*extent.z
      zoom=Math.min(size.width/(projected(right)*1.24),size.height/(projected(up)*1.24))
    }
    c.position.copy(target).addScaledVector(direction,span*2)
    c.zoom=Math.max(zoom,.0001)
    c.far=span*15;c.updateProjectionMatrix()
    controls.current.minZoom=inspectionBounds?c.zoom/6:.02
    controls.current.maxZoom=inspectionBounds?c.zoom*16:80
    controls.current.target.copy(target);controls.current.update();invalidate()
  },[camera,width,depth,view,reset,inspectionBounds,size.width,size.height,invalidate])
  return <OrbitControls ref={controls} makeDefault enableDamping={false}/>
}
function Stock({setup}:{setup:Setup}){
  const [w,d,h]=setup.stockDimensionsMm
  if(setup.process!=='welding')return <Box size={[w,d,h]} position={[w/2,d/2,h/2]} color={colors.stock} edges/>
  const beam=Math.min(w,d)*.08
  return <>{[beam/2,d-beam/2].map(y=><Box key={y} size={[w,beam,h]} position={[w/2,y,h/2]} color={colors.stock} edges/>)}
    {[beam/2,w-beam/2,...setup.operations.filter(op=>op.id>4&&op.points.length===2).map(op=>op.points[0][0])]
      .map((x,i)=><Box key={i} size={[beam,d-2*beam,h]} position={[x,d/2,h/2]} color={colors.stock} edges/>)}</>
}
function OperationLines({setup,blocked}:{setup:Setup;blocked:readonly number[]}){
  const first=setup.operations[0]?.points[0]
  return <>{setup.operations.filter(op=>op.points.length>1).map(op=>
    <Line key={op.id} points={op.points} color={blocked.includes(op.id)?colors.danger:colors.path} lineWidth={2.4}
      depthTest={false} transparent renderOrder={4}/>)}
    {first&&<mesh position={first} renderOrder={5}><sphereGeometry args={[Math.max(1,setup.toolRadiusMm*.55),12,8]}/>
      <meshBasicMaterial color={colors.path} depthTest={false}/></mesh>}</>
}
function Fixture({fixture,baselinePose,props,gizmo}:{fixture:Setup['fixtures'][number];baselinePose?:Pose;props:SetupViewerProps;gizmo:Gizmo}){
  const preset=useMemo(()=>resolveFixturePreset(fixture),[fixture])
  if(!preset)return null
  const moved=props.baseline&&differs(fixture.pose,baselinePose)
  const selected=props.selectedId===fixture.instanceId
  return <Editable {...props} id={fixture.instanceId} pose={fixture.pose} gizmo={gizmo}>
    <SetupFixtureMesh preset={preset}/>
    {(selected||moved)&&<Outline {...preset.collisionProxy}
      color={selected?'#ffffff':'#5cbaff'}/>}
  </Editable>
}
const empty:readonly number[]=[]
const row:React.CSSProperties={display:'flex',flexWrap:'wrap',alignItems:'center',gap:6}
const previewGroups=[['cnc','CNC milling','CNCフライス加工'],['welding','Robotic welding','ロボット溶接'],['laser','Laser cutting','レーザー切断']] as const
export function SetupViewer(props:SetupViewerProps){
  const {setup,baseline,selectedId,language,readOnly=false,selectedFixturePreset}=props
  const t=(en:string,jp:string)=>bilingualText(language??'en',en,jp)
  const [mode,setMode]=useState<Mode>('translate'),[snap,setSnap]=useState(true)
  const [view,setView]=useState<View>('iso'),[reset,setReset]=useState(0)
  const [previewView,setPreviewView]=useState<View>('iso')
  const [inspectionId,setInspectionId]=useState<string|null>(null)
  const [showEnvelope,setShowEnvelope]=useState(false)
  const [visible,setVisible]=useState({fixtures:true,stock:true,operations:true,grid:true,proxies:false})
  const labels={fixtures:t('Fixtures','治具'),stock:t('Stock','ワーク'),operations:t('Operations / TCP','工程 / TCP'),grid:t('Grid','グリッド'),proxies:t('Keep-outs','干渉領域')}
  const [w,d]=setup.bedDimensionsMm, gizmo={mode,snap:snap?setup.gridMm:0,enabled:!readOnly}
  const blocked=props.blockedOperationIds??props.evaluation?.constraints.flatMap(c=>c.status==='fail'&&c.id.startsWith('access-')?[Number(c.id.slice(7))]:[])??empty
  const missing=setup.fixtures.filter(f=>!getFixturePreset(f.presetId))
  const defaultPreset=fixtureCatalog.find(p=>p.process===setup.process)!
  const inspection=inspectionId===null?undefined:inspectionId===''&&selectedFixturePreset?selectedFixturePreset:getFixturePreset(inspectionId)??defaultPreset
  const activeView=inspection?previewView:view
  const presetName=(preset:FixturePreset)=>props.formatPresetName?.(preset)??preset.name
  function changeView(next:View){
    if(inspection) setPreviewView(next)
    else setView(next)
    setReset(n=>n+1)
  }
  return <section aria-label={t('3D setup viewer','3D段取りビュー')} style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:8,overflow:'hidden'}}>
    <div style={{...row,padding:8}}>
      {(['iso','top','front'] as const).map((v,i)=><button className="su-btn" type="button" key={v} aria-pressed={activeView===v} onClick={()=>changeView(v)}>
        {[t('Iso','等角'),t('Top','上面'),t('Front','正面')][i]}</button>)}
      <button className="su-btn" type="button" onClick={()=>changeView('iso')}>{t('Reset view','視点を戻す')}</button>
      <button className="su-btn" type="button" aria-pressed={!!inspection} onClick={()=>{
        if(inspection){setInspectionId(null);return}
        setInspectionId(selectedFixturePreset?'':setup.fixtures.find(f=>f.enabled&&getFixturePreset(f.presetId))?.presetId??defaultPreset.id)
        setPreviewView('iso')
      }}>{t('Inspect fixtures','治具を確認')}</button>
      <span style={{marginLeft:'auto',color:'var(--muted)'}}>XYZ · mm</span>
    </div>
    {inspection&&<div style={{...row,padding:'0 8px 8px'}}>
      <label className="su-field" style={{flex:'1 1 210px'}}>{t('Inspection preset','確認する治具')}
        <select aria-label={t('Inspection preset','確認する治具')} value={inspectionId===''&&selectedFixturePreset?'':inspection.id} onChange={e=>setInspectionId(e.target.value)}>
          {selectedFixturePreset&&<option value="">{t('Selected fixture','選択中の治具')} · {selectedFixturePreset.id} · {presetName(selectedFixturePreset)}</option>}
          {previewGroups.map(([process,en,jp])=><optgroup key={process} label={t(en,jp)}>
            {fixtureCatalog.filter(p=>p.process===process).map(p=><option key={p.id} value={p.id}>{p.id} · {presetName(p)}</option>)}
          </optgroup>)}
        </select>
      </label>
      <label style={{fontSize:12}}><input type="checkbox" checked={showEnvelope} onChange={e=>setShowEnvelope(e.target.checked)}/> {t('Collision proxy','干渉判定用の境界')}</label>
      <span aria-live="polite" style={{flexBasis:'100%',fontSize:12,color:'var(--muted)'}}>
        {t('W × D × H','幅 × 奥行 × 高さ')} · {['widthMm','depthMm','heightMm'].map(k=>inspection.parameters[k].toLocaleString(language,{maximumFractionDigits:2})).join(' × ')} mm
      </span>
    </div>}
    <div style={{height:'clamp(285px,47vh,570px)',width:'100%',touchAction:'none'}}>
      <Canvas orthographic camera={{up:[0,0,1],near:.1,far:20000}} frameloop="demand" dpr={[1,1.5]}
        fallback={<p>{t('3D display unavailable. Use the numeric pose fields.','3D表示を利用できません。数値入力を使用してください。')}</p>}>
        <color attach="background" args={[inspection?'#20272d':'#10161a']}/>
        <hemisphereLight args={['#eef4fa','#74777b',1.55]} position={[0,0,1]}/>
        <directionalLight position={[w,-d,w]} intensity={2.55}/>
        <directionalLight position={[-w,-d,w*.3]} intensity={1.15}/>
        <directionalLight position={[w*.2,d,w*.7]} intensity={1.6}/>
        <CameraRig width={w} depth={d} view={activeView} reset={reset} inspectionBounds={inspection?.collisionProxy}/>
        {inspection?<>
          <SetupFixtureMesh preset={inspection}/>
          {showEnvelope&&<Outline {...inspection.collisionProxy} color="#e9ab4d"/>}
        </>:<>
        <Box size={[w,d,8]} position={[w/2,d/2,-4.2]} color="#3b454c"/>
        {visible.grid&&<gridHelper args={[Math.max(w,d),Math.min(100,Math.max(1,Math.round(Math.max(w,d)/setup.gridMm))),'#556970','#425159']} position={[w/2,d/2,-.1]} rotation={[Math.PI/2,0,0]}/>}
        {visible.proxies&&props.evaluation?.keepOutVolumes.map(v=><Outline key={v.instanceId} min={v.min} max={v.max} color={colors.danger} fill/>)}
        <axesHelper args={[Math.min(w,d)*.22]}/>
        <Editable {...props} id="workpiece" pose={setup.workpiecePose} gizmo={{...gizmo,enabled:gizmo.enabled&&visible.stock}}>
          {visible.stock&&<><Stock setup={setup}/><axesHelper args={[Math.min(w,d)*.12]}/>
            {props.evaluation?.remnant&&visible.operations&&<Remnant rectangle={props.evaluation.remnant} z={setup.stockDimensionsMm[2]+.15}/>}
          </>}
          {visible.operations&&<OperationLines setup={setup} blocked={blocked}/>}
          {visible.stock&&(selectedId==='workpiece'||(baseline&&differs(setup.workpiecePose,baseline.workpiecePose)))&&
            <Outline min={[0,0,0]} max={setup.stockDimensionsMm} color={selectedId==='workpiece'?'white':'#5cbaff'}/>}
        </Editable>
        {visible.fixtures&&setup.fixtures.filter(f=>f.enabled).map(f=><Fixture key={f.instanceId} fixture={f} props={props} gizmo={gizmo}
          baselinePose={baseline?.fixtures.find(b=>b.instanceId===f.instanceId)?.pose}/>)}
        </>}
      </Canvas>
    </div>
    <div style={{display:'grid',gap:8,padding:9,fontSize:12}}>
      {!inspection&&<><div style={row}>
        <select className="su-btn" aria-label={t('Selected scene object','選択中のオブジェクト')} value={selectedId??''} onChange={e=>props.onSelect(e.target.value)}>
          <option value="" disabled>{t('Select object','対象を選択')}</option><option value="workpiece">{t('Workpiece','ワーク')}</option>
          {setup.fixtures.filter(f=>f.enabled).map(f=><option key={f.instanceId} value={f.instanceId}>{f.instanceId} · {f.presetId}</option>)}</select>
        {(['translate','rotate'] as const).map(m=><button className="su-btn" key={m} type="button" disabled={readOnly} aria-pressed={mode===m} onClick={()=>setMode(m)}>
          {m==='translate'?t('Move','移動'):t('Rotate','回転')}</button>)}
        <label><input type="checkbox" checked={snap} onChange={e=>setSnap(e.target.checked)}/> {t('Snap','スナップ')} {setup.gridMm} mm / 15°</label>
      </div>
      <div style={row}>{(Object.keys(visible) as (keyof typeof visible)[]).map(k=><label key={k}>
        <input type="checkbox" checked={visible[k]} onChange={e=>setVisible({...visible,[k]:e.target.checked})}/> {labels[k]}</label>)}</div>
      <div style={row}>{[[colors.stock,t('Workpiece','ワーク')],[colors.fixture,t('Fixtures','治具')],[colors.path,'TCP'],[colors.danger,t('Keep-out / blocked','干渉領域 / 干渉')],['#5cbaff',t('Moved','移動済み')]].map(([c,label])=>
        <span key={label}><span aria-hidden style={{color:c}}>■ </span>{label}</span>)}</div>
      </>}
      <small>{!inspection&&t('Axes at machine origin and workpiece datum · X red / Y green / Z blue. ','機械原点とワーク原点の軸 · X 赤 / Y 緑 / Z 青。')}
        {t('Drag to orbit, right-drag to pan, scroll or pinch to zoom.','ドラッグで回転、右ドラッグで平行移動、スクロールまたはピンチで拡大縮小。')}</small>
      {!inspection&&<>
      {setup.process==='welding'&&<small>{t('Generic cell · reach-envelope proxy; IK unverified.','汎用セル · 到達域の近似。逆運動学は未検証。')}</small>}
      {setup.process==='laser'&&<small className="text-emerald-300">{t('Dashed green · largest geometric remnant before kerf','緑の破線 · カーフを除く最大残材範囲')}</small>}
      {missing.length>0&&<strong role="status">{t('Missing preset','未登録の治具')} · {missing.map(f=>f.presetId).join(', ')}</strong>}
      </>}
    </div>
  </section>
}
function Remnant({rectangle:{x,y,width,height},z}:{rectangle:{x:number;y:number;width:number;height:number};z:number}){
  return <Line points={[[x,y,z],[x+width,y,z],[x+width,y+height,z],[x,y+height,z],[x,y,z]]}
    dashed dashSize={4} gapSize={3} color="#75e7ab" lineWidth={2} depthTest={false} renderOrder={5}/>
}
export default SetupViewer

