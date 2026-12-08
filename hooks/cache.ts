import type { SessionUsage } from 'claude-code'

import type { Metrics } from '../types'

const MINUTE = 60_000

/** Time left before the main conversation's prompt cache expires, as the engine reports it. Null while a turn runs, whose
 * requests keep moving the expiry, before the conversation's first response, and with nothing cached. */
export const cacheLeftMs = (m: Metrics, usage: SessionUsage, now: number): number | null => {
  const at = usage.promptCache?.expiresAt
  return m.running.startedAt !== null || at === undefined ? null : Math.max(0, at - now)
}

/** What the next turn writes to the cache again once it has expired. The engine has no count from a rewrite of the
 * conversation to the next response, and a build before 2.1.334 has none at all: the context's size stands in. */
export const recacheTokens = (usage: SessionUsage): number | undefined => usage.promptCache?.recacheTokens ?? usage.context.tokens

/** How long before the expiry the toast warns: a minute of a 5-minute cache, five of a 1-hour one. */
export const warnLeadMs = (usage: SessionUsage): number => (usage.promptCache?.ttl === '1h' ? 5 * MINUTE : MINUTE)
