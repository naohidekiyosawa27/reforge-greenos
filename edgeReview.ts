import type {ManufacturingResult} from './manufacturingEngine'
import {compilePlan,type EdgeBinding,type EdgeSpan} from './physicalAi'

export type ReviewedManufacturingJob=NonNullable<ManufacturingResult['job']>

export async function createReviewedEdgePlan(job:ReviewedManufacturingJob){
  const link=job.linkedSetup
  if(!link||job.checks.some(check=>check.status==='fail')||!job.candidate.events.length)
    throw Error('The reviewed job does not have an eligible setup and CNC replay.')
  const identity={
    designSnapshot:job.audit.approvedDesign,approvedAt:job.audit.approvedAt,
    setupId:link.setup.id,setupRevision:link.setup.revision,
  }
  const bytes=new TextEncoder().encode(JSON.stringify({
    ...identity,jobId:job.id,machineId:job.machineProfileId,inputs:job.inputHashes,setup:link.setup,
    rules:job.audit.rules,candidate:job.candidate.id,events:job.candidate.events,
  }))
  const digest=await crypto.subtle.digest('SHA-256',bytes)
  const binding:EdgeBinding={...identity,runId:Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')}
  const spans=job.candidate.events.map((event):EdgeSpan=>{
    if(event.powerKw===null)throw Error('The reviewed replay has an unknown power interval.')
    return {startS:event.t0_s,endS:event.t1_s,powerKw:event.powerKw,
      phase:event.processState==='active'?'process':event.kind==='tool-change'||event.kind==='dwell'?'standby':'travel',
      operationId:event.operationId,eventId:event.id}
  })
  return compilePlan(job.id,'Milling',job.machineProfileId,spans,binding)
}
