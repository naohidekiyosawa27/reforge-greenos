import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'

const cases = [
  ['DI-51 vector composite', 'designGdtCompositeBrowser.mjs'],
  ['DI-51 raster composite', 'designGdtCompositeBrowser.mjs', '--ocr'],
  ['FTC-08 original datum A/B/C', 'designDatumBrowser.mjs', '--original'],
  ['FTC-08 raster datum A/B/C', 'designDatumBrowser.mjs', '--scan'],
  ['FTC-08 tilted composite and wrong STEP control', 'designDatumBrowser.mjs', '--original', '--upload', '--static', '--tilted'],
  ['CTC-03 original datum A/B/C', 'designDatumBrowser.mjs', '--ctc03', '--original'],
  ['CTC-03 raster datum A/B/C', 'designDatumBrowser.mjs', '--ctc03', '--scan'],
  ['CTC-03 AP203 geometry-only control', 'designDatumBrowser.mjs', '--ctc03', '--scan', '--geometry-only'],
  ['STEP Alpha 2 static', 'designAlphaBrowser.mjs'],
  ['STEP Alpha 2 offline', 'designAlphaBrowser.mjs', '--offline'],
]
const hashed = [
  'DesignStudio.tsx', 'DesignCad.tsx', 'DesignDatumReview.tsx',
  'designDatumBrowser.mjs', 'designGdtCompositeBrowser.mjs', 'designAlphaBrowser.mjs',
  'design-fixtures/independent-verification/expected.json',
  'design-fixtures/nist-datums/expected.json', 'design-fixtures/nist-ctc03/expected.json',
]
const root = new URL('../../', import.meta.url)
const results = cases.map(([id, script, ...args]) => {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd:fileURLToPath(root), encoding:'utf8', timeout:180000, windowsHide:true,
  })
  const passed = result.status === 0 && !result.error
  return {id, script, args, passed, output:result.stdout?.trim(),
    ...(passed ? {} : {failure:result.error?.message ?? result.stderr?.trim()})}
})
const sha256 = path => createHash('sha256').update(readFileSync(new URL(path, root))).digest('hex')
console.log(JSON.stringify({
  scope:'Frozen synthetic and public conformance fixtures, tested with the local static and offline builds.',
  node:process.version,
  sourceSha256:Object.fromEntries(hashed.map(path => [path, sha256(path)])),
  buildSha256:Object.fromEntries(['dist/index.html', 'Buka-GreenOS.html'].map(path => [path, sha256(path)])),
  passed:results.filter(result => result.passed).length, total:results.length, results,
}, null, 2))
if (results.some(result => !result.passed)) process.exitCode = 1
