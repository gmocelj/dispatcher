# Edge hunt profile

Read by the `/edge-hunt` skill. Project configuration only; the rules of the skill still apply.

## Hot paths

In this order, because a mistake here loses work or runs something the user did not allow:

1. `lib/sessions.mjs`, `lib/terminals.mjs`, `lib/hold.py`: which sessions are open, one process per conversation, terminals that outlive the server
2. `lib/finish.mjs`, `lib/git.mjs`, `worktreeRemove`, `tidy` and `around` in `lib/api.mjs`: everything that commits, merges or deletes a folder
3. `launch`, `startNew`, `claude` in `lib/api.mjs`, `lib/review.mjs`, `lib/asks.mjs`: permissions, and review before write
4. `lib/store.mjs` and the `*Save` / `*Set` calls in `lib/api.mjs`: what the user wrote, changed from several windows
5. `runSchedule`, `tick`, `slot`, `early`, `moveWaiting` in `lib/api.mjs`: what runs while nobody is looking
6. `lib/today.mjs`, `lib/stats.mjs`, `lib/limits.mjs`, `lib/notify.mjs`, `lib/carry.mjs`: numbers and texts made from records
7. `public/pages.js`, `public/panel.js`, `public/side.js`: forms and lists

Mode `diff`: the changed files and their direct callers. When the diff is empty, ask for the scope; the whole code is about 4,000 dense lines and fits one hunter.

## Guide

The best source for "expected", in this order: `public/guide.js` (what the app promises), `CHANGELOG.md`, "Rules of the code" in `CONTRIBUTING.md`, comments next to the code. Rules to hunt against:

- One conversation belongs to one process.
- "Not known" is not "nothing is open": when `claude agents` fails, nothing is deleted, moved or started twice.
- The user confirms what they saw. If it changed since then, they look again.
- A form does not overwrite what another window changed.
- Things are matched by ID and by real path, never by name, by the beginning of a path, or by a short git name.
- The same number has the same meaning on every page, in copied text and in notifications.
- Looking at a repository runs nothing from it. Conversations are only read. Sign-in files are never opened.

## Prior findings

Fixed, do not report again: `test/edge-*.test.mjs` (hunt of 2026-12-31, whole code). Open boxes in `ROADMAP.md` are known gaps.

The leads that this hunt left without proof were all confirmed and fixed on 2027-01-01: `test/edge-leads.test.mjs`.

Known limits, not findings: `/resume` of an older conversation inside a new Codex terminal is not connected with that terminal; one track removed and another added in the same edit counts as a rename.

## Charters

The five default ones, and:

6. **Unknown state:** `claude agents` fails, is slow, or `claude` is missing, also right after a restart of the server.
7. **Between looking and doing:** the state changes after a dialog or a preview is shown, and before it is confirmed.
8. **Folders and git:** links, a worktree inside the repository, `app` next to `app-old`, a tag named like a branch, renames, files staged only in part, detached HEAD, a new repository.
9. **Double click and two requests at once:** every `await` between a check and the action that relies on it.
10. **Copies:** a copied, forked or carried-over conversation in lists, tokens, plans and tracks.

## Test conventions

- Findings go to `test/known_bugs/<topic>.test.mjs`; `npm test` takes only `test/*.test.mjs`. Each test begins with a `// BUG:` line that names the cause. With the fix, the test moves to `test/edge-<topic>.test.mjs`, without that line.
- Import `test/helper.mjs` before anything from `lib/`: it sets an invented HOME. Use its `server()`, `repo()`, `claudeSession()`, `put()`, `until()`.
- The stand-ins for the agents are in `test/bin`. The answer of `claude agents` is the file `agents.json` in the invented HOME: a list, or text that is not JSON for a failure. It is kept for 1.5 seconds, so wait 1.6 before the next look.
- For the page use `browser()` from `test/dom.mjs`: the real files from `public/` against the real server. Wait for text that only this test shows, such as a file name of its own; the previous test may still be drawn.
- Close every terminal that a test opens. Before the server is stopped in the middle of a test, wait until its terminals show `READY`.
- Invented data only: no real names, home paths, e-mail addresses or anything like a key. The check before a commit refuses them.

## Forbidden edits

`server.mjs`, `lib/`, `public/`, `scripts/`, `install.sh`, `.githooks/`, `.github/`, `package.json`, `package-lock.json`, `test/helper.mjs`, `test/dom.mjs`, `test/bin/`, existing tests.

Never run: `install.sh`, `npm start`, `npm run service:*`, `npm run key*`, `launchctl`, `systemctl`, `osascript`, a real agent. Never read the real `~/.claude`, `~/.codex`, `~/.copilot`, `~/.gemini` or `~/.dispatcher`. The user's own Dispatcher may be running.

## Run commands

    npm ci --ignore-scripts                                       # once, in a new worktree
    caffeinate -ims node --test test/known_bugs/<topic>.test.mjs  # one file; on Linux without caffeinate
    caffeinate -ims npm test                                      # about 20 seconds, files run at the same time
    npm run demo                                                  # invented data, for a look in a real browser

Programs left behind by tests, which should be none:

    ps -axww -o pid=,command= | grep '[h]old\.py.*/tmp/dsp-'

Stop only those with the path of your own worktree; other sessions may be testing too.

## Stamp

None. The push guard (`.githooks/pre-push`) runs the tests and the checks for secrets, and does not ask for a hunt.
