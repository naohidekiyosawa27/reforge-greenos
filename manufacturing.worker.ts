import type {DesignHandoff} from './designContracts'
import {runManufacturingJob,type SetupOptions} from './manufacturingEngine'
import type {Setup} from './setupEngine'
self.onmessage=({data}:MessageEvent<{packet:DesignHandoff;options:SetupOptions;setup?:Setup}>)=>{
  try{self.postMessage({result:runManufacturingJob(data.packet,data.options,data.setup)})}
  catch(error){self.postMessage({error:error instanceof Error?error.message:String(error)})}
}
