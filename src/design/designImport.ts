import type { Annotation, CADMesh, CADModel, InputKind, LengthUnit, SourceFile, Vec3 } from './designContracts'
import { pointsBox } from './designAuthored'

export const mediaLimit={step:12*1024*1024,stl:12*1024*1024,pdf:12*1024*1024,dxf:5*1024*1024}
const text=new TextDecoder()
export const triangleLimit=220000
export function decideKind(name:string):InputKind{
  const extension=name.split('.').at(-1)?.toLowerCase()
  if(extension==='step'||extension==='stp')return 'step'
  if(extension==='pdf'||extension==='dxf'||extension==='stl')return extension
  throw Error('Unsupported file type. Use vector PDF, ASCII DXF, STEP/STP or STL. Export proprietary CAD to STEP first.')
}
export function checkSignature(kind:InputKind,buffer:Uint8Array){
  if(!buffer.byteLength||buffer.byteLength>mediaLimit[kind])throw Error('File is empty or exceeds this importer’s size limit.')
  const head=text.decode(buffer.subarray(0,Math.min(256,buffer.length))).trimStart()
  if(kind==='pdf'&&!head.startsWith('%PDF-'))throw Error('Invalid PDF signature.')
  if(kind==='step'){
    if(!head.startsWith('ISO-10303-21;')||!text.decode(buffer.subarray(-128)).includes('END-ISO-10303-21;'))throw Error('Missing STEP Part 21 envelope.')
  }
  if(kind==='dxf'&&!/^0\s+SECTION\s+2\s+/i.test(head))throw Error('Only ASCII DXF with a SECTION header is supported.')
  if(kind==='stl'){
    const n=buffer.length>=84?new DataView(buffer.buffer,buffer.byteOffset+80,4).getUint32(0,true):0
    if((!n||84+50*n!==buffer.length)&&!/^solid\b/i.test(head))throw Error('Invalid or truncated STL.')
  }
}
export async function sourceFile(kind:InputKind,bytes:Uint8Array<ArrayBuffer>,name:string,version:string):Promise<SourceFile>{
  checkSignature(kind,bytes)
  const digest=await crypto.subtle.digest('SHA-256',bytes)
  const sha256=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
  return {id:kind+'-'+sha256.slice(0,16),sha256,name:name.split(/[\\/]/).at(-1)!.replace(/[\x00-\x1f]/g,'').slice(0,160),
    type:kind,originalUnits:null,outputUnits:null,revision:null,partNumber:null,importerVersion:version,pageCount:null,
    transform:{scaleToMm:null,axis:'XYZ right-handed',translationMm:[0,0,0]},warnings:[]}
}
export function detectIdentity(strings:string[]){
  const raw=strings.join('\n')
  const rev=raw.match(/\bREV(?:ISION)?[ :]+([A-Z0-9._-]{1,20})\b/i)?.[1]??null
  const part=raw.match(/\bPART(?:\s+NO\.?|\s+NUMBER)?[ :]+([A-Z0-9._-]{1,60})\b/i)?.[1]??null
  const units=declaredDrawingUnits(strings)
  const standard=raw.match(/\bSTANDARD[ :]+([^\n\r]{2,65})/i)?.[1]?.trim()??null
  return {rev,part,unit:units.length===1?units[0]:null,standard}
}
export function declaredDrawingUnits(strings:string[]):LengthUnit[]{
  const matches=strings.join(' ').matchAll(/\bUNITS?\s*[:=]?\s*(?:ARE\s+)?(?:IN\s+)?(MM|MILLIMET(?:ER|RE)S?|INCH(?:ES)?|IN)\b/gi)
  return [...new Set<LengthUnit>(Array.from(matches,m=>/^(?:mm|mill)/i.test(m[1])?'mm':'in'))]
}
export function stlModel(bytes:Uint8Array,units:LengthUnit):CADModel{
  checkSignature('stl',bytes)
  if(units!=='mm'&&units!=='in')throw Error('Choose mm or inch explicitly before importing STL.')
  const scale=units==='in'?25.4:1
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const n=bytes.length>=84?view.getUint32(80,true):0
  let values:Float32Array
  if(n&&84+50*n===bytes.length){
    if(n>triangleLimit)throw Error('STL triangle limit exceeded.')
    values=new Float32Array(n*9)
    for(let i=0;i<n;i++)for(let j=0;j<9;j++)values[i*9+j]=view.getFloat32(84+50*i+12+j*4,true)*scale
  }else{
    const raw=text.decode(bytes)
    const vertices=[...raw.matchAll(/^\s*vertex\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)\s*$/gim)]
    const facets=[...raw.matchAll(/^\s*facet\s+normal\b/gim)].length
    if(!/^\s*endsolid\b/im.test(raw)||!facets||vertices.length!==facets*3||facets>triangleLimit)throw Error('Invalid or oversized ASCII STL.')
    values=new Float32Array(vertices.flatMap(v=>v.slice(1).map(n=>Number(n)*scale)))
  }
  const box=pointsBox(values)
  if(box.min.every((n,i)=>n===box.max[i]))throw Error('STL has no geometric extent.')
  const mesh:CADMesh={id:'M1',name:'STL mesh',positions:values,indices:Uint32Array.from({length:values.length/3},(_,i)=>i),faces:[]}
  return {kind:'triangle mesh',meshes:[mesh],bounds:box,hierarchy:null,pmi:{graphic:'unavailable',semantic:'unsupported',detectedTokens:0},topologyValidation:'unavailable'}
}
export type DxfShape={layer:string;kind:'line'|'arc'|'circle'|'polyline';points:[number,number][];closed:boolean}
export interface DxfSheet {units:LengthUnit|null;unitCode:number|null;shapes:DxfShape[];annotations:Annotation[];
  warnings:string[];bounds:[number,number,number,number];identity:ReturnType<typeof detectIdentity>}
