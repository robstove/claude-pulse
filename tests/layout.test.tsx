import type { BoxProps, ElementConstructor, SvgProps, TextProps } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { agents } from '../hooks/sections/agents'
import { files } from '../hooks/sections/files'
import { modelLabel, models } from '../hooks/sections/models'
import { tools } from '../hooks/sections/tools'
import { makeUi } from '../hooks/sections/ui'
import type { PaneData, Section } from '../hooks/sections/ui'
import { EMPTY, EMPTY_TOOL } from '../hooks/state'

// How the sections hold up with more, longer, or narrower content than a made-up session has.

const model = { turns: 100, mainTurns: 100, ms: 5_700_000, inputTokens: 1, outputTokens: 999_900, cacheReadTokens: 9_000_000, cacheWriteTokens: 90_000 }
const crowded = {
  ...EMPTY,
  byTool: Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`mcp__server__a_very_long_tool_name_${i}`, { ...EMPTY_TOOL, count: 100, errors: i === 0 ? 1 : 0, ms: 900_000 / (i + 1) }])),
  files: Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`/app/f${i}.ts`, i + 1])),
  models: { 'claude-opus-5-6': model, 'claude-haiku-4-5-20251001': { ...model, mainTurns: 0 } },
  agents: Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`type${i}`, { spawns: 1, ms: 1_000, inputTokens: 1, outputTokens: 1, model: 'claude-haiku-5-5' }])),
}

/** A section's tree as text, drawn for a pane `columns` wide. */
const drawn = (section: Section, columns: number, m: object = crowded): string => {
  const kit = {
    Box: 'Box' as unknown as ElementConstructor<BoxProps>,
    Text: 'Text' as unknown as ElementConstructor<TextProps>,
    Svg: 'Svg' as unknown as ElementConstructor<SvgProps>,
  }
  return JSON.stringify(section(makeUi(kit, columns), { m, rows: 40 } as unknown as PaneData)).replaceAll('\\"', '"')
}

test('a list that leaves entries out says how many', async () => {
  expect(drawn(tools, 46)).toContain('and 4 more tools')
  expect(drawn(files, 46)).toContain('and 2 more files')
  expect(drawn(agents, 46)).toContain('and 1 more type')
})

test('a tool whose calls were all put to approval draws no time bar', async () => {
  const held = { ...crowded, byTool: { Read: { ...EMPTY_TOOL, count: 2, ms: 500 }, Bash: { ...EMPTY_TOOL, count: 76, waited: 76, waitMs: 9_000 } } }
  const source = drawn(tools, 46, held)
  expect(source).toContain('>approval<')
  expect(source.match(/fill="#58a6ff"/g)).toHaveLength(1)
})

test('no bar has a negative width, and no label runs under its bar, down to the narrowest pane', async () => {
  for (const columns of [20, 28, 46, 90]) {
    for (const section of [tools, models]) {
      const source = drawn(section, columns)
      expect(source).not.toMatch(/width="-/)
      const bars = Math.min(...[...source.matchAll(/<rect x="(\d+)"/g)].map(r => Number(r[1])))
      const labels = [...source.matchAll(/<text x="0"[^>]*>([^<]*)</g)].map(t => t[1] ?? '')
      expect(labels.length).toBeGreaterThan(1)
      expect(Math.max(...labels.map(l => l.length)) * 6.8).toBeLessThan(bars)
    }
  }
})

test('a chart is at least as wide as its slot, so it reaches the right edge', async () => {
  for (const columns of [30, 55, 120]) {
    for (const cell of [7, 7.4, 8]) {
      // The slot is the whole columns and nearly one more.
      expect(makeUi({} as never, columns).px).toBeGreaterThan(columns * cell + cell - 0.1)
    }
  }
})

test('a model name drops its vendor and its release date', async () => {
  expect(modelLabel('claude-haiku-4-5-20251001')).toBe('haiku-4-5')
  expect(modelLabel('claude-opus-5-6')).toBe('opus-5-6')
})

test('the Models figures grow with the pane: output alone, then turns, then the average time', async () => {
  expect(drawn(models, 28)).toContain('>999.9k out<')
  expect(drawn(models, 46)).toContain('>100 turns · 999.9k out<')
  expect(drawn(models, 90)).toContain('>100 turns · avg 57s · 999.9k out<')
})
