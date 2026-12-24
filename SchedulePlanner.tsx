import {useEffect, useRef, useState, type FormEvent} from 'react'
import {CalendarDays, ChevronLeft, ChevronRight, Clock3, Link2, Plus, X} from 'lucide-react'
import {bilingualText, translateInterface, type Language} from './locale'
import {withLocalWrite} from './localWrite'
import {geometryChoices} from './setupEngine'
import {readSetupLibrary, setupStorageKey, type SavedSetup} from './setupLibrary'
import {
  addCalendarDays, orderSlots, processes, readSchedule, sameJob, scheduleStorageKey, slotMinutes,
  statuses, storeSchedule, todayKey, validCalendarDay, validateSlot, weekStart,
  type ScheduleProcess, type ScheduleStatus, type WorkSlot,
} from './schedule'
import {scheduleText} from './scheduleText'
import './schedule.css'

const processNames: Record<ScheduleProcess, string> = {
  cnc: 'CNC milling', lathe: 'CNC lathe', laser: 'Laser cutting', welding: 'Robotic welding',
}
const locales = {id: 'id-ID', ja: 'ja-JP', en: 'en-GB'}

function showDate(language: Language, day: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat(locales[language], {...options, timeZone: 'UTC'}).format(new Date(day + 'T00:00:00Z'))
}

function partLabel(language: Language, setup: SavedSetup) {
  const part = geometryChoices[setup.candidate.process].find(([id]) => id === setup.candidate.geometryId)
  return part ? bilingualText(language, part[1], part[2]) : setup.candidate.geometryId
}

function setupLabel(language: Language, setup: SavedSetup) {
  return `${setup.candidate.id} · R${setup.candidate.revision} · ${partLabel(language, setup)}`
}

function blankSlot(date: string, process: ScheduleProcess, setup?: SavedSetup, language: Language = 'en'): WorkSlot {
  return {
    id: crypto.randomUUID(), job: setup?.candidate.jobId ?? '', part: setup ? partLabel(language, setup) : '',
    operation: '', process: setup?.candidate.process ?? process, machine: '', date, start: '08:00', end: '09:00',
    status: 'planned', setupKey: setup?.key ?? '', afterId: '', demo: false,
  }
}

function exampleSlots(monday: string, language: Language): WorkSlot[] {
  const tr = (en: string, id: string, ja: string) => ({en, id, ja})[language]
  const shared = {job: 'DEMO-104', part: tr('Chassis bracket', 'Bracket sasis', 'シャーシブラケット'), demo: true}
  const laser: WorkSlot = {...blankSlot(monday, 'laser'), ...shared, operation: tr('Cut flat blanks', 'Potong blank pelat', '板材を切断'),
    machine: 'DEMO-LASER-01', start: '08:00', end: '09:00', status: 'complete'}
  const mill: WorkSlot = {...blankSlot(monday, 'cnc'), ...shared, operation: tr('Mill mounting faces', 'Frais bidang dudukan', '取付面をフライス加工'),
    machine: 'DEMO-MILL-01', start: '09:30', end: '11:00', afterId: laser.id, status: 'complete'}
  const weld: WorkSlot = {...blankSlot(monday, 'welding'), ...shared, operation: tr('Weld bracket to frame', 'Las bracket ke rangka', 'ブラケットをフレームに溶接'),
    machine: 'DEMO-WELD-01', start: '13:00', end: '14:30', afterId: mill.id}
  const lathe = {...blankSlot(addCalendarDays(monday, 2), 'lathe'), job: 'DEMO-107', part: tr('Pinion shaft', 'Poros pinion', 'ピニオン軸'),
    operation: tr('Turn shoulder and journal', 'Bubut bahu dan journal', '肩部とジャーナルを旋削'), machine: 'DEMO-LATHE-01',
    start: '10:00', end: '11:30', demo: true}
  return [laser, mill, weld, lathe]
}

type EditState = {slot: WorkSlot; original?: WorkSlot}

