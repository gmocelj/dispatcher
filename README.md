# Dispatcher

One window for all your coding agent sessions: Claude Code, Codex, GitHub Copilot and Antigravity. See which one waits for you, review an edit before it is written, and continue a conversation in another agent. It runs only on your computer, on macOS and Linux.

![A tour of Dispatcher: sessions that wait, work or are idle; a change reviewed before it is written; all terminals at once; a conversation continued in another agent; a plan with phases](docs/images/tour.gif)

Everything in the pictures is invented; try it yourself with `npm run demo`. The same as a still picture: [dark](docs/images/main-dark.png), [light](docs/images/main-light.png).

## Install

Requires Node 22.13+, `python3`, `git` and the Claude Code CLI.

    git clone https://github.com/gmocelj/dispatcher ~/dispatcher && sh ~/dispatcher/install.sh

[The script](install.sh) says what is missing, gets the two libraries and, on macOS, turns on the background service and opens the browser. It needs no administrator rights and installs nothing else. Without the service: `sh install.sh --no-service`.

- **Update:** click **Update** when a bar says that there is a new version, or run `npm run update` in that folder. Sessions are not interrupted. What changed is in the [changelog](CHANGELOG.md).
- **Remove:** `npm run service:off`, then delete the folder. Your projects and settings are in `~/.dispatcher`.

## Run from a terminal

    npm ci --ignore-scripts   # first time only, when you did not use the script
    npm start

On macOS the browser opens by itself; on Linux open the link that is printed. In Chrome you can install it as a separate app; its icon then shows how many sessions wait for you.
Another port: `PORT=5000 npm start`.

To look around first, with invented data and without any agent: `npm run demo`.

## Run in the background (macOS)

    npm run service:on        # start now and at every login
    npm run open              # open it in the browser
    npm run service:restart   # sessions are not interrupted
    npm run service:status
    npm run service:off       # stop and remove

Every terminal runs in its own process, separate from Dispatcher. Closing the window, stopping Dispatcher, a crash or an update does not
stop sessions; the next start connects to them again. Only closing a terminal in Dispatcher, or a Mac restart or logout, ends it. After a restart
Dispatcher reopens the sessions that were open, but an answer that was in progress is lost.

For the Dock: in Safari choose File > Add to Dock, in Chrome choose Install. If the new window asks for a key, run `npm run key` and paste it. If someone may have seen the key, `npm run key:new` replaces it.

## Features

- **Sessions:** active ones as numbered strips with status, past ones by folder. Resume, copy, choose model, permissions and effort, work in a separate worktree and merge it with one click.
- **Continue in another agent:** any conversation can go on in Claude, Codex or Antigravity as a new session, and this is offered by itself when an agent stops because its limit is used up. You see the exact text before it is sent, likely secrets are hidden, and the original stays unchanged. Tool results, permissions and running processes are not carried over.
- **Move from another terminal:** an idle Claude session moves here with one click; it is closed there and resumed here. A busy one can move by itself once it is done.
- **Review before write:** when Claude asks for permission to edit a file, the diff opens in the panel. Accept all or only some parts, compare side by side, reject with a reason, or answer in the terminal.
- **Projects:** several folders, instructions for Claude, tasks, tracks, snooze, templates. A session joins by folder, or move it with a right click.
- **Plan with phases:** a Markdown file in the project; headings are phases, `- [ ]` lines are items. Start each phase as its own session and watch progress as Claude ticks items.
- **Panel:** changes and commits, stash, merge, rebase, files with editing and highlighting, `CLAUDE.md` and memory, branch history (right click a commit for more), worktrees, commands from `.vscode/tasks.json` and `package.json`.
- **In progress:** running dynamic workflows and subagents of every Claude session, with phase, agents, duration and output tokens; open any agent to read along. `⌘I` sends a question to a subagent.
- **Schedule:** a task that starts daily, hourly, or every 30 or 15 minutes while Dispatcher is running.
- **Today:** what was done on a day in every project, what stopped and why, commits, and what needs you. Up to 30 days back, and it can be copied as text.
- **Limits:** how much of the Claude and Codex limits is used, with a warning at 80% and 95%. For Claude it is known from sessions opened in Dispatcher.
- **Same file:** a warning when two active sessions change the same file. Changes made by shell commands, Antigravity and Copilot Chat are not seen.
- **Statistics:** token usage computed from conversations on this computer.

**Review a change before it is written.** Accept all of it or only some parts.

