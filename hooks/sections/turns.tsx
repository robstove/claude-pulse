import type { Metrics, TurnRecord } from '../../types'
import { FONT, HEX, SMALL_PX, TEXT_PX, esc, fmtMs, fmtNum, fmtUsd, plural, sparkline, svg } from '../charts'
import { cut, toolLabel } from '../label'
import { pointerRows } from './turns-pointer'
import type { TurnPoint } from './turns-pointer'
import type { LiveStep, LiveTurn, Section, Ui } from './ui'

const GUTTER = 34

/** Where the turn columns stand in a chart `w` wide: one slot each, the newest at the right edge. The desktop's own drawing and the hover cards use it too. */
const columnsOf = (w: number, count: number): { start: number; slot: number } => {
  const slot = (w - GUTTER) / Math.max(count, 16)
  return { start: w - count * slot, slot }
}

const timeHex = (t: { ms: number; isAborted: boolean }): string => (t.isAborted ? HEX.bad : t.ms >= 180_000 ? HEX.warn : HEX.accent)
// Box colors take no opacity: the running turn's faded bar, and the stub of a turn with no cost.
const LIVE_HEX = '#3f6ea5'
const STUB_HEX = '#5a626b'

/** Turn time over cost per turn on one x-axis, newest at the right; a turn of unknown cost draws a stub to keep the column. */
const turnsSvg = (w: number, done: readonly TurnRecord[], live: LiveTurn | null): string => {
  // The running turn draws as one more column, faded, with no cost yet.
  const turns: readonly TurnRecord[] = live
    ? [...done, { ms: live.ms, inputTokens: 0, outputTokens: 0, costUsd: null, contextPct: null, toolCalls: live.toolCalls, isAborted: false, reason: '' }]
    : done
  const gutter = GUTTER
  const timeH = 40
  const costH = 16
  const gap = 8
  const h = timeH + gap + costH
  const label = (y: number, text: string) => `<text x="0" y="${y}" fill="${HEX.muted}" font-size="${SMALL_PX}" ${FONT}>${text}</text>`
  // Each lane has its own baseline and its bars grow up from it, so no bar reads as a negative value.
  const rule = (y: number) => `<line x1="${gutter}" x2="${w}" y1="${y - 0.5}" y2="${y - 0.5}" stroke="${HEX.rule}"/>`
  const frame = label(timeH - 2, 'Time') + label(h - 2, 'Cost') + rule(timeH) + rule(h)
  if (turns.length === 0) {
    return svg(w, h, frame + `<text x="${gutter}" y="${timeH - 8}" fill="${HEX.muted}" font-size="${TEXT_PX}" ${FONT}>No turns yet</text>`)
  }
  const { start, slot } = columnsOf(w, turns.length)
  const bw = Math.max(3, Math.min(14, slot - 3))
  const maxMs = Math.max(1, ...turns.map(t => t.ms))
  const maxCost = Math.max(0, ...turns.map(t => t.costUsd ?? 0))
  const cols = turns.map((t, i) => {
    const x = start + i * slot + (slot - bw) / 2
    const th = Math.max(2, (t.ms / maxMs) * (timeH - 4))
    const timeFill = timeHex(t)
    const ch = t.costUsd === null || maxCost === 0 ? 2 : Math.max(2, (t.costUsd / maxCost) * costH)
    const costFill = t.costUsd === null ? HEX.track : HEX.cost
    const isLive = live !== null && i === turns.length - 1
    return (
      `<g${isLive ? ' opacity="0.55"' : ''}>` +
      `<rect x="${x.toFixed(1)}" y="${(timeH - 1 - th).toFixed(1)}" width="${bw.toFixed(1)}" height="${th.toFixed(1)}" rx="1.5" fill="${timeFill}"/>` +
      `<rect x="${x.toFixed(1)}" y="${(h - 1 - ch).toFixed(1)}" width="${bw.toFixed(1)}" height="${ch.toFixed(1)}" rx="1.5" fill="${costFill}"/></g>`
    )
  })
  return svg(w, h, frame + cols.join(''))
}

const ENDS: Readonly<Record<string, string>> = { aborted: 'interrupted', error: 'API error', refusal: 'refused' }