function OperationEditor({language, edit, setups, slots, onClose, onSave, onDelete, onOpenSetup}: {
  language: Language; edit: EditState; setups: SavedSetup[]; slots: WorkSlot[]; onClose: () => void
  onSave: (slot: WorkSlot) => Promise<string>; onDelete: (slot: WorkSlot) => Promise<string>; onOpenSetup: (key: string) => void
}) {
  const l = scheduleText(language)
  const [draft, setDraft] = useState(edit.slot)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [pending, setPending] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {dialog.current?.showModal()}, [])

  function update(patch: Partial<WorkSlot>) {
    setDraft({...draft, ...patch})
    setError('')
    setConfirm(false)
  }
  async function write(action: () => Promise<string>) {
    if (pending) return
    setPending(true)
    try {setError(await action())} finally {setPending(false)}
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    void write(() => onSave(draft))
  }

  const compatible = setups.filter(setup => setup.candidate.process === draft.process)
  const availableSetup = compatible.find(setup => setup.key === draft.setupKey)
  const priorChoices = slots.filter(slot => slot.id !== draft.id && sameJob(slot.job, draft.job)).sort(orderSlots)
  const machines = [...new Set(slots.filter(slot => slot.process === draft.process).map(slot => slot.machine))]
  return <dialog ref={dialog} className="pl-dialog" aria-labelledby="pl-editor-title" onCancel={event => {event.preventDefault(); if (!pending) onClose()}}>
    <form className="pl-editor" onSubmit={submit}>
      <div className="pl-editor-top">
        <h2 id="pl-editor-title">{l(edit.original ? 'edit' : 'add')}</h2>
        <button type="button" className="pl-button pl-icon" disabled={pending} aria-label={l('cancel')} onClick={onClose}><X size={17}/></button>
      </div>
      <fieldset className="pl-editor-fields" disabled={pending}>
        <label>{l('job')}<input autoFocus required maxLength={60} value={draft.job} onChange={e => {
          const job = e.target.value
          update({job, afterId: sameJob(job, draft.job) ? draft.afterId : ''})
        }}/></label>
        <label>{l('part')}<input required maxLength={120} value={draft.part} onChange={e => update({part: e.target.value})}/></label>
        <label className="pl-wide">{l('operation')}<input required maxLength={150} value={draft.operation} onChange={e => update({operation: e.target.value})}/></label>
        <label>{l('process')}<select aria-label={l('process')} value={draft.process} onChange={e => update({process: e.target.value as ScheduleProcess, setupKey: ''})}>
          {processes.map(process => <option key={process} value={process}>{translateInterface(language, processNames[process])}</option>)}
        </select></label>
        <label>{l('machine')}<input required maxLength={60} list="pl-machine-ids" value={draft.machine} onChange={e => update({machine: e.target.value})}/></label>
        <datalist id="pl-machine-ids">{machines.map(machine => <option key={machine} value={machine}/>)}</datalist>
        <label>{l('date')}<input type="date" required value={draft.date} onChange={e => update({date: e.target.value})}/></label>
        <label>{l('status')}<select aria-label={l('status')} value={draft.status} onChange={e => update({status: e.target.value as ScheduleStatus})}>
          {statuses.map(status => <option value={status} key={status}>{l(status)}</option>)}
        </select></label>
        <label>{l('start')}<input type="time" required value={draft.start} onChange={e => update({start: e.target.value})}/></label>
        <label>{l('end')}<input type="time" required value={draft.end} onChange={e => update({end: e.target.value})}/></label>
        <label className="pl-wide">{l('setup')}
          <select aria-label={l('setup')} value={draft.setupKey} onChange={e => update({setupKey: e.target.value})}>
            <option value="">{l('noSetup')}</option>
            {draft.setupKey && !availableSetup && <option value={draft.setupKey}>{l('setupMissing')}</option>}
            {compatible.map(setup => <option key={setup.key} value={setup.key}>{setupLabel(language, setup)}</option>)}
          </select>
        </label>
        {!compatible.length && <small className="pl-wide">{l('setupHelp')}</small>}
        {availableSetup && edit.original && JSON.stringify(draft) === JSON.stringify(edit.original) &&
          <button type="button" className="pl-button pl-open-setup" onClick={() => onOpenSetup(availableSetup.key)}><Link2 size={14}/>{l('openSetup')}</button>}
        <label className="pl-wide">{l('after')}
          <select aria-label={l('after')} value={draft.afterId} onChange={e => update({afterId: e.target.value})}>
            <option value="">{l('none')}</option>
            {draft.afterId && !priorChoices.some(slot => slot.id === draft.afterId) && <option value={draft.afterId}>{l('predecessor')}</option>}
            {priorChoices.map(slot => <option value={slot.id} key={slot.id}>{slot.operation} · {slot.date} {slot.start} · {slot.machine}</option>)}
          </select>
        </label>
      </fieldset>
      {error && <p className="pl-error" role="alert">{error}</p>}
      <div className="pl-editor-actions">
        {edit.original && <button className="pl-button pl-delete" type="button" disabled={pending} onClick={() => {
          if (confirm) void write(() => onDelete(edit.original!))
          else setConfirm(true)
        }}>{l(confirm ? 'removeConfirm' : 'remove')}</button>}
        <div><button type="button" className="pl-button" disabled={pending} onClick={onClose}>{l('cancel')}</button>
          <button type="submit" className="pl-button pl-primary" disabled={pending}>{l('save')}</button></div>
      </div>
    </form>
  </dialog>
}

