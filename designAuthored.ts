import type {Box,Vec3} from './designContracts'

export function pointsBox(values:ArrayLike<number>):Box{
  if(values.length<3||values.length%3!==0)throw Error('Invalid vertex coordinates.')
  const min:Vec3=[Infinity,Infinity,Infinity],max:Vec3=[-Infinity,-Infinity,-Infinity]
  for(let i=0;i<values.length;i++){
    const n=values[i],axis=i%3
    if(!Number.isFinite(n)||Math.abs(n)>1e8)throw Error('Unsupported or invalid coordinate.')
    min[axis]=Math.min(min[axis],n);max[axis]=Math.max(max[axis],n)
  }
  return {min,max}
}
export function unite(boxes:Box[]):Box{
  return pointsBox(boxes.flatMap(b=>[...b.min,...b.max]))
}
