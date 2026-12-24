import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

// Run the same standalone TS module used by Vite without writing build artifacts.
const source = await readFile(new URL('../../src/setup/setupMotion.ts', import.meta.url), 'utf8')
const { outputText } = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } })
const {crossesEnvelope,inspectSetupMotion} = await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'))

const box={min:[0,0,0],max:[2,2,2]}
test('Detect intervening fixture despite both endpoints lying outside',()=>{
 assert.equal(crossesEnvelope([-2,1,1],[5,1,1],box,0),true)
 assert.equal(crossesEnvelope([5,1,1],[-2,1,1],box,0),true)
 assert.equal(crossesEnvelope([-2,3,1],[5,3,1],box,0),false)
 assert.equal(crossesEnvelope([-2,3,1],[5,3,1],box,1),true)
 assert.equal(crossesEnvelope([3,1,1],[4,1,1],box,0),false)
})

test('Reports the first fixture hit and the interpolated playback time',()=>{
 const move={a:[-4,1,1],b:[8,1,1],work:false,id:3,t0:2,t1:14,mm:12}
 const result=inspectSetupMotion([move],[{min:[5,0,0],max:[7,2,2],instanceId:'late'},{...box,instanceId:'clamp-a'}],.5)
 assert.equal(result.flaggedTravel,1)
 assert.deepEqual(result.hits,[{segment:1,operation:3,process:false,fixture:'clamp-a',seconds:5.5}])
})
