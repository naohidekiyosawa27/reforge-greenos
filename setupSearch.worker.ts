import {optimizeSetup,type Setup} from './setupEngine'
self.onmessage=({data}:{data:{setup:Setup;seed?:number}})=>{
 try{
  const result=optimizeSetup(data.setup,{seed:data.seed,onProgress:(count,total)=>self.postMessage({count,total})})
  self.postMessage({result})
 }catch(error){self.postMessage({error:String(error)})}
}
