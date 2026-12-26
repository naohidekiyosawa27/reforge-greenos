import {Component, Suspense, useEffect, useMemo, useState, type ReactNode} from 'react'
import {Canvas, useThree} from '@react-three/fiber'
import {OrbitControls, useGLTF} from '@react-three/drei'
import {AnimationMixer, Box3, LoopOnce, Vector3} from 'three'
import {clone} from 'three/addons/utils/SkeletonUtils.js'
import {Pause, Play, RotateCcw} from 'lucide-react'
import type {Language} from './locale'

function Rig({source,seconds,onReady}:{source:string;seconds:number;onReady:(duration:number)=>void}){
  const {scene,animations}=useGLTF(source,false,false)
  const model=useMemo(()=>clone(scene),[scene])
  const duration=Math.max(0,...animations.map(clip=>clip.duration))
  const mixer=useMemo(()=>new AnimationMixer(model),[model])
  const {camera,size,invalidate}=useThree()
  const {center,span}=useMemo(()=>{
    const bounds=new Box3().setFromObject(model)
    return {center:bounds.getCenter(new Vector3()),span:bounds.getSize(new Vector3()).length()}
  },[model])
  useEffect(()=>{
    if(duration<=0)throw new Error('Missing motion clip')
    for(const clip of animations)mixer.clipAction(clip).setLoop(LoopOnce,1).play()
    onReady(duration)
    return ()=>{mixer.stopAllAction();mixer.uncacheRoot(model)}
  },[animations,duration,mixer,model,onReady])
  useEffect(()=>{
    if(!duration)return
    for(const clip of animations)mixer.clipAction(clip).enabled=true
    mixer.setTime(Math.min(seconds,Math.max(0,duration-.0001)))
    invalidate()
  },[animations,duration,invalidate,mixer,seconds])
  useEffect(()=>{
    const aspect=Math.max(.25,size.width/Math.max(1,size.height))
    camera.position.copy(center).addScaledVector(new Vector3(.68,.49,.83).normalize(),span*1.23/Math.min(1,aspect))
    camera.lookAt(center)
    camera.updateProjectionMatrix()
    invalidate()
  },[camera,center,invalidate,size.height,size.width,span])
  return <><primitive object={model}/><OrbitControls target={center} makeDefault minDistance={span*.1} maxDistance={span*5}/></>
}

class ViewerBoundary extends Component<{children:ReactNode;fallback:string},{failed:boolean}>{
  state={failed:false}
  static getDerivedStateFromError(){return {failed:true}}
  render(){return this.state.failed?<p className="iv-message" role="status">{this.props.fallback}</p>:this.props.children}
}

export function IndustrialMotion({source,name,language}:{source:string;name:string;language:Language}){
  const text=(en:string,ja:string,id:string)=>language==='ja'?ja:language==='id'?id:en
  const fallback=text('3D unavailable. Select HD image to inspect the scene.','3Dを表示できません。HD画像を選択してください。','3D tidak tersedia. Pilih Gambar HD untuk melihat adegannya.')
  const [running,setRunning]=useState(()=>!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [duration,setDuration]=useState(0)
  const [seconds,setSeconds]=useState(0)
  const [cameraKey,resetCamera]=useState(0)
  useEffect(()=>{
    if(!running||duration<=0)return
    let handle:number
    let last:number|undefined
    function next(now:number){
      const elapsed=last===undefined?0:Math.min(.12,(now-last)/1000)
      last=now
      setSeconds(previous=>(previous+elapsed)%duration)
      handle=requestAnimationFrame(next)
    }
    handle=requestAnimationFrame(next)
    return ()=>cancelAnimationFrame(handle)
  },[running,duration])
  return <>
    <div className="iv-motion">
      <ViewerBoundary fallback={fallback}>
        <Canvas key={cameraKey} frameloop="demand" dpr={[1,1.5]} camera={{fov:38,position:[4,4,6],near:.005,far:100}}
          aria-label={name} fallback={<p className="iv-message" role="status">{fallback}</p>}>
          <color attach="background" args={['#111318']}/>
          <hemisphereLight args={['#f4f7ff','#7c8594',2.8]}/>
          <directionalLight position={[1.5,5,4]} intensity={3.6}/>
          <directionalLight position={[-3,3,-2]} intensity={2.9}/>
          <Suspense fallback={null}><Rig source={source} seconds={seconds} onReady={setDuration}/></Suspense>
        </Canvas>
      </ViewerBoundary>
    </div>
    <div className="iv-transport">
      <button type="button" className="outline" disabled={!duration} onClick={()=>setRunning(value=>!value)}
        aria-label={running?text('Pause motion','動きを一時停止','Jeda animasi'):text('Play motion','動きを再生','Putar animasi')}>
        {running?<Pause size={16}/>:<Play size={16}/>}
      </button>
      <input type="range" min={0} max={duration} step="0.02" disabled={!duration} value={seconds}
        aria-label={text('Motion timeline','動きのタイムライン','Linimasa animasi')}
        onChange={event=>{setRunning(false);setSeconds(event.currentTarget.valueAsNumber)}}/>
      <small>{seconds.toFixed(1)} / {duration.toFixed(1)} s</small>
      <button type="button" className="outline" disabled={!duration} aria-label={text('Reset view','視点を戻す','Reset kamera')}
        onClick={()=>resetCamera(value=>value+1)}><RotateCcw size={15}/></button>
    </div>
  </>
}
