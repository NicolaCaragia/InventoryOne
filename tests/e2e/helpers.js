// Funzioni comuni delle prove con browser (Playwright). Si lanciano contro un server già avviato:
//   BASE=http://localhost:8765 node e2e-desktop.js
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8765';
const ADMIN = { email: process.env.ADMIN_EMAIL || 'admin@example.com', password: process.env.ADMIN_PASSWORD || 'Admin-Password-1' };
let failed = 0;
const check = (name, cond, extra) => { if (!cond) failed++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || extra === undefined ? '' : '  → ' + JSON.stringify(extra))); };
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
async function open(kind) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext(kind === 'phone'
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, acceptDownloads: true }
    : { viewport: { width: 1400, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/status of (401|403|404|409|422)|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push('console: ' + m.text()); });
  return { browser, ctx, page, errors };
}
async function login(page, who = ADMIN) {
  await page.goto(BASE + '/login');
  await page.fill('input[name=email]', who.email); await page.fill('input[name=password]', who.password); await page.click('button[type=submit]');
  await page.waitForSelector('main', { timeout: 15000 });
}
async function finish(name, browser, errors) {
  check('nessun errore in console', errors.length === 0, errors);
  await browser.close();
  console.log(failed ? `\n${name}: ${failed} controlli falliti` : `\n${name}: tutto ok`);
  process.exit(failed ? 1 : 0);
}
module.exports = { BASE, ADMIN, check, open, login, finish, chromium };
