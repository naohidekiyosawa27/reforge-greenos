import {
  comparableSetups, evaluateSetup, parseSetupJSON, type Setup,
} from './setupEngine'
import {resolveFixturePreset} from './fixtureCatalog'

export type SetupPair = {baseline: Setup; candidate: Setup}
export type SavedSetup = SetupPair & {key: string}

export const setupStorageKey = 'reforge.setup-studio.v1'

export function readSetupPair(text: string): SetupPair {
  const data = JSON.parse(text)
  const baseline = parseSetupJSON(JSON.stringify(data.baseline))
  const candidate = parseSetupJSON(JSON.stringify(data.candidate))
  if (!comparableSetups(baseline, candidate)) throw Error('Incompatible setups')
  for (const setup of [baseline, candidate]) {
    if (setup.revision >= Number.MAX_SAFE_INTEGER - 1 || setup.fixtures.some(f => f.instanceId === 'workpiece')) {
      throw Error('Invalid identifiers')
    }
    setup.fixtures.forEach(resolveFixturePreset)
    evaluateSetup(setup)
  }
  return {baseline, candidate}
}

function hasSetupMetadata(setup: unknown): setup is Setup {
  if (!setup || typeof setup !== 'object') return false
  const value = setup as Partial<Setup>
  return value.schemaVersion === 1 && Number.isSafeInteger(value.revision)
    && (value.process === 'cnc' || value.process === 'laser' || value.process === 'welding')
    && [value.id, value.geometryId, value.jobId, value.machineProfileId].every(v => typeof v === 'string' && v.length > 0)
}

export function readSetupLibrary(storage: Pick<Storage, 'getItem'>): SavedSetup[] {
  const json = storage.getItem(setupStorageKey)
  if (!json) return []
  const data = JSON.parse(json)
  if (!data || !hasSetupMetadata(data.baseline) || !hasSetupMetadata(data.candidate)) throw Error('Invalid saved setup')
  if (data.plannerSetups === undefined) return [{key: 'legacy', baseline: data.baseline, candidate: data.candidate}]
  if (!Array.isArray(data.plannerSetups) || data.plannerSetups.some((s: SavedSetup) => !s || typeof s.key !== 'string'
    || !hasSetupMetadata(s.baseline) || !hasSetupMetadata(s.candidate))) throw Error('Invalid setup library')
  return data.plannerSetups
}

export function saveSetupSnapshot(storage: Pick<Storage, 'getItem' | 'setItem'>, payload: SetupPair) {
  // Keep the legacy top-level pair readable, and change the latest pair and its
  // revision library in the same write so an interrupted save cannot split them.
  const library = readSetupLibrary(storage)
  const pair = {baseline: payload.baseline, candidate: payload.candidate}
  const pairJson = JSON.stringify(pair)
  const existing = library.find(value => JSON.stringify({baseline: value.baseline, candidate: value.candidate}) === pairJson)
  const saved = existing ?? {...pair, key: crypto.randomUUID()}
  storage.setItem(setupStorageKey, JSON.stringify({...payload, plannerSetups: [saved, ...library.filter(s => s.key !== saved.key)]}))
  return saved.key
}