/** Each column of the chart, oldest first, as the desktop chart draws it and the hover cards tell it. */
export const turnPoints = (m: Metrics, live: LiveTurn | null): TurnPoint[] => {
  const first = m.mainTurns - m.turns.length + 1
  const maxMs = Math.max(1, live?.ms ?? 0, ...m.turns.map(t => t.ms))
  const maxUsd = Math.max(0, ...m.turns.map(t => t.costUsd ?? 0))
  const points = m.turns.map((t, i) => ({
    turn: first + i,
    ms: t.ms,
    usd: t.costUsd,
    calls: t.toolCalls,
    time: t.ms / maxMs,
    timeColor: timeHex(t),
    cost: t.costUsd === null || maxUsd === 0 ? 0 : t.costUsd / maxUsd,
    costColor: t.costUsd === null ? STUB_HEX : HEX.cost,
    details: [
      t.costUsd === null ? fmtMs(t.ms) : `${fmtMs(t.ms)} · ${fmtUsd(t.costUsd)}`,
      plural(t.toolCalls, 'call'),
      `${fmtNum(t.inputTokens)} in · ${fmtNum(t.outputTokens)} out`,
      ENDS[t.reason],
    ].filter(d => d !== undefined),
  }))
  return live === null
    ? points
    : [
        ...points,
        {
          turn: m.mainTurns + 1,
          ms: live.ms,
          usd: null,
          calls: live.toolCalls,
          time: live.ms / maxMs,
          timeColor: LIVE_HEX,
          cost: 0,
          costColor: STUB_HEX,
          details: [`running ${wholeSeconds(live.ms)}`, plural(live.toolCalls, 'call')],
        },
      ]
}

const CARD_COLUMNS = 26

/** The chart of time and cost per turn. On desktop a surface module draws it and follows the pointer; VS Code, which runs none, gets a card per column. */
const turnsChart = (ui: Ui, m: Metrics, live: LiveTurn | null) => {
  const { Box, Text, Client } = ui
  const chart = ui.chart(turnsSvg(ui.px, m.turns, live), `Turn time and cost, last ${fmtMs(m.lastTurnMs)}`)
  const points = turnPoints(m, live)
  if (points.length === 0) return chart
  const { start, slot } = columnsOf(ui.px, points.length)
  if (Client)
    return (
      <Client
        key="turns-pointer"
        module="./turns-pointer.tsx"
        props={{ points, gutter: GUTTER / ui.px, start: start / ui.px, slot: slot / ui.px, columns: ui.columns }}
        width="100%"
        height={pointerRows(ui.columns)}
      />
    )
  if (!ui.hasHoverCards) return chart
  return (
    <Box flexDirection="column">
      {chart}
      <Box position="absolute" top={0} left={0} right={0} bottom={0} flexDirection="row">
        {/* A percentage width must be whole, so the columns share the row by the chart's own measures instead. */}
        <Box flexGrow={start} />
        {points.map((p, i) => (
          <Box key={`turn-${p.turn}`} flexGrow={slot} height="100%">
            <Box
              position="absolute"
              top={0.5}
              {...(i < points.length / 2 ? { left: 1.5 } : { right: 1.5 })}
              width={CARD_COLUMNS}
              display="none"
              hover={{ display: 'flex' }}
              flexDirection="column"
              borderStyle="round"
              backgroundColor="userMessageBackground"
              paddingX={1}
            >
              <Text size="caption" weight="semibold">
                {`Turn ${p.turn}`}
              </Text>
              {p.details.map(d => (
                <Text size="caption" tabular>
                  {d}
                </Text>
              ))}
            </Box>
          </Box>
        ))}
      </Box>
    </Box>
  )
}

