import type { EngineInterface, Timer } from 'claude-code'

import { dayKey, refreshCosts } from './ledger'
import { quietly } from './quietly'
import { prefs } from './state'

// Pulse 0.7.2 kept a toast mark under the first key, and later versions kept the budget band's Hide under the second; neither is read now.
const OLD_KEYS = ['budget', 'budgetHidden']
// The redraw at the next local midnight, so an idle session's History moves to the new day.
let midnight: Timer | undefined
// The share of the daily budget at which the History caption warns.
const BUDGET_WARN = 0.8

/** The budget level that today's spend reached: 0 below the warning share, then the warning share, then 1 at the budget. */
export const budgetLevel = (spent: number, budget: number): number =>
  budget <= 0 ? 0 : spent >= budget ? 1 : spent >= budget * BUDGET_WARN ? BUDGET_WARN : 0

// A budget is a round amount the person typed, so it keeps 2 decimals where a small spend gets 4.
export const fmtBudget = (usd: number): string => `$${usd.toFixed(2)}`

// Rounded down, so a spend just under the budget never reads as 100%.
export const budgetPercent = (spent: number, budget: number): number => Math.floor((spent / budget) * 100)

/** Deletes the budget marks that older versions saved; a session start runs it, so a store that never had them costs two deletes. */
export async function forgetBudgetMarks($: EngineInterface): Promise<void> {
  for (const key of OLD_KEYS) await $.store.delete(key)
}

const msToMidnight = (now: number): number => {
  const d = new Date(now)
  // One second past, so the new day's key is the one that dayKey reads.
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 1).getTime() - now
}

/** Sets the redraw at the next local midnight, which reloads the day's spend. */
export async function redrawAtMidnight($: EngineInterface, now: number): Promise<void> {
  midnight?.cancel()
  // With no budget nothing warns from today's spend, so nothing needs the redraw.
  if (prefs.dailyBudgetUsd <= 0) return
  const day = dayKey(now)
  midnight = $.clock.after(msToMidnight(now), () =>
    void quietly(async () => {
      const t = await $.clock.now()
      // A timer that fires before the day turns sets no next one, so it can never loop; the next turn end sets it again.
      if (dayKey(t) === day) return
      await refreshCosts($, t)
      await redrawAtMidnight($, t)
    }),
  )
}
