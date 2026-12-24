import {execFile} from 'node:child_process'
import {createEdgeCncLab} from './labServer.mjs'

try{
  const port=Number(process.env.REFORGE_EDGE_LAB_PORT??8787)
  if(!Number.isInteger(port)||port<0||port>65535)throw Error('Invalid dashboard port.')
  const lab=await createEdgeCncLab({port})
  const start=setTimeout(()=>lab.simulator.start(),8000)
  console.log('REFORGE Edge · CNC Simulator')
  console.log(lab.url)
  console.log('The simulated job begins after eight seconds. Ctrl+C closes the lab.')
  if(process.platform==='win32'&&process.argv.includes('--open')){
    execFile('rundll32.exe',['url.dll,FileProtocolHandler',lab.url],{windowsHide:true},error=>{
      if(error)console.log('Open the dashboard address printed above.')
    })
  }
  const close=()=>{
    clearTimeout(start)
    void lab.close()
  }
  process.once('SIGINT',close)
  process.once('SIGTERM',close)
}catch(error){
  console.error('Could not start REFORGE Edge Lab. Build the application first and check that the local port is available.')
  console.error(error.message)
  process.exitCode=1
}
