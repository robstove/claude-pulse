# Pulse

<img align="right" hspace="16" src="docs/screenshot.png" alt="The Pulse pane for a made-up session: cost, rate limits, context, turns, activity, tokens, tools, models, subagents, and cost per day" width="415">

Live session metrics for Claude Code. Pulse tracks each session with hooks and shows the figures in a pane beside the chat.

- **Cost and working time** for the session: the cost as the status line counts it, Claude's working time (the main turns, as Activity counts it, and the turn that runs), and the cost per hour worked.
- **Limits**: the 5-hour and 7-day rate-limit windows on a subscription (each bar is blue until it passes the warning level), when each resets, the pace they fill at, a tick at each day or hour start with a marker at now to show whether you are over or under an even spread, and a red warning when that pace fills a window before it resets. Under the 7-day bar, a column shows what each day of the window cost.
- **Context** fill as a gauge, blue until it turns amber at 75% and red at 90%, a line of the fill after each turn, a mark at each compaction, and the turns left before auto-compaction at the current rate. While a `/compact` runs, a sweep moves across the gauge. After it, the pane redraws at once with the estimated size of the new window, marked `~`, until the next response counts it.
- **Turns**: time and cost per turn on one chart. In the desktop app, point at a turn to see its time, cost, calls, and tokens under the chart, or drag across turns to add them up; a click clears the selection. VS Code shows the same details for one turn on a card. While a turn runs, a strip above it shows the turn's model requests and tool calls as they happen; the current step is green and moves, and turns amber and still when the turn stays quiet past a limit. The top of the pane shows the same state: a dot that breathes and rings in green while a turn or a background task runs, and the word Live, Stalled, or Idle, with the running time or the background task count. Between turns the strip stays, faded, and names the last turn's time and cost; the session save keeps it, so it is there after a plugin reload or a resume. A reload in the middle of a turn keeps the turn's steps too. A line under it names the three tools that took the most time in that turn. A toast tells you when a turn stays quiet past the limit, and when one tool fails 3 times in a row. Under it: model requests per turn, time to the first token, output tokens per second, effort, server tools, cut replies, and interrupted or failed turns.
- **Activity**: Claude's working time and your time between turns, with your prompt and slash-command counts and the two commands you use most. A gap between turns counts for 30 minutes at most; the pane says how much time it left out. MCP tools show by their short names here and in Turns and Tools.
- **Tokens**: cache read, cache write, input, and output as one stacked bar. Between turns, a countdown shows how long the prompt cache stays warm, and a toast warns before it expires.
- **Tools**: total time per tool, with failed calls in red, and the three slowest calls. Tools, Files, and Subagents say how many entries they leave out.
- **Files**: the files that Claude edited, most edited first.
- **Models**: turns and tokens for each model, and the average time where the pane is wide enough, so a `/model` switch shows its own share.
- **Subagents**: starts, time, tokens, and model for each subagent type.
- **History**: cost per day for the last 14 days across all sessions, with today and 7-day totals. The first day and today are named under their columns. With a daily budget set, it shows today's share of the budget, amber from 80% and red from 100%, and a dashed line at the budget once a day reaches it.

## Requirements

Pulse is a Claude Code plugin with a hooks module. That plugin API is in early access, and a Claude Code release can change it. CI tests Pulse on the Claude Code release in [`.claude-code-version`](.claude-code-version). If a later release changes the API, the pane can stay empty; update Pulse, or report the release in an issue.

## Install

At the prompt of a terminal session:

```
/plugin install pulse --marketplace robstove/claude-pulse
```

From a shell:

```bash
claude plugin install pulse --marketplace robstove/claude-pulse
```

For the desktop app, run the shell command. The terminal, the desktop app's local sessions, and VS Code read the same settings, so an install at user scope reaches all three. Cloud and WSL sessions do not get it.

**Updates.** Claude Code turns off auto-update for a marketplace that does not come from Anthropic, so a new release of Pulse does not arrive by itself. To turn it on, open `/plugin` in a terminal session, go to Marketplaces, select claude-pulse, and select Enable auto-update. Claude Code then updates Pulse in the background at startup, and the new version loads at the next restart. To update once from a shell:

```bash
claude plugin marketplace update claude-pulse
claude plugin update pulse@claude-pulse
```

## Use

The pane opens when a session starts. If you close it, `/pulse` opens it again. Its title shows the Pulse version, so you can see when an update reached the session.

### Options

Set them with `claude plugin configure pulse`, then start a new session.

