import { expect, test } from 'claude-code/testing'

import { mergeLimits, shownLimits } from '../hooks/account'
import { EMPTY } from '../hooks/state'
import { PANE } from './kit'
import type { Dollar } from './kit'
import { engine, runStep, step } from './live'

// The rate-limit windows are the account's: one record in the store, which every session on this computer shares.

const MIN = 60_000
const HOUR = 60 * MIN
const iso = (ms: number): string => new Date(ms).toISOString()

const turn = async ($: Dollar, id: string) => {
  await $.turn.start({ text: 'hi', turnId: id })
  await $.turn.complete({ answer: '', durationMs: 1_000, isAborted: false, turnId: id, reason: 'answer' })
}

test("a reading keeps the window's first reading; another reset time, or a fill below the first, starts the window again", () => {
  const read = (pct: number, resetsAt?: string) => [{ kind: 'five_hour', percentUsed: pct, resetsAt }]
  const first = mergeLimits({}, read(10, iso(5 * HOUR)), 0, true)
  expect(first.five_hour).toEqual({ start: { at: 0, pct: 10 }, last: { at: 0, pct: 10 }, resetsAt: iso(5 * HOUR) })
  const later = mergeLimits(first, read(30, iso(5 * HOUR)), 1_000, true)
  expect(later.five_hour).toEqual({ start: { at: 0, pct: 10 }, last: { at: 1_000, pct: 30 }, resetsAt: iso(5 * HOUR) })
  // A later reset time is the next window; an earlier one is another account's.
  expect(mergeLimits(later, read(30, iso(10 * HOUR)), 2_000, true).five_hour?.start).toEqual({ at: 2_000, pct: 30 })
  expect(mergeLimits(later, read(60, iso(2 * HOUR)), 2_000, true).five_hour?.start).toEqual({ at: 2_000, pct: 60 })
  // With no reset time, only a fill below the first reading tells of a reset.
  const bare = mergeLimits({}, read(40), 0, true)
  expect(mergeLimits(bare, read(45), 5_000, true).five_hour?.start).toEqual({ at: 0, pct: 40 })
  expect(mergeLimits(bare, read(3), 5_000, true).five_hour?.start).toEqual({ at: 5_000, pct: 3 })
})

test('a reading that no request brought never replaces a newer one', () => {
  const held = { five_hour: { start: { at: 0, pct: 10 }, last: { at: 9_000, pct: 45 }, resetsAt: iso(5 * HOUR) } }
  const old = [{ kind: 'five_hour', percentUsed: 20, resetsAt: iso(5 * HOUR) }]
  expect(mergeLimits(held, old, 10_000, false)).toEqual(held)
  expect(mergeLimits(held, old, 10_000, true).five_hour?.last).toEqual({ at: 10_000, pct: 20 })
  // A window that has ended, read with no request, is the session's reading from before the reset.
  const ended = [{ kind: 'five_hour', percentUsed: 90, resetsAt: iso(5_000) }]
  expect(mergeLimits(held, ended, 10_000, false)).toEqual(held)
})

test('between turns the larger fill is the later reading, and the next window shows once this session’s has ended', () => {
  const now = 10 * HOUR
  const m = { ...EMPTY, mainTurns: 1 }
  const held = { five_hour: { start: { at: now - 30 * MIN, pct: 10 }, last: { at: now - 2 * MIN, pct: 25 }, resetsAt: iso(now + HOUR) } }
  const live = (pct: number, resetsAt: string) => [{ kind: 'five_hour', percentUsed: pct, resetsAt }]

  const newer = shownLimits(live(30, iso(now + HOUR)), held, m, now)[0]
  expect(newer).toEqual({ limit: live(30, iso(now + HOUR))[0], start: held.five_hour.start, readAt: null, isOthers: false })
  const older = shownLimits(live(20, iso(now + HOUR)), held, m, now)[0]
  expect(older?.limit.percentUsed).toBe(25)
  expect(older?.readAt).toBe(now - 2 * MIN)

  // This session last read the window that ended an hour ago; another session has read the one that follows.
  const next = shownLimits(live(80, iso(now - HOUR)), held, m, now)[0]
  expect(next?.limit).toEqual({ kind: 'five_hour', percentUsed: 25, resetsAt: iso(now + HOUR) })
  // A window of another account, still open, never stands in for this session's own.
  const theirs = shownLimits(live(80, iso(now + 3 * HOUR)), held, m, now)[0]
  expect(theirs).toEqual({ limit: live(80, iso(now + 3 * HOUR))[0], readAt: null, isOthers: false })
})

test("a new session shows the account's windows and their pace before its own first response", async ($, on) => {
  const { state, store } = engine(on)
  const resetsAt = iso(state.now + 2 * HOUR)
  // Another session read the window at 10% half an hour ago, and at 20% twelve minutes ago.
  store.set('limits', { five_hour: { start: { at: state.now - 30 * MIN, pct: 10 }, last: { at: state.now - 12 * MIN, pct: 20 }, resetsAt } })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await pane.find({ type: 'Text', text: /^5-hour: resets in 2h 0m · \+20\.0 pts\/h/ })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: 'Read 12m ago in another session.' })).toBeDefined()
  await pane.unmount()
})

