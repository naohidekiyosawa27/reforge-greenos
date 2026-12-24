/// <reference types="vite/client" />
import {gunzipSync} from 'fflate'
import forestAsset from './ml/final-alpha/stock-frame/forest.alpha.gz?url&inline'
import manifest from './ml/final-alpha/stock-frame/forest.alpha.json'
import policy from './ml/final-alpha/step-confidence/policy.json'
import type {CADModel,StepAlphaReview} from './designContracts'
import {stepAlphaGeometry,stockFrameId} from './designAlphaGeometry'
import {readAlphaForest,scoreStepAlpha} from './designAlphaForest'
import {matchStepPlanarFaces} from './designStepDatums'

const contract={modelId:manifest.modelId,modelSha256:manifest.modelSha256,threshold:policy.threshold,
  scorePolicyId:policy.policyId,inputFrame:manifest.inputFrame}

export async function reviewStepAlpha(data:string,model:CADModel,scale:number|null):Promise<StepAlphaReview>{
  const unsupported=(detail:string):StepAlphaReview=>({...contract,status:'unsupported',detail,faces:[]})
  if(manifest.inputFrame!==stockFrameId)return {...contract,status:'unavailable',detail:'Unknown STEP Alpha feature frame.',faces:[]}
  if(model.meshes.length!==1||!scale)return unsupported('Requires one solid and an identified STEP length unit.')
  const mesh=model.meshes[0]
  let geometry:ReturnType<typeof stepAlphaGeometry>
  try{geometry=stepAlphaGeometry(data,stockFrameId)}
  catch(error){return unsupported(error instanceof Error?error.message:String(error))}
  if(mesh.faces.length!==geometry.ids.length)return unsupported('STEP and viewer face counts differ.')
  const matches=matchStepPlanarFaces(geometry.rows,geometry.ids,mesh,scale)
  if(!matches)return unsupported('STEP entities could not be mapped one-to-one to viewer faces.')
  try{
    const compressed=Uint8Array.from(atob(forestAsset.slice(forestAsset.indexOf(',')+1)),c=>c.charCodeAt(0))
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',compressed)),n=>n.toString(16).padStart(2,'0')).join('')
    if(hash!==manifest.forestSha256)throw Error('STEP Alpha browser weights checksum mismatch.')
    if(policy.schemaVersion!==1||policy.modelId!==manifest.modelId||policy.modelSha256!==manifest.modelSha256||
      policy.forestSha256!==hash||policy.features.join('/')!=='topProbabilityLogit/marginGap/softmaxEntropy/predictedClassOneHot'||
      policy.coefficients.length!==manifest.classes.length+3||![policy.intercept,...policy.coefficients].every(Number.isFinite)||
      !(policy.threshold>0&&policy.threshold<1))throw Error('STEP Alpha confidence policy does not match the forest.')
    const predict=readAlphaForest(gunzipSync(compressed),manifest.classes.length)
    return {...contract,status:'scored',faces:geometry.vectors.map((values,i)=>{
      const stepEntity=geometry.ids[i],{index,score,rawScore}=scoreStepAlpha(predict(values),policy)
      return {stepEntity,faceId:matches.get(stepEntity)!,label:score>=contract.threshold?manifest.classes[index]:null,score,rawScore}
    })}
  }catch(error){return {...contract,status:'unavailable',detail:error instanceof Error?error.message:String(error),faces:[]}}
}