| Option | Default | Meaning |
| --- | --- | --- |
| `warnAt` | `75` | the fill, in percent, at which the context and rate-limit meters turn amber |
| `alertAt` | `90` | the fill at which they turn red; a pair out of order counts as not set |
| `stallMinutes` | `3` | the quiet minutes after which a running turn shows a toast; `0` turns the toast off |
| `dailyBudgetUsd` | `0` | today's spend in dollars, across all sessions, that History measures against: amber from 80%, red from 100%; `0` turns it off |
| `sections` | empty | the pane sections to show, in order, separated by commas: `header`, `limits`, `context`, `turns`, `activity`, `tokens`, `tools`, `files`, `models`, `agents`, `history`, `plugins`; empty shows all |

### Saved data

Pulse saves each session's metrics in its plugin store at the end of every turn and when the session ends. A restart or `claude --resume` reopens the pane with the session's history. Pulse keeps the 50 most recent sessions. `/clear` starts a new session, and the pane starts empty.

Each session keeps its own record of what it spent per day, so sessions that run at the same time never overwrite each other. The History chart shows other sessions' spend after this session's next turn.

The rate-limit windows belong to the account, not to a session, so Pulse keeps them once for all sessions on this computer: each window's first reading, its newest, and its reset time. A session adds its reading when a window moves a whole point, in a turn or between turns, and at the end of each turn. It reads the shared windows when it starts and at the start and end of each turn.

### Faults

A fault in Pulse never reaches a tool call or a turn. If the pane cannot draw its metrics, it shows a line that says so. If the saved metrics fail to load when a session starts, Pulse tries again at the next turn.

## Privacy

Pulse keeps counts and times, never content. It never keeps a command line, a search pattern, a query, a prompt, or a tool result.

A slow call's label holds a name only: the description Claude wrote for the call, the program a command runs, the last two parts of a file path, or the host of an address.

When a session starts after an update that changed the saved layout, Pulse converts each save to the new layout and keeps its counts. Saves made before Pulse 0.3.0 lose their slow-call list, because those versions kept raw command lines and addresses. Pulse deletes a save that it cannot convert.

Pulse makes no network calls and reads no files. CI fails any change that adds such a call (see Develop).

## How Pulse counts

**Scope.** Counts start when the plugin first loads in a session. Cost and context come from Claude Code and cover the whole session; the rate limits are the account's. The header's cost per hour worked divides that whole-session cost by Pulse's working time, so it reads high when Pulse loaded into a session that already ran, or when background agents spent outside the main turns.

**Cost.** The cost is Claude Code's own ledger, the same total that `/cost` and the status line show. Claude Code prices each API response in the session, subagents and compaction included, at the model's list price, or at your organization's managed pricing when one is set. On a subscription it is an estimate at API rates, not a bill. Pulse gets the cost of a turn from the change in that total across the turn.

**Limits.**

- Claude Code reports the windows with each API response, so a session has none of its own before its first response. Until then a new session shows the windows that other sessions on this computer read, and says so.
- Between turns the section shows the newest reading that any session on this computer has. When that reading is over 5 minutes old, a line says how old it is. Once a running turn has had a response, it shows the session's own reading.
- The pace runs from the window's first reading on this computer, by any session, and shows once that reading is 10 minutes old, or a day old for the 7-day window. It is the account's pace, not one session's.
- A reading with another reset time is another window: the next one after a reset, or another account's. A session never shows another account's window in place of its own. If sessions of two accounts run on one computer, each one's reading starts the shared window again, so the pace can stay at "pace after 10 min" or "pace after 1 day".
- A session that has ended a turn and reports no window, as one on an API key does, shows no Limits section.
- The daily columns under the 7-day bar come from the same records as History, so they count only sessions on this computer that ran Pulse.

**Cache.** Claude Code reports when the prompt cache of the main conversation expires, and whether it lasts five minutes or an hour, so the countdown needs no setting. It shows between turns. A request between turns moves the expiry, and the countdown follows it. The toast comes one minute before a 5-minute cache expires and five minutes before a 1-hour cache expires, and only when the next turn would write 10,000 tokens or more to the cache again.

**Compactions.** Claude Code's built-in policy plugin (`cc-plugin-sec-default`) keeps the `session.compact` event from user plugins. Pulse sees a typed `/compact` through the command itself. Claude Code swaps in the compacted conversation only after the command's hooks return, so Pulse reads the context size again at 0, 250, and 1,000 ms, and records the compaction when the size falls. An auto-compaction inside a turn gets no mark or count there; the fill still corrects at the turn's end.

**Runway.** The turns left before auto-compaction are the mean growth of the context fill over the last 8 turns since the last compaction. Pulse shows them after 3 such turns, and only while the fill grows and auto-compaction is on.

**Stalls.** A turn is quiet while no model output arrives and no tool call starts or ends. While a call waits for a permission decision, the turn does not count as quiet, because the wait can be yours. In auto mode the classifier decides most calls that write, so the toast does not show for those calls. The toast shows once for each quiet stretch.

