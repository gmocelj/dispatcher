# Changelog

## 3.3.2

- In a narrow window the title of a session stays readable: the buttons move below it.

## 3.3.1

- Small fixes in the tests and in the checks on GitHub. Nothing changes in the app.

## 3.3.0

- A bar at the top says when there is a new version, with what is new and a button that updates. Dispatcher asks first whether it may check.

## 3.2.2

- Setting up with one command, and `npm run update` for new versions.

## 3.2.1

- A click on a notification opens Dispatcher at the session it is about. Turn it on in Settings, under Notifications.
- Scheduled tasks can work in a separate git worktree.
- **Finish** also removes worktrees that Claude has locked.

## 3.2.0

- Notifications through macOS while no Dispatcher window is open.
- **Finish** commits, merges and removes a separate worktree with one click, and looks for conflicts first.

## 3.1.1

- A separate git worktree also for Codex, Copilot and Antigravity, and a hint when a session is already open in the folder.
- After a restart of Dispatcher the terminal no longer shows repeated copies of the screen.

## 3.1.0

- Limits of Claude and Codex in one place, with a warning at 80% and 95%.
- A warning when two active sessions change the same file.
- The Today page: what was done, what stopped and what needs you.
- "Waiting for you" also when an agent asks whether to trust a folder.
- A demo with invented data: `npm run demo`.

## 3.0.0

- The app is called Dispatcher; before it was Dispečer.
