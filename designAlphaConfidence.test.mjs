import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {after,test} from 'node:test'
import {createServer} from 'vite'

const server=await createServer({server:{middlewareMode:true,ws:false},optimizeDeps:{noDiscovery:true,include:[]},appType:'custom'})
after(()=>server.close())
const {scoreStepAlpha}=await server.ssrLoadModule('/designAlphaForest.ts')

const read=name=>JSON.parse(readFileSync(new URL('./ml/final-alpha/step-confidence/'+name,import.meta.url),'utf8'))

test('STEP confidence matches the Python verifier on both sides of the review threshold',()=>{
  const policy=read('policy.json')
  const vectors=read('confidence-vectors.json')
  const decisions=new Set()
  assert.deepEqual([...new Set(vectors.map(row=>row.orientation))],['canonical','rotated'])
  for(const expected of vectors){
    const {index,rawScore,score}=scoreStepAlpha(expected.margins,policy)
    assert.equal(index,expected.classIndex)
    assert.ok(Math.abs(rawScore-expected.rawScore)<1e-12)
    assert.ok(Math.abs(score-expected.score)<1e-12)
    assert.equal(score>=policy.threshold,expected.accepted)
    decisions.add(expected.accepted)
  }
  assert.equal(decisions.size,2)
})
