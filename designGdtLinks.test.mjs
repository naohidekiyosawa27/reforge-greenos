import assert from 'node:assert/strict'
import {after,test} from 'node:test'
import {createServer} from 'vite'

const server=await createServer({server:{middlewareMode:true,ws:false},optimizeDeps:{noDiscovery:true,include:[]},appType:'custom'})
after(()=>server.close())
const {suggestGdtLinks,matchStepDrawingControl}=await server.ssrLoadModule('/designGdtLinks.ts')
const {assessDesignPair}=await server.ssrLoadModule('/designPairing.ts')

const annotation=(id,raw,box,extra={})=>({id,raw,box,sourceId:'drawing',page:1,viewId:'TOP',
  type:'vector text',method:'vector',confidence:null,...extra})
const frame=(extra={})=>({annotation:annotation('frame','⌖ | Ø0.2 | A',[.40,.40,.11,.014],{type:'GD&T frame'}),
  kind:'position',characteristic:'position',tolerance:.2,datumRefs:['A'],zone:'diameter',modifierTokens:[],source:'vector',notes:[],...extra})
const nearby=(raw,extra={})=>annotation('dimension',raw,[.40,.373,.11,.014],extra)
const feature=(id,sizeMm,centerMm=[20,30,2],extra={})=>({id,sizeMm,centerMm,type:'through-hole',instanceId:'part',
  label:id,faceIds:[id+'-face'],depthMm:4,axis:[0,0,1],access:'top',method:'cad-kernel',note:'',...extra})
const result=(status,reason,...featureIds)=>({status,reason,featureIds})

test('a drawing confirmation is keyed to both exact files and source revisions',()=>{
  const drawing={sha256:'drawing',partNumber:'part-5',revision:'C',originalUnits:'in'}
  const cad={sha256:'step',partNumber:'PART-5',revision:'C',originalUnits:'mm'}
  const pending=assessDesignPair(drawing,cad,[],null)
  assert.equal(pending.status,'unconfirmed')
  assert.equal(assessDesignPair(drawing,cad,[],pending.key).status,'confirmed')
  assert.equal(assessDesignPair(drawing,{...cad,sha256:'replacement'},[],pending.key).status,'unconfirmed')
  assert.equal(assessDesignPair(drawing,{...cad,revision:'D'},[],pending.key).status,'conflict')
  assert.equal(assessDesignPair(drawing,{...cad,partNumber:null},[],pending.key).status,'unconfirmed')
  assert.equal(assessDesignPair(drawing,{...cad,originalUnits:'in'},[],pending.key).status,'unconfirmed')
})

test('only the stated CAD hash is eligible for the verified sample pairing',()=>{
  const drawing={sha256:'drawing-A',partNumber:null,revision:null}
  const cad={sha256:'cad-A',partNumber:null,revision:null}
  const known=[{drawingHashes:['drawing-A'],cadHashes:['cad-A']},{drawingHashes:['drawing-B'],cadHashes:['cad-B']}]
  assert.equal(assessDesignPair(drawing,cad,known,null).status,'fixture')
  assert.equal(assessDesignPair(drawing,{...cad,sha256:'cad-B'},known,null).status,'unconfirmed')
})

const nistRows=[.04,.02].map((tolerance,i)=>frame({tolerance,unit:'in',datumRefs:['D','B','C'],
  modifierTokens:['Ⓜ'],stack:{id:'stack',row:i+1,total:2}}))
const nistControl={id:'#61',faceIds:['M1-F53'],segments:[1.016,.508].map(mm=>({
  kind:'position',mm,zone:'diameter',datums:['D','B','C'],modifier:'MMC',
}))}

test('a full AP242 composite matches exact ordered tiers, units, modifiers and datum order',()=>{
  assert.deepEqual(matchStepDrawingControl(nistRows[1],nistRows,'in',[nistControl]),{
    status:'candidate',reason:'ap242-control',featureIds:[],stepControlId:'#61',directFaceIds:['M1-F53'],
  })
  assert.equal(matchStepDrawingControl(nistRows[0],nistRows.slice(0,1),'in',[nistControl]),undefined)
  const reversed=structuredClone(nistRows)
  reversed[1].datumRefs.reverse()
  assert.equal(matchStepDrawingControl(reversed[0],reversed,'in',[nistControl]),undefined)
  const modifiers=structuredClone(nistRows)
  modifiers[1].modifierTokens=['B: (M)']
  assert.equal(matchStepDrawingControl(modifiers[0],modifiers,'in',[nistControl]),undefined)
  const unresolved=structuredClone(nistRows)
  unresolved[0].notes=['One or more cells are unresolved.']
  assert.equal(matchStepDrawingControl(unresolved[0],unresolved,'in',[nistControl]),undefined)
  assert.deepEqual(matchStepDrawingControl(nistRows[0],nistRows,'in',[nistControl,{...nistControl,id:'#62'}]),
    result('ambiguous','repeated-match'))
})

test('a separate nearby diameter callout converts drawing inches to STEP millimetres',()=>{
  const features=[feature('inch',12.7),feature('metric',.5),feature('wrong-type',12.7,undefined,{type:'pocket'})]
  assert.deepEqual(suggestGdtLinks(frame(),[nearby('DIA. .50')],features,'in'),result('candidate','nearby-nominal','inch'))
  assert.deepEqual(suggestGdtLinks(frame(),[nearby('0,50 DIA')],features,'in'),result('candidate','nearby-nominal','inch'))
  assert.deepEqual(suggestGdtLinks(frame(),[nearby('⌀1/2 THRU')],features,'in'),result('candidate','nearby-nominal','inch'))
  assert.deepEqual(suggestGdtLinks(frame(),[nearby('DIA .50')],features,null),result('unmatched','unit-required'))
})

