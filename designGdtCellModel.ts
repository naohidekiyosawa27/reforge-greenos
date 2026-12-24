import model from './ml/gdt-cell-run/model.json'

export const gdtCellModelId=model.modelId
type CellBounds={left:number;top:number;right:number;bottom:number}

export function readGdtCell(gray:Uint8Array,width:number,box:CellBounds,kind:'datum'|'numeric'){
  const {left,top,right,bottom}=box
  if(right-left<2||bottom-top<2||right-left>240||bottom-top>100)return null
  const ink=(x:number,y:number)=>gray[y*width+x]<model.ink
  const groups:CellBounds[]=[]
  let active:CellBounds|undefined
  for(let x=left;x<right;x++){
    let first=bottom,last=-1
    for(let y=top;y<bottom;y++)if(ink(x,y)){first=Math.min(first,y);last=y}
    if(last<0){active=undefined;continue}
    if(!active){active={left:x,right:x+1,top:first,bottom:last+1};groups.push(active)}
    else{active.right=x+1;active.top=Math.min(active.top,first);active.bottom=Math.max(active.bottom,last+1)}
  }
  if(kind==='datum'?groups.length!==1:groups.length<2||groups.length>8)return null
  const {weights,bias,tokens}=model[kind]
  let sequence=''
  for(const glyph of groups){
    const w=glyph.right-glyph.left,h=glyph.bottom-glyph.top
    if(w<2||h<2)return null
    const features:number[]=[]
    for(let y=0;y<model.height;y++)for(let x=0;x<model.width;x++){
      let density=0
      for(let dy=0;dy<3;dy++)for(let dx=0;dx<3;dx++)
        density+=Number(ink(glyph.left+Math.floor((x*3+dx+.5)*w/(model.width*3)),
          glyph.top+Math.floor((y*3+dy+.5)*h/(model.height*3))))
      features.push(density/9)
    }
    features.push(Math.log(w/h))
    const scores=weights.map((row,i)=>row.reduce((sum,n,j)=>sum+n*features[j],bias[i]))
    const ordered=scores.map((_,i)=>i).sort((a,b)=>scores[b]-scores[a])
    const [best,next]=ordered,max=scores[best],second=Math.exp(scores[next]-max)
    const divisor=scores.reduce((sum,n)=>sum+Math.exp(n-max),0)
    if(1/divisor<model.minScore||(1-second)/divisor<model.minGap)return null
    sequence+=tokens[best]
  }
  return kind==='datum'||/^\d*\.\d+$/.test(sequence)?sequence:null
}