![A proposed edit with two parts next to the terminal, with buttons to accept or reject it and to leave a part out](docs/images/review.png)

**Follow a plan.** Each phase is its own session, and progress is read from the Markdown file.

![A project with its active sessions and a plan of four phases, one done and one waiting for an answer](docs/images/plan.png)

**Continue in another agent.** You see exactly what is sent before it is sent.

![The preview of a conversation before it continues in Codex, with the full text that will be sent](docs/images/continue.png)

The app has its own guide: `?` in the lower left corner, or search for a topic with `⌘K`.

## Shortcuts

On Linux use Ctrl instead of `⌘`; inside a terminal, where Ctrl belongs to the program, use the Super key.

| | |
|---|---|
| `⌘K` | find or run anything |
| `⌘J` | next session that waits for you |
| `⌃1` to `⌃9` | active session with that number |
| `⌘\` | all terminals or one |
| `⌘E` / `⌘B` | panel / list |
| `⌘I` | research in a subagent |
| `⌘F` | find in the terminal |
| `⇧↵` | new line in the terminal |
| `⌘` + click | open a link or file from the terminal |

## Review before write

It works for sessions started or resumed in Dispatcher, in permission modes where Claude asks. It adds hooks with `--settings` for that
session only; your Claude settings are not changed. In the same way it adds a status line that notes how much of the limits is used, and keeps your own line when you have one. If Dispatcher is not reachable, the normal question in the terminal stays.
Turn it off in Settings.

## Agents

| Agent | History and search | Status | Start and resume here |
|---|---|---|---|
| Claude Code | yes | reported by `claude agents` | yes |
| Codex (CLI, VS Code) | yes | from its records | yes; uses `codex`, or the one inside the VS Code extension |
| Copilot (CLI, agent in VS Code) | yes | from its records | when `copilot` is installed |
| Copilot Chat in VS Code | yes | no | opens VS Code |
| Antigravity CLI (`agy`) | yes | estimated for terminals opened here | yes |
| Antigravity app | plans and notes only, conversations are encrypted | no | opens the app |

Subagent conversations are left out of the list and counted only in statistics. Each source can be turned off in Settings.

## What it reads and sends

- Reads `~/.claude/projects`, `~/.claude/plans`, `~/.codex/sessions`, `~/.copilot/session-state`, `~/.gemini` (conversations and plans), VS Code `chatSessions`, the output of `claude agents --json --all`, and folders you open.
- Does not read the Keychain, `.credentials.json`, `auth.json` or `oauth_creds.json`. `claude` and `codex` handle sign-in themselves.
- Sends nothing about you or your sessions to the internet. If you agree when it asks, `git` checks GitHub once a day for a new version; otherwise Dispatcher itself contacts no other computer. A conversation continued in another agent goes to the company of that agent, after you have seen the text. `claude`, `codex`, `git push/pull/fetch` and your commands work as in a normal terminal.
- Listens only on this computer (127.0.0.1 and ::1) and requires the key from `~/.dispatcher/token`.
- No automatic updates; a new version is installed only when you click **Update** or run `npm run update`. Two libraries, both for the terminal display, with locked versions and integrity checks.

Your data is in `~/.dispatcher`. Dispatcher never changes conversations; a copy from an earlier answer, or a conversation continued in another agent, is a new one. Antigravity has no import, so it reads the conversation from a private file in `~/.dispatcher/carry`; such files are removed after 30 days, at a later transfer. The Today page keeps shortened last answers in `today-cache.json`, with likely secrets hidden and readable only by you.

## Coming from Dispečer 2.x

The app was called Dispečer. Before you update, run `npm run service:off`; after it, `mv ~/.dispecer ~/.dispatcher` and `npm run service:on`. Open sessions keep working.

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md) for the rules of the code and how to send a pull request.

    npm run setup             # once: turns on the checks before commit and push
    npm test                  # invented data in a temporary HOME; no agent is started and nothing is sent
    npm run guard             # looks for secrets and personal data in the files and in the whole history

Needs `gitleaks`; `osv-scanner` is used when it is installed (`brew install gitleaks osv-scanner`).
Before a commit the staged changes are checked. Before a push every new commit is checked, then the tests and known vulnerabilities in dependencies.
Put your own words that must never be published (names of clients, projects) in `.private-words`, one per line; that file stays on your computer.
The same checks, CodeQL and zizmor run on GitHub, but there they only report: what was pushed to a public repository is already public.

Report security problems as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). Dispatcher is an independent project, not connected with Anthropic, OpenAI, GitHub or Google.
