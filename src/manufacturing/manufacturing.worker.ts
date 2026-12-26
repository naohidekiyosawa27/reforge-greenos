import type {DesignHandoff} from '../design/designContracts'
import {runManufacturingJob,type SetupOptions} from './manufacturingEngine'
self.onmessage=({data}:MessageEvent<{packet:DesignHandoff;options:SetupOptions}>)=>{
  try{self.postMessage({result:runManufacturingJob(data.packet,data.options)})}
  catch(error){self.postMessage({error:error instanceof Error?error.message:String(error)})}
}
