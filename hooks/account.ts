// The rate-limit windows belong to the account, not to a session: every session on this computer reads the same fill and the
// same reset time. So their readings live under one store key that the sessions share, not in a session's save. A new session
// shows the windows and their pace before its own first response, and every session counts the pace from the same first reading.
import { atom, update } from 'claude-code'
import type { EngineInterface, SessionRateLimit } from 'claude-code'

import type { AccountLimits, LimitReading, LimitWindow, Metrics } from '../types'

const KEY = 'limits'

// The state scan reads an atom only where its file declares it, so each file that reads or writes the windows declares the same one.
const limits = atom({ plugin: 'pulse', key: 'limits' } as const, {} as AccountLimits)

// A reset time more than a minute off names another window: the next one after a reset, or another account's. The slack keeps
// a recomputed time from looking like one. A window with no reset time stays the same one until its fill drops.
const isSameWindow = (held: string | undefined, read: string | undefined): boolean =>
  held === undefined || read === undefined || Math.abs(Date.parse(read) - Date.parse(held)) <= 60_000

const hasEnded = (resetsAt: string | undefined, now: number): boolean => resetsAt !== undefined && Date.parse(resetsAt) <= now

/** The shared windows after one session's reading at `now`. `isFresh` says a model request of the turn brought the reading;
 * without one it can be older than another session's, so it counts only where it is no lower than the newest. */
export const mergeLimits = (held: AccountLimits, read: readonly SessionRateLimit[], now: number, isFresh: boolean): AccountLimits => {
  const out = { ...held }
  for (const l of read) {
    // A window that has ended, read with no request: the session's last reading from before the reset.
    if (!isFresh && hasEnded(l.resetsAt, now)) continue
    const w = Object.hasOwn(out, l.kind) ? out[l.kind] : undefined
    const reading = { at: now, pct: l.percentUsed }
    // Other sessions fill the same window, so a reset can pass with no drop in the fill this session reads: the reset time tells.
    if (w === undefined || !isSameWindow(w.resetsAt, l.resetsAt) || l.percentUsed < w.start.pct - 0.5) {
      out[l.kind] = { start: reading, last: reading, resetsAt: l.resetsAt }
    } else if (isFresh || l.percentUsed >= w.last.pct) {
      out[l.kind] = { start: w.start, last: reading, resetsAt: l.resetsAt ?? w.resetsAt }
    }
  }
  return out
}

/** A window as the Limits section draws it. `readAt` is null for a reading this session has now, else when the shown one was
 * read; `isOthers` marks a window that this session has no reading of. */
export type ShownLimit = { limit: SessionRateLimit; start?: LimitReading; readAt: number | null; isOthers: boolean }

const stored = (kind: string, w: LimitWindow, isOthers: boolean): ShownLimit => ({
  limit: { kind, percentUsed: w.last.pct, resetsAt: w.resetsAt },
  start: w.start,
  readAt: w.last.at,
  isOthers,
})

/** The windows to draw: this session's own readings, each replaced by the shared one where that is newer. */
export const shownLimits = (live: readonly SessionRateLimit[], held: AccountLimits, m: Metrics, now: number): ShownLimit[] => {
  // The engine reports no window before a session's first response, so the shared ones stand in until then. A session that
  // ended a turn and still reports none has none: it runs on an API key or another provider.
  if (live.length === 0) {
    if (m.mainTurns > 0) return []
    return Object.entries(held)
      .filter(([, w]) => !hasEnded(w.resetsAt, now))
      .map(([kind, w]) => stored(kind, w, true))
  }
  // While a turn runs each response brings a reading, so after its first request this session's is the newest there is.
  const isFresh = m.running.startedAt !== null && m.running.steps > 0
  return live.map(l => {
    const w = Object.hasOwn(held, l.kind) ? held[l.kind] : undefined
    const mine: ShownLimit = { limit: l, readAt: null, isOthers: false }
    if (w === undefined) return mine
    // Another window under this kind is the next one, which another session read first, once this session's has ended. Before
    // that it is another account's, and this session shows its own.
    if (!isSameWindow(w.resetsAt, l.resetsAt)) return !isFresh && hasEnded(l.resetsAt, now) && !hasEnded(w.resetsAt, now) ? stored(l.kind, w, false) : mine
    // A window only fills, so the larger fill is the later reading.
    return isFresh || l.percentUsed > w.last.pct ? { ...mine, start: w.start } : stored(l.kind, w, false)
  })
}

const isReading = (v: unknown): v is LimitReading => {
  const r = v as Partial<Record<keyof LimitReading, unknown>> | null
  return typeof v === 'object' && r !== null && typeof r.at === 'number' && typeof r.pct === 'number'
}

/** The windows a store value holds; a value of another shape holds none, and a window of another shape is left out. */
const heldLimits = (v: unknown): AccountLimits => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return {}
  return Object.fromEntries(
    Object.entries(v as Record<string, Partial<LimitWindow> | null>).flatMap(([kind, w]): [string, LimitWindow][] =>
      typeof w === 'object' && w !== null && isReading(w.start) && isReading(w.last) && (w.resetsAt === undefined || typeof w.resetsAt === 'string')
        ? [[kind, { start: w.start, last: w.last, resetsAt: w.resetsAt }]]
        : [],
    ),
  )
}

/** Reads the shared windows into $.state for the pane, with what other sessions read since the last time. */
export async function refreshLimits($: EngineInterface): Promise<void> {
  const held = heldLimits(await $.store.get(KEY))
  await update($, limits, () => held)
}

/** Adds this session's reading to the shared windows. The read and the write are two calls, so another session's write
 * between them is lost: one reading, which that session's next turn replaces. */
export async function noteLimits($: EngineInterface, read: readonly SessionRateLimit[], now: number, isFresh: boolean): Promise<void> {
  const next = mergeLimits(heldLimits(await $.store.get(KEY)), read, now, isFresh)
  // The pane first, so a failed write still shows this session's reading.
  await update($, limits, () => next)
  await $.store.set(KEY, next)
}
