export const processes = ['cnc', 'lathe', 'laser', 'welding'] as const
export const statuses = ['planned', 'in-progress', 'complete'] as const
export type ScheduleProcess = typeof processes[number]
export type ScheduleStatus = typeof statuses[number]

export type WorkSlot = {
  id: string
  job: string
  part: string
  operation: string
  process: ScheduleProcess
  machine: string
  date: string
  start: string
  end: string
  status: ScheduleStatus
  setupKey: string
  afterId: string
  demo: boolean
}

export type ScheduleIssue = {
  code: 'required' | 'time' | 'overlap' | 'predecessor' | 'sequence' | 'pending'
  related?: WorkSlot
}

export const scheduleStorageKey = 'reforge.production-schedule.v1'
const dateKey = (date: Date) => date.toISOString().slice(0, 10)
const calendarDate = (date: string) => new Date(date + 'T00:00:00Z')

export function todayKey(now = new Date()) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function addCalendarDays(day: string, days: number) {
  const date = calendarDate(day)
  date.setUTCDate(date.getUTCDate() + days)
  return dateKey(date)
}

export function weekStart(day: string) {
  return addCalendarDays(day, -((calendarDate(day).getUTCDay() + 6) % 7))
}

export function validCalendarDay(day: string) {
  const date = calendarDate(day)
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(date.valueOf()) && dateKey(date) === day
}

export function slotMinutes(time: string) {
  const [hour, minute] = time.split(':').map(Number)
  return hour * 60 + minute
}

const normalized = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase()
const validTime = (value: string) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
const timeOrder = (prior: WorkSlot, next: WorkSlot) => prior.date < next.date
  || (prior.date === next.date && prior.end <= next.start)
export const sameJob = (a: string, b: string) => normalized(a) === normalized(b)

export function orderSlots(a: WorkSlot, b: WorkSlot) {
  return a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.machine.localeCompare(b.machine)
}

export function validateSlot(draft: WorkSlot, slots: WorkSlot[]): ScheduleIssue | undefined {
  if (![draft.job, draft.part, draft.operation, draft.machine].every(v => v.trim())) return {code: 'required'}
  if (!validCalendarDay(draft.date) || !validTime(draft.start) || !validTime(draft.end) || draft.end <= draft.start) {
    return {code: 'time'}
  }
  const clash = slots.find(slot => slot.id !== draft.id && slot.date === draft.date
    && normalized(slot.machine) === normalized(draft.machine) && slot.start < draft.end && draft.start < slot.end)
  if (clash) return {code: 'overlap', related: clash}

  if (draft.afterId) {
    const prior = slots.find(slot => slot.id === draft.afterId && slot.id !== draft.id)
    if (!prior || !sameJob(prior.job, draft.job)) return {code: 'predecessor', related: prior}
    if (!timeOrder(prior, draft)) return {code: 'sequence', related: prior}
    if (draft.status !== 'planned' && prior.status !== 'complete') return {code: 'pending', related: prior}
  }
  for (const next of slots.filter(slot => slot.afterId === draft.id)) {
    if (!sameJob(next.job, draft.job) || !timeOrder(draft, next)) return {code: 'sequence', related: next}
    if (next.status !== 'planned' && draft.status !== 'complete') return {code: 'pending', related: next}
  }
}

function isSlot(value: unknown): value is WorkSlot {
  if (!value || typeof value !== 'object') return false
  const slot = value as WorkSlot
  return [slot.id, slot.job, slot.part, slot.operation, slot.machine, slot.date, slot.start, slot.end,
    slot.setupKey, slot.afterId].every(x => typeof x === 'string') && slot.id.length > 0
    && processes.includes(slot.process) && statuses.includes(slot.status) && typeof slot.demo === 'boolean'
}

export function readSchedule(storage: Pick<Storage, 'getItem'>): WorkSlot[] {
  const json = storage.getItem(scheduleStorageKey)
  if (!json) return []
  const data = JSON.parse(json)
  if (!Array.isArray(data) || !data.every(isSlot) || new Set(data.map(slot => slot.id)).size !== data.length
    || data.some(slot => validateSlot(slot, data))) throw Error('Invalid schedule')
  return data
}

export function storeSchedule(storage: Pick<Storage, 'setItem'>, slots: WorkSlot[]) {
  storage.setItem(scheduleStorageKey, JSON.stringify(slots))
}
