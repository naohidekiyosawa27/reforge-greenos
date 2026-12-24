import type {createPathRequest} from './setupEngine'
import type {Recipe,Solid} from '../path/library'

export type SetupTransfer=ReturnType<typeof createPathRequest>

export function setupRecipe(request:SetupTransfer):Recipe {
 const ops=request.operations
 const points=ops.flatMap(op=>op.points)
 const bounds=(axis:number)=>[Math.min(...points.map(p=>p[axis])),Math.max(...points.map(p=>p[axis]))]
 const [left,right]=bounds(0),[bottom,top]=bounds(1),[low,high]=bounds(2)
 const scale=100/Math.max(1,right-left,top-bottom)
 // A thin operation-bounds reference plane is used for the motion review.
 const plane:Solid={outline:[[left,bottom],[right,bottom],[right,top],[left,top]],holes:[],height:0.3,base:low-0.4}
 return {id:request.setupId+'-r'+request.setupRevision,name:request.setupId+' · rev '+request.setupRevision,viewTarget:[(left+right)*scale/2,(high+low)*scale/2,-(bottom+top)*scale/2],home:request.motionOrigin,keepOutVolumes:request.keepOutVolumes,solids:[plane],ops,scale}
}
