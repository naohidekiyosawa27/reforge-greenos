import {simulatorProtocol} from './cncSimulator.mjs'

const maxSamples=25000
const finiteNonnegative=value=>Number.isFinite(value)&&value>=0
const token=value=>typeof value==='string'&&/^[A-Za-z0-9_.-]{1,80}$/.test(value)
const utc=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))&&value.endsWith('Z')

function validateBatch(batch,previous){
  const machine=batch?.machine,job=batch?.job
  if(batch?.protocol!==simulatorProtocol||machine?.source!=='controller-simulator'||machine.type!=='CNC milling'||
    !token(machine.id)||!finiteNonnegative(machine.sampleIntervalS)||machine.sampleIntervalS===0||machine.sampleIntervalS>60||
    !Number.isSafeInteger(batch.latestSequence)||batch.latestSequence<0||batch.latestSequence>maxSamples||
    !Array.isArray(batch.samples)||batch.samples.length>maxSamples)
    throw Error('Invalid controller response')
  if(previous.machine&&(machine.id!==previous.machine.id||machine.sampleIntervalS!==previous.machine.sampleIntervalS))
    throw Error('Controller profile changed')
  if(job===null){
    if(previous.job||batch.latestSequence!==0||batch.samples.length)throw Error('Controller session changed')
    return {machine,job:null,samples:previous.samples}
  }
  if(!job||!token(job.id)||!token(job.runId)||!token(job.program)||!utc(job.startUtc))
    throw Error('Invalid controller job')
  if(previous.job&&Object.keys(previous.job).some(key=>job[key]!==previous.job[key]))
    throw Error('Controller session changed')
  let last=previous.samples.at(-1)
  if(batch.latestSequence!==previous.samples.length+batch.samples.length)
    throw Error('Controller returned incomplete observation history')
  for(const sample of batch.samples){
    if(!sample||sample.sequence!==(last?.sequence??0)+1||!finiteNonnegative(sample.elapsedS)||
      Math.abs(sample.elapsedS-(sample.sequence-1)*machine.sampleIntervalS)>1e-6||
      !utc(sample.sourceUtc)||Math.abs(Date.parse(sample.sourceUtc)-Date.parse(job.startUtc)-sample.elapsedS*1000)>1||
      !['running','complete'].includes(sample.execution)||!['rapid','cutting','tool-change','finished'].includes(sample.phase)||
      (sample.execution==='complete'?(sample.phase!=='finished'||sample.operationId!==null):
        (sample.phase==='finished'||!token(sample.operationId)))||
      !finiteNonnegative(sample.spindleRpm)||last?.execution==='complete'||
      !(sample.quality==='ok'&&finiteNonnegative(sample.powerKw)||sample.quality==='invalid'&&sample.powerKw===null))
      throw Error('Invalid controller observation or sequence')
    last=sample
  }
  return {machine,job,samples:[...previous.samples,...batch.samples]}
}

export function summarizeCncObservations(samples,periodS){
  let energyKWh=0,coveredS=0
  for(let i=1;i<samples.length;i++){
    const from=samples[i-1],to=samples[i],dt=to.elapsedS-from.elapsedS
    if(from.quality==='ok'&&to.quality==='ok'&&dt>0&&dt<=periodS*1.5+1e-8){
      coveredS+=dt
      energyKWh+=from.powerKw*dt/3600
    }
  }
  const last=samples.at(-1),durationS=last?.elapsedS??0
  return {durationS,coveredS,coverage:durationS>0?coveredS/durationS:null,
    energyKWh:coveredS>0?energyKWh:null,complete:last?.execution==='complete'}
}

export function createCncAdapter(controllerUrl,{pollMs=500,timeoutMs=800}={}){
  const endpoint=new URL('/v1/cnc/observations',controllerUrl)
  if(endpoint.protocol!=='http:'||endpoint.hostname!=='127.0.0.1')
    throw Error('The lab adapter accepts only a local controller simulator.')
  let state={machine:null,job:null,samples:[]},link='connecting',lastContactUtc=null,error=null,failures=0
  let timer=null,request=null,inFlight=null
  function poll(){
    if(inFlight)return inFlight
    const url=new URL(endpoint)
    url.searchParams.set('after',String(state.samples.at(-1)?.sequence??0))
    request=new AbortController()
    const signal=AbortSignal.any([request.signal,AbortSignal.timeout(timeoutMs)])
    inFlight=(async()=>{
      try{
        const response=await fetch(url,{method:'GET',redirect:'error',signal})
        if(!response.ok)throw Error('Controller request failed ('+response.status+')')
        state=validateBatch(await response.json(),state)
        link='connected'
        lastContactUtc=new Date().toISOString()
        error=null
      }catch(cause){
        if(request.signal.aborted)return
        link='reconnecting'
        failures++
        error=cause instanceof Error?cause.message:'Controller unavailable'
      }finally{request=null;inFlight=null}
    })()
    return inFlight
  }
  return {
    poll,
    start(){if(!timer){void poll();timer=setInterval(poll,pollMs)}},
    async stop(){clearInterval(timer);timer=null;request?.abort();await inFlight},
    snapshot(){
      const summary=summarizeCncObservations(state.samples,state.machine?.sampleIntervalS??0)
      return {schemaVersion:1,source:'controller-simulator',access:'read-only',
        connection:{state:link,lastContactUtc,error,failures},machine:state.machine,job:state.job,
        observations:state.samples,summary}
    },
  }
}
