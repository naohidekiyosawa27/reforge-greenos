import {OPS, Util, type PDFPageProxy} from 'pdfjs-dist'
import type {Bounds2} from './designContracts'
import type {DrawingPoint} from './designGdtTypes'

type Segment=[DrawingPoint,DrawingPoint]
type Matrix=[number,number,number,number,number,number]
type View=ReturnType<PDFPageProxy['getViewport']>
const identity:Matrix=[1,0,0,1,0,0]
const fillOps=new Set<number>([OPS.fill,OPS.eoFill,OPS.fillStroke,OPS.eoFillStroke,OPS.closeFillStroke,OPS.closeEOFillStroke])
const strokeOps=new Set<number>([OPS.stroke,OPS.closeStroke,...fillOps])
const length=(a:DrawingPoint,b:DrawingPoint)=>Math.hypot(a[0]-b[0],a[1]-b[1])

export async function pdfLeaders(page:PDFPageProxy,viewport:View){
  const ops=await page.getOperatorList()
  const strokes:Segment[]=[],arrows:DrawingPoint[]=[]
  if(ops.fnArray.length>150_000)return {strokes,arrows}
  let matrix=identity
  const stack:Matrix[]=[]
  function normalPoint(x:number,y:number):DrawingPoint{
    const point:DrawingPoint=[x,y]
    Util.applyTransform(point,matrix)
    Util.applyTransform(point,viewport.transform)
    return [point[0]/viewport.width,point[1]/viewport.height]
  }
  function addSegment(a:DrawingPoint,b:DrawingPoint){
    if([a,b].every(p=>p.every(Number.isFinite))&&length(a,b)>.0005)strokes.push([a,b])
  }
  for(let i=0;i<ops.fnArray.length&&strokes.length<15000;i++){
    const fn=ops.fnArray[i],args=ops.argsArray[i]
    if(fn===OPS.save||fn===OPS.paintFormXObjectBegin){
      stack.push(matrix)
      if(fn===OPS.paintFormXObjectBegin&&args?.[0]?.length===6)matrix=Util.transform(matrix,args[0]) as Matrix
    }else if(fn===OPS.restore||fn===OPS.paintFormXObjectEnd){
      matrix=stack.pop()??identity
    }else if(fn===OPS.transform&&args?.length===6){
      matrix=Util.transform(matrix,args) as Matrix
    }else if(fn===OPS.constructPath&&strokeOps.has(args?.[0])){
      // PDF.js 5.4 packs path commands as [DrawOPS, ...coordinates]. Curves are outside this straight-leader pass.
      const data=args?.[1]?.[0]
      if(!data?.length||data.length>30000)continue
      const paths:DrawingPoint[][]=[]
      let path:DrawingPoint[]=[],straight=true
      for(let j=0;j<data.length;){
        const code=data[j++]
        if(code===0){
          if(straight&&path.length>1)paths.push(path)
          path=[normalPoint(data[j],data[j+1])];j+=2;straight=true
        }else if(code===1){path.push(normalPoint(data[j],data[j+1]));j+=2}
        else if(code===4){if(path.length)path.push(path[0])}
        else if(code===2||code===3){straight=false;j+=code===2?6:4}
        else {straight=false;break}
      }
      if(straight&&path.length>1)paths.push(path)
      for(const poly of paths){
        if(fillOps.has(args[0])){
          const tip=triangleTip(poly)
          if(tip)arrows.push(tip)
        }else for(let j=1;j<poly.length;j++)addSegment(poly[j-1],poly[j])
      }
    }
  }
  return {strokes,arrows}
}

function triangleTip(path:DrawingPoint[]):DrawingPoint|undefined{
  const vertices=path.length===4&&length(path[0],path[3])<.0001?path.slice(0,3):path
  if(vertices.length!==3)return
  const sides=vertices.map((v,i)=>length(v,vertices[(i+1)%3]))
  const min=Math.min(...sides),max=Math.max(...sides)
  if(min<.0005||max>.027||max/min<1.35)return
  const short=sides.indexOf(min),tip=vertices[(short+2)%3]
  if(length(tip,vertices[short])<max*.67||length(tip,vertices[(short+1)%3])<max*.67)return
  return tip
}

export function findLeaderTarget(box:Bounds2,{strokes,arrows}:{strokes:Segment[];arrows:DrawingPoint[]}):DrawingPoint|undefined {
  if(!arrows.length)return
  const [x,y,w,h]=box,epsilon=Math.min(.006,Math.max(.002,h*.3))
  const distance=(p:DrawingPoint)=>Math.hypot(Math.max(x-p[0],p[0]-x-w,0),Math.max(y-p[1],p[1]-y-h,0))
  const starts=(p:DrawingPoint)=>distance(p)<=epsilon
  const pending=strokes.flatMap(([a,b],index)=>{
    const from=starts(a),to=starts(b)
    return from===to?[]:[{p:from?b:a,used:[index]}]
  }).filter(({p})=>distance(p)>epsilon)
  if(pending.length>16)return
  const found:DrawingPoint[]=[]
  for(let i=0;i<pending.length&&pending.length<80;i++){
    const {p,used}=pending[i]
    for(const tip of arrows)if(length(p,tip)<.004&&distance(tip)>.009&&!found.some(t=>length(t,tip)<.0035))found.push(tip)
    if(used.length>=3)continue
    strokes.forEach(([a,b],index)=>{
      if(used.includes(index))return
      const end=length(p,a)<.0014?b:length(p,b)<.0014?a:null
      if(end&&distance(end)>epsilon&&distance(end)<.25)pending.push({p:end,used:[...used,index]})
    })
  }
  return found.length===1?found[0]:undefined
}
