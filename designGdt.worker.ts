import {scanRasterGdt} from './designGdtRaster'
import {scanDatumBoxes} from './designDatumRaster'

self.onmessage=({data}:{data:{pixels:Uint8ClampedArray<ArrayBuffer>;width:number;height:number;localized?:boolean}})=>{
  try{
    const image=new ImageData(data.pixels,data.width,data.height)
    self.postMessage({frames:scanRasterGdt(image,data.localized),datumBoxes:data.localized?[]:scanDatumBoxes(image)})
  }
  catch(error){self.postMessage({error:error instanceof Error?error.message:'Image analysis failed.'})}
}
