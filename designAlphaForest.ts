export function readAlphaForest(bytes:Uint8Array,classes:number){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  if(view.getUint32(0)!==0x52464131)throw Error('Invalid STEP Alpha model header.')
  const count=view.getUint32(4,true)
  const bias=Array.from({length:classes},(_,i)=>view.getFloat32(8+i*4,true))
  const trees:{category:number;first:number;nodes:number}[]=[]
  let at=8+classes*4
  for(let i=0;i<count;i++){
    const category=view.getUint32(at,true),nodes=view.getUint32(at+4,true)
    if(category>=classes||!nodes||at+8+nodes*16>view.byteLength)throw Error('Invalid STEP Alpha tree.')
    trees.push({category,first:at+8,nodes})
    at+=8+nodes*16
  }
  if(at!==view.byteLength||!trees.length)throw Error('Invalid STEP Alpha forest length.')
  return (vectors:Float32Array)=>{
    const margins=[...bias]
    for(const {category,first,nodes} of trees){
      let node=0
      for(let depth=0;depth<nodes;depth++){
        if(node<0||node>=nodes)throw Error('Invalid STEP Alpha branch.')
        const offset=first+node*16
        const left=view.getInt32(offset+4,true),value=view.getFloat32(offset+12,true)
        if(left===-1){margins[category]=Math.fround(margins[category]+value);break}
        const feature=view.getInt32(offset,true)
        node=vectors[feature]<value?left:view.getInt32(offset+8,true)
      }
    }
    return margins
  }
}

export function scoreStepAlpha(margins:number[],policy:{intercept:number;coefficients:number[]}){
  const best=Math.max(...margins),index=margins.indexOf(best)
  const next=Math.max(...margins.filter((_,i)=>i!==index))
  const shifted=margins.map(value=>value-best)
  const denominator=shifted.reduce((sum,value)=>sum+Math.exp(value),0)
  const rawScore=1/denominator
  const bounded=Math.min(1-1e-8,Math.max(1e-8,rawScore))
  const logit=Math.log(bounded)-Math.log1p(-bounded)
  const entropy=-shifted.reduce((sum,value)=>sum+Math.exp(value)/denominator*(value-Math.log(denominator)),0)
  const [logitWeight,gapWeight,entropyWeight]=policy.coefficients
  const calibrated=policy.intercept+logitWeight*logit+gapWeight*(best-next)+entropyWeight*entropy+policy.coefficients[3+index]
  return {index,rawScore,score:1/(1+Math.exp(-calibrated))}
}
