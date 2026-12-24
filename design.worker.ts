import {parseDxf,sourceFile,stlModel,type WorkerInput,type WorkerResult} from './designImport'
import {readStep,stepUnits} from './designKernel'
import {reviewStepAlpha} from './designAlpha'

self.onmessage=async({data}:MessageEvent<WorkerInput>)=>{
  try{
    const {kind,name,bytes,units}=data
    const source=await sourceFile(kind,bytes,name,kind==='step'?'occt-import-js@0.0.23':'reforge-design-import@1')
    let result:WorkerResult
    if(kind==='step'){
      const model=await readStep(bytes)
      const original=stepUnits(bytes)
      model.stepAlpha=await reviewStepAlpha(new TextDecoder().decode(bytes),model,original.scale)
      source.originalUnits=original.unit
      source.outputUnits='mm';source.transform.scaleToMm=original.scale
      source.warnings=['Tessellation 0.035 mm linear deflection. No topology healing is performed by GreenOS.',
        'Kernel shape-validity and independent instance transforms are not exposed by this build.',
        model.pmi.semantic==='tolerance-face-subset'?'Supported AP242 tolerance and datum face links are review candidates.'
        :model.pmi.semantic==='datum-face-subset'?'Supported AP242 datum-face links are review candidates. Other semantic and graphical PMI are outside scope.'
        :'No supported AP242 datum-face links. PMI token count is only a file-text indicator.']
      result={source,model}
    }else if(kind==='stl'){
      if(!units)throw Error('Choose mm or inch explicitly before importing STL.')
      const model=stlModel(bytes,units)
      source.originalUnits=units;source.outputUnits='mm';source.transform.scaleToMm=units==='in'?25.4:1
      source.warnings=['Mesh-only source. Analytic dimensions, B-rep features and PMI are unavailable.']
      result={source,model}
    }else{
      const dxf=parseDxf(bytes,source.id,units)
      source.originalUnits=dxf.units
      source.transform.scaleToMm=dxf.units==='in'?25.4:dxf.units==='mm'?1:null
      source.partNumber=dxf.identity.part;source.revision=dxf.identity.rev
      source.pageCount=1;source.warnings=dxf.warnings
      result={source,dxf}
    }
    const transfers=result.model?.meshes.flatMap(m=>[m.positions.buffer,m.indices.buffer])??[]
    self.postMessage({result},{transfer:transfers as ArrayBuffer[]})
  }catch(e){self.postMessage({error:e instanceof Error?e.message:String(e)})}
}
