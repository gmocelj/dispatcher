# Security

Dispatcher can open terminals on your computer, so security problems matter. Only the latest version gets fixes.

Please report a problem privately: on GitHub open **Security > Report a vulnerability**. Do not open a public issue,
and do not include keys, conversations or the contents of `~/.dispatcher`.

What it protects against: web sites open in your browser, other users of the same computer, and contents of
conversations and repositories shown in the page. What it does not: programs that already run as you, and what the
agents themselves do with the permissions you give them.

Known limits on a computer shared with other people:

- Prompts and project instructions are passed to the agents as arguments, so other users can see them in the process list.
- While Dispatcher is stopped, another user can take its port. A tab that is still open would then send them the key.
  Close the tab when you stop Dispatcher; `npm run key:new` replaces the key.