test('frame tolerance and adjacent geometric-control text provide no diameter nominal',()=>{
  const control=frame()
  const candidates=[feature('only',.2)]
  const fragments=[control.annotation,nearby('Ø0.20'),annotation('other-frame','BORE POSITION DIA .20',[.515,.40,.10,.014])]
  assert.deepEqual(suggestGdtLinks(control,fragments,candidates,'mm'),result('unmatched','needs-registration'))
  assert.deepEqual(suggestGdtLinks(control,[nearby('POSITION DIA .18 DATUM A')],[feature('other',.18)],'mm'),
    result('unmatched','needs-registration'))
  const characteristic=annotation('split-control','⌖',[.392,.373,.012,.014])
  const cell=annotation('split-cell','Ø0.18',[.407,.373,.04,.014])
  assert.deepEqual(suggestGdtLinks(control,[characteristic,cell],[feature('other',.18)],'mm'),
    result('unmatched','needs-registration'))
  assert.deepEqual(suggestGdtLinks(control,[nearby('TOLERANCE DIA .18')],[feature('other',.18)],'mm'),
    result('unmatched','needs-registration'))
})

test('a lone unrelated feature stays unmatched across pages, sources, views, and size conflicts',()=>{
  const distant=annotation('distant','Ø8',[.80,.80,.07,.014])
  const plain=nearby('8.00 ±0.05')
  const nearbyAcrossBoundary=[nearby('DIA 8',{page:2}),nearby('DIA 8',{sourceId:'different'}),nearby('DIA 8',{viewId:'SIDE'}),distant,plain]
  assert.deepEqual(suggestGdtLinks(frame(),nearbyAcrossBoundary,[feature('only',8)],'mm'),result('unmatched','needs-registration'))
  assert.deepEqual(suggestGdtLinks(frame(),[nearby('Ø12')],[feature('only',8)],'mm'),result('unmatched','needs-registration'))
  assert.deepEqual(suggestGdtLinks(frame(),[nearby('Ø8')],[],'mm'),result('unmatched','no-features'))
})

test('radii and holes with an explicit quantity do not collapse to a lone nearby-nominal candidate',()=>{
  const features=[feature('only',8)]
  for(const label of ['4X DIA 8','Ø8 x4','x4 ø8','4× ⌀8'])
    assert.deepEqual(suggestGdtLinks(frame(),[nearby(label)],features,'mm'),result('ambiguous','repeated-match','only'),label)
  assert.deepEqual(suggestGdtLinks(frame(),[nearby('R8')],features,'mm'),result('unmatched','needs-registration'))
  assert.deepEqual(suggestGdtLinks(frame(),[nearby('Ø8 × 20 DEEP')],features,'mm'),result('candidate','nearby-nominal','only'))
})

test('an explicit frame quantity preserves ambiguity even if the nearby size has no quantity',()=>{
  const control=frame({annotation:annotation('frame','⌖ | Ø0.2 | A | x4',[.40,.40,.11,.014],{type:'GD&T frame'})})
  assert.deepEqual(suggestGdtLinks(control,[nearby('Ø8')],[feature('only',8)],'mm'),result('ambiguous','repeated-match','only'))
})

test('near-equidistant diameter callouts preserve competing nominal matches',()=>{
  const other=annotation('second','Ø10',[.4,.427,.11,.014])
  const actual=suggestGdtLinks(frame(),[nearby('Ø8'),other],[feature('eight',8),feature('ten',10)],'mm')
  assert.deepEqual(actual,result('ambiguous','repeated-match','eight','ten'))
})

const registration={page:1,horizontal:1,vertical:0,offset:[.2,.8],scale:[.01,-.02],radius:.025}

test('registered signed orthographic axes can isolate one repeated diameter via a leader target',()=>{
  const features=[feature('left',8,[20,30,2]),feature('right',8,[10,30,2]),feature('wrong-diameter',10,[20,30,2])]
  const control=frame({target:[.50,.40]})
  const before=structuredClone({control,features})
  assert.deepEqual(suggestGdtLinks(control,[nearby('2X Ø8')],features,'mm',registration),result('candidate','registered-view','left'))
  assert.deepEqual(suggestGdtLinks(control,[nearby('2X Ø8')],features,'mm',{...registration,page:2}),
    result('ambiguous','repeated-match','left','right'))
  assert.deepEqual(suggestGdtLinks(frame(),[nearby('2X Ø8')],features,'mm',registration),result('ambiguous','repeated-match','left','right'))
  assert.deepEqual({control,features},before)
})

test('a registered leader can provide evidence by itself and overlapping centers remain ambiguous',()=>{
  const control=frame({target:[.50,.40]})
  const first=feature('near',8,[20,30,2])
  const second=feature('behind',8,[20,30,9])
  assert.deepEqual(suggestGdtLinks(control,[],[first],'mm',registration),result('candidate','registered-view','near'))
  assert.deepEqual(suggestGdtLinks(control,[],[first,second],'mm',registration),result('ambiguous','repeated-match','near','behind'))
  assert.deepEqual(suggestGdtLinks(control,[],[first],'mm',{...registration,vertical:1}),result('unmatched','needs-registration'))
  assert.deepEqual(suggestGdtLinks(control,[nearby('Ø10')],[first],'mm',registration),result('unmatched','needs-registration'))
})

test('feature estimates without a CAD component provide no link for review',()=>{
  const control=frame({target:[.50,.40]})
  const unbound=feature('unbound',8,[20,30,2],{instanceId:null})
  assert.deepEqual(suggestGdtLinks(control,[nearby('Ø8')],[unbound],'mm',registration),result('unmatched','needs-registration'))
})
