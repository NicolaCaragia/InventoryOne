const { chromium } = require('playwright');
const BASE = 'http://localhost:8765';
(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto(BASE + '/');
  await page.waitForURL(/\/login/);
  console.log('redirect al login:', page.url());
  await page.fill('#email', 'admin@example.com'); await page.fill('#pw', 'sbagliata'); await page.click('#go'); await page.waitForTimeout(400);
  console.log('errore login:', await page.textContent('#err'));
  await page.fill('#pw', 'Admin-Password-1'); await page.click('#go');
  await page.waitForURL(BASE + '/'); await page.waitForTimeout(1200);
  console.log('widget host:', await page.evaluate(() => document.querySelector('#w-host').innerText.replace(/\s+/g, ' ')));
  console.log('userbar:', await page.evaluate(() => document.querySelector('[data-draw="userbar"]').innerText.replace(/\s+/g, ' ')));
  await page.screenshot({ path: 'shot30_pano.png' });
  // clienti -> nuovo cliente
  await page.click('[data-nav="clienti-all"]'); await page.waitForTimeout(300);
  console.log('url:', page.url(), '| clienti:', await page.textContent('[data-draw="c_count"]'));
  await page.click('.inv-addcl'); await page.fill('.cf-code', '999001'); await page.fill('.cf-name', 'TEST SRL'); await page.selectOption('.cf-tech', { index: 1 }); await page.click('.cf-save'); await page.waitForTimeout(900);
  console.log('lista contiene nuovo:', await page.evaluate(() => [...document.querySelectorAll('.inv-clients tbody tr')].some(r => r.innerText.includes('999001'))));
  await page.click('.inv-clients tbody tr:has-text("999001")'); await page.waitForTimeout(600);
  await page.click('#dettaglio .inv-editbtn'); await page.waitForTimeout(300);
  await page.click('.inv-addinst[data-add="Palo Alto"]'); await page.waitForTimeout(300);
  await page.fill('.if-server', 'PA-01'); await page.selectOption('.if-tipo', 'HW'); await page.fill('.if-product', 'PA-440'); await page.fill('.if-version', '11.1.2'); await page.click('.if-save'); await page.waitForTimeout(900);
  const rows = () => page.evaluate(() => [...document.querySelectorAll('#d-paloalto tbody tr')].map(r => r.innerText.replace(/\s+/g, ' ')));
  console.log('Palo Alto dopo salva:', JSON.stringify(await rows()));
  await page.click('#dettaglio .inv-editbtn'); await page.waitForTimeout(500);
  console.log('uscito dalla modifica, card visibile:', await page.evaluate(() => document.querySelector('#d-paloalto').offsetParent !== null), JSON.stringify(await rows()));
  // ricarica: deve restare (e' nel server)
  await page.reload(); await page.waitForTimeout(1200);
  console.log('dopo reload url:', page.url(), '| Palo Alto:', JSON.stringify(await rows()));
  // dismetti
  await page.click('#dettaglio .inv-editbtn'); await page.waitForTimeout(300);
  await page.click('#d-paloalto tbody tr .inv-rowbtn[data-act="dis"]'); await page.waitForTimeout(800);
  console.log('dopo dismetti (modifica):', JSON.stringify(await rows()));
  await page.click('#dettaglio .inv-editbtn'); await page.waitForTimeout(500);
  console.log('dopo dismetti (vista): card visibile:', await page.evaluate(() => document.querySelector('#d-paloalto').offsetParent !== null));
  console.log('ERRORI:', errors.length ? errors : 'nessuno');
  await browser.close();
})();
