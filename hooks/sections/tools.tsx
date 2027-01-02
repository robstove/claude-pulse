import type { Metrics, ToolStat } from '../../types'
import { FONT, HEX, TEXT_PX, barR, blockBar, esc, fitLabel, fmtMs, labelColW, svg, textW } from '../charts'
import { cut, toolLabel } from '../label'
import type { Section, Ui } from './ui'

const SHOWN = 12

/** One row per tool: total time as the bar, the error share as a red tail, and the count and the time in a column each. */
const toolsSvg = (w: number, tools: readonly [string, ToolStat][]): string => {
  const rowH = 20
  const label = (name: string) => cut(toolLabel(name), 18)
  const labelW = labelColW(tools.map(([name]) => label(name)), w)
  const time = (s: ToolStat) => (s.waited === s.count ? 'approval' : fmtMs(s.ms))
  const timeW = textW(tools.map(([, s]) => time(s))) + 6
  const statW = Math.max(48, timeW + textW(tools.map(([, s]) => `${s.count}×`)))
  const barW = w - labelW - statW - 8
  const max = Math.max(1, ...tools.map(([, s]) => s.ms))
  const rows = tools.map(([name, s], i) => {
    const y = i * rowH
    // A tool with no measured time (each call was put to approval) leaves its track empty.
    const bw = s.ms > 0 ? Math.max(3, (s.ms / max) * barW) : 0
    const errW = s.count > 0 ? (s.errors / s.count) * bw : 0
    const bar = `x="${labelW}" y="${y + 6}" width="${bw.toFixed(1)}" height="8" rx="${barR(bw)}"`
    const stat = (x: number, text: string) =>
      `<text x="${x}" y="${y + 14}" text-anchor="end" fill="${HEX.muted}" font-size="${TEXT_PX}" font-variant-numeric="tabular-nums" ${FONT}>${esc(text)}</text>`
    return (
      `<text x="0" y="${y + 14}" fill="${HEX.muted}" font-size="${TEXT_PX}" ${FONT}>${esc(fitLabel(label(name), labelW))}</text>` +
      `<rect x="${labelW}" y="${y + 6}" width="${barW}" height="8" rx="4" fill="${HEX.track}"/>` +
      (bw > 0 ? `<rect ${bar} fill="${HEX.accent}"/>` : '') +
      (errW > 0
        ? // The bar's own shape cuts the tail, so it stays inside the bar however short that is.
          `<clipPath id="t${i}"><rect ${bar}/></clipPath>` +
          `<rect clip-path="url(#t${i})" x="${(labelW + bw - Math.max(errW, 2)).toFixed(1)}" y="${y + 6}" width="${Math.max(errW, 2).toFixed(1)}" height="8" fill="${HEX.bad}"/>`
        : '') +
      stat(w - timeW, `${s.count}×`) +
      stat(w, time(s))
    )
  })
  return svg(w, Math.max(rowH, tools.length * rowH), rows.join(''))
}

/** Background tasks: how many still run, and those that ended with their time and failures. Empty when there are none. */
const backgroundText = (m: Metrics): string => {
  const running = Object.keys(m.tasks).length
  const done = m.background
  return [
    running > 0 ? `${running} in background` : '',
    done.count > 0 ? `${done.count} background done in ${fmtMs(done.ms)}` : '',
    done.failed > 0 ? `${done.failed} failed` : '',
    done.stopped > 0 ? `${done.stopped} stopped` : '',
  ]
    .filter(Boolean)
    .join(', ')
}

/** The calls that did not simply run: failed in red, refused in amber, then approval waits and background tasks; null when none. */
const statusLine = (ui: Ui, m: Metrics) => {
  const { Text } = ui
  const parts = [
    m.toolErrors > 0 ? { text: `${m.toolErrors} failed`, color: 'error' as const } : null,
    m.toolRefusals > 0 ? { text: `${m.toolRefusals} refused`, color: 'warning' as const } : null,
    m.toolWaited > 0 ? { text: `${m.toolWaited} with approval ${fmtMs(m.toolWaitMs)}` } : null,
    // One phrase, so a background task's "failed" never reads as a tool call's red one.
    backgroundText(m) !== '' ? { text: backgroundText(m) } : null,
  ].filter(p => p !== null)
  if (parts.length === 0) return null
  return (
    <Text size="caption" tabular>
      {parts.map((p, i) => (
        <Text color={'color' in p ? p.color : undefined} dimColor={!('color' in p)}>
          {i > 0 ? ' · ' : ''}
          {p.text}
        </Text>
      ))}
    </Text>
  )
}

// Wide enough for `59m 59s` in the terminal, where a share of the pane was not.
const SLOW_COLUMNS = 7

const slowestLines = (ui: Ui, m: Metrics) => {
  const slow = m.slowest.slice(0, 3)
  if (slow.length === 0) return null
  const { Text, Box } = ui
  return (
    <Box flexDirection="column">
      <Text size="caption" dimColor>
        Slowest calls
      </Text>
      {slow.map(c => (
        <Box flexDirection="row" columnGap="sm">
          <Box width={SLOW_COLUMNS} flexShrink={0}>
            <Text size="caption" tabular>
              {fmtMs(c.ms)}
            </Text>
          </Box>
          <Text size="caption" dimColor>
            {toolLabel(c.tool)}
            {c.background ? ' (background)' : ''}
            {c.label ? ` · ${cut(c.label, 48)}` : ''}
          </Text>
        </Box>
      ))}
    </Box>
  )
}

/** Time per tool with failed, refused, and approval-held calls, the background tasks, and the slowest calls. */
export const tools: Section = (ui, { m, rows }) => {
  const { Text } = ui
  // A tool whose every call was refused ran no call, so it gets no row; the Tools line counts its refusals.
  const list = Object.entries(m.byTool)
    .filter(([, s]) => s.count > 0)
    .sort((a, b) => b[1].ms - a[1].ms || b[1].count - a[1].count)
  const meta = `${m.toolCalls + m.toolRefusals} calls · ${fmtMs(m.toolMsTotal)}`
  const status = statusLine(ui, m)
  if (list.length === 0) {
    return ui.section('Tools', meta, [
      <Text size="caption" dimColor>
        No tool calls yet.
      </Text>,
      status,
    ])
  }
  if (ui.Svg) return ui.section('Tools', meta, [ui.chart(toolsSvg(ui.px, list.slice(0, SHOWN)), `Time per tool, ${list.length} tools`), ui.more(list.length, SHOWN, 'tool'), status, slowestLines(ui, m)])
  const top = list[0]?.[1].ms || 1
  const shown = Math.max(3, rows - 24)
  return ui.section('Tools', meta, [
    ...list.slice(0, shown).map(([name, s]) => (
      <Text>
        <Text dimColor>{toolLabel(name).slice(0, 13).padEnd(14)}</Text>
        <Text color={s.errors > 0 ? 'error' : 'suggestion'}>{blockBar(s.ms / top, 12)[0].padEnd(13)}</Text>
        <Text>
          {s.count}× {s.waited === s.count ? 'approval' : fmtMs(s.ms)}
        </Text>
      </Text>
    )),
    ui.more(list.length, shown, 'tool'),
    status,
    slowestLines(ui, m),
  ])
}
