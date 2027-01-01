// The guide inside the app. Topics are Markdown, shown by the page and found by the palette (⌘K).
import { MAC } from './keys.js';
export const GUIDE = [
  { id: 'start', title: 'First steps', keys: 'start begin how', md: `Dispatcher shows all your sessions in one place: which one waits for you, which one works and which one is idle.

1. **Look at the list on the left.** A yellow session waits for you, a blue one works, a green one is idle.
2. **Click a session** to open it. Sessions from other terminals are read only until you move them.
3. **Turn on notifications** in Settings, to be told when a session waits for you or finishes.
4. **Create a project** if you work in several folders at once.

The most useful shortcuts: \`⌘J\` goes to the next session that waits for you, and \`⌘K\` finds anything.` },
  { id: 'move', title: 'Moving a session from another terminal', keys: 'move take over other terminal vscode bg exit', md: `A session marked “other terminal” is open in VS Code or Terminal.

- **If it is idle:** open it and click **Move here**. Dispatcher closes it there and continues the same conversation here.
- **If it works:** click **Move when done**. Dispatcher waits until the session and its subagents finish, then moves it. The same button cancels.

Text you started there but did not send is lost. If a dev server or something similar was started from the session, Dispatcher warns you, and in an automatic move it does not move the session but tells you.

After the move you can close the old terminal window. Do not open the same session in two places.` },
  { id: 'waiting', title: 'When a session waits for you', keys: 'wait permission notification yellow', md: `A session waits when Claude asks for permission or asks a question, and when any agent asks at the start whether to trust the folder. It is then at the top of the list, in yellow, and the number is also in the window title.

- \`⌘J\` takes you to the next one that waits.
- \`⌃1\` to \`⌃9\` opens the active session with that number.
- \`⌘\\\` shows all open terminals at once.${MAC ? '' : '\n\nInside a terminal \`Ctrl\` belongs to the program that runs there. Click outside the terminal first, or hold the Super (Windows) key instead of \`Ctrl\`.'}

**Notifications:** an open window tells you when a session waits or finishes, if you allow it in the browser. On a Mac, when every window is closed, Dispatcher itself notifies you through macOS. macOS shows those under the name Script Editor.

There, in **Settings**, under **Notifications**, you can choose **Notify me, click to open**. macOS then asks once whether to allow notifications from Dispatcher, and until you allow them you see nothing. A click opens the Dock app, or the browser when there is none, at the session it is about. macOS does not say which one was clicked, so for an older notification Dispatcher opens a session only when it can be no other. Dispatcher makes a small helper app for this in \`~/.dispatcher/notifications\`; nothing is downloaded. You can also send a test there, or turn notifications off.` },
  { id: 'review', title: 'Reviewing changes before they are written', keys: 'diff accept reject permission change', md: `When Claude asks for permission to edit a file, a bar with **Look at the change** appears above the terminal.

- **Accept** writes the change.
- **Leave this part out** skips one part, and you accept the rest. Claude is told what you left out.
- **Reject** does not write it. Say what to change and Claude gets it.
- **Accept everything in this session** means it will not ask about file edits again until the session ends.
- **I will answer in the terminal** gives the question back to the terminal.

It works for Claude sessions started or continued in Dispatcher, and only in modes where Claude asks. In automatic mode there is nothing to review in advance; look at the changes in the panel, under **Changes**.` },
  { id: 'panel', title: 'Panel: changes, files, git', keys: 'git commit push branch worktree files commands stash merge', md: `\`⌘E\` opens the panel next to the terminal.

- **Changes:** what was changed, commit, push and pull. Under **More** are stash, merge, rebase and deleting a branch.
- **Files:** reading and editing files, \`CLAUDE.md\` and memory.
- **History:** commits and branches. A right click on a commit offers more actions.
- **Worktrees:** a separate folder for another branch, so two sessions do not collide. See “Two sessions in the same folder”.
- **Commands:** commands from \`.vscode/tasks.json\` and \`package.json\`, with their output.

\`⌘\` + click on a path in the terminal opens that file in the panel.` },
  { id: 'apart', title: 'Two sessions in the same folder', keys: 'worktree branch separate parallel merge folder', md: `Turn on **In a separate git worktree** when you start a session. The agent then works on a new branch in its own folder, and the sessions cannot overwrite each other.

1. The new folder starts from the last commit. Changes that are not committed and files that git ignores, such as \`.env\`, are not in it.
2. When the agent is done, click **Finish** above the terminal, or next to the folder under **Worktrees** in the panel.
3. You see what will happen: the commits, the files that are not committed yet, and the branch it is merged into. One click commits, merges and removes the folder and the branch.

If both sides changed the same lines, nothing is merged and the main folder stays as it was. Ask the agent to merge the main branch into its own and resolve the conflicts, then click **Finish** again. Finish never pushes anything to a server.

It works for every agent and needs a git repository with at least one commit.` },
  { id: 'overlap', title: 'Two sessions in the same file', keys: 'conflict overlap overwrite same file parallel warning', md: `When two active sessions changed the same file within the last hour, both show **Same file as…** in the list and above the terminal, and you get one message about it.

- **Open the other session** takes you to it, so you can stop one of them or tell it to read the file again.
- **Hide** removes the warning until a new conflict appears.

Subagents of one session are not a conflict, and neither are separate git worktrees: the same file there has another path.

**What is not seen:** files changed by shell commands, for example \`sed\`, a formatter or \`git checkout\`, and changes from Copilot Chat and Antigravity. No warning does not prove that there is no conflict.` },
  { id: 'projects', title: 'Projects and a plan with phases', keys: 'project plan phase task roadmap track template', md: `A project joins several folders, their sessions, tasks and a plan. Sessions join by themselves, by folder.

**The plan** is a plain Markdown file. Headings are phases, and \`- [ ]\` lines are items.

1. Open the project and click **Make it with Claude**, or choose an existing file.
2. Click **Start** next to a phase. A separate session opens just for it.
3. Claude ticks items in the file, and you see the progress live.

When several phases run at once, turn on **In a separate git worktree**. **Finish** merges the changes when a phase is done.

Every new Claude session of the project gets the **Instructions for Claude** from the project settings.` },
  { id: 'running', title: 'Workflows, subagents and research', keys: 'workflow subagent agent research running', md: `**Running**, at the bottom left, shows all workflows and subagents at work, from all Claude sessions. A click on an agent opens its conversation.

**Research** (\`⌘I\`) sends a question to a subagent. The main work is not interrupted, and the answer arrives in the same session. The input field in the terminal should be empty.

“No news” does not mean that an agent stopped. It often waits for a long command, for example tests.` },
  { id: 'copies', title: 'Copy of a session', keys: 'copy fork back earlier message', md: `A copy is a new session with the same conversation so far. The original stays as it is, and from then on neither knows what the other does.

- **The whole session:** More → **Copy the conversation**.
- **From an earlier answer:** open a past session, move the mouse over an answer and click **New copy from here**.

Only the conversation is copied. Files on disk stay as they are now. Do not let the original and the copy change the same folder at the same time.` },
  { id: 'agents', title: 'Codex, Copilot and Antigravity', keys: 'codex copilot gemini antigravity agy filter', md: `All conversations are in the same list. The filter at the top shows only one agent, and in Settings you can turn some off.

- **Codex and Antigravity CLI:** history, search and continuing here.
- **Copilot CLI:** history and search. Continuing works when the \`copilot\` command is installed.
- **Gemini CLI:** not supported, because Google stopped it for personal accounts. Use Antigravity CLI instead.
- **Copilot Chat:** reading and search; you continue it in VS Code.
- **Antigravity app:** only plans and notes, because its conversations are encrypted.` },
  { id: 'continue', title: 'Continuing in another agent', keys: 'continue carry move codex claude limit other model handoff', md: `A conversation from one agent can go on in another, for example when your limit is used up. Open a session that is not working, click **Continue in…** and choose Claude, Codex or Antigravity. If the session is open in a terminal here, the same option is under **More**.

When an agent stops because its limit is used up, this is offered by itself above the terminal. For Claude you also see how long the limit lasts.

Above the buttons at the bottom left you see how much of the limits of Claude and Codex is used; click a line for the time of renewal. Dispatcher warns you once at 80% and once at 95%. For Claude the numbers come from sessions started here, so they appear after the first answer in one.

1. Look at what is sent. Passwords and keys are hidden, but the check does not catch everything.
2. Choose the whole conversation or only the last part. In large conversations the older part is left out by itself.
3. If you want, write the first message right away.

**Carried over:** the text of messages, a short list of what was done, changed files and the git status.

**Not carried over:** results of commands, permissions, running processes and subagents.

Antigravity has no import, so it reads the conversation from a file. That file is in \`~/.dispatcher/carry\` and is deleted after 30 days, at a later transfer.

The original stays unchanged, and the new session has a link to it. Do not let both change the same files at the same time. The conversation is sent to the company of the new agent.` },
  { id: 'today', title: 'Today: the overview of a day', keys: 'today day yesterday summary overview standup stand-up report commits finished stopped', md: `**Today** at the bottom of the left column shows one day: what was worked on, what finished, what stopped and why, and what still needs you. It is made from the records on this computer. No agent is asked, so it uses nothing from your limits.

- Sessions are grouped by project, and the others by folder. Groups and sessions that need you come first, then the ones that work, then the rest.
- **Needs you** means that a session waits for your answer, or stopped because of a used-up limit or an error, or was closed before it finished.
- A session that went on after that day says so instead of a result.
- For git folders you see the commits made that day on local branches, and how many files are not committed now.
- **Previous day** and **Next day** go up to 30 days back. **Copy as text** copies a short Markdown summary without the answers, for example for a stand-up note.

What an agent does not write down is left out:

- **Files** come from edit tools and, in Claude, from the changes it notes after a command. Subagents of Claude and Codex are included. Other changes made by commands are not seen.
- **Tokens** are shown for Claude, Codex and Copilot from the terminal, without subagents.
- **The Antigravity app** keeps its conversations encrypted, so only the time of its last note is known.` },
  { id: 'update', title: 'New versions', keys: 'update version upgrade news banner github', md: `If you agree, Dispatcher asks GitHub once a day which version is the newest. When there is a new one, a bar at the top says so.

- **What is new** shows the changes since your version.
- **Update** does the same as \`npm run update\`: it downloads the new version in a terminal, so you see what happens. With the background service it also restarts Dispatcher; otherwise start it again yourself. Sessions keep working.
- **Hide** removes the bar until the next version.

Nothing is installed by itself. If you have changed files of Dispatcher, the update stops and says so. The question goes out through git and carries nothing about you or your sessions; like for any download, GitHub sees your internet address. Change it in **Settings**, under **Version**.` },
  { id: 'schedule', title: 'Scheduled tasks', keys: 'schedule automatic time', md: `A scheduled task opens a new Claude session with your prompt at the chosen time: once a day, every hour, or every 30 or 15 minutes.

The computer has to be awake. For frequent tasks a new session replaces the previous one when it finishes.

With **In a separate git worktree** every run works on a new branch in its own folder, so it cannot collide with a session you work in. The changes wait there until you click **Finish**. A folder in which nothing changed is removed before the next run. After 10 folders with results the task stops and says so, until you finish or remove some.

Before the first run open a Claude session in that folder once and answer the question about trust. Without that Claude refuses to start there, and the task says so.` },
  { id: 'background', title: 'Background, Dock and key', keys: 'service dock key restart stop npm safari chrome', md: `${MAC ? 'Dispatcher can run as a service that starts when you log in to the Mac: \`npm run service:on\` in its folder.' : 'Start Dispatcher with \`npm start\` in its folder; it runs until you stop it there with Ctrl+C.'} Sessions keep working when you close the window or update Dispatcher. Only **Close** on a terminal ends them, or shutting down the computer and logging out. After that Dispatcher reopens the sessions that were open.

${MAC ? '**Dock:** in Safari choose File → Add to Dock, in Chrome install the page as an app.' : '**As an app:** in Chrome install the page as an app.'}

${MAC ? '**Permission for a folder:** when a session opens Documents, Desktop or another protected folder, macOS asks whether Dispatcher may do that. The answer is valid for every program in every session. Change it in System Settings, Privacy & Security. The service uses a small app for this in \`~/.dispatcher/app\`, made on your Mac with the developer tools of Apple. Without them, or when Dispatcher was started from a terminal, macOS names another program.\n\n' : ''}**The key** protects the terminals from other programs and web sites. ${MAC ? 'If a window asks for it, run this in the Dispatcher folder and paste it:\n\n\`\`\`\nnpm run key\n\`\`\`' : 'If a window asks for it, paste the whole link that \`npm start\` printed.'}

Do not share the key with anyone. If someone may have seen it, \`npm run key:new\` replaces it.

**If Dispatcher does not respond:** ${MAC ? '\n\n\`\`\`\nnpm run service:restart\n\`\`\`' : 'stop it with Ctrl+C and run \`npm start\` again.'}` },
];