function loadSlots() {
  try {return readSchedule(localStorage)} catch {return null}
}

function loadSetups() {
  try {return readSetupLibrary(localStorage)} catch {return null}
}

export function SchedulePlanner({language, initialSetup, onOpenSetup}: {
  language: Language; initialSetup: string | null; onOpenSetup: (key: string) => void
}) {
  const l = scheduleText(language)
  const today = todayKey()
  const [day, setDay] = useState(today)
  const [view, setView] = useState<'day' | 'week'>(() => matchMedia('(max-width: 760px)').matches ? 'day' : 'week')
  const [filter, setFilter] = useState<ScheduleProcess | ''>('')
  const [stored, setStored] = useState(loadSlots)
  const [setups, setSetups] = useState(loadSetups)
  const [notice, setNotice] = useState('')
  const [edit, setEdit] = useState<EditState | null>(() => {
    const setup = setups?.find(s => s.key === initialSetup)
    return setup ? {slot: blankSlot(today, setup.candidate.process, setup, language)} : null
  })
  useEffect(() => {
    const load = (event: StorageEvent) => {
      if (event.key === scheduleStorageKey || event.key === null) setStored(loadSlots())
      if (event.key === setupStorageKey || event.key === null) setSetups(loadSetups())
    }
    window.addEventListener('storage', load)
    return () => window.removeEventListener('storage', load)
  }, [])

  const slots = stored ?? []
  const monday = weekStart(day)
  const dates = view === 'day' ? [day] : Array.from({length: 7}, (_, i) => addCalendarDays(monday, i))
  const visible = slots.filter(slot => dates.includes(slot.date) && (!filter || slot.process === filter)).sort(orderSlots)
  const totalMinutes = visible.reduce((sum, slot) => sum + slotMinutes(slot.end) - slotMinutes(slot.start), 0)
  const period = (date: string) => showDate(language, date, {day: 'numeric', month: 'short', year: 'numeric'})
  const dateTitle = view === 'day' ? period(day) : `${period(dates[0])} – ${period(dates[6])}`
  const hours = new Intl.NumberFormat(locales[language], {maximumFractionDigits: 2}).format(totalMinutes / 60)

  function persist(next: WorkSlot[], message: string) {
    storeSchedule(localStorage, next)
    setStored(next)
    setEdit(null)
    setNotice(message)
  }

  async function save(draft: WorkSlot) {
    try {
      return await withLocalWrite(scheduleStorageKey, () => {
        const latest = readSchedule(localStorage)
        if (edit?.original && JSON.stringify(latest.find(s => s.id === draft.id)) !== JSON.stringify(edit.original)) return l('changed')
        const slot = {...draft, job: draft.job.trim(), part: draft.part.trim(), machine: draft.machine.trim(), operation: draft.operation.trim()}
        if (slot.setupKey && !readSetupLibrary(localStorage).some(s => s.key === slot.setupKey && s.candidate.process === slot.process)) return l('setupMissing')
        const issue = validateSlot(slot, latest)
        if (issue) return l(issue.code) + (issue.related ? ` ${issue.related.machine} · ${issue.related.operation} · ${issue.related.start}–${issue.related.end}` : '')
        persist([...latest.filter(s => s.id !== slot.id), slot], l('saved'))
        setDay(slot.date)
        if (filter && filter !== slot.process) setFilter('')
        return ''
      })
    } catch {return l('storage')}
  }

  async function remove(slot: WorkSlot) {
    try {
      return await withLocalWrite(scheduleStorageKey, () => {
        const latest = readSchedule(localStorage)
        if (JSON.stringify(latest.find(s => s.id === slot.id)) !== JSON.stringify(slot)) return l('changed')
        if (latest.some(s => s.afterId === slot.id)) return l('dependent')
        persist(latest.filter(s => s.id !== slot.id), l('removed'))
        return ''
      })
    } catch {return l('storage')}
  }

  async function loadExample() {
    try {
      await withLocalWrite(scheduleStorageKey, () => {
        const latest = readSchedule(localStorage)
        if (latest.length) {setStored(latest); return}
        persist(exampleSlots(monday, language), l('demoLoaded'))
        setDay(monday)
        setFilter('')
      })
    } catch {setNotice(l('storage'))}
  }

  function add(date: string) {
    setNotice('')
    setEdit({slot: blankSlot(date, filter || 'cnc')})
  }

  return <div className="schedule-planner">
    <div className="pl-metrics">
      <div className="panel"><CalendarDays size={16}/><span>{l('count')}</span><strong>{visible.length}</strong></div>
      <div className="panel"><Clock3 size={16}/><span>{l('hours')}</span><strong>{hours}</strong></div>
      <div className="panel"><span>{l('finished')}</span><strong>{visible.filter(slot => slot.status === 'complete').length} / {visible.length}</strong></div>
    </div>
    <section className="panel pl-calendar" aria-labelledby="pl-period-title">
      <div className="pl-toolbar">
        <div className="pl-navigation">
          <button className="pl-button pl-icon" aria-label={l('previous')} onClick={() => setDay(addCalendarDays(day, view === 'week' ? -7 : -1))}><ChevronLeft size={17}/></button>
          <button className="pl-button pl-icon" aria-label={l('next')} onClick={() => setDay(addCalendarDays(day, view === 'week' ? 7 : 1))}><ChevronRight size={17}/></button>
          <button className="pl-button" onClick={() => setDay(today)}>{l('today')}</button>
          <input className="pl-date" type="date" aria-label={l('date')} value={day} onChange={e => {
            if (validCalendarDay(e.target.value)) setDay(e.target.value)
          }}/>
        </div>
        <div className="pl-toolbar-actions">
          <select aria-label={l('filter')} value={filter} onChange={e => setFilter(e.target.value as typeof filter)}>
            <option value="">{l('all')}</option>
            {processes.map(process => <option key={process} value={process}>{translateInterface(language, processNames[process])}</option>)}
          </select>
          <div className="pl-views" role="group" aria-label={l('view')}>
            {(['week', 'day'] as const).map(v => <button className="pl-button" aria-pressed={view === v} key={v} onClick={() => setView(v)}>{l(v)}</button>)}
          </div>
          <button className="pl-button pl-primary" disabled={!stored} onClick={() => add(day)}><Plus size={16}/>{l('add')}</button>
        </div>
      </div>
      <div className="pl-period"><h2 id="pl-period-title">{dateTitle}</h2>{stored?.length === 0 && <button className="pl-button" onClick={loadExample}>{l('demo')}</button>}</div>
      <div className="pl-days-scroll" role="region" aria-label={l('calendar')} tabIndex={0}>
        <div className={`pl-days pl-${view}`}>
          {dates.map(date => {
            const entries = visible.filter(slot => slot.date === date)
            const dayLabel = showDate(language, date, {weekday: 'long'})
            return <section key={date} className="pl-day-column" aria-label={`${dayLabel} ${period(date)}`}>
              <div className="pl-day-head" data-today={date === today}>
                <button className="pl-day-link" type="button" onClick={() => {setDay(date); setView('day')}} aria-current={date === today ? 'date' : undefined}>
                  <span>{dayLabel}</span><b>{Number(date.slice(-2))}</b>
                </button>
                <button className="pl-button pl-icon pl-day-add" type="button" disabled={!stored} aria-label={`${l('add')} · ${period(date)}`} onClick={() => add(date)}><Plus size={15}/></button>
              </div>
              <div className="pl-day-list">
                {entries.length === 0 && <p>{l('empty')}</p>}
                {entries.map(slot => {
                  const setup = setups?.find(s => s.key === slot.setupKey)
                  return <button className="pl-event" data-process={slot.process} key={slot.id} onClick={() => {setNotice(''); setEdit({slot, original: slot})}}>
                    <span className="pl-slot-time">{slot.start}–{slot.end}</span>
                    <strong>{slot.part}</strong>
                    <span>{slot.operation}</span>
                    <span>{slot.machine} · {translateInterface(language, processNames[slot.process])}</span>
                    <small>{slot.job}{setup ? ` · ${setup.candidate.id} R${setup.candidate.revision}` : ''}</small>
                    <span className="pl-slot-status" data-status={slot.status}>{l(slot.status)}{slot.demo ? ` · ${l('demoLabel')}` : ''}</span>
                  </button>
                })}
              </div>
            </section>
          })}
        </div>
      </div>
    </section>
    <p className="pl-note">{l('local')}</p>
    {!stored && <p className="pl-error" role="alert">{l('storage')}</p>}
    {!setups && <p className="pl-error" role="alert">{l('library')}</p>}
    <p className="pl-notice" role="status">{notice}</p>
    {edit && <OperationEditor key={edit.slot.id} language={language} edit={edit} setups={setups ?? []} slots={slots}
      onClose={() => setEdit(null)} onSave={save} onDelete={remove} onOpenSetup={onOpenSetup}/>}
  </div>
}