/** One line on model requests: per turn, first-token time, stream speed, effort, server tools, and cut-off replies. */
const requestsLine = (ui: Ui, m: Metrics) => {
  const s = m.steps
  if (s.count === 0) return null
  const counted = m.turns.filter(t => t.steps !== undefined)
  const perTurn = counted.length > 0 ? counted.reduce((a, t) => a + (t.steps ?? 0), 0) / counted.length : null
  const bits = [
    perTurn !== null ? `${perTurn.toFixed(1)} requests a turn` : plural(s.count, 'request'),
    s.firstTokenN > 0 ? `first token ${fmtMs(s.firstTokenMs / s.firstTokenN)}` : null,
    s.streamMs > 0 ? `${Math.round(s.streamOutput / (s.streamMs / 1000))} tok/s` : null,
    s.effort ? `effort ${s.effort}` : null,
    ...Object.entries(s.serverTools).map(([n, c]) => `${n} ${c}×`),
  ].filter(b => b !== null)
  const cut = s.stopReasons.max_tokens ?? 0
  return (
    <ui.Box flexDirection="column">
      {ui.caption(bits.join(' · '))}
      {cut > 0 && ui.caption(`${plural(cut, 'reply', 'replies')} hit the output token limit`, 'warning')}
    </ui.Box>
  )
}

// A turn quiet this long shows its quiet time; it turns amber past the stallMinutes option.
const QUIET_SHOW_MS = 30_000

// One sweep of the shimmer over the running step. Its phase comes from the turn's time, so the redraw each tick does not restart it.
export const PULSE_MS = 1600

/** The animation phase of a turn `ms` long: every motion in the pane takes it, so they move in step and a redraw restarts none. */
export const phase = (ms: number): string => `animation-delay:-${Math.round(ms % PULSE_MS)}ms`

/** A white sheen that fades in and out across its width, as a gradient with this id. */
const shineDef = (id: string): string =>
  `<linearGradient id="${id}"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".55"/>` +
  `<stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`

/** The CSS for class `cls`: a sheen `gw` wide that sweeps across a slot `to` wide, once a pulse. */
export const sweepCss = (cls: string, gw: number, to: number, ms: number): string =>
  `@keyframes ${cls}{from{transform:translateX(-${gw.toFixed(0)}px)}to{transform:translateX(${to.toFixed(0)}px)}}` +
  `.${cls}{animation:${cls} ${PULSE_MS}ms cubic-bezier(.65,0,.35,1) infinite;${phase(ms)}}`

/** The CSS that stops and hides these classes' motion for a person who asks for reduced motion. */
export const stillWhenReduced = (selectors: string): string => `@media (prefers-reduced-motion: reduce){${selectors}{animation:none;opacity:0}}`

const STEP_COLOR = { request: HEX.accent, tool: HEX.muted, compact: HEX.cost } as const

/** A running time in whole seconds, never under one, so a clock that redraws each second shows no milliseconds. */
export const wholeSeconds = (ms: number): string => fmtMs(Math.max(1000, Math.floor(ms / 1000) * 1000))

/** What the running turn does now: its newest open step and how long it has run, or how long it went quiet past the limit. */
export const liveStatus = (live: LiveTurn): { open: LiveStep | undefined; stalled: boolean; now: string; counts: string } => {
  const open = live.steps.filter(s => s.toMs === null).at(-1)
  // A call put to a permission decision may wait on the person or run once decided, and in auto mode nearly every call that
  // writes is put to the classifier: it shows as running, and never as a stall, since its wait may be the person's.
  const waiting = open?.waits === true
  const stalled = !waiting && live.stallMs > 0 && live.quietMs >= live.stallMs
  const what = open === undefined ? 'Working' : `${toolLabel(open.name)}${open.detail !== '' ? ` · ${cut(open.detail, 40)}` : ''}`
  const since = open === undefined ? Math.max(0, ...live.steps.map(s => s.toMs ?? 0)) : open.fromMs
  const quiet = !waiting && live.quietMs >= QUIET_SHOW_MS ? ` · quiet ${wholeSeconds(live.quietMs)}` : ''
  const now = stalled ? `${what} · quiet ${wholeSeconds(live.quietMs)}` : `${what} · running ${wholeSeconds(live.ms - since)}${quiet}`
  const requests = live.steps.filter(s => s.kind === 'request').length
  const calls = live.steps.filter(s => s.kind === 'tool').length
  return { open, stalled, now, counts: `${plural(requests, 'request')} · ${plural(calls, 'call')}` }
}

