import {simulateCnc,type CncInputs} from './cncEngine'
self.onmessage=({data}:MessageEvent<CncInputs>)=>{
  try{self.postMessage({result:simulateCnc(data)})}
  catch(error){self.postMessage({error:error instanceof Error?error.message:String(error)})}
}
