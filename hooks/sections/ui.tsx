import type { BoxProps, ClientProps, ElementConstructor, RenderElement, SessionUsage, SvgProps, TextProps } from 'claude-code'

import type { AccountLimits, Metrics } from '../../types'
import { blockBar, plural, svgSize } from '../charts'

/** The elements of the surface that draws the pane; Svg only where the surface draws charts. */
export type Kit = {
  Box: ElementConstructor<BoxProps>
  Text: ElementConstructor<TextProps>
  Svg?: ElementConstructor<SvgProps>
  /** Only on desktop, the one surface with charts whose regions hear the pointer. */
  Client?: ElementConstructor<ClientProps>
  /** Whether a chart gets hover cards: where there is a pointer but no Client to hear it. */
  hasHoverCards?: boolean
}

/** A step of the running turn in ms from its start; `toMs` is null while it runs. */
export type LiveStep = { kind: 'request' | 'tool' | 'compact'; name: string; detail: string; fromMs: number; toMs: number | null; waits: boolean }

/** The main turn that runs now, as the pane draws it. */
export type LiveTurn = {
  ms: number
  toolCalls: number
  /** Its model requests, tool calls, and compactions, oldest first. */
  steps: LiveStep[]
  /** Time since the turn last moved: a model chunk, a step's end, or a tool call's start or end. */
  quietMs: number
  /** The quiet time at which the turn counts as stalled; 0 never. */
  stallMs: number
}

export type PaneData = {
  m: Metrics
  /** The last finished turn's steps, which the strip shows still between turns; null before one ends in this conversation. */
  lastTurn: { ms: number; steps: LiveStep[] } | null
  usage: SessionUsage
  now: number
  /** Cost per local day across sessions, from the store. */
  daily: Readonly<Record<string, number>>
  /** The account's rate-limit windows, as the sessions on this computer share them in the store. */
  account: AccountLimits
  /** The pane body's width in cells of the surface's code font. */
  columns: number
  rows: number
  /** The running main turn, or null between turns. */
  live: LiveTurn | null
  /** The token count at which auto-compaction runs; null when it is off or not read yet. */
  compactAt: number | null
  /** How long the running main compaction has run; null when none runs. */
  compactingMs: number | null
}

type Body = RenderElement | (RenderElement | null | false)[]

/** What each section gets: the element table, the chart width, and the shared builders. */
export type Ui = Kit & {
  /** The chart width in pixels. */
  px: number
  /** The pane body's width in cells. */
  columns: number
  /** The bar width in terminal cells. */
  cells: number
  section: (title: string, meta: RenderElement | string, body: Body) => RenderElement
  chart: (source: string, alt: string) => RenderElement | null
  /** A bar of block characters, `cells` wide unless a row puts a label before it. */
  termBar: (frac: number, color: string, width?: number) => RenderElement
  /** A small line of text, dim unless it has a color. */
  caption: (text: string, color?: TextProps['color']) => RenderElement
  /** A caption that says how many entries a list leaves out; false when it shows all of them. */
  more: (total: number, shown: number, one: string) => RenderElement | false
}

/** One part of the pane, drawn from the figures; null or false when it has nothing to show. */
export type Section = (ui: Ui, d: PaneData) => RenderElement | null | false

// A chart shrinks to its slot and never grows, so it is drawn at least as wide as the slot: a narrower one stops short of the
// right edge. A column is as wide as the desktop app's code font, about 7.4px at its usual size, and a larger font up to 8px
// still fills the slot. The slot can be a part of a column wider than its whole columns, so the chart has one more.
const PX_PER_CELL = 8

export const makeUi = ({ Box, Text, Svg, Client, hasHoverCards }: Kit, columns: number): Ui => {
  const px = Math.max(220, Math.min(2_000, (columns + 1) * PX_PER_CELL))
  const cells = Math.max(16, columns - 2)
  const caption: Ui['caption'] = (text, color) => (
    <Text size="caption" dimColor={color === undefined} color={color} tabular>
      {text}
    </Text>
  )
  return {
    Box,
    Text,
    Svg,
    Client,
    hasHoverCards,
    px,
    columns,
    cells,
    section: (title, meta, body) => (
      <Box flexDirection="column" gap="xs">
        <Box flexDirection="row" justifyContent="space-between" columnGap="sm" flexWrap="wrap">
          <Text weight="semibold" size="footnote">
            {title}
          </Text>
          {typeof meta === 'string' ? (
            <Text size="caption" dimColor tabular>
              {meta}
            </Text>
          ) : (
            meta
          )}
        </Box>
        {body}
      </Box>
    ),
    // An image with no size props fills its slot's width at the markup's aspect, so its height follows. An interactive frame
    // cannot: with no height it stands 150px tall, and with one the drawing keeps its own scale, centered in a wider slot.
    // A chart that changed is a new image, which has no height until it loads unless it is given one. Without it the pane got shorter
    // on each redraw, and the desktop app pulled a pane scrolled down back up.
    chart: (source, alt) => (Svg ? <Svg source={source} alt={alt} {...svgSize(source)} /> : null),
    termBar: (frac, color, width = cells) => {
      const [filled, empty] = blockBar(frac, width)
      return (
        <Text>
          <Text color={color}>{filled}</Text>
          <Text dimColor>{empty}</Text>
        </Text>
      )
    },
    caption,
    more: (total, shown, one) => total > shown && caption(`and ${plural(total - shown, `more ${one}`)}`),
  }
}