**Failure loops.** A failed call is progress to the stall watch, so a tool that fails again and again never looks quiet. Pulse counts the failures in a row of each tool, in the main conversation and in each subagent. At the third failure it shows a toast that names the tool. A refused call and a cancelled call are no failures. Any call of that tool that does not fail starts the count again, and so does a new turn for the main conversation. Calls that run together in one batch count as one try, so three parallel failures give no toast.

**Activity.** Task notifications, schedules, and messages from other sessions are not your prompts and do not count.

**Tools.**

- Calls that other plugins make through the tool chain count apart from Claude's calls.
- A call that a permission rule, a hook, or you at the permission dialog refused counts as refused, not as failed, and adds no time. Claude Code marks a no at the dialog only by the words of its error, so if those words change, such a call counts as failed.
- A call you interrupt counts, but not as failed.
- A call that went to a permission decision, from you or from auto mode's classifier, keeps its time apart, as "with approval", because Claude Code does not report when the decision ends. Tool time and the slowest calls leave these calls out. In auto mode most calls that write go to the classifier, so most of their time shows as "with approval".
- A command sent to the background, a background subagent, a workflow, or a monitor with a timeout is timed until its notification says it ended, or until a TaskStop call stops it, because a stopped task sends no notification. The Tools line shows how many still run, and how many failed or were stopped. A background task that a subagent starts reports to that subagent, so Pulse does not time it.
- Pulse hooks `tool.call` for every tool, so Claude Code turns off the move of a running call to the background, as it does for any plugin that hooks tool calls.

**Files.** Edit, Write, MultiEdit, and NotebookEdit count as edits.

## Develop

### How it works

```mermaid
flowchart LR
  CC["Claude Code events"] --> R["register.tsx<br/>session, turn, measure, command"]
  CC --> T["tools.ts<br/>tool.check, tool.call"]
  CC --> O["observe.ts<br/>prompt, step, subagent, compaction"]
  R & T & O -- "observations" --> K["tally.ts"]
  K --> M[("metrics atom")]
  M -- "end of each turn,<br/>session end" --> S[("plugin store<br/>session save, cost keys,<br/>limits")]
  S -- "cost keys" --> C[("costs atom")]
  R -- "rate-limit reading,<br/>window move, turn end" --> S
  S -- "limits" --> L[("limits atom")]
  M & C & L --> P["Pane<br/>sections/"]
```

The hooks in `register.tsx`, `tools.ts`, and `observe.ts` only gather what an event shows, as a plain observation. `tally.ts` holds every counting rule: what counts as refused, failed, or held for approval, what a turn costs, and which prompts are the person's. Its `apply` takes the figures and one observation and returns the new figures, so a test can check a rule with no engine. `label.ts` cuts a call down to a name, and `tasks.ts` reads background tasks and their notifications.

`save.ts` binds the figures to the session, saves them at each turn end, and adds the spend to the day through `ledger.ts`. It converts a save of an earlier layout step by step; a layout change adds a step there (see `SHAPE` in `state.ts`).

`account.ts` keeps what belongs to the account and not to a session: the rate-limit windows, under one store key that every session shares. Its `mergeLimits` and `shownLimits` hold the rules for which reading counts, so a test can check them with no engine.

`pane.tsx` lists the sections; each file in `hooks/sections/` draws one section, its chart where the surface draws SVG and its block characters elsewhere. The pane reads only the atoms. A once-a-second `tick` atom redraws the pane while a turn runs.

### Checks

```bash
claude plugin validate --strict .
claude plugin test .
node scripts/check-surface.mjs
node scripts/version.mjs
```

`scripts/check-surface.mjs` lists each event Pulse hooks, each engine call it makes, and each environment variable it touches, from the report of `claude plugin validate --json`. It fails when the list differs from `scripts/surface.txt`, so a new hook or call shows in the pull request. A call that reaches outside the session (`$.fs`, `$.process`, `$.model`, and the like) fails it whatever the file says. Run it with `--write` after an intended change.

`.claude-plugin/plugin.json` holds the version. `scripts/version.mjs` fails when `hooks/version.ts`, which the pane title shows, differs from the file it generates from the manifest. CI runs all four checks on the release in `.claude-code-version`.

### Release

A release is a new version in `.claude-plugin/plugin.json`. `claude plugin update` compares that version, so a push that keeps it reaches no one.

```bash
node scripts/release.mjs patch    # or minor, major, or a version such as 0.5.0
```

The script starts only from a clean `main` that matches `origin/main`. It raises the version in the manifest, regenerates `hooks/version.ts`, and runs the four checks; a failure puts both files back. Then it commits the two files, pushes to `main`, waits for the CI check run of that commit, and tags it `pulse--v<version>` with `claude plugin tag --push`. Add `--dry-run` to stop after the checks with nothing committed, or `--github-release` to also create a GitHub release with notes from the commits. It needs `git`, `gh`, and `claude`.

## License

[MIT](LICENSE)