export function parseDxf(bytes:Uint8Array,sourceId:string,explicit?:LengthUnit):DxfSheet{
  checkSignature('dxf',bytes)
  const lines=text.decode(bytes).replace(/^\uFEFF/,'').trim().split(/\r?\n/)
  if(lines.length%2)throw Error('Malformed DXF group pair.')
  const tags:{code:number;value:string}[]=[]
  for(let i=0;i<lines.length;i+=2){const code=Number(lines[i].trim());if(!Number.isInteger(code))throw Error('Invalid DXF group code.');tags.push({code,value:lines[i+1].trim()})}
  if(!tags.some(t=>t.code===0&&t.value==='EOF'))throw Error('DXF EOF marker is missing.')
  const at=tags.findIndex(t=>t.code===9&&t.value==='$INSUNITS')
  const unitCode=at>=0&&tags[at+1]?.code===70?Number(tags[at+1].value):null
  const units=explicit??(unitCode===4?'mm':unitCode===1?'in':null)
  const warnings:string[]=[]
  if(!units)warnings.push('Declare mm or inch explicitly. View coordinates are original units.')
  let entities=false, seq=0
  const shapes:DxfShape[]=[],labels:{raw:string;x:number;y:number;height:number;layer:string}[]=[],unsupported=new Map<string,number>()
  const missing=(kind:string)=>unsupported.set(kind,(unsupported.get(kind)??0)+1)
  function point(x:number,y:number):[number,number]{if(!Number.isFinite(x)||!Number.isFinite(y)||Math.max(Math.abs(x),Math.abs(y))>1e8)throw Error('DXF coordinate is invalid.');return [x,y]}
  for(let i=0;i<tags.length;){
    const start=tags[i++]
    if(start.code!==0)continue
    const body:typeof tags=[]
    while(i<tags.length&&tags[i].code!==0)body.push(tags[i++])
    const value=(code:number)=>body.find(t=>t.code===code)?.value
    const num=(code:number,fallback=NaN)=>Number(value(code)??fallback)
    if(start.value==='SECTION'){entities=value(2)==='ENTITIES';continue}
    if(start.value==='ENDSEC'){entities=false;continue}
    if(!entities)continue
    if(++seq>12000)throw Error('DXF entity limit exceeded.')
    const kind=start.value,layer=value(8)??'0'
    if(num(210,0)!==0||num(220,0)!==0||num(230,1)!==1){missing(kind+' non-XY extrusion');continue}
    if(kind==='LINE'){shapes.push({layer,kind:'line',points:[point(num(10),num(20)),point(num(11),num(21))],closed:false});continue}
    if(kind==='CIRCLE'||kind==='ARC'){
      const origin=point(num(10),num(20)),radius=num(40)
      if(!(radius>0)||radius>1e8)throw Error('Invalid DXF radius.')
      const start=kind==='ARC'?num(50):0,end=kind==='ARC'?num(51):360
      if(!Number.isFinite(start)||!Number.isFinite(end))throw Error('Invalid DXF arc angles.')
      const sweep=((end-start)%360+360)%360||360
      const segments=Math.max(8,Math.ceil(sweep/5))
      const points=Array.from({length:segments+1},(_,j)=>{const a=(start+sweep*j/segments)*Math.PI/180;return point(origin[0]+radius*Math.cos(a),origin[1]+radius*Math.sin(a))})
      shapes.push({layer,kind:kind==='ARC'?'arc':'circle',points,closed:kind==='CIRCLE'});continue
    }
    if(kind==='LWPOLYLINE'){
      if(body.some(t=>t.code===42&&Number(t.value)!==0)){missing('LWPOLYLINE bulge');continue}
      const xs=body.filter(t=>t.code===10),ys=body.filter(t=>t.code===20)
      if(xs.length!==ys.length||xs.length<2||xs.length>12000)throw Error('Invalid DXF polyline vertices.')
      shapes.push({layer,kind:'polyline',points:xs.map((x,i)=>point(Number(x.value),Number(ys[i].value))),closed:(num(70,0)&1)>0});continue
    }
    if(kind==='TEXT'){
      if(num(50,0)!==0||num(72,0)!==0||num(73,0)!==0){missing('TEXT rotation or justification');continue}
      const [x,y]=point(num(10),num(20)),height=num(40,1)
      if(!(height>0&&height<=1e5))throw Error('Invalid DXF text height.')
      labels.push({x,y,height,layer,raw:(value(1)??'').slice(0,2000)});continue
    }
    missing(kind==='INSERT'?'INSERT (unresolved block '+(value(2)??'?')+')':kind)
  }
  warnings.push(...[...unsupported].map(([kind,n])=>kind+' · '+n+' unsupported.'))
  const outline=shapes.flatMap(s=>s.points)
  const coords=[...outline,...labels.map(l=>[l.x,l.y] as [number,number])]
  if(!coords.length)throw Error('No supported DXF geometry or annotation.')
  let loX=Infinity,loY=Infinity,hiX=-Infinity,hiY=-Infinity
  for(const [x,y] of coords){loX=Math.min(loX,x);loY=Math.min(loY,y);hiX=Math.max(hiX,x);hiY=Math.max(hiY,y)}
  // Text extends beyond its anchor; inflate extents deterministically for the drawing view.
  for(const l of labels){hiX=Math.max(hiX,l.x+Math.abs(l.height)*l.raw.length*.55);hiY=Math.max(hiY,l.y+l.height)}
  const w=Math.max(hiX-loX,1),h=Math.max(hiY-loY,1)
  const annotations:Annotation[]=labels.map((l,i)=>({id:'DX-'+(i+1),sourceId,page:1,type:'DXF text',
    box:[(l.x-loX)/w,(hiY-l.y-l.height)/h,Math.abs(l.height)*l.raw.length*.55/w,Math.abs(l.height)/h],
    raw:l.raw,method:'dxf-text',confidence:null,viewId:null,layer:l.layer}))
  return {units,unitCode,shapes,annotations,warnings,bounds:[loX,loY,w,h],identity:detectIdentity(labels.map(l=>l.raw))}
}

export function faceVertices(mesh:CADMesh,first:number,last:number){
  const values:number[]=[]
  for(let tri=first;tri<=last;tri++)for(let j=0;j<3;j++){
    const offset=mesh.indices[tri*3+j]*3
    values.push(mesh.positions[offset],mesh.positions[offset+1],mesh.positions[offset+2])
  }
  return values
}
export type WorkerInput={kind:'step'|'stl'|'dxf';name:string;bytes:Uint8Array<ArrayBuffer>;units?:LengthUnit}
export type WorkerResult= {source:SourceFile;model?:CADModel;dxf?:DxfSheet}
export function center(box:{min:Vec3;max:Vec3}):Vec3{return box.min.map((n,i)=>(n+box.max[i])/2) as Vec3}
