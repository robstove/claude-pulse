import { HEX, fmtMs, plural, stackSvg } from '../charts'
import { cut } from '../label'
import type { Section } from './ui'

// The Activity line names this many commands, each cut to NAME_MAX characters.
const LISTED = 2
const NAME_MAX = 20

/** Claude's working time against the person's time between turns, with the prompt and slash-command counts. */
export const activity: Section = (ui, { m }) => {
  // Both counts start when Pulse first loads in the session, so the split compares like with like.
  const claude = m.turnMsTotal
  const you = m.idleMs
  if (claude + you === 0 && m.prompts === 0) return null
  // Until a main turn ends there is no time to split, and a 0% share would be false.
  const timed = claude + you > 0
  const share = timed ? Math.round((claude / (claude + you)) * 100) : 0
  const commands = Object.entries(m.commands).sort((a, b) => b[1] - a[1])
  const cmdCount = commands.reduce((s, [, n]) => s + n, 0)
  const parts = [
    { value: claude, color: HEX.accent },
    { value: you, color: HEX.muted },
  ]
  // The two most used, without a plugin's namespace, so the line fits the pane; the rest are a count.
  const listed =
    commands
      .slice(0, LISTED)
      .map(([c, n]) => `/${cut(c.split(':').at(-1) ?? c, NAME_MAX)}${n > 1 ? ` ${n}×` : ''}`)
      .join(', ') + (commands.length > LISTED ? ` +${commands.length - LISTED}` : '')
  // Whole minutes under an hour: the cap is in minutes, and `30m 0s away` reads as a clock.
  const away = m.awayMs < 3_600_000 ? `${Math.max(1, Math.round(m.awayMs / 60_000))} min` : fmtMs(m.awayMs)
  return ui.section('Activity', timed ? `Claude ${share}% · you ${100 - share}%` : 'no turn ended yet', [
    timed && (ui.Svg ? ui.chart(stackSvg(ui.px, parts), `Claude worked ${share}% of active time`) : ui.termBar(share / 100, 'suggestion')),
    <ui.Box flexDirection="column">
      {ui.caption(`${plural(m.prompts, 'prompt')}${cmdCount > 0 ? ` · ${plural(cmdCount, 'command')}: ${listed}` : ''}`)}
      {m.awayMs > 0 && ui.caption(`${away} away, not counted: a gap between turns counts for 30 min at most.`)}
    </ui.Box>,
  ])
}
