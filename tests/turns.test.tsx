import { expect, test } from 'claude-code/testing'

import { pointerRows } from '../hooks/sections/turns-pointer'
import { PANE } from './kit'
import type { Dollar } from './kit'
import { engine, runStep, step } from './live'

const HINT = /^Point at a turn/

/** `n` finished main turns, each 10 seconds and $0.50 more than the clock and the cost before it. */
const session = async ($: Dollar, state: ReturnType<typeof engine>['state'], n: number) => {
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  for (let i = 1; i <= n; i++) await turn($, state, i)
}

const turn = async ($: Dollar, state: ReturnType<typeof engine>['state'], i: number) => {
  await $.turn.start({ text: 'hi', turnId: `t${i}` })
  await runStep($, `t${i}`)
  state.now += 10_000
  state.cost += 0.5
  await $.turn.complete({ turnId: `t${i}`, answer: 'done', reason: 'answer', messages: [], durationMs: 10_000 } as never)
}

// With 100 cells over a chart 328px wide, 16 slots share the 294px right of the gutter: the newest column ends at cell 100.
const SLOT = (294 / 328 / 16) * 100
const cellOf = (fromRight: number) => 100 - (fromRight + 0.5) * SLOT
const at = (fromRight: number) => ({ x: Math.floor(cellOf(fromRight)), y: 1, fine: { x: cellOf(fromRight), y: 1 } })

test('on desktop the pointer names a turn, and a drag adds turns up', async ($, on) => {
  const { state } = engine(on)
  step(on)
  await session($, state, 4)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.resize({ columns: 100, rows: 5, in: 'turns-pointer' })
  expect(await ui.find({ type: 'Text', text: HINT, in: 'turns-pointer' })).toBeDefined()

  await ui.pointer({ type: 'move', ...at(0) })
  expect((await ui.find({ type: 'Text', text: /^Turn 4 · 10s · \$0\.50/, in: 'turns-pointer' }))).toBeDefined()
  await ui.pointer({ type: 'leave', x: 0, y: 0 })
  expect(await ui.find({ type: 'Text', text: HINT, in: 'turns-pointer' })).toBeDefined()

  await ui.pointer({ type: 'down', button: 'left', ...at(3) })
  await ui.pointer({ type: 'move', button: 'left', ...at(1) })
  await ui.pointer({ type: 'up', button: 'left', ...at(1) })
  await ui.pointer({ type: 'leave', x: 0, y: 0 })
  expect(await ui.find({ type: 'Text', text: /^Turns 1 to 3 · 30s · .*avg 10s$/, in: 'turns-pointer' })).toBeDefined()

  await ui.pointer({ type: 'down', button: 'left', ...at(0) })
  await ui.pointer({ type: 'up', button: 'left', ...at(0) })
  expect(await ui.find({ type: 'Text', text: /^Turns \d/, in: 'turns-pointer' })).toBeUndefined()
  await ui.unmount()
})

const round = (n = 0) => Math.round(n * 100) / 100
type Drawn = { type?: string; props?: Record<string, unknown>; children?: Drawn[] }
const boxes = (n: Drawn): Drawn[] => [n, ...(Array.isArray(n.children) ? n.children.flatMap(c => (c && typeof c === 'object' ? boxes(c) : [])) : [])].filter(b => b.type === 'Box')

test('the crosshair and the range stand on the bars they name', async ($, on) => {
  const { state } = engine(on)
  step(on)
  await session($, state, 4)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.resize({ columns: 100, rows: 5, in: 'turns-pointer' })
  const placed = async (color: string) =>
    boxes((await ui.drawn({ in: 'turns-pointer' })) as unknown as Drawn)
      .filter(b => b.props?.backgroundColor === color && Number(b.props.height) > 1)
      .map(b => ({ left: Number(b.props?.left), right: Number(b.props?.left) + Number(b.props?.width) }))
  await ui.pointer({ type: 'move', ...at(1) })
  const bars = (await placed('#58a6ff')).sort((a, b) => a.left - b.left)
  // Four bars and the crosshair, which stands in the middle of the third.
  expect(bars).toHaveLength(5)
  const line = bars.find(b => b.right - b.left < 0.2)
  const bar = bars.filter(b => b !== line)[2]
  expect(round(((line?.left ?? 0) + (line?.right ?? 0)) / 2)).toBe(round(((bar?.left ?? 0) + (bar?.right ?? 0)) / 2))

  await ui.pointer({ type: 'down', button: 'left', ...at(2) })
  await ui.pointer({ type: 'move', button: 'left', ...at(1) })
  const [range] = await placed('promptBorder')
  expect(round(range?.left)).toBe(round(100 - 3 * SLOT))
  expect(round(range?.right)).toBe(round(100 - SLOT))
  await ui.unmount()
})

