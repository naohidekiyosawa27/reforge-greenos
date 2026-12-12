import {memo,useMemo} from 'react'
import {Edges} from '@react-three/drei'
import {Path,Shape,Vector3,Quaternion} from 'three'
import {bearings,boltSites,housingOutline,railY,railWidth,stations,crossWidth} from './parts'
import type {P} from './engine'
const steel='#86919c', dark='#4c545e'
function circle(x:number,y:number,r:number){const p=new Path();p.absarc(x,y,r,0,2*Math.PI,true);return p}
function disc(x:number,y:number,r:number){const s=new Shape();s.absarc(x,y,r,0,Math.PI*2,false);return s}
function polygon(points:number[][]){const s=new Shape();s.moveTo(points[0][0],points[0][1]);for(const [x,y] of points.slice(1))s.lineTo(x,y);s.closePath();return s}
function Layer({shape,z,h,tint=steel,bevel=.25}:{shape:Shape,z:number,h:number,tint?:string,bevel?:number}){
 const opts=useMemo(()=>({depth:h,bevelEnabled:true,bevelThickness:bevel,bevelSize:bevel,bevelSegments:1,curveSegments:40}),[h,bevel])
 return <mesh position={[0,z,0]} rotation={[-Math.PI/2,0,0]}><extrudeGeometry args={[shape,opts]}/><meshStandardMaterial color={tint} metalness={.55} roughness={.38}/><Edges threshold={35} color="#9ca5af"/></mesh>
}
function Bar({a,b,w,h,color=steel}:{a:P,b:P,w:number,h:number,color?:string}){
 const start=new Vector3(a[0],a[2],-a[1]),end=new Vector3(b[0],b[2],-b[1]),dir=end.clone().sub(start)
 const rotation=new Quaternion().setFromUnitVectors(new Vector3(0,0,1),dir.clone().normalize())
 return <mesh position={start.add(end).multiplyScalar(.5)} quaternion={rotation}><boxGeometry args={[w,h,dir.length()]}/><meshStandardMaterial color={color} metalness={.45} roughness={.48}/><Edges color="#818993" threshold={24}/></mesh>
}
export const Housing=memo(function Housing(){
 const layers=useMemo(()=>{
 const flange=polygon(housingOutline);for(const {x,y,r} of bearings)flange.holes.push(circle(x,y,r-5));for(const [x,y] of boltSites)flange.holes.push(circle(x,y,1.9))
 const upper=polygon(housingOutline.map(([x,y])=>[x*.98,y*.96]));for(const {x,y,r} of bearings)upper.holes.push(circle(x,y,r-5));for(const [x,y] of boltSites)upper.holes.push(circle(x,y,4.2))
 const seats=bearings.map(({x,y,r})=>{const s=disc(x,y,r+4);s.holes.push(circle(x,y,r-5));const lip=disc(x,y,r+3);lip.holes.push(circle(x,y,r));return {s,lip}})
 return {flange,upper,seats}},[])
 return <><Layer shape={layers.flange} z={-4} h={7}/><Layer shape={layers.upper} z={3} h={1.6} tint="#74808a"/>
 {layers.seats.map(({s,lip},i)=><group key={i}><Layer shape={s} z={4.6} h={1.5}/><Layer shape={lip} z={6.1} h={4.5} tint="#abb3bb"/></group>)}
 {bearings.flatMap(({x,y,r},i)=>[-1,1].flatMap(s=>[-1,1].map(k=><Bar key={i+':'+s+':'+k} a={[x+s*r*.78,y+k*r*.76,6]} b={[x+s*(r+9),y+k*(r*.76+4),5]} w={3} h={2.8}/>)))}
 {[-56,56].map(x=><group key={x}><Bar a={[x,-39,-5]} b={[x,39,-5]} w={10} h={3} color={dark}/>{[-1,1].map(k=><group key={k}><Bar a={[x,k*32,-1]} b={[x,k*42,-1]} w={11} h={8} color={dark}/><mesh position={[x,3.8,k*37]}><cylinderGeometry args={[2.6,2.6,2,6]}/><meshStandardMaterial color="#bdc2c8"/></mesh></group>)}</group>)}</>
})
export const Chassis=memo(function Chassis(){
 // Ladder-frame vehicle demonstrator with raised ends and inset bumper rails.
 return <>{[-1,1].map(s=><group key={s}>
 <Bar a={[-1550,s*railY,0]} b={[1510,s*railY,0]} w={railWidth} h={170}/>
 {[-1,1].map(end=><group key={end}>
 <Bar a={[end*(end<0?1550:1510),s*railY,0]} b={[end*1850,s*490,110]} w={100} h={155}/>
 <Bar a={[end*1850,s*490,110]} b={[end*2080,s*490,110]} w={100} h={155}/>
 <Mount x={end*1220} y={s*(railY+57)}/>
 </group>)}
 </group>)}
 {stations.map(x=><Bar key={x} a={[x,-570,0]} b={[x,570,0]} w={crossWidth} h={100} color="#697582"/>)}
 {[-1,1].map(s=><group key={s}><Bar a={[s*2070,-545,98]} b={[s*2070,545,98]} w={90} h={125}/>
 <Bar a={[-520,s*563,-23]} b={[490,-s*563,-23]} w={62} h={48} color={dark}/>
 {[-1,1].map(k=><Bar key={k} a={[s*1450,k*300,-20]} b={[s*1170,k*563,-20]} w={58} h={52} color={dark}/>)}
 </group>)}</>
})
function Mount({x,y}:{x:number,y:number}){
 const plate=useMemo(()=>{const p=polygon([[-110,0],[110,0],[65,148],[42,170],[-46,170],[-66,146]]);p.holes.push(circle(0,113,25));return p},[])
 return <group position={[x,65,-y]} rotation={[Math.PI/2,0,0]}><Layer shape={plate} z={0} h={16} bevel={2} tint="#a4abb3"/></group>
}
