import {helixLength,type Vec3} from './cncPhysics'

const planes={G17:[0,1,2],G18:[2,0,1],G19:[1,2,0]} as const
type Plane=keyof typeof planes
type Arc={center:Vec3;plane:Plane;sweepRad:number;helicalDeltaMm:number;lengthMm:number}
type Record={sourceLine:number;unit:'mm';motion:'rapid'|'linear'|'arc'|'tool change';from:Vec3;to:Vec3;
  tool:number|null;feedMmMin:number|null;spindleRpm:number|null;arc?:Arc}

/** Explicit simulation-only subset. Start at the declared preview origin [0,0,0]. */
export function parseCncRmir(source:string) {
  let unit:number|null=null,absolute:boolean|null=null,plane:Plane|null=null
  let motion:number|null=null,at:Vec3=[0,0,0],feed:number|null=null,spindle:number|null=null
  let loaded:number|null=null,pending:number|null=null
  const records:Record[]=[]
  for(const [i,text] of source.split(/\r?\n/).entries()){
    const line=i+1,fail=(message:string):never=>{throw Error('Line '+line+' · '+message)}
    const block=text.split(';')[0].toUpperCase().replace(/\([^()]*\)/g,'').replace(/\s/g,'')
    if(!block)continue
    const feedUnit=unit
    const matched=[...block.matchAll(/([A-Z])([+-]?(?:\d+(?:\.\d*)?|\.\d+))/g)]
    if(matched.map(m=>m[0]).join('')!==block)fail('Unsupported token, macro, or malformed number')
    const values=new Map<string,number>(), groups=new Set<string>()
    let explicitMove=false,change=false
    function modal(group:string){if(groups.has(group))fail('Conflicting '+group+' words');groups.add(group)}
    for(const [,word,digits] of matched){
      const n=Number(digits)
      if(!Number.isFinite(n)||Math.abs(n)>1000000)fail('Number outside preview range')
      if(word==='G'){
        if(n===20||n===21){modal('units');unit=n===20?25.4:1}
        else if(n===90||n===91){modal('distance mode');absolute=n===90}
        else if(n===17||n===18||n===19){modal('arc plane');plane=('G'+n) as Plane}
        else if(n>=0&&n<=3&&Number.isInteger(n)){modal('motion');explicitMove=true;motion=n}
        else fail('Unsupported instruction G'+n+'; offsets and canned cycles require verified context')
      } else if(word==='M'){
        if(n!==6||change)fail('Unsupported or repeated M instruction')
        change=true
      } else{
        if(!'XYZIJKFST'.includes(word)||values.has(word))fail('Unsupported or repeated word '+word)
        values.set(word,n)
      }
    }
    if(values.has('T')){
      const t=values.get('T')!
      if(!Number.isInteger(t)||t<=0)fail('Tool number must be a positive integer')
      pending=t
    }
    if(values.has('S')){
      spindle=values.get('S')!
      if(spindle<0)fail('Spindle setting must be nonnegative')
    }
    if(values.has('F')){
      // RS274 evaluates F before G20/G21 in the same block.
      if(feedUnit===null)fail('Declare units in an earlier block before setting feed')
      if(values.get('F')!<=0)fail('Feed per minute must be positive')
      feed=values.get('F')!*feedUnit!
    }
    const axes=[...'XYZ'].some(key=>values.has(key)),offsets=[...'IJK'].some(key=>values.has(key))
    if(change){
      if(axes||offsets||explicitMove||pending===null)fail('M06 requires a selected tool and no motion words')
      loaded=pending
      records.push({sourceLine:line,unit:'mm',motion:'tool change',from:at,to:at,tool:loaded,feedMmMin:null,spindleRpm:spindle})
    }
    if(!axes&&!offsets){if(explicitMove)fail('Motion word needs an axis or arc centre');continue}
    if(unit===null||absolute===null||motion===null)fail('Declare units, distance mode, and motion')
    if(motion!==0&&feed===null)fail('Feed is unknown')
    const from=at
    const to=from.map((current,axis)=>{
      const raw=values.get('XYZ'[axis]);return raw===undefined?current:raw*unit!+(absolute?0:current)
    }) as Vec3
    const row:Record={sourceLine:line,unit:'mm',motion:motion===0?'rapid':motion===1?'linear':'arc',from,to,
      tool:loaded,feedMmMin:motion===0?null:feed,spindleRpm:spindle}
    if(row.motion==='arc'){
      if(!plane||!offsets)fail('Arc requires an explicit plane and relative IJK centre')
      const [a,b,c]=planes[plane!]
      if(values.has('IJK'[c]))fail('Arc centre offset outside selected plane')
      const center=[...from] as Vec3
      for(const axis of [a,b])center[axis]+=(values.get('IJK'[axis])??0)*unit!
      const radius=Math.hypot(from[a]-center[a],from[b]-center[b])
      const endRadius=Math.hypot(to[a]-center[a],to[b]-center[b])
      if(radius<=1e-8||Math.abs(radius-endRadius)>Math.max(.01,radius*1e-5))fail('Inconsistent arc radii')
      const start=Math.atan2(from[b]-center[b],from[a]-center[a]),end=Math.atan2(to[b]-center[b],to[a]-center[a])
      const wrap=(x:number)=>(x+2*Math.PI)%(2*Math.PI)
      const sweep=motion===2?-(wrap(start-end)||2*Math.PI):wrap(end-start)||2*Math.PI
      row.arc={center,plane:plane!,sweepRad:sweep,helicalDeltaMm:to[c]-from[c],lengthMm:helixLength(radius,sweep,to[c]-from[c])}
    }else if(offsets)fail('Centre offsets require arc motion')
    records.push(row);at=to
  }
  if(!records.length)throw Error('Line 1 · No motion or tool change records')
  return records
}
