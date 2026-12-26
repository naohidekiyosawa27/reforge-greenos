import type {P,Op} from './engine'

export const bearings=[{x:-27,y:0,r:22},{x:25,y:2,r:17}]
export const boltSites=[[-58,-21],[-48,25],[1,28],[53,22],[56,-20],[1,-27]]
export const housingOutline=[[-64,-21],[-56,-30],[-38,-31],[-30,-35],[-15,-35],[-7,-31],[41,-31],[62,-25],[66,-18],[66,16],[58,28],[12,30],[3,35],[-8,34],[-16,30],[-53,32],[-64,24]]
export function ring(x:number,y:number,r:number,z:number):P[]{
 return Array.from({length:65},(_,i)=>[x+r*Math.cos(2*Math.PI*i/64),y+r*Math.sin(2*Math.PI*i/64),z])
}
export function housingOps():Op[]{
 const contours=bearings.map(({x,y,r})=>[...ring(x,y,r-2,6.4),...ring(x,y,r-3.1,6.4)])
 const spots=boltSites.map(([x,y])=>ring(x,y,2.8,3.4))
 const paths=[contours[0],spots[3],spots[0],contours[1],spots[1],spots[4],spots[2],spots[5]]
 return paths.map((points,i)=>({id:i+1,points}))
}
// Rail coordinates and joint paths use full-size millimetres.
export const stations=[-1480,-550,520,1450]
export const railWidth=100, railY=620, crossWidth=96, frameScale=.039
export function frameOps():Op[]{
 const paths=stations.flatMap(x=>[-1,1].map(sign=>{
 const y=sign*(railY-railWidth/2)
 return [[x-crossWidth/2,y,50],[x+crossWidth/2,y,50]] as P[]
 }))
 return [0,7,2,5,1,6,3,4].map((n,i)=>({id:i+1,points:paths[n]}))
}
