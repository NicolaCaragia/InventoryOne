const { chromium } = require('playwright');
const BASE = 'http://localhost:8765';
(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto(BASE + '/login'); await page.fill('#email', 'admin@example.com'); await page.fill('#pw', 'Admin-Password-1'); await page.click('#go'); await page.waitForURL(BASE + '/'); await page.waitForTimeout(1200);
  console.log('vuoto: widget host:', await page.evaluate(() => document.querySelector('#w-host').innerText.replace(/\s+/g, ' ')));
  await page.screenshot({ path: 'shot32_vuoto.png' });
  // pagine vuote
  for (const nav of ['filtri', 'clienti-all', 'assets']) { await page.click(`[data-nav="${nav}"]`); await page.waitForTimeout(500); }
  // tecnico
  await page.click('[data-nav="utenti"]'); await page.waitForTimeout(600);
  await page.fill('[data-draw="us_techs"] ~ .us-form input', 'Anna Bianchi'); await page.click('button:has-text("Aggiungi tecnico")'); await page.waitForTimeout(700);
  console.log('tecnici:', await page.locator('[data-draw="us_techs"] span').count());
  // cliente
  await page.click('[data-nav="clienti-all"]'); await page.waitForTimeout(400);
  await page.click('.inv-addcl'); await page.fill('.cf-code', '100200'); await page.fill('.cf-name', 'PRIMO CLIENTE'); await page.selectOption('.cf-tech', { label: 'Anna Bianchi' }); await page.click('.cf-save'); await page.waitForTimeout(800);
  console.log('clienti:', await page.textContent('[data-draw="c_count"]'));
  await page.click('.inv-clients tbody tr:has-text("100200")'); await page.waitForTimeout(500);
  await page.click('#dettaglio .inv-editbtn'); await page.waitForTimeout(300);
  // host
  await page.click('.inv-addinst[data-add="__host"]'); await page.waitForTimeout(300);
  await page.fill('.hf-name', 'HOST-01'); await page.selectOption('.hf-gen', '6'); await page.fill('.hf-rel', '1.64'); await page.click('.hf-save'); await page.waitForTimeout(900);
  console.log('host card:', await page.evaluate(() => [...document.querySelectorAll('#d-host tbody tr')].map(r => r.innerText.replace(/\s+/g, ' '))));
  // installazione Veeam + Windows
  await page.click('.inv-addinst[data-add="Veeam"]'); await page.waitForTimeout(300);
  await page.fill('.if-server', 'VBR-01'); await page.fill('.if-product', 'Backup & Replication'); await page.fill('.if-version', '12.3.0'); await page.click('.if-save'); await page.waitForTimeout(900);
  console.log('veeam:', await page.evaluate(() => [...document.querySelectorAll('#d-veeam tbody tr')].map(r => r.innerText.replace(/\s+/g, ' '))));
  // attivita
  await page.click('#dettaglio .inv-editbtn'); await page.waitForTimeout(400);
  const addAct = page.locator('#d-attivita .inv-act-plus').first();
  await addAct.click(); await page.waitForTimeout(300);
  await page.fill('.af-first', 'Anna'); await page.fill('.af-last', 'Bianchi'); await page.fill('.af-desc', 'Prima attivita'); await page.click('.af-save'); await page.waitForTimeout(900);
  console.log('attivita:', await page.evaluate(() => [...document.querySelectorAll('[data-draw="d_attivita"] > *')].length), (await page.textContent('#d-attivita')).replace(/\s+/g, ' ').slice(0, 120));
  await page.reload(); await page.waitForTimeout(1200);
  console.log('dopo reload KPI installazioni:', await page.textContent('[data-draw="k_installs"]'), '| widget host:');
  await page.click('[data-nav="panoramica"]'); await page.waitForTimeout(500);
  console.log(await page.evaluate(() => document.querySelector('#w-host').innerText.replace(/\s+/g, ' ')), '| iLO widget:', await page.evaluate(() => document.querySelector('#w-hpeilo').innerText.replace(/\s+/g, ' ').slice(0, 50)));
  await page.screenshot({ path: 'shot32_dati.png' });
  // dashboard filtri con filtro
  await page.click('[data-nav="filtri"]'); await page.waitForTimeout(500);
  console.log('filtri conteggio:', await page.textContent('[data-draw="fl_count"]'));
  console.log('ERRORI:', errors.length ? errors : 'nessuno');
  await browser.close();
})();
