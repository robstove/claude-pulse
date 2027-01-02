import type { ClientSurface } from 'claude-code'

import { fmtMs, fmtUsd, plural } from '../format'

/** One column of the Turns chart; `details` says it in words, and the figures add up over a range. `time` and `cost` are its bars'
 * heights as shares of their lanes, in the colors beside them. */
export type TurnPoint = {
  turn: number
  ms: number
  usd: number | null
  calls: number
  details: string[]
  time: number
  timeColor: string
  cost: number
  costColor: string
}

export type PointerProps = {
  points: TurnPoint[]
  /** Where the lanes start, where the first column starts, and how wide each column is, as shares of the chart's width. */
  gutter: number
  start: number
  slot: number
  /** The chart's width in cells until the surface reports the region's own. */
  columns: number
}

// The lanes and the readout, in rows of text. The Client gets the sum as its height: in the desktop app a region or a Box sized
// by a percentage fell to the height of its text, so everything here has its place and size in cells.
const TIME_ROWS = 2.4
const LANE_GAP = 0.4
const COST_ROWS = 1
const CHART_ROWS = TIME_ROWS + LANE_GAP + COST_ROWS
// The longest readout, a range with every figure, runs to about this many characters, and a column holds about 1.2 of them.
const READOUT_CHARS = 76
const CHARS_PER_COLUMN = 1.2

/** The region's height in rows: the chart, and as many lines as the longest readout takes in a pane `columns` wide. It depends on
 * the width alone, so pointing at a turn never moves what stands below. */
export const pointerRows = (columns: number): number =>
  CHART_ROWS + 0.3 + 1.1 * Math.min(4, Math.max(1, Math.ceil(READOUT_CHARS / (Math.max(1, columns) * CHARS_PER_COLUMN))))

/** `at` is the turn under the pointer. A range runs from the turn where the drag began, `from`, to `to`: it holds turn numbers
 * and not places, because the columns move left as turns end. */
type State = { at: number | null; from: number | null; to: number | null; isDown: boolean }
const IDLE: State = { at: null, from: null, to: null, isDown: false }

const MARK = '#58a6ff'
const LINE = 0.15
const RULE = 0.06

/** The turns of a range added up; the cost says how many turns it covers when some have none. */
const sumText = (points: readonly TurnPoint[]): string => {
  const known = points.filter(p => p.usd !== null)
  const ms = points.reduce((a, p) => a + p.ms, 0)
  const cost = known.length === 0 ? null : fmtUsd(known.reduce((a, p) => a + (p.usd ?? 0), 0))
  return [
    `Turns ${points[0]?.turn} to ${points.at(-1)?.turn}`,
    fmtMs(ms),
    cost === null || known.length === points.length ? cost : `${cost} for ${known.length} of ${points.length}`,
    plural(points.reduce((a, p) => a + p.calls, 0), 'call'),
    `avg ${fmtMs(ms / points.length)}`,
  ]
    .filter(t => t !== null)
    .join(' · ')
}

/** The Turns chart on desktop, drawn from Boxes so that it hears the pointer: a crosshair on the turn under the pointer, and a dragged range with its totals. A click clears the range. */
export default function TurnsPointer(props: PointerProps, surface: ClientSurface<State>) {
  const { Box, Text } = surface.elements
  if (surface.state === undefined) surface.setState(IDLE)
  // Set again on each call, so the listener reads the columns as they stand now.
  surface.onPointer(p => {
    const s = surface.state ?? IDLE
    const { points, start, slot } = props
    const share = (p.fine?.x ?? p.x + 0.5) / (surface.columns || props.columns)
    const i = Math.floor((share - start) / slot)
    const at = points[i]?.turn ?? null
    // A drag past either end holds the range at the end column.
    const nearest = points[Math.max(0, Math.min(points.length - 1, i))]?.turn ?? null
    // A click leaves no range.
    const ended = (to: number | null): State => (s.from === to ? { at, from: null, to: null, isDown: false } : { ...s, at, to, isDown: false })
    let next: State
    if (p.type === 'leave') next = { ...s, at: null }
    else if (p.type === 'down') next = p.button === 'left' ? { at, from: at, to: at, isDown: at !== null } : s
    else if (p.type === 'up') next = s.isDown ? ended(nearest) : { ...s, at }
    // The region holds the pointer for a whole drag, past its edges too. A move with no button held means the release was lost.
    else if (p.type === 'move' && s.isDown && p.button === undefined) next = ended(s.to)
    else if (p.type === 'move') next = s.isDown ? { ...s, at, to: nearest } : { ...s, at }
    else next = s
    if (next.at !== s.at || next.from !== s.from || next.to !== s.to || next.isDown !== s.isDown) surface.setState(next)
  })

  const s = surface.state ?? IDLE
  const { points } = props
  const lo = Math.min(s.from ?? 0, s.to ?? 0)
  const hi = Math.max(s.from ?? 0, s.to ?? 0)
  const range = s.from !== null && hi > lo ? points.filter(p => p.turn >= lo && p.turn <= hi) : []
  const index = points.findIndex(p => p.turn === s.at)
  const point = points[index]
  const width = surface.columns || props.columns
  const slot = props.slot * width
  const left = (i: number) => props.start * width + i * slot
  const gutter = props.gutter * width
  const barW = Math.min(1.75, slot * 0.72)
  const bar = (i: number, top: number, rows: number, share: number, color: string) => {
    const height = Math.max(0.12, share * rows)
    return <Box position="absolute" left={left(i) + (slot - barW) / 2} top={top + rows - height} width={barW} height={height} backgroundColor={color} />
  }
  const lane = (label: string, top: number, rows: number) => [
    <Box position="absolute" left={0} top={top + rows - 1}>
      <Text size="caption" dimColor>
        {label}
      </Text>
    </Box>,
    <Box position="absolute" left={gutter} top={top + rows} width={width - gutter} height={RULE} backgroundColor="promptBorder" />,
  ]
  const costTop = TIME_ROWS + LANE_GAP
  const text = range.length > 0 ? sumText(range) : point ? [`Turn ${point.turn}`, ...point.details].join(' · ') : 'Point at a turn for its details, or drag across turns to add them up'
  return (
    <Box width={width} height={pointerRows(props.columns)}>
      {/* The range lies under the bars, and the crosshair over them. */}
      {range[0] !== undefined && (
        <Box position="absolute" left={left(points.indexOf(range[0]))} top={0} width={range.length * slot} height={CHART_ROWS} backgroundColor="promptBorder" />
      )}
      {lane('Time', 0, TIME_ROWS)}
      {lane('Cost', costTop, COST_ROWS)}
      {points.map((p, i) => bar(i, 0, TIME_ROWS, p.time, p.timeColor))}
      {points.map((p, i) => bar(i, costTop, COST_ROWS, p.cost, p.costColor))}
      {point && <Box position="absolute" left={left(index + 0.5) - LINE / 2} top={0} width={LINE} height={CHART_ROWS} backgroundColor={MARK} />}
      <Box position="absolute" left={0} top={CHART_ROWS + 0.3} width={width}>
        <Text size="caption" dimColor={range.length === 0 && !point} tabular wrap="wrap">
          {text}
        </Text>
      </Box>
    </Box>
  )
}