// The running turn on its own time axis: requests blue, tool calls grey, compactions purple. The open step is green with a
// shimmer and a pulsing dot; past the stall limit it is amber and still, so motion means work.
// Between turns (`idleText` given) it shows the last turn's steps faded, with a grey still dot, in the same space, so nothing below moves.
// The line that names the turn stands above the bar: under the section's heading, a bar with its name below it read as all the turns.
export const stripSvg = (w: number, live: LiveTurn, idleText?: string): string => {
  const idle = idleText !== undefined
  const status = liveStatus(live)
  const { open, stalled, counts } = status
  const now = idleText ?? status.now
  const still = idle || stalled
  const total = Math.max(1, live.ms)
  const h = 38
  // The dot's ring grows to 10px around it, so this far down the top edge cuts off only its faintest end.
  const dotY = 10
  const barY = h - 14
  const x = (ms: number) => (Math.min(ms, total) / total) * w
  // Running is green, the pane's healthy colour: an orange step read as a failure beside the red of failed calls.
  const color = idle ? HEX.muted : stalled ? HEX.warn : HEX.ok
  const closed = live.steps
    .filter(s => s !== open)
    .map(s => {
      const x0 = x(s.fromMs)
      const width = Math.max(2, x(s.toMs ?? total) - x0 - 1)
      const fill = s.toMs === null ? color : STEP_COLOR[s.kind]
      return `<rect x="${x0.toFixed(1)}" y="${barY + 3}" width="${width.toFixed(1)}" height="8" rx="2" fill="${fill}"${idle ? ' opacity="0.45"' : ''}/>`
    })
  let current = ''
  if (open !== undefined) {
    const x0 = x(open.fromMs)
    const ow = Math.max(4, w - x0)
    const gw = Math.max(16, ow * 0.45)
    current =
      `<clipPath id="now"><rect x="${x0.toFixed(1)}" y="${barY}" width="${ow.toFixed(1)}" height="14" rx="3"/></clipPath>` +
      `<rect x="${x0.toFixed(1)}" y="${barY}" width="${ow.toFixed(1)}" height="14" rx="3" fill="${color}"/>` +
      (still
        ? ''
        : `<style>${sweepCss('sweep', gw, ow, live.ms)}</style>` +
          `<g clip-path="url(#now)"><rect class="sweep" x="${x0.toFixed(1)}" y="${barY}" width="${gw.toFixed(1)}" height="14" fill="url(#shine)"/></g>`)
  }
  const dot = still
    ? `<circle cx="4" cy="${dotY}" r="4" fill="${color}"/>`
    : `<style>@keyframes ring{from{transform:scale(1);opacity:.6}to{transform:scale(2.6);opacity:0}}` +
      `.ring{transform-box:fill-box;transform-origin:center;animation:ring ${PULSE_MS}ms cubic-bezier(.16,1,.3,1) infinite;${phase(live.ms)}}` +
      `${stillWhenReduced('.ring,.sweep')}</style>` +
      `<circle class="ring" cx="4" cy="${dotY}" r="4" fill="${color}"/><circle cx="4" cy="${dotY}" r="4" fill="${color}"/>`
  return svg(
    w,
    h,
    `<defs>${shineDef('shine')}</defs>` +
      `<rect y="${barY}" width="${w}" height="14" rx="3" fill="${HEX.track}"/>` +
      // The open step first: a step that ended while it ran draws over it.
      current +
      closed.join('') +
      dot +
      `<text x="14" y="${dotY + 4}" fill="${color}" font-size="${TEXT_PX}" font-weight="600" ${FONT}>${esc(now)}</text>` +
      (live.steps.length > 0 || !idle
        ? `<text x="${w}" y="${dotY + 4}" text-anchor="end" fill="${HEX.muted}" font-size="${TEXT_PX}" font-variant-numeric="tabular-nums" ${FONT}>${esc(counts)}</text>`
        : ''),
  )
}

