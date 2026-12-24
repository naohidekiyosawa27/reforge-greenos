/// <reference types="vite/client" />
import occt from 'occt-import-js'
import wasm from 'occt-import-js/dist/occt-import-js.wasm?url&inline'
import type {CADMesh,CADModel,Component} from './designContracts'
import {faceVertices,triangleLimit} from './designImport'
import {pointsBox,unite} from './designAuthored'
import {stepDatumBindings,stepEntities,stepModelLengthUnit} from './designStepDatums'
import {stepToleranceBindings} from './designStepTolerances'

interface KernelNode {name:string;meshes:number[];children:KernelNode[]}
interface KernelSolid {
  name:string;attributes:{position:{array:number[]}};index:{array:number[]};
  brep_faces?:{first:number;last:number}[]
}
export type Kernel = {ReadStepFile:(bytes:Uint8Array,options:object)=>{success:boolean;root:KernelNode;meshes:KernelSolid[]}}
let kernel:Promise<Kernel>|undefined
export async function readStep(bytes:Uint8Array):Promise<CADModel>{
  const data=new TextDecoder().decode(bytes)
  if(/\b(?:EXTERNAL_SOURCE|EXTERNALLY_DEFINED_ITEM|DOCUMENT_FILE\s*\()/i.test(data))throw Error('STEP external references are outside the isolated importer subset.')
  const api=await (kernel??=occt({locateFile:(name:string)=>name.endsWith('.wasm')?wasm:name}))
  const result=api.ReadStepFile(bytes,{linearUnit:'millimeter',linearDeflectionType:'absolute_value',linearDeflection:.035,angularDeflection:.16})
  if(!result.success||!result.meshes.length)throw Error('Open Cascade could not tessellate a STEP shape.')
  if(result.meshes.length>160||result.meshes.reduce((n,m)=>n+m.index.array.length/3,0)>triangleLimit)
    throw Error('STEP assembly or tessellation exceeds the viewer limit.')
  const meshes:CADMesh[]=result.meshes.map((m,i)=>{
    const id='M'+(i+1),positions=new Float32Array(m.attributes.position.array),indices=new Uint32Array(m.index.array)
    if(indices.length%3||!indices.length||indices.some(n=>n>=positions.length/3))throw Error('Invalid STEP tessellation indices.')
    pointsBox(positions)
    const mesh:CADMesh={id,name:m.name||id,indices,positions,faces:[]}
    mesh.faces=(m.brep_faces??[]).map((f,j)=>{
      if(!Number.isInteger(f.first)||!Number.isInteger(f.last)||f.first<0||f.last<f.first||f.last>=indices.length/3)
        throw Error('Invalid B-rep face range.')
      return {id:id+'-F'+(j+1),instanceId:id,first:f.first,last:f.last,bounds:pointsBox(faceVertices(mesh,f.first,f.last))}
    })
    return mesh
  })
  function hierarchy(node:KernelNode,id:string):Component{
    return {id,name:node.name||id,meshIds:node.meshes.map(i=>meshes[i]?.id).filter(Boolean),transform:null,
      children:node.children.map((c,i)=>hierarchy(c,id+'.'+(i+1)))}
  }
  const rows=meshes.length===1&&/\bAP242(?:\b|_)/i.test(data.slice(0,6000))?stepEntities(data):undefined
  const datums=stepDatumBindings(data,meshes,rows)
  const tolerances=rows?stepToleranceBindings(rows,meshes[0]):[]
  return {kind:'tessellated B-rep',meshes,bounds:unite(meshes.map(m=>pointsBox(m.positions))),hierarchy:hierarchy(result.root,'ROOT'),
    topologyValidation:'unavailable',pmi:{graphic:'unavailable',semantic:tolerances.length?'tolerance-face-subset':datums.some(datum=>datum.status==='matched')?'datum-face-subset':'unsupported',datums,tolerances,
      detectedTokens:(data.match(/\b(?:GEOMETRIC_TOLERANCE|DRAUGHTING_CALLOUT|DIMENSIONAL_SIZE|POSITION_TOLERANCE|FLATNESS_TOLERANCE|DATUM_FEATURE)\s*\(/gi)??[]).length}}
}

export function stepUnits(bytes:Uint8Array){
  const data=new TextDecoder().decode(bytes).toUpperCase()
  if(/\bAP242(?:\b|_)/i.test(data.slice(0,6000))){
    const unit=stepModelLengthUnit(data)
    if(unit)return unit
  }
  if(/CONVERSION_BASED_UNIT\s*\(\s*'INCH'/.test(data))return {unit:'in',scale:25.4}
  if(/SI_UNIT\s*\(\s*\.MILLI\.\s*,\s*\.METRE\./.test(data))return {unit:'mm',scale:1}
  if(/SI_UNIT\s*\(\s*\$\s*,\s*\.METRE\./.test(data))return {unit:'m',scale:1000}
  return {unit:null,scale:null}
}
