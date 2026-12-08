import { expect, test } from 'claude-code/testing'

import { dayKey } from '../hooks/ledger'
import { PANE } from './kit'
import type { Dollar, On } from './kit'
import { engine } from './live'

// The daily budget: its share in the History section, and nothing above the prompt.

const BAND = {
  plugin: 'pulse',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 60, scroll: { offset: 0, bodyRows: 9 }, view: {} },
} as const

// The engine beneath Pulse draws this word above the prompt, so a band that Pulse leaves alone shows it.
const engineBand = (on: On) =>
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>none</Text>
  })

const spend = async ($: Dollar, state: { cost: number }, id: string, cost: number) => {
  await $.turn.start({ text: 'hi', turnId: id })
  state.cost = cost
  await $.turn.complete({ answer: '', durationMs: 1_000, isAborted: false, turnId: id, reason: 'answer' })
}

/** The History caption's text and color, or undefined when it shows no share. */
const caption = async ($: Dollar) => {
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const text = await pane.find({ type: 'Text', text: /of the daily budget/ })
  await pane.unmount()
  return text === undefined ? undefined : { text: text.text, color: text.props.color }
}

/** The markup of the History chart. */
const historyChart = async ($: Dollar) => {
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const chart = (await pane.findAll({ type: 'Svg' })).find(c => String(c.props.alt).startsWith('Cost per day'))
  await pane.unmount()
  return String(chart?.props.source)
}

test('History shows the share of the daily budget from 80%, red at 100%, and nothing shows above the prompt', { options: { dailyBudgetUsd: 1 } }, async ($, on) => {
  const { state, toasts, afters } = engine(on)
  engineBand(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  // A redraw waits for one second past the next local midnight, so an idle session's History moves to the new day.
  const d = new Date(state.now)
  expect(afters).toContain(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 1).getTime() - state.now)
  await spend($, state, 't1', 1.0)
  expect(await caption($)).toBeUndefined()
  await spend($, state, 't2', 1.4)
  expect(await caption($)).toEqual({ text: 'Today is at 90% of the daily budget.', color: 'warning' })
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await pane.find({ type: 'Text', text: /^today \$0\.90 of \$1\.00 · 7 days/ })).toBeDefined()
  await pane.unmount()
  // The chart names the days it covers. Its budget line waits for a day that reaches the budget, so the columns keep their height.
  expect(await historyChart($)).toContain('>today</text>')
  expect(await historyChart($)).not.toContain('stroke-dasharray')
  await spend($, state, 't3', 1.7)
  expect((await caption($))?.color).toBe('error')
  expect(await historyChart($)).toContain('stroke-dasharray')
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await band.find({ type: 'Text', text: 'none' })).toBeDefined()
  expect(await band.find({ type: 'Text', text: /budget/ })).toBeUndefined()
  await band.unmount()
  expect(toasts).toEqual([])
})

test('the budget marks of older versions are deleted at session start', { options: { dailyBudgetUsd: 1 } }, async ($, on) => {
  const { state, store } = engine(on)
  store.set('budget', { day: dayKey(state.now), level: 1, budget: 1 })
  store.set('budgetHidden', { day: dayKey(state.now), level: 1, budget: 1 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(store.has('budget')).toBe(false)
  expect(store.has('budgetHidden')).toBe(false)
})
