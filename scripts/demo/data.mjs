// Invented data for the demo: a small made-up furniture shop, its repositories, and the records of three agents.
// Writes only under the given HOME and DATA.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const PRICE = `import { round } from '../money.mjs';

// All amounts are whole cents.
export function lineTotal(line) {
  return line.price * line.quantity;
}

export function subtotal(cart) {
  return cart.lines.reduce((sum, line) => sum + lineTotal(line), 0);
}

export function shipping(cart, rates) {
  const weight = cart.lines.reduce((sum, line) => sum + line.weight * line.quantity, 0);
  const rate = rates.find(r => weight <= r.upTo) ?? rates.at(-1);
  return subtotal(cart) >= rate.freeFrom ? 0 : rate.price;
}

export function tax(amount, percent) {
  return round(amount * percent / 100);
}

export function total(cart, { rates, taxPercent }) {
  const goods = subtotal(cart);
  const delivery = shipping(cart, rates);
  return {
    goods,
    delivery,
    tax: tax(goods + delivery, taxPercent),
    total: goods + delivery + tax(goods + delivery, taxPercent),
  };
}
`;
const PRICE_NEW = PRICE.replace(`import { round } from '../money.mjs';
`, `import { round } from '../money.mjs';
import { discountFor } from '../voucher/discount.mjs';
`).replace(`export function total(cart, { rates, taxPercent }) {
  const goods = subtotal(cart);
`, `export function total(cart, { rates, taxPercent, voucher = null }) {
  const discount = voucher ? discountFor(voucher, cart) : 0;
  const goods = Math.max(0, subtotal(cart) - discount);
`).replace(`    goods,
    delivery,
`, `    goods,
    discount,
    delivery,
`);
const PLAN = `# Vouchers and gift cards

## Phase 1: Data and rules

Depends on nothing.

- [x] Table for vouchers with code, kind, value and dates
- [x] Rules: one voucher per order, never below zero
- [x] Import of the codes that are already printed

## Phase 2: Checkout

Depends on phase 1.

- [x] Check a code and explain why it is refused
- [ ] Subtract the discount before tax
- [ ] Show the discount on the invoice

## Phase 3: Gift cards

Can run at the same time as phase 2.

- [ ] Buy a card and send it by e-mail
- [ ] Pay a part of the order with a card

## Phase 4: Back office

- [ ] List of vouchers with how often each was used
- [ ] Export for bookkeeping
`;

export function build({ HOME, DATA, env }) {
  const now = Date.now(), iso = t => new Date(t).toISOString(), W = n => path.join(HOME, 'Work', n), alive = [], screens = {}, labels = {};
  let seed = 11, n = 0; const rnd = k => (seed = (seed * 1103515245 + 12345) % 2147483648) % k, uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  const put = (f, t, at) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Array.isArray(t) ? t.map(o => JSON.stringify(o)).join('\n') + '\n' : t); if (at) fs.utimesSync(f, new Date(at), new Date(at)); return f; };

  // ---------- repositories ----------
  const git = (dir, at, ...a) => execFileSync('git', ['-C', dir, ...a], { env: { ...env, GIT_AUTHOR_DATE: iso(at), GIT_COMMITTER_DATE: iso(at) }, stdio: 'pipe' });
  put(path.join(HOME, '.gitconfig'), '[user]\n\tname = Alex Demo\n\temail = alex@example.com\n[init]\n\tdefaultBranch = main\n[commit]\n\tgpgsign = false\n');
  function repo(name, commits) { const d = W(name); fs.mkdirSync(d, { recursive: true }); git(d, now, 'init', '-q'); for (const [days, message, files] of commits) save(name, days, message, files); return d; }
  const save = (name, days, message, files) => { const d = W(name), at = now - days * DAY; for (const [f, t] of Object.entries(files)) put(path.join(d, f), t); git(d, at, 'add', '-A'); git(d, at, 'commit', '-qm', message); };
  const pkg = (name, scripts) => JSON.stringify({ name, private: true, type: 'module', scripts }, null, 2) + '\n';

  const api = repo('shop-api', [
    [40, 'Start the shop API', { 'package.json': pkg('shop-api', { dev: 'node --watch src/server.mjs', test: 'node --test', lint: 'eslint src' }), 'README.md': '# Shop API\n\nCart, checkout and orders for the online shop.\n', 'CLAUDE.md': '# Shop API\n\n- Amounts are whole cents, never fractions.\n- Every change of a price rule needs a test.\n', 'src/server.mjs': "import http from 'node:http';\n\nhttp.createServer((req, res) => res.end('ok')).listen(3000);\n" }],
    [33, 'Money helpers that work in cents', { 'src/money.mjs': 'export const round = cents => Math.round(cents);\nexport const format = cents => (cents / 100).toFixed(2);\n' }],
    [26, 'Cart prices with shipping and tax', { 'src/cart/price.mjs': PRICE, 'test/price.test.mjs': "import test from 'node:test';\n\ntest('shipping is free above the limit', () => {});\n" }],
    [19, 'Order confirmation by e-mail', { 'src/orders/confirm.mjs': 'export const subject = order => `Your order ${order.number}`;\n' }],
  ]);
  git(api, now, 'switch', '-qc', 'stock-check'); save('shop-api', 16, 'Reserve stock while a customer pays', { 'src/stock/reserve.mjs': 'export const minutes = 15;\n' }); save('shop-api', 14, 'Release the stock when payment fails', { 'src/stock/release.mjs': 'export const release = order => order.lines.length;\n' });
  git(api, now, 'switch', '-q', 'main'); save('shop-api', 15, 'Round tax once per order', { 'src/tax.mjs': 'export const once = true;\n' }); git(api, now - 13 * DAY, 'merge', '-q', '--no-ff', '-m', 'Merge stock-check', 'stock-check');
  save('shop-api', 9, 'Plan for vouchers and gift cards', { 'PLAN.md': PLAN.replaceAll('[x]', '[ ]') }); git(api, now, 'switch', '-qc', 'vouchers');
  save('shop-api', 6, 'Voucher table and rules', { 'src/voucher/rules.mjs': 'export const rules = { perOrder: 1, belowZero: false };\n', 'src/voucher/check.mjs': "export function check(voucher, today) {\n  if (!voucher) return 'unknown';\n  if (voucher.until < today) return 'expired';\n  return '';\n}\n" });
  save('shop-api', 2, 'Import printed voucher codes', { 'src/voucher/import.mjs': "export const clean = code => code.trim().toUpperCase();\n", 'PLAN.md': PLAN });
  put(path.join(api, 'src/voucher/discount.mjs'), "import { round } from '../money.mjs';\nimport { subtotal } from '../cart/price.mjs';\n\nexport function discountFor(voucher, cart) {\n  const goods = subtotal(cart);\n  const value = voucher.kind === 'percent' ? round(goods * voucher.value / 100) : voucher.value;\n  return Math.min(goods, value);\n}\n");
  put(path.join(api, 'src/voucher/check.mjs'), "export function check(voucher, today) {\n  if (!voucher) return 'unknown';\n  if (voucher.from > today) return 'too early';\n  if (voucher.until < today) return 'expired';\n  if (voucher.used >= voucher.limit) return 'used up';\n  return '';\n}\n");
  const web = repo('shop-web', [
    [38, 'First pages of the shop', { 'package.json': pkg('shop-web', { dev: 'node dev.mjs', build: 'node build.mjs' }), 'index.html': '<!doctype html>\n<title>Shop</title>\n', 'src/filter.js': 'export function apply(form) {\n  form.submit();\n}\n' }],
    [21, 'Product page with larger pictures', { 'src/product.js': 'export const width = 960;\n' }], [4, 'Address form', { 'src/address.js': "export const fields = ['name', 'street', 'city', 'postcode'];\n" }],
  ]);
  put(path.join(web, 'src/filter.js'), "export async function apply(form, list) {\n  const query = new URLSearchParams(new FormData(form));\n  history.replaceState(null, '', '?' + query);\n  list.replaceChildren(...await load(query));\n}\n\nasync function load(query) {\n  const reply = await fetch('/products?' + query);\n  return (await reply.json()).map(card);\n}\n");
  const stock = repo('warehouse', [[35, 'Shelves and stock counts', { 'README.md': '# Warehouse\n', 'stock/count.py': 'def difference(expected, counted):\n    return counted - expected\n' }], [11, 'Print shelf labels', { 'stock/labels.py': 'WIDTH = 62\n' }]]);
  put(path.join(stock, 'stock/csv_import.py'), 'import csv\n\n\ndef rows(path):\n    with open(path, newline="") as file:\n        yield from csv.DictReader(file)\n');
  const app = repo('customer-app', [[30, 'Empty app with sign-in', { 'README.md': '# Customer app\n', 'lib/home.dart': 'class Home {}\n' }], [8, 'Order list', { 'lib/orders.dart': 'class Orders {}\n' }]]);

  // ---------- conversations ----------
  const line = (id, cwd, branch, at, role, content, more = {}) => ({ parentUuid: null, isSidechain: false, cwd, gitBranch: branch, sessionId: id, type: role, uuid: uuid(), timestamp: iso(at), message: { role, content, ...(role === 'assistant' ? { id: 'msg_' + n, model: more.model || 'claude-opus-5-6', usage: { input_tokens: 2000 + rnd(9000), output_tokens: more.out || 400 + rnd(2600) } } : {}) } });
  const file = (cwd, id) => path.join(HOME, '.claude/projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), id + '.jsonl');
  function claude(cwd, branch, title, ago, talk, extra = []) { // talk: texts, the user first, and tools as [name, input]
    const id = uuid(), end = now - ago, L = talk.flatMap((t, i) => { const at = end - (talk.length - i) * 2 * MIN; const tool = 'tool_' + n; return Array.isArray(t) ? [line(id, cwd, branch, at, 'assistant', [{ type: 'tool_use', id: tool, name: t[0], input: t[1] }]), line(id, cwd, branch, at + 1000, 'user', [{ type: 'tool_result', tool_use_id: tool, content: 'ok' }])] : line(id, cwd, branch, at, t.startsWith('> ') ? 'user' : 'assistant', t.startsWith('> ') ? t.slice(2) : [{ type: 'text', text: t }]); });
    L.forEach((o, i) => { o.parentUuid = L[i - 1]?.uuid || null; }); put(file(cwd, id), [...L, { type: 'custom-title', customTitle: title, sessionId: id }, ...extra], end); return id;
  }
  const voucher = claude(api, 'vouchers', 'Subtract vouchers before tax at checkout', 2 * MIN, ['> Work on phase 2 of PLAN.md: subtract the voucher discount before tax.', 'I will read the plan and the price rules first.', ['Read', { file_path: api + '/src/cart/price.mjs' }], ['Write', { file_path: api + '/src/voucher/discount.mjs' }], ['Edit', { file_path: api + '/test/price.test.mjs' }], 'The discount is ready. Next it goes into the total, before tax is calculated.']);
  screens[voucher] = { status: 'waiting', edit: { file: path.join(api, 'src/cart/price.mjs'), content: PRICE_NEW }, screen: [
    ['you', 'Work on phase 2 of PLAN.md: subtract the voucher discount before tax.'], ['say', 'I will read the plan and the price rules first.'], ['tool', 'Read(PLAN.md)'], ['out', PLAN.split('\n').length - 1 + ' lines'], ['tool', 'Read(src/cart/price.mjs)'], ['out', PRICE.split('\n').length - 1 + ' lines'],
    ['say', 'Tax is calculated from goods and delivery together, so the discount has to come off the goods before that. A voucher may never bring the order below zero.'], ['tool', 'Write(src/voucher/discount.mjs)'], ['out', '9 lines'],
    ['tool', 'Write(src/cart/price.mjs)'], ['ask', 'Do you want to make this change to price.mjs?'], ['pick', '❯ 1. Yes'], ['pick', '  2. Yes, and do not ask again in this session'], ['pick', '  3. No, and tell what to do differently']],
    after: [['out', 'Written'], ['say', 'The discount is now subtracted before tax, and the total shows it separately. I marked the item in PLAN.md.']] };

  const audit = claude(api, 'vouchers', 'Check every price calculation for rounding errors', 1 * MIN, ['> Look for places where an amount is rounded more than once. Use a workflow and check every finding twice.', 'I started a workflow with three phases. The first one found 14 places to look at.', ['Edit', { file_path: api + '/test/price.test.mjs' }]]);
  screens[audit] = { status: 'busy', seconds: 412, screen: [
    ['you', 'Look for places where an amount is rounded more than once. Use a workflow and check every finding twice.'], ['say', 'I will split this into three phases: find the places, check each one separately, then write a report.'],
    ['tool', 'Workflow(rounding-check)'], ['out', 'Running in the background'], ['say', 'The first phase is done. It found 14 places where an amount is rounded, in 6 files:'],
    ['out', 'src/cart/price.mjs      tax() is called twice for the same order'], ['out', 'src/orders/invoice.mjs  every line is rounded, then the sum again'], ['out', 'src/orders/refund.mjs   part of a refund loses one cent'],
    ['say', 'Each of them is now checked by a separate agent that tries to prove the finding wrong. Two are confirmed so far, one was a false alarm.'], ['tool', 'Bash(node --test test/price.test.mjs)'], ['out', '12 tests, all passed'],
    ['say', 'While the agents work, I am writing a test for each confirmed finding, so that the mistake cannot come back:'], ['tool', 'Update(test/price.test.mjs)'], ['out', '18 lines added'],
    ['add', "+ test('tax is rounded once for the whole order', () => {"], ['add', '+   const cart = { lines: [{ price: 333, quantity: 3, weight: 1 }] };'], ['add', '+   assert.equal(total(cart, options).tax, 210);'], ['add', '+ });'],
    ['say', 'The new test fails, as expected. I will not change the calculation before the workflow ends and you have seen the report.']] };
  const base = file(api, audit).replace(/\.jsonl$/, ''), run = 'wf_rounding1', script = put(path.join(base, 'workflows/rounding-check.js'), "export const meta = { name: 'rounding-check', phases: [{ title: 'Find' }, { title: 'Check' }, { title: 'Report' }] };\n");
  fs.appendFileSync(file(api, audit), JSON.stringify({ type: 'user', isMeta: true, sessionId: audit, timestamp: iso(now), message: { role: 'user', content: [] }, toolUseResult: { runId: run, workflowName: 'rounding-check', summary: 'Finds amounts that are rounded more than once and checks each finding', scriptPath: script } }) + '\n'); fs.utimesSync(file(api, audit), new Date(now - MIN), new Date(now - MIN));
  const agent = (dir, id, began, task, tools, tokens) => { const f = path.join(dir, `agent-${id}.jsonl`); put(f, [], now - began); const L = [{ ...line(audit, api, 'vouchers', now - began, 'user', task), isSidechain: true }, ...tools.map((t, i) => ({ ...line(audit, api, 'vouchers', now - began + (i + 1) * MIN / 2, 'assistant', [{ type: 'text', text: t[1] }, { type: 'tool_use', id: 'tool_' + n, name: t[0], input: {} }], { out: Math.round(tokens / tools.length) }), isSidechain: true }))]; fs.appendFileSync(f, L.map(o => JSON.stringify(o)).join('\n') + '\n'); alive.push(f); return f; }; // the old time first: macOS then also takes it as the time of creation
  const runs = path.join(base, 'subagents/workflows', run), steps = [['find-cart', 'Cart and checkout', 'Find', 7, 1, 18400], ['find-orders', 'Orders and invoices', 'Find', 7, 1, 22100], ['check-tax', 'Tax is rounded twice', 'Check', 4, 1, 9300], ['check-invoice', 'Invoice lines and sum', 'Check', 4, 1, 11800], ['check-refund', 'Refund loses a cent', 'Check', 3, 0, 7600], ['check-shipping', 'Shipping by weight', 'Check', 2, 0, 5200]];
  put(path.join(runs, 'journal.jsonl'), [], now - 7 * MIN); fs.appendFileSync(path.join(runs, 'journal.jsonl'), steps.flatMap(([id, label, phase, , done]) => [{ type: 'started', agentId: id, label, phase }, ...(done ? [{ type: 'result', agentId: id, result: 'ok' }] : [])]).map(o => JSON.stringify(o)).join('\n') + '\n'); alive.push(path.join(runs, 'journal.jsonl'));
  for (const [id, label, , ago, done, tokens] of steps) { const f = agent(runs, id, ago * MIN, label + ': find every place where an amount is rounded and say if it happens twice.', [['Grep', 'I am looking for every call of round().'], ['Read', 'Now I read the code around each call.']], tokens); if (done) { alive.pop(); fs.utimesSync(f, new Date(now - MIN), new Date(now - MIN)); } }

  const sec = ahead => Math.round((now + ahead) / 1000); // how much of the limits is used
  put(path.join(DATA, 'limits/demo.json'), JSON.stringify({ at: now, limits: { five_hour: { used: 83, resetsAt: sec(2 * HOUR) }, seven_day: { used: 41, resetsAt: sec(3 * DAY) } } }));
  const filter = uuid(), filterFile = path.join(HOME, '.codex/sessions', ...iso(now).slice(0, 10).split('-'), `rollout-${iso(now - 20 * MIN).slice(0, 19).replace(/:/g, '-')}-${filter}.jsonl`);
  const codex = (id, cwd, f, at, talk, end = 'task_complete', more = []) => put(f, [{ timestamp: iso(at), type: 'session_meta', payload: { id, cwd, originator: 'codex_cli', git: { branch: 'main' } } }, { timestamp: iso(at), type: 'event_msg', payload: { type: 'task_started' } }, ...talk.flatMap((t, i) => [{ timestamp: iso(at + i * MIN), type: 'response_item', payload: { type: 'message', role: i % 2 ? 'assistant' : 'user', content: [{ type: i % 2 ? 'output_text' : 'input_text', text: t }] } }, ...(i % 2 ? [{ timestamp: iso(at + i * MIN), type: 'token_usage_record', payload: { response_id: 'r' + ++n, model: 'gpt-5-codex', usage: { input_tokens: 9000 + rnd(9000), cached_input_tokens: 6000, output_tokens: 900 + rnd(4000) } } }] : [])]), ...(end ? [{ timestamp: iso(at), type: 'event_msg', payload: { type: end } }] : []), ...more], at + talk.length * MIN);
  codex(filter, web, filterFile, now - 3 * MIN, ['Rebuild the product filter so that the page does not reload', 'The filter now changes the address without a reload. I am adding the loading state.'], '', [{ timestamp: iso(now - MIN), type: 'event_msg', payload: { type: 'token_count', rate_limits: { primary: { used_percent: 34, window_minutes: 300, resets_at: sec(3 * HOUR) }, secondary: { used_percent: 12, window_minutes: 10080, resets_at: sec(5 * DAY) } } } }]); alive.push(filterFile);
  screens[filter] = { status: 'busy', seconds: 96, record: filterFile, screen: [['you', 'Rebuild the product filter so that the page does not reload'], ['say', 'The form is submitted on every change. I will load only the list and keep the address in step, so that a link to a filtered page still works.'], ['tool', 'Edited src/filter.js (+10 -2)'], ['add', '+ const query = new URLSearchParams(new FormData(form));'], ['add', "+ history.replaceState(null, '', '?' + query);"], ['del', '- form.submit();'], ['say', 'Next is the loading state, so that a slow connection does not look broken.']] };

  const copilot = (cwd, name, at, events) => { const id = uuid(), d = path.join(HOME, '.copilot/session-state', id); put(path.join(d, 'workspace.yaml'), `id: ${id}\ncwd: ${cwd}\nname: ${name}\n`); put(path.join(d, 'events.jsonl'), events.map((e, i) => ({ id: 'e' + ++n, timestamp: iso(at + i * 1000), ...e })), at); return id; };
  const usage = () => ({ type: 'session.usage_record', data: { usage: { model: 'gpt-5', inputTokens: 5000 + rnd(9000), cacheReadTokens: 3000, outputTokens: 500 + rnd(2500) } } });
  const csv = copilot(stock, 'Import stock counts from a CSV file', now - 5 * MIN, [{ type: 'user.message', data: { content: 'Import stock counts from a CSV file' } }, { type: 'assistant.message', data: { content: 'The import reads the file row by row. I would like to run the tests now.' } }, usage(), { type: 'permission.requested', data: {} }]), csvFile = path.join(HOME, '.copilot/session-state', csv, 'events.jsonl'); alive.push(csvFile);
  screens[csv] = { status: 'waiting', record: csvFile, screen: [['you', 'Import stock counts from a CSV file'], ['say', 'The import reads the file row by row, so large files are not a problem. Unknown shelves are listed at the end instead of stopping the import.'], ['tool', 'Created stock/csv_import.py (+6)'], ['ask', 'Run this command?  python3 -m unittest'], ['pick', '❯ 1. Yes'], ['pick', '  2. No']], after: [['tool', 'python3 -m unittest'], ['out', '8 tests, all passed'], ['say', 'The import is ready.']] };

  const until = Math.ceil((now + 2 * HOUR) / HOUR) * HOUR;
  const home = claude(app, 'main', 'Show the order status on the home screen', 14 * MIN, ['> Show the status of the last order on the home screen.', 'The home screen now loads the last order and shows its status with the expected day of delivery.', ['Edit', { file_path: app + '/lib/home.dart' }], '> Also show it when the phone is offline.', 'For that the last known status has to be saved on the phone. I will keep it next to the order list and show when it was last refreshed.', ['Edit', { file_path: app + '/lib/orders.dart' }], '> Good. Add a test for the offline case too.']);
  fs.appendFileSync(file(app, home), JSON.stringify({ ...line(home, app, 'main', now - 14 * MIN, 'assistant', [{ type: 'text', text: 'The limit is used up.' }]), isApiErrorMessage: true, error: 'rate_limit', quotaLimits: { resetsAt: until / 1000 } }) + '\n'); fs.utimesSync(file(app, home), new Date(now - 14 * MIN), new Date(now - 14 * MIN));
  screens[home] = { screen: [['you', 'Show the status of the last order on the home screen.'], ['say', 'The home screen now loads the last order and shows its status with the expected day of delivery.'], ['tool', 'Update(lib/home.dart)'], ['out', '24 lines added, 3 removed'], ['you', 'Also show it when the phone is offline.'], ['say', 'For that the last known status has to be saved on the phone. I will keep it next to the order list and show when it was last refreshed.'], ['tool', 'Update(lib/orders.dart)'], ['out', '17 lines added'], ['you', 'Good. Add a test for the offline case too.'], ['ask', 'The usage limit is reached. It resets later today.']] };
  const address = claude(web, 'main', 'Write tests for the address form', 26 * MIN, ['> Write tests for the address form, also for long street names.', 'I added 9 tests. One of them found a real mistake: a postcode with a space was refused. It is fixed.']);
  screens[address] = { screen: [['you', 'Write tests for the address form, also for long street names.'], ['tool', 'Write(test/address.test.js)'], ['out', '74 lines'], ['tool', 'Bash(node --test)'], ['out', '9 tests, 1 failed: a postcode with a space is refused'], ['tool', 'Update(src/address.js)'], ['out', '1 line changed'], ['say', 'I added 9 tests. One of them found a real mistake: a postcode with a space was refused. It is fixed, and all tests pass.']] };

  for (const f of [filterFile, csvFile]) fs.utimesSync(f, new Date(now - 2 * HOUR), new Date(now - 2 * HOUR)); // looks closed until its stand-in opens it

  // ---------- the past, for the list and for statistics ----------
  const WORK = [[api, ['Send the invoice as a PDF', 'Why is checkout slow on Mondays', 'Move prices to whole cents', 'Refunds for a part of an order', 'Write down how orders change state', 'Remove the old shipping table', 'Limit how often sign-in can be tried', 'Tests for tax in other countries', 'Clean up the order log', 'Search orders by phone number', 'Keep the cart for 30 days', 'Explain the payment callbacks']],
    [web, ['Larger pictures on the product page', 'Make the menu work with a keyboard', 'Colors for the winter sale', 'Fix the footer on small screens', 'Show delivery time next to the price', 'Faster first page', 'Compare two products', 'Texts for the returns page']],
    [stock, ['Labels for the new shelves', 'Find products without a shelf', 'Weekly report of missing items', 'Count stock with a scanner', 'Read the old spreadsheet']],
    [app, ['Sign in with a code', 'Order list with pull to refresh', 'Notifications about delivery', 'Dark theme', 'Smaller download size']]];
  const END = ['Done. The tests pass, and I wrote a short note in the README.', 'I found the cause and fixed it. Nothing else had to change.', 'This is ready for review. One question is open, it is at the end of the file.'];
  let k = 0; for (let day = 340; day > 0; day -= 1 + rnd(day > 120 ? 6 : 2)) {
    const [cwd, titles] = WORK[rnd(9) % 4], title = titles[k++ % titles.length], at = now - day * DAY - rnd(6) * HOUR, kind = rnd(10), replies = 3 + rnd(day > 150 ? 12 : 30);
    if (kind < 7) { const id = uuid(), model = rnd(3) ? 'claude-opus-5-6' : 'claude-sonnet-5-6'; put(file(cwd, id), [line(id, cwd, 'main', at, 'user', title), ...Array.from({ length: replies }, (_, i) => line(id, cwd, 'main', at + i * MIN, 'assistant', [{ type: 'text', text: i < replies - 1 ? 'Step ' + (i + 1) + ' is finished.' : END[rnd(3)] }], { model })), { type: 'custom-title', customTitle: title, sessionId: id }], at + replies * MIN); }
    else if (kind < 9) { const id = uuid(); codex(id, cwd, path.join(HOME, '.codex/sessions', ...iso(at).slice(0, 10).split('-'), `rollout-${iso(at).slice(0, 19).replace(/:/g, '-')}-${id}.jsonl`), at, Array.from({ length: replies }, (_, i) => i ? i % 2 ? END[rnd(3)] : 'Continue with the next step' : title)); }
    else copilot(cwd, title, at, [{ type: 'user.message', data: { content: title } }, ...Array.from({ length: Math.ceil(replies / 3) }, usage), { type: 'assistant.message', data: { content: END[rnd(3)] } }, { type: 'assistant.turn_end', data: {} }]);
  }

  // ---------- projects ----------
  const todo = (text, done = false) => ({ id: uuid(), text, done, sessionId: null }), project = (name, folders, more = {}) => ({ id: uuid(), done: false, todos: [], tracks: [], name, folders, brief: '', ...more });
  const shop = project('Online shop', [api, web], { brief: 'The online shop of a small furniture maker. Amounts are whole cents. Ask before you change the database.', plan: path.join(api, 'PLAN.md'), phases: { 'Phase 2: Checkout': voucher }, todos: [todo('Ask bookkeeping how vouchers appear on the invoice'), todo('Decide if vouchers work together with the winter sale'), todo('Order a test card for the payment provider', true)] });
  put(path.join(DATA, 'data.json'), JSON.stringify({ projects: [shop, project('Warehouse', [stock], { todos: [todo('Try the scanner with gloves on')] }), project('Customer app', [app], { todos: [todo('Pictures for the app store'), todo('Test on an old phone')] }), project('Move to the new office', [], { done: true })], sessions: labels, open: [],
    schedules: [{ id: uuid(), enabled: true, prompt: 'Look through the open TODO comments and suggest what to solve first', cwd: api, project: shop.id, days: [1, 2, 3, 4, 5], every: 0, time: '08:30', launch: {} }], templates: [], worktreeSetup: {}, settings: {} }));
  put(path.join(HOME, '.demo/sessions.json'), JSON.stringify(screens)); fs.mkdirSync(path.join(HOME, '.demo/live'));
  return { open: [voucher, audit, filter, csv, home, address], alive };
}
