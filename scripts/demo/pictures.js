// The pictures in docs/images, taken with Playwright from the running demo. `node scripts/demo.mjs --pictures` fills in LINK
// and OUT and prints where the finished file is; that file is one function that takes a Playwright page.
async page => {
  const LINK = '%LINK%', OUT = '%OUT%', browser = page.context().browser(), done = [];
  async function shoot(name, colorScheme, steps) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme, reducedMotion: 'reduce' }), p = await context.newPage();
    try {
      p.on('pageerror', e => done.push(name + ': ' + e.message));
      await p.goto(LINK); await p.locator('.strip').nth(5).waitFor(); await steps(p); await p.waitForTimeout(4000); await p.locator('#toast').waitFor({ state: 'hidden' });
      await p.screenshot({ path: OUT + '/' + name + '.png' }); done.push(name);
    } finally { await context.close(); }
  }
  const open = (p, title) => p.locator('.strip', { hasText: title }).first().click();
  const main = p => open(p, 'Check every price calculation');
  await shoot('main-dark', 'dark', main);
  await shoot('main-light', 'light', main);
  await shoot('review', 'dark', async p => { await open(p, 'Subtract vouchers'); await p.getByRole('button', { name: 'Look at the change' }).click(); await p.locator('.decide').waitFor(); });
  await shoot('plan', 'dark', async p => { await p.locator('#tab-p').click(); await p.locator('.pcard', { hasText: 'Online shop' }).click(); await p.locator('.phase').first().waitFor(); });
  await shoot('continue', 'dark', async p => { await open(p, 'Show the order status'); await p.locator('.review').getByRole('button', { name: 'Continue in Codex' }).click(); await p.locator('.carry details').waitFor(); await p.locator('.carry summary').click(); });
  return done;
}
