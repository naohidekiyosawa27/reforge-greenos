import {randomUUID} from 'node:crypto'

export const simulatorProtocol='reforge-cnc-sim-v1'
const sampleIntervalS=.5
const operations=[
  {id:'POSITION',phase:'rapid',endS:3,powerKw:1.85,spindleRpm:0},
  {id:'FACE',phase:'cutting',endS:12,powerKw:3.1,spindleRpm:2400},
  {id:'TOOL-CHANGE',phase:'tool-change',endS:16,powerKw:1.55,spindleRpm:0},
  {id:'DRILL',phase:'cutting',endS:23,powerKw:2.7,spindleRpm:1800},
  {id:'RETRACT',phase:'rapid',endS:26,powerKw:1.85,spindleRpm:0},
]
const durationS=operations.at(-1).endS

export function createCncSimulator({speed=1,now=()=>performance.now(),wall=()=>Date.now()}={}){
  if(!Number.isFinite(speed)||speed<=0)throw Error('Invalid simulator speed')
  const machine={id:'SIM-CNC-01',type:'CNC milling',source:'controller-simulator',sampleIntervalS}
  let started=null,available=true
  const requests=[]
  function start(){
    const wallStart=wall()
    started={at:now(),wallStart,job:{
      id:'CNC-PILOT-01',runId:randomUUID(),program:'FACE-AND-DRILL-DEMO',startUtc:new Date(wallStart).toISOString(),
    }}
  }
  function read(after){
    const session=started
    if(!session)return {protocol:simulatorProtocol,machine,job:null,latestSequence:0,samples:[]}
    const elapsed=Math.max(0,(now()-session.at)*speed/1000)
    const latestSequence=Math.floor(Math.min(elapsed,durationS)/sampleIntervalS)+1
    const samples=[]
    for(let sequence=after+1;sequence<=latestSequence;sequence++){
      const elapsedS=(sequence-1)*sampleIntervalS
      const op=operations.find(item=>elapsedS<item.endS)
      samples.push({sequence,elapsedS,sourceUtc:new Date(session.wallStart+elapsedS*1000).toISOString(),
        execution:op?'running':'complete',operationId:op?.id??null,phase:op?.phase??'finished',
        powerKw:op?.powerKw??0,spindleRpm:op?.spindleRpm??0,quality:'ok'})
    }
    return {protocol:simulatorProtocol,machine,job:session.job,latestSequence,samples}
  }
  function handle(request,response){
    let url
    try{url=new URL(request.url,'http://127.0.0.1')}
    catch{response.writeHead(400).end();return}
    if(requests.length>=1000)requests.shift()
    requests.push({method:request.method,path:url.pathname,after:url.searchParams.get('after')})
    if(request.method!=='GET'){
      response.writeHead(405,{Allow:'GET'}).end()
      return
    }
    if(url.pathname!=='/v1/cnc/observations'){response.writeHead(404).end();return}
    if(!available){response.writeHead(503).end();return}
    const after=url.searchParams.get('after')??'0'
    if(!/^\d{1,8}$/.test(after)){response.writeHead(400).end();return}
    response.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(read(Number(after))))
  }
  return {handle,start,setAvailable:value=>{available=value},requests}
}
