import assert from 'node:assert/strict'
import {after,test} from 'node:test'
import {createServer} from 'vite'

const server=await createServer({server:{middlewareMode:true,ws:false},optimizeDeps:{noDiscovery:true,include:[]},appType:'custom'})
after(()=>server.close())
const {suggestGdtLinks}=await server.ssrLoadModule('/src/design/designGdtLinks.ts')

const annotation=(id,raw,box,extra={})=>({id,raw,box,sourceId:'drawing',page:1,viewId:'TOP',
  type:'vector text',method:'vector',confidence:null,...extra})
const frame=(extra={})=>({annotation:annotation('frame','⌖ | Ø0.2 | A',[.40,.40,.11,.014],{type:'GD&T frame'}),
  kind:'position',characteristic:'position',tolerance:.2,datumRefs:['A'],zone:'diameter',modifierTokens:[],source:'vector',notes:[],...extra})
const nearby=(raw,extra={})=>annotation('dimension',raw,[.40,.373,.11,.014],extra)
const feature=(id,sizeMm,centerMm=[20,30,2],extra={})=>({id,sizeMm,centerMm,type:'through-hole',instanceId:'part',
  label:id,faceIds:[id+'-face'],depthMm:4,axis:[0,0,1],access:'top',method:'cad-kernel',note:'',...extra})
const result=(status,reason,...featureIds)=>({status,reason,featureIds})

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
