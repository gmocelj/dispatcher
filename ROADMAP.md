# Roadmap

Current version: 3.3.1

## 1. Still to verify

- [x] Review before write in a real interactive Claude session, including partial acceptance
- [x] Project instructions reach a new Claude session
- [x] A scheduled task starts at its real time

## 2. Finish the current scope

- [x] Sessions survive when Dispatcher is closed, restarted or updated (2.3.0). Decided: a macOS service instead of Docker, because Docker has no
  access to the Mac `claude`, its sign-in, or sessions open in VS Code and Terminal
- [x] Project plan with phases: start each phase as its own session and follow its progress
- [x] Copy a session from a chosen message (Claude, from any answer)
- [x] Codex settings (model, file access, approvals); the `codex` inside the VS Code extension is used when the CLI is not installed
- [x] Preview of PDF and HTML files

## 3. More agents: GitHub Copilot and Antigravity

Starts after section 2. Goal: one place to follow all sessions. Decided: cover every place where they are used,
which is VS Code, the terminal and Antigravity. Copilot and Gemini were used mostly in the terminal, so the terminal comes first.

- [x] Shared adapter for every source: history, status, start, resume. Move Claude and Codex to it first
- [x] Copilot in the terminal: history and search
- [x] Gemini CLI: removed in 2.8.3. Google stopped it for personal accounts on 2026-06-18; Antigravity CLI replaces it
- [x] Antigravity CLI: start, live status, answer and resume checked with a real conversation
- [x] Copilot CLI: start, live status, resume and visible errors checked with CLI 1.0.129 (2.8.4)
- [ ] Copilot CLI: a real answer after resume, waits for the monthly limit to renew
- [x] Copilot Chat in VS Code, history and search
- [x] Antigravity CLI: history and search. The app encrypts conversations, so only its plans and notes are shown
- [x] Status of Codex and Copilot from their records; button that opens VS Code or Antigravity
- [x] Label with agent and place on every session, filters, switch to turn a source off
- [x] Statistics per agent, where usage is recorded

Rule for all agents: never read sign-in files (for example `~/.gemini/oauth_creds.json`), read conversations only, send nothing out.

## 4. Subagents and workflows

- [x] Research in a subagent with one click: type only the question, Dispatcher sends it to the session as a subagent task; the result returns to the same session
- [x] Show dynamic workflows that are running: name, step progress (for example 1/3), duration and tokens, on the session strip and in one overview for all sessions
- [x] Show running subagents of each session the same way

## 5. Guide inside Dispatcher

- [x] "Guide" page in the app, searchable from `⌘K`
- [x] Topics: moving a session from another terminal, waiting sessions, review before write, projects and plans with phases, workflows and subagents, copies, schedule, Dock and key, the service
- [x] Short "how" links next to the places where they are needed, for example on a session marked "other terminal"
- [x] First start: a few steps that lead to the first session and project

## 6. Continue a conversation in another agent

The same conversation goes on in another agent as a new session; the original is only read. Tried with the versions of December 2026:
Codex has an official import of Claude conversations, Copilot has `copilot sessions import` (text only, not in its documentation),
Claude resumes a session file written in its own format (not an official feature), Antigravity has no import.

- [x] Claude to Codex and Codex to Claude, with preview, hidden secrets, a size limit and a link to the original (2.9.0)
- [x] Copilot, Copilot Chat and Antigravity conversations as a source for Claude and Codex (2.9.0; preview checked, answer not yet)
- [x] Into Antigravity: a new session that starts from a file with the conversation (2.10.0)
- [ ] Into Copilot, through its import, once the monthly limit renews
- [x] When an agent stops because its limit is used up, offer "Continue in..." right there (2.10.0; Claude and Copilot checked on real records)
- [ ] Same for Codex and Antigravity: Codex is written but no real record was available to check it, Antigravity does not have it yet

## 7. Public repository

- [x] Tests with invented data, checks before commit and push, and the same checks on GitHub (2.10.1)
- [x] The interface, the guide and the comments in English (2.11.0)
- [x] New name in English: Dispatcher, before it was Dispečer (3.0.0)
- [x] Limits of Claude and Codex in one place, with a warning before one is used up; Copilot and Antigravity do not record theirs (3.1.0)
- [x] "Waiting for you" also when an agent asks whether to trust a folder (3.1.0; checked with Claude, Codex, Copilot and Antigravity)
- [x] Warning when two active sessions change the same file (3.1.0)
- [x] Today: what was done, what stopped and what needs you (3.1.0)
- [x] Demo with invented data, pictures and a contributing guide (3.1.0)
- [x] A separate git worktree also for Codex, Copilot and Antigravity, and a hint when a session is already open in the folder (3.1.1; checked with Codex)
- [x] After a restart of Dispatcher the history is drawn at its own size, without repeated copies of the screen (3.1.1)
- [x] Notifications through macOS while no Dispatcher window is open (3.2.0)
- [x] Finish: commit, merge and remove a separate worktree with one click, with conflicts checked first (3.2.0)
- [x] Finish also for worktrees that Claude has locked, and scheduled tasks in a separate worktree (3.2.1)
- [x] A click on a notification opens Dispatcher at that session (3.2.1, turned on in Settings)
- [x] Setting up with one command and `npm run update` (3.2.2)
- [x] A bar that says when there is a new version, after asking whether it may check (3.3.0)
