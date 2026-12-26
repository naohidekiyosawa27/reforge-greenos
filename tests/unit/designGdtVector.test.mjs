import assert from 'node:assert/strict'
import {after,test} from 'node:test'
import {createServer} from 'vite'

const vite=await createServer({server:{middlewareMode:true,ws:false},appType:'custom'})
after(()=>vite.close())
const {parseGdtText,vectorGdtFrames}=await vite.ssrLoadModule('/src/design/designGdtVector.ts')
const {declaredDrawingUnits}=await vite.ssrLoadModule('/src/design/designImport.ts')
const mark=(id,raw,box,page=2)=>({id,raw,box,page,sourceId:'drawing',method:'vector',type:'vector text',confidence:null,viewId:null})

test('vector GD&T preserves a diameter zone, tolerances and ordered datum modifiers',()=>{
  const frame=parseGdtText('⌖ | ⌀0,08 Ⓜ | A | B(M) | C')
  assert.equal(frame.kind,'position')
  assert.equal(frame.tolerance,.08)
  assert.equal(frame.zone,'diameter')
  assert.deepEqual(frame.datumRefs,['A','B','C'])
  assert.deepEqual(frame.modifierTokens,['Ⓜ','B: (M)'])
  assert.equal(parseGdtText('⊥ | ,03 mm | A').tolerance,.03)
  assert.equal(parseGdtText('⊥ | .03 IN | A').unit,'in')
})

test('text on a different sheet or row stays outside a split feature control frame',()=>{
  const found=vectorGdtFrames([
    mark('symbol','∥',[.2,.32,.02,.016]),mark('value','0.10',[.231,.32,.036,.016]),
    mark('datum','A',[.275,.32,.026,.016]),mark('other','B',[.30,.46,.026,.016]),
    mark('other-page','C',[.307,.32,.03,.016],3),
  ])
  assert.equal(found.length,1)
  assert.equal(found[0].annotation.page,2)
  assert.equal(found[0].tolerance,.1)
  assert.deepEqual(found[0].datumRefs,['A'])
})

test('ordinary notes and diameter dimensions are distinct from feature control frames',()=>{
  assert.equal(parseGdtText('4X DIA 8.00 ±0.05'),null)
  assert.equal(parseGdtText('Flatness 0.05 was measured'),null)
  assert.equal(parseGdtText('CYLINDRICITY | 0.02').kind,'unsupported-fcf')
  assert.deepEqual(declaredDrawingUnits(['UNITS ARE IN MM','UNITS: INCHES']),['mm','in'])
})