// In the desktop app a Client, or a Box in one, whose height is a percentage fell to the height of its text; this kit lays it out in full.
test('the desktop chart has every size in cells', async ($, on) => {
  const { state } = engine(on)
  step(on)
  await session($, state, 4)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(typeof (await ui.find({ type: 'Client' }))?.props.height).toBe('number')
  await ui.pointer({ type: 'move', ...at(0) })
  for (const b of boxes((await ui.drawn({ in: 'turns-pointer' })) as unknown as Drawn)) {
    for (const size of [b.props?.width, b.props?.height]) if (size !== undefined) expect(typeof size).toBe('number')
  }
  await ui.unmount()
})

test('a drag ends where the button comes up, and a lost release ends it too', async ($, on) => {
  const { state } = engine(on)
  step(on)
  await session($, state, 4)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.resize({ columns: 100, rows: 5, in: 'turns-pointer' })
  const range = (text: RegExp) => ui.find({ type: 'Text', text, in: 'turns-pointer' })

  // The last move stood on turn 2, and the button came up on turn 3.
  await ui.pointer({ type: 'down', button: 'left', ...at(3) })
  await ui.pointer({ type: 'move', button: 'left', ...at(2) })
  await ui.pointer({ type: 'up', button: 'left', ...at(1) })
  await ui.pointer({ type: 'leave', x: 0, y: 0 })
  expect(await range(/^Turns 1 to 3 /)).toBeDefined()

  // A drag past the edge goes on while the button is held.
  await ui.pointer({ type: 'down', button: 'left', ...at(3) })
  await ui.pointer({ type: 'move', button: 'left', ...at(2) })
  await ui.pointer({ type: 'leave', x: 0, y: 0 })
  await ui.pointer({ type: 'move', button: 'left', ...at(1) })
  expect(await range(/^Turns 1 to 3 /)).toBeDefined()
  // With no release seen, a move with no button held leaves the range as it was.
  await ui.pointer({ type: 'leave', x: 0, y: 0 })
  await ui.pointer({ type: 'move', ...at(0) })
  expect(await range(/^Turns 1 to 3 /)).toBeDefined()
  await ui.unmount()
})

test('a narrow pane keeps room for the whole readout, and the room depends on the width alone', async ($, on) => {
  expect(pointerRows(100)).toBeLessThan(pointerRows(46))
  expect(pointerRows(46)).toBeLessThan(pointerRows(28))
  const { state } = engine(on)
  step(on)
  await session($, state, 4)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const height = async () => (await ui.find({ type: 'Client' }))?.props.height
  const before = await height()
  await ui.pointer({ type: 'move', ...at(0), in: 'turns-pointer' } as never)
  expect(await height()).toBe(before)
  expect((await ui.find({ type: 'Text', text: /^Point at|^Turn/, in: 'turns-pointer' }))?.props.wrap).toBe('wrap')
  await ui.unmount()
})

test('a selected range keeps its turns when another turn ends', async ($, on) => {
  const { state } = engine(on)
  step(on)
  await session($, state, 4)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.resize({ columns: 100, rows: 5, in: 'turns-pointer' })
  await ui.pointer({ type: 'down', button: 'left', ...at(2) })
  await ui.pointer({ type: 'move', button: 'left', ...at(1) })
  await ui.pointer({ type: 'up', button: 'left', ...at(1) })
  expect(await ui.find({ type: 'Text', text: /^Turns 2 to 3 /, in: 'turns-pointer' })).toBeDefined()
  await turn($, state, 5)
  expect(await ui.find({ type: 'Text', text: /^Turns 2 to 3 /, in: 'turns-pointer' })).toBeDefined()
  await ui.pointer({ type: 'down', button: 'left', ...at(0) })
  expect(await ui.find({ type: 'Text', text: /^Turn 5 /, in: 'turns-pointer' })).toBeDefined()
  await ui.unmount()
})

test('VS Code gets a hover card per turn, and the other surfaces the plain chart', async ($, on) => {
  const { state } = engine(on)
  step(on)
  await session($, state, 3)
  for (const surface of ['vscode', 'mobile', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const cards = await ui.findAll({ type: 'Text', text: /^Turn \d+$/ })
    expect(cards.map(c => c.text)).toEqual(surface === 'vscode' ? ['Turn 1', 'Turn 2', 'Turn 3'] : [])
    expect(await ui.find({ type: 'Client' })).toBeUndefined()
    await ui.unmount()
  }
})

test('no turns yet draws the chart alone', async ($, on) => {
  engine(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Client' })).toBeUndefined()
  await ui.unmount()
})
