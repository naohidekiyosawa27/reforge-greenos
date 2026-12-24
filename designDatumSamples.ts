/// <reference types="vite/client" />
import original from './design-fixtures/nist-datums/FTC-08.pdf?url&no-inline'
import scan from './design-fixtures/nist-datums/FTC-08-raster.pdf?url&no-inline'
import step from './design-fixtures/nist-datums/FTC-08.step?url&no-inline'
import ctc03 from './design-fixtures/nist-ctc03/expected.json'
import composite from './design-fixtures/independent-verification/expected.json'
import type {SourceFile} from './designContracts'
import type {KnownPair} from './designPairing'

export const datumSample={
  original:{name:'FTC-08.pdf',url:original,sha256:'db962fc2527457ef5226a1f9d0083b898e86f6622f63b91e9ffa42b1df6b30bf'},
  scan:{name:'FTC-08-raster.pdf',url:scan,sha256:'5956c10526eae6904ade72f85f923bd1b1c25581d4e475e666187e9a2124ed31'},
  step:{name:'FTC-08.step',url:step,sha256:'7b9283b4288d152fd181d76c39285d7c79fbba34fda1e14a41ac4a983f6d68b3'},
} as const

export const reviewedGdtPairs:readonly KnownPair[]=[
  {drawingHashes:[datumSample.original.sha256,datumSample.scan.sha256],cadHashes:[datumSample.step.sha256]},
  {drawingHashes:[ctc03.files.originalPdf.sha256,ctc03.files.rasterPdf.sha256],
    cadHashes:[ctc03.files.step.sha256,ctc03.files.geometryOnlyStep.sha256]},
  {drawingHashes:[composite.sourceSha256.pdf,composite.sourceSha256.rasterPdf],cadHashes:[composite.sourceSha256.step]},
]

export async function datumSampleBytes(kind:keyof typeof datumSample,signal:AbortSignal):Promise<Uint8Array<ArrayBuffer>>{
  signal.throwIfAborted()
  const inline=document.getElementById('nist-datum-sample-assets')?.textContent
  if(inline){
    const encoded=JSON.parse(inline)[kind]
    return Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))
  }
  const result=await fetch(datumSample[kind].url,{signal})
  if(!result.ok)throw Error('Could not load NIST FTC-08 sample.')
  return new Uint8Array(await result.arrayBuffer())
}

export function identifyDatumSample(source:SourceFile):SourceFile{
  if(!Object.values(datumSample).some(sample=>source.sha256===sample.sha256))return source
  const originalUnits=source.originalUnits??'in'
  return {...source,partNumber:'FTC-08',revision:'C',originalUnits,transform:{...source.transform,scaleToMm:source.transform.scaleToMm??25.4}}
}
