import {createServer} from 'node:http'
import {access,readFile} from 'node:fs/promises'
import {extname,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createCncSimulator} from './cncSimulator.mjs'
import {createCncAdapter} from './cncAdapter.mjs'

const contentTypes={
  '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
  '.json':'application/json','.txt':'text/plain; charset=utf-8','.pdf':'application/pdf',
  '.png':'image/png','.jpg':'image/jpeg','.woff':'font/woff','.woff2':'font/woff2','.wasm':'application/wasm',
  '.gz':'application/gzip','.glb':'model/gltf-binary',
}
const workspace=fileURLToPath(new URL('../',import.meta.url))
const host='127.0.0.1'

async function listen(server,port){
  await new Promise((ready,reject)=>{
    server.once('error',reject)
    server.listen(port,host,()=>{
      server.off('error',reject)
      ready()
    })
  })
  return 'http://'+host+':'+server.address().port
}

function localRequests(server,handler){
  return (request,response)=>{
    if(request.headers.host!==host+':'+server.address().port){
      response.writeHead(403).end()
      return
    }
    void handler(request,response)
  }
}

async function stop(server){
  if(!server.listening)return
  await new Promise(resolveClose=>{
    server.close(resolveClose)
    server.closeAllConnections()
  })
}

export async function createEdgeCncLab({port=0,dist=resolve(workspace,'dist'),simulatorOptions,adapterOptions}={}){
  dist=resolve(dist)
  await access(resolve(dist,'index.html'))
  const headers=JSON.parse(await readFile(resolve(workspace,'hosting-headers.json'),'utf8'))
  const simulator=createCncSimulator(simulatorOptions)
  const controller=createServer()
  const dashboard=createServer()
  controller.on('request',localRequests(controller,simulator.handle))
  const controllerUrl=await listen(controller,0)
  const adapter=createCncAdapter(controllerUrl,adapterOptions)
  dashboard.on('request',localRequests(dashboard,async (request,response)=>{
    try{
      if(request.method!=='GET'&&request.method!=='HEAD'){
        response.writeHead(405,{Allow:'GET, HEAD'}).end()
        return
      }
      const {pathname}=new URL(request.url,'http://'+host)
      const head=request.method==='HEAD'
      if(pathname==='/api/edge/status'){
        response.writeHead(200,{...headers,'Content-Type':contentTypes['.json'],'Cache-Control':'no-store'})
          .end(head?undefined:JSON.stringify(adapter.snapshot()))
        return
      }
      const file=resolve(dist,'.'+(pathname==='/'?'/index.html':decodeURIComponent(pathname)))
      if(!file.startsWith(dist+sep)){response.writeHead(404).end();return}
      const data=await readFile(file)
      response.writeHead(200,{...headers,'Content-Type':contentTypes[extname(file)]??'application/octet-stream'})
        .end(head?undefined:data)
    }catch{
      if(!response.headersSent)response.writeHead(404)
      response.end()
    }
  }))
  try{
    const dashboardUrl=await listen(dashboard,port)
    adapter.start()
    return {simulator,controllerUrl,dashboardUrl,url:dashboardUrl+'/?view=edge&source=controller',
      async close(){await adapter.stop();await Promise.all([stop(controller),stop(dashboard)])}}
  }catch(error){
    await stop(controller)
    throw error
  }
}
