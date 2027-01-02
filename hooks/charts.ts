import { cut } from './label'
import { levels } from './state'

export { fmtMs, fmtNum, fmtUsd, plural } from './format'

// The helpers every pane section shares; each section's own chart lives in its file under sections/.

// Mid-tone colors, because an Svg cannot read the theme and must read on dark and light.
export const HEX = {
  ok: '#3fb950',
  warn: '#d29922',
  bad: '#f85149',
  accent: '#58a6ff',
  // Darker than accent, so the accent marker at now still shows on a calm 5-hour fill.
  calm: '#1f6feb',
  cost: '#a371f7',
  cacheRead: '#39c5cf',
  cacheWrite: '#a371f7',
  input: '#58a6ff',
  output: '#f0883e',
  // 4.5:1 on the dark pane and 3.7:1 on white; one grey cannot reach 4.5:1 on both.
  muted: '#7d8590',
  track: 'rgba(139,148,158,0.18)',
  rule: 'rgba(139,148,158,0.35)',
} as const

/** The theme color a meter level takes on a surface that draws Text. */
export const THEME = { ok: 'success', warn: 'warning', bad: 'error' } as const

export const FONT = 'font-family="system-ui,-apple-system,Segoe UI,sans-serif"'

// A chart is drawn a little wider than most panes and shrinks to fit, so these sizes come out near the 12px of the captions
// around it, and its axis names one step smaller.
export const TEXT_PX = 13
export const SMALL_PX = 12

/** The width of the widest of `texts` at TEXT_PX, at 0.6em a character (a tabular digit's width), so a column holds its longest entry. */
export const textW = (texts: readonly string[], fontPx = TEXT_PX): number => Math.ceil(Math.max(0, ...texts.map(t => t.length)) * fontPx * 0.6)

// The label column of a chart with a bar per row: wide enough for `5-hour`, and for most tool names.
const LABEL_W = 56

/** The width of the label column of a chart `w` wide with a bar per row: as wide as its longest label, between LABEL_W and a
 * third of the chart. Short labels leave the width to the bars, and the bars of each section start at the same place. */
export const labelColW = (labels: readonly string[], w: number): number => Math.max(LABEL_W, Math.min(132, Math.round(w * 0.32), textW(labels) + 8))

export const level = (value: number): 'ok' | 'warn' | 'bad' => (value >= levels.alertAt ? 'bad' : value >= levels.warnAt ? 'warn' : 'ok')

/** A meter's fill: blue while calm, because green in the pane means that work runs; amber and red keep their warning meaning. */
export const meterHex = (value: number): string => (level(value) === 'ok' ? HEX.calm : HEX[level(value)])
export const meterTheme = (value: number) => (level(value) === 'ok' ? 'suggestion' : THEME[level(value)])

/** `label` cut to a label column `colW` wide, so it never runs under the bar beside it. */
export const fitLabel = (label: string, colW: number): string => cut(label, Math.max(4, Math.floor((colW - 4) / 6.8)))

/** The corner radius of a bar 8px high: a bar narrower than its height keeps round ends and not a sliver's points. */
export const barR = (width: number): string => Math.min(4, width / 2).toFixed(1)

export const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export const svg = (w: number, h: number, body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`

/** The size `svg` wrote into a chart. */
export const svgSize = (source: string): { width: number; height: number } | null => {
  const [, w, h] = /^<svg [^>]*?width="([\d.]+)" height="([\d.]+)"/.exec(source) ?? []
  return w === undefined || h === undefined ? null : { width: Number(w), height: Number(h) }
}

/** One bar split by share. */
export const stackSvg = (w: number, parts: readonly { value: number; color: string }[]): string => {
  const h = 8
  const total = parts.reduce((s, p) => s + p.value, 0)
  let x = 0
  const segs = parts
    .filter(p => p.value > 0)
    .map(p => {
      const sw = (p.value / total) * w
      const r = `<rect x="${x.toFixed(1)}" width="${Math.max(sw, 1.5).toFixed(1)}" height="${h}" fill="${p.color}"/>`
      x += sw
      return r
    })
  return svg(
    w,
    h,
    `<clipPath id="c"><rect width="${w}" height="${h}" rx="${h / 2}"/></clipPath>` +
      `<rect width="${w}" height="${h}" rx="${h / 2}" fill="${HEX.track}"/><g clip-path="url(#c)">${segs.join('')}</g>`,
  )
}

// Terminal fallbacks: block characters in colored Text.
const SPARK = '▁▂▃▄▅▆▇█'

export const sparkline = (vals: readonly number[]): string => {
  const max = Math.max(0, ...vals)
  return vals.map(v => (max === 0 ? SPARK[0] : SPARK[Math.min(7, Math.floor((v / max) * 7.999))])).join('')
}

export const blockBar = (frac: number, width: number): [string, string] => {
  const n = Math.round(Math.max(0, Math.min(1, frac)) * width)
  return ['█'.repeat(n), '░'.repeat(width - n)]
}
