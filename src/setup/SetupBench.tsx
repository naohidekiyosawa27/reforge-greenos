import { useState } from 'react'
import { bilingualText, presentation, type Language } from '../app/locale'
import { cantilever, monthlyEconomics, type EventSummary } from './setupMath'

type Value = number | null

interface BenchProps {
  language: Language
  baseline: EventSummary | null
  candidate: EventSummary | null
}

function Field({ label, value, change, max, positive }: {
  label: string
  value: Value
  change: (value: Value) => void
  max?: number
  positive?: boolean
}) {
  const invalid = value !== null && (value < 0 || (positive && value === 0) || (max !== undefined && value > max))
  return <label className="su-field">{label}
    <input type="number" step="any" min={0} max={max} value={value ?? ''} aria-invalid={invalid || undefined}
      onChange={e => change(Number.isFinite(e.currentTarget.valueAsNumber) ? e.currentTarget.valueAsNumber : null)} />
  </label>
}

export function SetupBench({ language, baseline, candidate }: BenchProps) {
  const t = (en: string, ja: string) => bilingualText(language,en,ja)
  const { currency, currencyNote, costInput, toIdr, money } = presentation(language)
  const [beam, setBeam] = useState<Record<'bMm'|'hMm'|'lengthMm'|'forceN'|'modulusMPa', Value>>({
    bMm: 30, hMm: 5, lengthMm: 60, forceN: 100, modulusMPa: 210000,
  })
  const [rates, setRates] = useState<Record<'setups'|'labor'|'machine'|'laborPct'|'machinePct'|'direct'|'recurring'|'investment', Value>>({
    setups: 120, labor: 75000, machine: 200000, laborPct: 100, machinePct: 50, direct: null, recurring: null, investment:null,
  })
  const mechanics = cantilever(beam)
  const comparison = baseline && candidate ? monthlyEconomics(baseline, candidate, {
    setupsPerMonth: rates.setups, laborRateRpH: rates.labor, machineContributionRpH: rates.machine,
    laborRealization: rates.laborPct === null ? null : rates.laborPct / 100,
    machineRealization: rates.machinePct === null ? null : rates.machinePct / 100,
    directSavingsRp: rates.direct, recurringCostRp: rates.recurring, investmentRp:rates.investment,
  }) : null
  const na = t('N/A', '算出不可')
  const format = new Intl.NumberFormat(language, { maximumFractionDigits: 5 })
  const number = (value: Value | undefined, unit: string) => value == null ? na : format.format(value) + ' ' + unit
  const amount = (value: Value | undefined) => value == null ? na : money(value)
  function beamField(key: keyof typeof beam, label: string) {
    return <Field label={label} value={beam[key]} positive={key !== 'forceN'} change={v => setBeam(old => ({ ...old, [key]: v }))}/>
  }
  function rateField(key: keyof typeof rates, label: string, monetary = false) {
    const value = rates[key]
    return <Field label={label} value={monetary && value !== null ? costInput(value) : value}
      max={key === 'laborPct' || key === 'machinePct' ? 100 : undefined}
      change={v => setRates(old => ({ ...old, [key]: monetary && v !== null ? toIdr(v) : v }))}/>
  }
  const perHour = currency + '/h'
  const perMonth = currency + t('/month','/月')
  return <>
    <section className="su-card su-pad">
      <h2>{t('Monthly setup economics','月間の段取り改善効果')}</h2>
      <p>{t('Edit the demo assumptions. Realization is the share of released time expected to generate economic value.',
        'デモの前提値を編集できます。実現率は、短縮した時間のうち金銭的な価値につながる割合です。')}</p>
      <div className="su-fields">
        {rateField('setups', t('Setups per month','月間段取り回数'))}
        {rateField('labor', t('Labor rate','作業者単価') + ' · ' + perHour, true)}
        {rateField('laborPct', t('Labor realization','作業時間の価値実現率') + ' · %')}
        {rateField('machine', t('Machine contribution margin','設備の限界利益') + ' · ' + perHour, true)}
        {rateField('machinePct', t('Machine realization','設備時間の価値実現率') + ' · %')}
      </div>
      <div className="row">{t('Operator hours saved per month','月間の作業時間短縮')} <b>{number(comparison?.operatorHoursSaved,'h')}</b></div>
      <div className="row">{t('Machine hours released per month','月間の設備占有時間短縮')} <b>{number(comparison?.machineHoursSaved,'h')}</b></div>
      <div className="row">{t('Gross potential value per month','月間の潜在的な経済効果')} <b>{amount(comparison?.grossPotentialRp)}</b></div>
      <details><summary>{t('Net monthly value','月間純効果')}</summary>
        <p>{t('Enter both amounts to calculate net value. Use zero for a known zero.',
          '月間純効果を計算するには両方の金額を入力してください。金額がゼロと分かっている場合は 0 を入力します。')}</p>
        <div className="su-fields">
          {rateField('direct', t('Additional direct savings','重複を除く直接削減額') + ' · ' + perMonth, true)}
          {rateField('recurring', t('Additional recurring costs','追加の経常費用') + ' · ' + perMonth, true)}
          {rateField('investment', t('One-time investment','初期投資額') + ' · ' + currency, true)}
        </div>
        <div className="row">{t('Net monthly value','月間純効果')} <b>{amount(comparison?.netMonthlyRp)}</b></div>
        <div className="row">{t('Payback scenario','投資回収シナリオ')} <b>{number(comparison?.paybackMonths,t('months','か月'))}</b></div>
      </details>
      <small className="su-ref">{currencyNote}</small>
    </section>
    <section className="su-card su-pad">
      <h2>{t('Ideal cantilever bench','片持ち梁の理論計算')}</h2>
      <p>{t('Separate example for a rectangular, linearly elastic strip with one fixed end and a transverse tip load.',
        '一端を固定した矩形断面の梁に、自由端で横荷重を加える独立した線形弾性モデルです。')}</p>
      <div className="su-fields">
        {beamField('lengthMm', t('Free length','片持ち長さ') + ' · mm')}
        {beamField('bMm', t('Width','幅') + ' · mm')}
        {beamField('hMm', t('Thickness in bending direction','曲げ方向の厚さ') + ' · mm')}
        {beamField('forceN', t('Tip load','先端荷重') + ' · N')}
        {beamField('modulusMPa', t('Elastic modulus','縦弾性係数') + ' · MPa')}
      </div>
      <div className="row">{t('Second moment of area','断面二次モーメント')} <b>{number(mechanics.inertiaMm4,'mm⁴')}</b></div>
      <div className="row">{t('Tip deflection','先端たわみ')} <b>{number(mechanics.deflectionMm,'mm')}</b></div>
      <div className="row">{t('Maximum bending stress','最大曲げ応力')} <b>{number(mechanics.stressMPa,'MPa')}</b></div>
    </section>
  </>
}
