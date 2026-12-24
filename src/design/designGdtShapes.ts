export type GlyphPoint=[number,number]
export const glyphSteps=Array.from({length:21},(_,i)=>i/20)
export const ring=(radius:number):GlyphPoint[]=>glyphSteps.map(t=>[.5+radius*Math.cos(t*2*Math.PI),.5+radius*Math.sin(t*2*Math.PI)])

export function glyphMatcher(width:number,height:number,ink:(x:number,y:number)=>boolean){
  if(width<7||height<5||width>160||height>160)return null
  const points:GlyphPoint[]=[]
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(ink(x,y))points.push([x/(width-1),y/(height-1)])
  if(points.length<12||points.length>width*height*.64)return null
  return (template:GlyphPoint[])=>{
    const close=([x,y]:GlyphPoint,set:GlyphPoint[])=>set.some(([a,b])=>Math.hypot(x-a,y-b)<.13)
    return points.filter(p=>close(p,template)).length>=points.length*.93
      &&template.filter(p=>close(p,points)).length>=template.length*.96
  }
}

export function isDiameterGlyph(width:number,height:number,ink:(x:number,y:number)=>boolean){
  if(width/height<.72||width/height>1.30)return false
  const matches=glyphMatcher(width,height,ink)
  const slash:GlyphPoint[]=glyphSteps.map(t=>[t,1-t])
  return !!matches&&[.29,.34,.39,.44].some(radius=>matches([...slash,...ring(radius)]))
}
