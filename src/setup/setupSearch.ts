/// <reference types="vite/client" />
import SearchWorker from './setupSearch.worker?worker&inline'
import {optimizeSetupAsync as cooperativeSearch,type OptimizationResult,type Setup} from './setupEngine'

export function optimizeSetupAsync(setup:Setup,options:Parameters<typeof cooperativeSearch>[1]={}):Promise<OptimizationResult>{
 let worker:Worker
 try{worker=new SearchWorker()}catch{return cooperativeSearch(setup,options)}
 return new Promise((resolve,reject)=>{
  function close(){worker.terminate();options.signal?.removeEventListener('abort',abort)}
  function abort(){close();reject(new DOMException('Search cancelled','AbortError'))}
  if(options.signal?.aborted){abort();return}
  options.signal?.addEventListener('abort',abort,{once:true})
  worker.onerror=()=>{close();cooperativeSearch(setup,options).then(resolve,reject)}
  worker.onmessage=({data})=>{
   if(data.result){close();resolve(data.result)}
   else if(data.error){close();reject(new Error(data.error))}
   else options.onProgress?.(data.count,data.total)
  }
  worker.postMessage({setup,seed:options.seed})
 })
}