test("a turn's reading joins the shared windows, and the pace runs from their first reading", async ($, on) => {
  const { state, store } = engine(on)
  const resetsAt = iso(state.now + 2 * HOUR)
  const start = { at: state.now - 30 * MIN, pct: 10 }
  store.set('limits', { five_hour: { start, last: { at: state.now - 12 * MIN, pct: 20 }, resetsAt } })
  state.limits = [{ kind: 'five_hour', percentUsed: 25, resetsAt }]
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await turn($, 't1')

  expect(store.get('limits')).toEqual({ five_hour: { start, last: { at: state.now, pct: 25 }, resetsAt } })
  // 15 points in the half hour since another session's first reading, with no 10 minutes of this session's own.
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await pane.find({ type: 'Text', text: /^5-hour: resets in 2h 0m · \+30\.0 pts\/h/ })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: /^Read / })).toBeUndefined()
  await pane.unmount()
})

test("another account's window never shows in place of this session's own, and this session's reading replaces it", async ($, on) => {
  const { state, store } = engine(on)
  const mine = iso(state.now + 2 * HOUR)
  store.set('limits', { five_hour: { start: { at: state.now - 30 * MIN, pct: 80 }, last: { at: state.now - MIN, pct: 90 }, resetsAt: iso(state.now + 4 * HOUR) } })
  state.limits = [{ kind: 'five_hour', percentUsed: 20, resetsAt: mine }]
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await pane.find({ type: 'Text', text: /^5-hour: resets in 2h 0m · pace after 10 min/ })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: /^Read / })).toBeUndefined()
  await pane.unmount()

  await turn($, 't1')
  expect(store.get('limits')).toEqual({ five_hour: { start: { at: state.now, pct: 20 }, last: { at: state.now, pct: 20 }, resetsAt: mine } })
})

test('a window that moves joins the shared windows at once, in a turn or between turns', async ($, on) => {
  const { state, store } = engine(on)
  const resetsAt = iso(state.now + 2 * HOUR)
  const start = { at: state.now - 30 * MIN, pct: 10 }
  store.set('limits', { five_hour: { start, last: { at: state.now - 12 * MIN, pct: 20 }, resetsAt } })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const measure = (changed: ('rateLimits' | 'cost')[]) => $.session.measure({ context: { window: 200_000 }, rateLimits: state.limits, changed })

  // A background agent's request moves the window while the session idles.
  state.limits = [{ kind: 'five_hour', percentUsed: 26, resetsAt }]
  await measure(['rateLimits'])
  expect(store.get('limits')).toEqual({ five_hour: { start, last: { at: state.now, pct: 26 }, resetsAt } })
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await pane.find({ type: 'Text', text: /^5-hour: resets in 2h 0m · \+32\.0 pts\/h/ })).toBeDefined()
  expect(await pane.find({ type: 'Text', text: /^Read / })).toBeUndefined()
  await pane.unmount()

  // A measurement in which no window moved brings no reading.
  state.now += MIN
  await measure(['cost'])
  expect(store.get('limits')).toEqual({ five_hour: { start, last: { at: state.now - MIN, pct: 26 }, resetsAt } })
})

test('a session that ended a turn and reports no window shows none, though the store holds some', async ($, on) => {
  const { state, store } = engine(on)
  const held = { five_hour: { start: { at: state.now - 30 * MIN, pct: 10 }, last: { at: state.now - MIN, pct: 20 }, resetsAt: iso(state.now + 2 * HOUR) } }
  store.set('limits', held)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const before = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await before.find({ type: 'Text', text: 'Limits' })).toBeDefined()
  await before.unmount()

  // An API key reports no window: after its first turn the session shows none, and writes none.
  await turn($, 't1')
  const after = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await after.find({ type: 'Text', text: 'Limits' })).toBeUndefined()
  await after.unmount()
  expect(store.get('limits')).toEqual(held)
})

test('an idle session says how old its reading is, and a running turn that has had a response does not', async ($, on) => {
  const { state } = engine(on)
  step(on)
  state.limits = [{ kind: 'five_hour', percentUsed: 30, resetsAt: iso(state.now + 2 * HOUR) }]
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await turn($, 't1')
  const note = async () => {
    const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
    const text = (await pane.find({ type: 'Text', text: /^Read / }))?.text
    await pane.unmount()
    return text
  }
  expect(await note()).toBeUndefined()

  state.now += 12 * MIN
  expect(await note()).toBe('Read 12m ago.')

  await $.turn.start({ text: 'hi', turnId: 't2' })
  await runStep($, 't2')
  expect(await note()).toBeUndefined()
})

test('a store value of another shape holds no window', async ($, on) => {
  const { state, store } = engine(on)
  store.set('limits', { five_hour: { start: { at: 'soon' }, last: null }, seven_day: 7 })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await pane.find({ type: 'Text', text: 'Limits' })).toBeUndefined()
  await pane.unmount()

  state.limits = [{ kind: 'five_hour', percentUsed: 30 }]
  await turn($, 't1')
  expect(store.get('limits')).toEqual({ five_hour: { start: { at: state.now, pct: 30 }, last: { at: state.now, pct: 30 } } })
})
