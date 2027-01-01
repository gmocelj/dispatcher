# Changelog

## 3.3.3

- With the background service, macOS now asks for access to a folder in the name of Dispatcher instead of “node”. It asks once more for each folder, and no longer again after every update of Node. For this a small app is made on your Mac, in `~/.dispatcher/app`; nothing is downloaded.
- A scheduled task that ends right after its start, for example because Claude was not yet allowed to work in the folder, says so under Schedule and in a notification.
- On Linux the app and the guide name the keys as they are there, with Ctrl, and no longer mention commands that work only on a Mac. `npm run key:new` works there too.

Sessions and folders in use:

- “Continue here” in two windows, or clicked twice, opens one terminal instead of two processes on the same conversation.
- While Claude does not say which sessions are open, Dispatcher keeps to the last list. It no longer opens such a session twice, moves it, or removes the folder it works in.
- “Default” chosen for the permissions, model or effort of a new session is used, also when Settings say something else. A scheduled task says “As in Settings” when it follows them.
- A new Codex, Copilot or Antigravity terminal no longer takes over an older conversation in the same folder.
- A terminal that was only starting when Dispatcher was restarted is found again.
- “Stop” under Commands belongs to this folder only, not to a worktree or a folder with a similar name.

Finish and changes:

- **Finish** asks you to look again when other files or new commits have appeared, and merges the branch also when a tag has the same name.
- “Stage” and “Stage all and commit” stop at a file that still has the marks of a conflict.
- A file edited in the panel is saved whole or not at all, also when the disk is full.
- “Unstage” takes back both names of a renamed file, and a file that is staged only in part shows its own numbers on each side.

Projects, plans and the schedule:

- What was changed in another window is no longer overwritten by a form that was opened earlier, and a deleted scheduled task does not come back.
- The same is true for Settings: only the setting that you change is saved.
- Folders reached through a link work like any other.
- Sessions stay in a track when it is renamed, join a new project after the old one is deleted, and belong to the plan they were started from. A track shows how many past sessions it has, and all of them.
- A frequent task closes the ended terminal of its previous run. A notification about a task that did not start arrives also when Claude cannot be asked.

Numbers and search:

- Statistics count the whole answer, count a copied conversation once, and follow a change of the time zone. Today no longer counts a copy again, and counts every file in a new folder.
- The preview of “Continue in…” says how many messages of a long Copilot Chat or Antigravity conversation are left out.
- A long conversation says that only its newest messages are shown, and the archived sessions have “Show more”.
- A click on an older notification no longer opens the wrong session.
- The install script works in a folder with `&` in its name.
- A search in one window no longer ends the search in another.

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
