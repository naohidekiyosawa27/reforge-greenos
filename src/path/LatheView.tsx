import {useMemo} from 'react'
import {Edges} from '@react-three/drei'
import {Vector2} from 'three'
import type {latheRecipes} from './lathe'

export function LatheSpindle({profile,time}:{profile:typeof latheRecipes[number]['profile'],time:number}){
 const left=profile[0][0], right=profile.at(-1)![0]
 const outline=useMemo(()=>[
  new Vector2(0,profile[0][0]),
  ...profile.map(([z,r])=>new Vector2(r,z)),
  new Vector2(0,profile.at(-1)![0]),
 ],[profile])
 return <group rotation={[0,0,-Math.PI/2]}>
  <group rotation={[0,time*1.7,0]}>
   <mesh>
    <latheGeometry args={[outline,72]}/>
    <meshStandardMaterial color="#aeb8c3" metalness={.62} roughness={.34}/>
    <Edges threshold={30} color="#606a74"/>
   </mesh>
   <mesh position={[0,left-10,0]}>
    <cylinderGeometry args={[38,39,17,48]}/>
    <meshStandardMaterial color="#535b66" metalness={.55} roughness={.42}/>
    <Edges threshold={25} color="#9ba5af"/>
   </mesh>
   {[0,1,2].map(n=><group key={n} position={[0,left-3,0]} rotation={[0,n*2*Math.PI/3,0]}>
    <mesh position={[31,0,0]}><boxGeometry args={[13,9,13]}/>
     <meshStandardMaterial color="#b8bfc7"/><Edges color="#606975"/>
    </mesh>
   </group>)}
   <mesh position={[0,right+.15,0]} rotation={[-Math.PI/2,0,0]}>
    <ringGeometry args={[3,4,32]}/><meshBasicMaterial color="#5a6470" side={2}/>
   </mesh>
  </group>
 </group>
}

export function TurningTool(){
 return <group>
  <mesh position={[5,5,0]} rotation={[0,0,-.25]}>
   <boxGeometry args={[5,12,6]}/><meshStandardMaterial color="#515a65"/>
   <Edges color="#aab4bf"/>
  </mesh>
  <mesh position={[1.5,1.5,0]} rotation={[0,0,Math.PI/4]}>
   <boxGeometry args={[3,3,4]}/><meshStandardMaterial color="#e8eff7" metalness={.4} roughness={.35}/>
  </mesh>
 </group>
}
