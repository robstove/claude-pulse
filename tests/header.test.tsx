import { expect, test } from 'claude-code/testing'

import { PULSE_MS } from '../hooks/sections/turns'
import { PANE } from './kit'
import { engine } from './live'

// The pane header: the state word and the dot.

test('the cost per hour divides the session cost by the working time, and shows from one minute of work', async ($, on) => {
  const { state } = engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const caption = async () => {
    const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
    const text = (await pane.find({ type: 'Text', text: /^Session cost/ }))?.text
    await pane.unmount()
    return text
  }
  // The engine's session is ten minutes old, but no turn has worked yet.
  expect(await caption()).toBe('Session cost')
  await $.turn.start({ text: 'hi', turnId: 't1' })
  state.now += 30 * 60_000
  state.cost = 1.5
  await $.turn.complete({ answer: '', durationMs: 30 * 60_000, isAborted: false, turnId: 't1', reason: 'answer' })
  expect(await caption()).toBe('Session cost · $3.00/h worked')
})

test('the pane header dot breathes and rings green while a turn runs, is amber and still when it stalls, and grey between turns', async ($, on) => {
  const { state } = engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const header = async (word: string) => {
    const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const dot = (await pane.findAll({ type: 'Svg' })).find(c => c.props.width === 18)
    const color = (await pane.find({ type: 'Text', text: word }))?.props.color
    await pane.unmount()
    return { alt: dot?.props.alt, source: String(dot?.props.source), color }
  }
  const idle = await header('Idle')
  expect(idle.alt).toBe('Nothing running')
  expect(idle.source).toContain('#8b949e')
  expect(idle.source).not.toContain('class="ring"')
  expect(idle.color).toBeUndefined()
  await $.turn.start({ text: 'hi', turnId: 't1' })
  state.now += 12_000
  const busy = await header('Live')
  expect(busy.alt).toBe('Working · running 12s')
  expect(busy.source).toContain('#3fb950')
  expect(busy.source).toContain('class="ring"')
  expect(busy.source).toContain('class="dot"')
  // The dot moves in step with the strip, and holds still for reduced motion.
  expect(busy.source).toContain(`animation-delay:-${12_000 % PULSE_MS}ms`)
  expect(busy.source).toContain('prefers-reduced-motion: reduce){.dot{animation:none}')
  expect(busy.color).toBe('success')
  // The big number is Claude's working time, which holds the running turn, not the session's wall-clock age.
  const work = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await work.find({ type: 'Text', text: 'Work time' })).toBeDefined()
  expect(await work.find({ type: 'Text', text: '12s' })).toBeDefined()
  expect(await work.find({ type: 'Text', text: /^10m/ })).toBeUndefined()
  await work.unmount()
  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await term.find({ type: 'Text', text: '●' }))?.props.color).toBe('success')
  expect(await term.find({ type: 'Text', text: 'running 12s' })).toBeDefined()
  expect(await term.find({ type: 'Text', text: /^━+$/ })).toBeUndefined()
  await term.unmount()
  state.now += 4 * 60_000
  const stalled = await header('Stalled')
  expect(stalled.source).toContain('#d29922')
  expect(stalled.source).not.toContain('class="ring"')
  expect(stalled.color).toBe('warning')
})