/** The running turn's strip, or between turns the last one's, still; a line where the surface draws no charts. */
const liveStrip = (ui: Ui, live: LiveTurn | null, last: { ms: number; steps: LiveStep[] } | null, m: Metrics) => {
  if (live === null) {
    const past: LiveTurn = { ms: last?.ms ?? 0, toolCalls: 0, steps: last?.steps ?? [], quietMs: 0, stallMs: 0 }
    // The turn's own duration, as the header shows it, not the hook's clock readings; its cost when it is known.
    const cost = m.turns.at(-1)?.costUsd ?? null
    // The header already says Idle, so the strip names only the last turn; a turn with no steps (/compact) still counts.
    const idle = m.mainTurns > 0 ? `Last turn ${fmtMs(m.lastTurnMs)}${cost !== null ? ` · ${fmtUsd(cost)}` : ''}` : 'No turn yet'
    const line = past.steps.length > 0 ? `${idle} · ${liveStatus(past).counts}` : idle
    return ui.Svg ? ui.chart(stripSvg(ui.px, past, idle), line) : ui.caption(line)
  }
  if (ui.Svg) return ui.chart(stripSvg(ui.px, live), `Running turn: ${liveStatus(live).now}`)
  const { stalled, now, counts } = liveStatus(live)
  return ui.caption(`${now} · ${counts}`, stalled ? 'warning' : undefined)
}

// The last turn's tool time names this many tools.
const TOP_TOOLS = 3

/** Between turns, the tools that took the most time in the last turn, with their call counts; calls put to approval are left
 * out, because their time may be the person's. Parallel calls each count their own time. */
export const toolTimeText = (steps: readonly LiveStep[]): string | null => {
  const by = new Map<string, { ms: number; n: number }>()
  for (const s of steps) {
    if (s.kind !== 'tool' || s.waits || s.toMs === null) continue
    const name = toolLabel(s.name)
    const t = by.get(name) ?? { ms: 0, n: 0 }
    by.set(name, { ms: t.ms + (s.toMs - s.fromMs), n: t.n + 1 })
  }
  const top = [...by.entries()].sort((a, b) => b[1].ms - a[1].ms).slice(0, TOP_TOOLS)
  return top.length === 0 ? null : `Tool time: ${top.map(([name, t]) => `${name} ${fmtMs(t.ms)}${t.n > 1 ? ` (${t.n})` : ''}`).join(' · ')}`
}

const toolTimeLine = (ui: Ui, live: LiveTurn | null, last: { steps: LiveStep[] } | null) => {
  const text = live === null && last !== null ? toolTimeText(last.steps) : null
  return text === null ? null : ui.caption(text)
}

/** Main turns that did not end with an answer, in red; nothing when every turn answered. */
const endsLine = (ui: Ui, m: Metrics) => {
  const r = m.endReasons
  const bits = [r.aborted ? `${r.aborted} interrupted` : null, r.error ? plural(r.error, 'API error') : null, r.refusal ? `${r.refusal} refused` : null].filter(
    b => b !== null,
  )
  return bits.length > 0 ? ui.caption(bits.join(' · '), 'error') : null
}

/** Time and cost per turn, the running turn, model requests, and the turns that did not answer. */
export const turns: Section = (ui, { m, live, lastTurn }) => {
  const { Text } = ui
  const avgMs = m.mainTurns > 0 ? m.turnMsTotal / m.mainTurns : 0
  const costPending = m.turns.length > 0 && m.turns.every(t => t.costUsd === null)
  return ui.section(
    'Turns',
    // The pane's header shows the running time beside its dot, so this line keeps the summary at all times.
    m.mainTurns === 0
      ? 'none yet'
      : `${plural(m.mainTurns, 'turn')}${m.agentTurns > 0 ? ` + ${m.agentTurns} subagent` : ''} · avg ${fmtMs(avgMs)} · max ${fmtMs(m.longestTurnMs)}`,
    [
      liveStrip(ui, live, lastTurn, m),
      toolTimeLine(ui, live, lastTurn),
      ui.Svg ? (
        turnsChart(ui, m, live)
      ) : (
        <Text color="suggestion">{sparkline([...m.turns.map(t => t.ms), ...(live ? [live.ms] : [])].slice(-ui.cells)) || 'No turns yet'}</Text>
      ),
      costPending && ui.caption('Cost per turn shows from the next turn.'),
      requestsLine(ui, m),
      endsLine(ui, m),
    ],
  )
}
