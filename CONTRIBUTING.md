# Contributing

Bug reports, ideas and pull requests are welcome. For a larger change open an issue first, so that we agree on it before you write it.
Report security problems only as described in [SECURITY.md](SECURITY.md), never in an issue or a pull request.

## Setup

You need macOS or Linux, Node 22.13 or newer, `python3`, `git` and `gitleaks` (`brew install gitleaks`).

    npm ci --ignore-scripts
    npm run setup             # turns on the checks before commit and push

Commit with the noreply address from GitHub > Settings > Emails; the checks refuse a personal one.

## Run it with invented data

    npm run demo

It prints a link to a Dispatcher with made-up projects and sessions in every state. No agent is needed or started, your own sessions
are not read, and Ctrl+C removes everything. Use it to try a change and for every picture you attach.

## Tests

    npm test                  # a few seconds; also works without any agent installed
    npm run guard             # secrets and personal data in the files and in the history

Add a test for what you change. Tests import `test/helper.mjs` first, which gives them a temporary HOME.

## Rules of the code

- No new dependencies and no build step.
- No requests to other computers, except the check for a new version that the user agreed to (`lib/update.mjs`). Dispatcher listens only on this one.
- A change that users notice gets a line in `CHANGELOG.md`.
- No `innerHTML`, `eval` or inline scripts. Text reaches the page only through DOM nodes (`el()` in `public/core.js`).
- Looking at a repository must not run programs from it (`quiet()` in `lib/git.mjs`).
- Conversations are only read. Files with sign-in data are never opened.
- Tests, examples and pictures use invented data: no real names, paths, conversations or keys.
- Code, comments, the interface and commit messages are in English. Keep to the style of the file you are in.

## Pull requests

1. Fork the repository and make a branch in your fork.
2. Keep one topic in one pull request, and say what changes for the user.
3. Open it against `main`. The checks run there too.

Only the owner updates `main`, so a pull request may be merged with small edits, or wait a while.

## New pictures

The pictures in `docs/images` come from the demo. Run `node scripts/demo.mjs --pictures`: it prints the path of a file with one
function, `async page => …`. Run that function with Playwright in Chromium, then press Ctrl+C in the demo, which also makes the
pictures smaller. Look at each one before you commit it.
