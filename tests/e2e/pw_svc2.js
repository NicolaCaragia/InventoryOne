const { chromium } = require('playwright');
const BASE = 'http://localhost:8765';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto(BASE + '/login'); await page.fill('#email', 'admin@example.com'); await page.fill('#pw', 'Admin-Password-1'); await page.click('#go'); await page.waitForURL(BASE + '/'); await page.waitForTimeout(1000);
  await page.click('[data-nav="assets"]'); await page.waitForTimeout(900);
  console.log('asset: url', page.url(), '| conteggio:', await page.textContent('[data-draw="as_count"]'), '| kpi:', await page.evaluate(() => [...document.querySelectorAll('[data-draw="as_kpi"] .inv-kpi')].map(k => k.innerText.replace(/\s+/g, ' '))));
  await page.screenshot({ path: 'shot31_assets.png' });
  // filtro stato
  await page.selectOption('.as-sel[data-f="status"]', 'in_riparazione'); await page.waitForTimeout(700);
  console.log('in riparazione:', await page.textContent('[data-draw="as_count"]'));
  await page.click('#pagina-assets .inv-btn:has-text("Azzera filtri")'); await page.waitForTimeout(700);
  await page.fill('.as-q', 'proliant dl380 gen11'); await page.waitForTimeout(800);
  console.log('ricerca:', await page.textContent('[data-draw="as_count"]'));
  await page.fill('.as-q', ''); await page.waitForTimeout(600);
  // nuovo asset
  await page.click('#pagina-assets .inv-btn:has-text("Nuovo asset")'); await page.waitForTimeout(400);
  const dlg = page.locator('dialog.as-dlg');
  await dlg.locator('input').nth(0).fill('Palo Alto'); await dlg.locator('input').nth(1).fill('PA-440'); await dlg.locator('input').nth(2).fill('E2E-SER-001');
  await dlg.locator('input[type=date]').nth(1).fill('2027-03-01');
  await dlg.locator('button:has-text("Crea asset")').click(); await page.waitForTimeout(1200);
  const title = await page.evaluate(() => document.querySelector('dialog.as-dlg .if-title').innerText);
  console.log('creato, finestra:', title, '| url:', page.url());
  await page.screenshot({ path: 'shot31_asset_dialog.png' });
  // QR presente
  console.log('qr img caricata:', await page.evaluate(() => { const i = document.querySelector('dialog.as-dlg .as-qr img'); return i && i.complete && i.naturalWidth > 0; }));
  // cambio stato: in uso presso un cliente
  const dl = page.locator('dialog.as-dlg');
  await dl.locator('select').first().selectOption('in_uso'); await page.waitForTimeout(200);
  await dl.locator('select').nth(1).selectOption({ index: 1 });
  await dl.locator('button:has-text("Applica")').click(); await page.waitForTimeout(1200);
  console.log('dopo stato:', await page.evaluate(() => document.querySelector('dialog.as-dlg .as-qr').innerText.replace(/\s+/g, ' ').slice(0, 80)));
  console.log('storico:', await page.evaluate(() => [...document.querySelectorAll('dialog.as-dlg .as-hist li')].map(l => l.innerText.replace(/\s+/g, ' ').replace(/^[^·]*· /, ''))));
  // etichetta
  const [pop] = await Promise.all([ctx.waitForEvent('page'), page.click('dialog.as-dlg a:has-text("Stampa etichetta")')]);
  await pop.waitForLoadState(); console.log('etichetta:', await pop.title(), '| svg:', await pop.locator('.lb svg').count());
  await pop.screenshot({ path: 'shot31_label.png' }); await pop.close();
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  console.log('dopo chiusura, url:', page.url());
  // selezione e etichette multiple
  await page.locator('tbody[data-draw="as_rows"] input[type=checkbox]').nth(0).check(); await page.locator('tbody[data-draw="as_rows"] input[type=checkbox]').nth(1).check();
  console.log('bottone etichette:', await page.textContent('.inv-btn[data-draw="as_tools_state"]'));
  // deep link
  await page.goto(BASE + '/asset/AST-000001'); await page.waitForTimeout(1500);
  console.log('deep link:', await page.evaluate(() => (document.querySelector('dialog.as-dlg .if-title') || {}).innerText), '|', page.url());
  await page.keyboard.press('Escape');
  // utenti
  await page.click('[data-nav="utenti"]'); await page.waitForTimeout(900);
  console.log('utenti righe:', await page.locator('tbody[data-draw="us_rows"] tr').count(), '| registro righe:', await page.locator('tbody[data-draw="us_audit"] tr').count(), '| tecnici:', await page.locator('[data-draw="us_techs"] span').count());
  await page.screenshot({ path: 'shot31_utenti.png' });
  // nuovo utente di sola lettura
  const inputs = page.locator('#pagina-utenti .us-form').first();
  await inputs.locator('input').nth(0).fill('lettore@example.com'); await inputs.locator('input').nth(1).fill('Lettore'); await inputs.locator('select').selectOption('lettura'); await inputs.locator('input').nth(2).fill('Password-Valida-1');
  await inputs.locator('button').click(); await page.waitForTimeout(800);
  console.log('utenti dopo creazione:', await page.locator('tbody[data-draw="us_rows"] tr').count());
  // logout e accesso come lettore
  await page.click('.inv-btn:has-text("Esci")'); await page.waitForURL(/\/login/);
  await page.fill('#email', 'lettore@example.com'); await page.fill('#pw', 'Password-Valida-1'); await page.click('#go'); await page.waitForURL(BASE + '/'); await page.waitForTimeout(1000);
  console.log('lettore: menu admin nascosto:', await page.evaluate(() => document.getElementById('nav-admin').hidden));
  await page.click('[data-nav="assets"]'); await page.waitForTimeout(800);
  console.log('lettore: bottone Nuovo asset presente:', await page.locator('.inv-btn:has-text("Nuovo asset")').count());
  await page.click('[data-nav="clienti-all"]'); await page.waitForTimeout(400);
  console.log('lettore: Abilita Modifica attivo:', await page.evaluate(() => !document.querySelector('#clienti .inv-editbtn').classList.contains('inv-off')));
  await page.goto(BASE + '/?page=utenti'); await page.waitForTimeout(800);
  console.log('lettore su ?page=utenti ->', page.url());
  // tedesco
  await page.click('.inv-lang button[data-lang="de"]'); await page.waitForTimeout(400);
  await page.click('[data-nav="assets"]'); await page.waitForTimeout(800);
  console.log('DE asset:', await page.evaluate(() => document.querySelector('#pagina-assets h1').innerText), '|', await page.textContent('.as-sel[data-f="status"] option:nth-child(2)'));
  console.log('ERRORI:', errors.filter(e => !/401|403/.test(e)).length ? errors : 'nessuno (esclusi 401/403 attesi)');
  await browser.close();
})();
