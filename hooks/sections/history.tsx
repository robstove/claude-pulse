import { FONT, HEX, SMALL_PX, fmtUsd, sparkline, svg } from '../charts'
import { budgetLevel, budgetPercent, fmtBudget } from '../budget'
import { lastDays } from '../ledger'
import { prefs } from '../state'
import type { Section } from './ui'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** A day key such as `2026-11-30` as `Nov 30`. */
const dayLabel = (day: string): string => {
  const [, month = 1, date = 1] = day.split('-').map(Number)
  return `${MONTHS[month - 1] ?? ''} ${date}`
}

/** Cost per day, oldest first, with today's bar in the accent color. The first day and today are named under their columns,
 * so the chart says which days it covers. A dashed line marks the daily budget. */
const historySvg = (w: number, days: readonly [string, number][], today: string, budget: number): string => {
  const plotH = 36
  const h = plotH + 14
  const slot = w / Math.max(1, days.length)
  const bw = Math.max(4, Math.min(18, slot - 4))
  const edge = (slot - bw) / 2
  const max = Math.max(0.01, ...days.map(([, usd]) => usd))
  const barH = (usd: number) => (usd / max) * (plotH - 2)
  const bars = days.map(([day, usd], i) => {
    const bh = usd > 0 ? Math.max(2, barH(usd)) : 1
    const fill = usd === 0 ? HEX.track : day === today ? HEX.accent : HEX.cost
    return `<rect x="${(i * slot + edge).toFixed(1)}" y="${(plotH - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="1.5" fill="${fill}"/>`
  })
  // The line shows only once a day has reached the budget. A budget above every day would need the columns pressed flat to fit.
  const lineY = (plotH - barH(budget)).toFixed(1)
  const line = budget > 0 && budget <= max ? `<line x1="0" x2="${w}" y1="${lineY}" y2="${lineY}" stroke="${HEX.warn}" stroke-dasharray="3 3"/>` : ''
  const name = (x: number, anchor: string, text: string) =>
    `<text x="${x.toFixed(1)}" y="${h - 2}" text-anchor="${anchor}" fill="${HEX.muted}" font-size="${SMALL_PX}" ${FONT}>${text}</text>`
  const names = days.length > 1 ? name(edge, 'start', dayLabel(days[0]?.[0] ?? '')) + name(w - edge, 'end', 'today') : ''
  return svg(w, h, bars.join('') + line + names)
}

/** Cost per day for the last 14 days across all sessions, with today and 7-day totals. */
export const history: Section = (ui, { daily, now }) => {
  const days = lastDays(now, 14).map(d => [d, daily[d] ?? 0] as [string, number])
  const total = (n: number) => days.slice(-n).reduce((s, [, usd]) => s + usd, 0)
  if (total(14) === 0) return null
  const today = days[days.length - 1]?.[0] ?? ''
  const budget = prefs.dailyBudgetUsd
  const level = budgetLevel(total(1), budget)
  return ui.section('History', `today ${fmtUsd(total(1))}${budget > 0 ? ` of ${fmtBudget(budget)}` : ''} · 7 days ${fmtUsd(total(7))}`, [
    ui.Svg ? ui.chart(historySvg(ui.px, days, today, budget), 'Cost per day, last 14 days') : <ui.Text color="suggestion">{sparkline(days.map(([, usd]) => usd))}</ui.Text>,
    level > 0 && ui.caption(`Today is at ${budgetPercent(total(1), budget)}% of the daily budget.`, level >= 1 ? 'error' : 'warning'),
    ui.caption('All sessions, last 14 days.'),
  ])
}
