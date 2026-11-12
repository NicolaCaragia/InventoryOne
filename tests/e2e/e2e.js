// Prova completa dell'interfaccia con Chromium (Playwright), a schermo largo e su telefono.
//   BASE=http://localhost:8765 node e2e.js        (server avviato con i dati di esempio: SEED_DEMO=1)
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8765';
let failed = 0;
const check = (name, cond, extra) => { if (!cond) failed++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || extra === undefined ? '' : '  → ' + JSON.stringify(extra))); };
const errors = [];
const watch = (page, tag) => { page.on('pageerror', (e) => errors.push(tag + ': ' + e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/status of (401|403|404|409|422)/.test(m.text())) errors.push(tag + ': ' + m.text()); }); };
const login = async (page, email = 'admin@example.com', pw = 'Admin-Password-1') => { await page.goto(BASE + '/login'); await page.fill('#email', email); await page.fill('#pw', pw); await page.click('#go'); await page.waitForURL((u) => !u.pathname.startsWith('/login')); await page.waitForSelector('#w-host'); };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage(); watch(page, 'desktop');
  const txt = async (sel) => ((await page.locator(sel).first().innerText()) || '').replace(/\s+/g, ' ');

  console.log('Accesso');
  await page.goto(BASE + '/asset/AST-000010'); await page.waitForURL(/\/login\?next=/);
  check('indirizzo del QR senza accesso: si passa dal login', true);
  await page.fill('#email', 'admin@example.com'); await page.fill('#pw', 'sbagliata'); await page.click('#go'); await page.waitForFunction(() => document.getElementById('err').textContent !== '');
  check('password errata: messaggio', /non corretti/.test(await txt('#err')));
  await page.fill('#pw', 'Admin-Password-1'); await page.click('#go'); await page.waitForSelector('dialog.as-dlg[open]');
  check('dopo l\'accesso si apre la scheda dell\'asset richiesto', /AST-000010/.test(await txt('dialog.as-dlg .if-title')));
  await page.keyboard.press('Escape');

  console.log('Panoramica e filtri');
  await page.goto(BASE + '/'); await page.waitForFunction(() => /\d/.test((document.querySelector('#w-host') || {}).textContent || ''));
  check('widget host', /73/.test(await txt('#w-host')), await txt('#w-host'));
  await page.click('[data-vlist="Palo Alto"] h2'); await page.waitForSelector('#vl-t-vendor tbody tr');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.inv-export')]);
  check('elenco clienti per vendor + export Excel', /^clienti-palo-alto-.*\.xlsx$/.test(dl.suggestedFilename()), dl.suggestedFilename());
  await page.click('[data-nav="filtri"]'); await page.waitForSelector('tbody[data-draw="fl_rows"] tr');
  const n0 = await page.locator('tbody[data-draw="fl_rows"] tr').count();
  await page.selectOption('.fl-sel[data-f="vendor"]', 'Palo Alto'); await page.selectOption('.fl-sel[data-f="tipo"]', 'HW'); await page.waitForTimeout(300);
  const n1 = await page.locator('tbody[data-draw="fl_rows"] tr').count();
  check('panoramica dettagliata: i filtri restringono', n1 > 0 && n1 < n0, [n0, n1]);

  console.log('Cliente nuovo da zero');
  await page.click('[data-nav="clienti-all"]'); await page.click('.inv-addcl');
  await page.fill('.cf-code', '999001'); await page.fill('.cf-name', 'Test Srl'); await page.selectOption('.cf-tech', { index: 1 }); await page.click('.cf-save');
  await page.waitForSelector('.inv-clients tbody tr:has-text("999001")');
  await page.click('.inv-addcl'); await page.fill('.cf-code', '999001'); await page.fill('.cf-name', 'Doppione'); await page.selectOption('.cf-tech', { index: 1 }); await page.click('.cf-save'); await page.waitForTimeout(400);
  check('codice già usato: messaggio chiaro', /Esiste già/.test(await txt('[data-draw="cl_err"]')), await txt('[data-draw="cl_err"]'));
  await page.click('.cf-cancel');
  await page.click('.inv-clients tbody tr:has-text("999001")'); await page.waitForSelector('#dettaglio:not([hidden])');
  check('senza modifica il pulsante «Modifica dati cliente» non si vede', !(await page.locator('.inv-editclient').isVisible()));
  await page.click('#dettaglio .inv-editbtn');

  console.log('Dati del cliente (nome, tecnico, collegamenti)');
  await page.click('.inv-editclient');
  const ed = page.locator('dialog.as-dlg[open]');
  await ed.locator('input').nth(0).fill('Test Rinominato'); await ed.locator('select').selectOption({ index: 2 });
  await ed.locator('input[type=url]').nth(0).fill('non-un-indirizzo'); await ed.locator('button:has-text("Salva")').click(); await page.waitForTimeout(400);
  check('collegamento non valido: spiegazione del server', /http/.test(await ed.locator('.us-err').innerText()), await ed.locator('.us-err').innerText());
  await ed.locator('input[type=url]').nth(0).fill('https://monitor.example.com/999001'); await ed.locator('input[type=url]').nth(1).fill('https://sharepoint.example.com/999001');
  await ed.locator('button:has-text("Salva")').click(); await page.waitForSelector('dialog.as-dlg', { state: 'detached' }); await page.waitForTimeout(500);
  check('nome aggiornato nel titolo e nell\'indirizzo', /999001-TEST RINOMINATO/.test(await txt('[data-draw="d_title"]')) && /TEST\+RINOMINATO/.test(page.url()), [await txt('[data-draw="d_title"]'), page.url()]);
  const links = await page.locator('[data-draw="d_links"] a').evaluateAll((a) => a.map((x) => x.href));
  check('collegamenti attivi (monitoraggio e SharePoint), password ancora vuoto', links.length === 2 && links[0] === 'https://monitor.example.com/999001' && (await page.locator('[data-draw="d_links"] .off').count()) === 1, links);
  const tech = await txt('[data-draw="d_tech"]');
  check('tecnico cambiato', !/Non assegnato/.test(tech) && tech.length > 8, tech);

  console.log('Installazioni, host, attività');
  await page.click('.inv-addinst[data-add="Palo Alto"]');
  const box = await page.evaluate(() => { const d = document.getElementById('instform'), r = d.getBoundingClientRect(); return [d.open, Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2), document.documentElement.clientWidth, document.documentElement.clientHeight]; });
  check('popup al centro dello schermo', box[0] && Math.abs(box[1] - box[3] / 2) < 3 && Math.abs(box[2] - box[4] / 2) < 3, box);
  await page.fill('.if-server', 'PA-01'); await page.fill('.if-product', 'PA-440'); await page.fill('.if-version', '11.1.2'); await page.click('.if-save');
  await page.waitForSelector('#d-paloalto tbody tr:has-text("PA-01")');
  check('Palo Alto aggiunto', true);
  await page.click('.inv-addinst[data-add="Palo Alto"]'); await page.fill('.if-server', 'PA-01'); await page.fill('.if-product', 'PA-440'); await page.fill('.if-version', '11.1.2'); await page.click('.if-save'); await page.waitForTimeout(400);
  check('doppione: messaggio', /esiste già/i.test(await txt('[data-draw="if_err"]')), await txt('[data-draw="if_err"]'));
  await page.click('.if-cancel');
  await page.click('#dettaglio .inv-editbtn'); await page.waitForTimeout(300);
  check('uscendo dalla modifica il Palo Alto resta', await page.locator('#d-paloalto').isVisible() && /PA-01/.test(await txt('#d-paloalto')));
  await page.reload(); await page.waitForSelector('#d-paloalto tbody tr');
  check('dopo il ricaricamento resta', /11\.1\.2/.test(await txt('#d-paloalto')));
  await page.click('#dettaglio .inv-editbtn');
  await page.click('#d-paloalto tbody tr td >> nth=2'); await page.waitForFunction(() => document.getElementById('instform').open);
  check('clic sulla riga apre la modifica', /Modifica installazione/.test(await txt('[data-draw="if_title"]')));
  await page.fill('.if-version', '11.2.3'); await page.click('.if-save'); await page.waitForSelector('#d-paloalto tbody tr:has-text("11.2.3")');
  await page.click('.inv-addinst[data-add="__host"]'); await page.fill('.hf-name', 'HOST-01'); await page.selectOption('.hf-gen', '6'); await page.fill('.hf-rel', '1.64'); await page.click('.hf-save');
  await page.waitForSelector('#d-host tbody tr:has-text("iLO 6 1.64")');
  check('host con iLO', true);
  await page.click('#d-attivita .inv-act-plus'); await page.fill('.af-first', 'Anna'); await page.fill('.af-last', 'Bianchi'); await page.fill('.af-desc', 'Prima attività'); await page.click('.af-save');
  await page.waitForSelector('[data-draw="d_attivita"] >> text=Prima attività');
  check('attività registrata', true);
  await page.click('#d-paloalto .inv-rowbtn[data-act="dis"]'); await page.waitForSelector('#d-paloalto .inv-rowbtn[data-act="res"]');
  await page.click('#dettaglio .inv-editbtn'); await page.waitForTimeout(300);
  check('dismessa: non si vede in visualizzazione', !(await page.locator('#d-paloalto').isVisible()));
  await page.click('#dettaglio .inv-editbtn'); await page.click('#d-paloalto .inv-rowbtn[data-act="del"]'); await page.click('#d-paloalto .inv-rowbtn[data-act="del"]'); await page.waitForTimeout(600);
  check('eliminata (due passaggi)', (await page.locator('#d-paloalto tbody tr').count()) === 0);
  await page.click('#d-host .inv-rowbtn[data-act="dis"]'); await page.waitForSelector('#d-host .inv-rowbtn[data-act="del"]'); await page.click('#d-host .inv-rowbtn[data-act="del"]'); await page.click('#d-host .inv-rowbtn[data-act="del"]'); await page.waitForTimeout(500);
  await page.click('[data-nav="clienti-all"]'); await page.waitForSelector('.inv-clients tbody tr');
  if ((await page.getAttribute('#clienti .inv-editbtn', 'aria-pressed')) !== 'true') await page.click('#clienti .inv-editbtn');   // la modifica resta attiva passando dal dettaglio all'elenco
  const rowC = page.locator('.inv-clients tbody tr:has-text("999001")');
  await rowC.locator('.inv-rowbtn[data-act="dis"]').click(); await rowC.locator('.inv-rowbtn[data-act="del"]').waitFor(); await rowC.locator('.inv-rowbtn[data-act="del"]').click(); await rowC.locator('.inv-rowbtn[data-act="del"]').click();
  await page.waitForFunction(() => ![...document.querySelectorAll('.inv-clients tbody tr')].some((r) => r.textContent.includes('999001')));
  check('cliente dismesso ed eliminato', true);
  await page.click('#clienti .inv-editbtn');
  check('modifica disattivata', (await page.getAttribute('#clienti .inv-editbtn', 'aria-pressed')) === 'false');

  console.log('Asset');
  await page.click('[data-nav="assets"]'); await page.waitForSelector('tbody[data-draw="as_rows"] tr[data-id]');
  await page.click('#pagina-assets .inv-btn:has-text("Nuovo asset")');
  const d = page.locator('dialog.as-dlg[open]');
  await d.locator('input').nth(0).fill('Palo Alto'); await d.locator('input').nth(1).fill('PA-440'); await d.locator('input').nth(2).fill('E2E-0001'); await d.locator('button:has-text("Crea asset")').click();
  await page.waitForFunction(() => /AST-\d+/.test((document.querySelector('dialog.as-dlg .if-title') || {}).textContent || ''));
  await page.waitForFunction(() => { const i = document.querySelector('dialog.as-dlg .as-qr img'); return i && i.complete && i.naturalWidth > 0; });
  check('asset creato, scheda con QR', true);
  const d2 = page.locator('dialog.as-dlg[open]');
  await d2.locator('select').first().selectOption('in_uso'); await d2.locator('select').nth(1).selectOption({ index: 1 }); await d2.locator('button:has-text("Applica")').click();
  await page.waitForSelector('dialog.as-dlg .as-hist li:has-text("→")');
  check('cambio stato e storico', true);
  const [pop] = await Promise.all([ctx.waitForEvent('page'), page.click('dialog.as-dlg a:has-text("Stampa etichetta")')]); await pop.waitForLoadState();
  check('etichetta QR', (await pop.locator('.lb svg').count()) === 1); await pop.close();
  await page.keyboard.press('Escape');
  const [x] = await Promise.all([page.waitForEvent('download'), page.click('#pagina-assets a:has-text("Esporta in Excel")')]);
  check('export Excel degli asset', /^asset-.*\.xlsx$/.test(x.suggestedFilename()));

  console.log('Catalogo, utenti, lingua');
  await page.click('[data-nav="catalogo"]'); await page.fill('.cat-pw', '1111'); await page.keyboard.press('Enter'); await page.waitForSelector('.cat-vendor');
  check('catalogo sbloccato', (await page.locator('.cat-vendor').count()) === 10);
  await page.click('[data-nav="utenti"]'); await page.waitForSelector('tbody[data-draw="us_audit"] tr');
  const f = page.locator('#pagina-utenti .us-form').first();
  await f.locator('input').nth(0).fill('lettore@example.com'); await f.locator('input').nth(1).fill('Lettore'); await f.locator('select').selectOption('lettura'); await f.locator('input').nth(2).fill('Password-Valida-1'); await f.locator('button').click();
  await page.waitForFunction(() => document.querySelectorAll('tbody[data-draw="us_rows"] tr').length >= 2);
  check('utente di sola lettura creato', true);
  await page.click('.inv-lang button[data-lang="de"]'); await page.waitForTimeout(300);
  check('tedesco', /Benutzer und Protokoll/.test(await txt('#pagina-utenti h1')));
  await page.click('.inv-lang button[data-lang="it"]');

  console.log('Telefono (390 px)');
  const pc = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
  const m = await pc.newPage(); watch(m, 'telefono'); await login(m);
  const over = () => m.evaluate(() => document.documentElement.scrollWidth - 390);
  for (const [name, path] of [['panoramica', '/'], ['dettagliata', '/?page=filtri'], ['clienti', '/?page=clienti'], ['cliente', '/?page=clienti&client=301245-BERTOLI+MECCANICA&view=detail'], ['asset', '/?page=assets'], ['catalogo', '/?page=catalogo'], ['utenti', '/?page=utenti']]) {
    await m.goto(BASE + path); await m.waitForTimeout(900);
    check(`${name}: sta nello schermo`, (await over()) <= 0, await over());
  }
  await m.goto(BASE + '/');  await m.waitForSelector('#w-host');
  const top = await m.evaluate(() => Math.round(document.querySelector('#pagina-panoramica h1').getBoundingClientRect().top));
  check('il contenuto inizia nella prima schermata (menu compatto)', top < 400, top);
  check('elenco «Colleghi» chiuso finché non lo si tocca', !(await m.locator('.inv-navsub').isVisible()));
  await m.click('.inv-navgroup'); check('si apre con un tocco', await m.locator('.inv-navsub').isVisible());
  check('campi a 16 px (iOS non ingrandisce)', await m.evaluate(() => { const i = document.querySelector('.inv-cq') || document.querySelector('.inv input'); return parseFloat(getComputedStyle(i).fontSize) >= 16; }));
  await m.goto(BASE + '/?page=clienti&client=301245-BERTOLI+MECCANICA&view=detail'); await m.waitForSelector('#d-windowsserver tbody tr'); await m.click('#dettaglio .inv-editbtn'); await m.waitForTimeout(300);
  check('cliente in modifica: sta nello schermo', (await over()) <= 0, await over());
  await m.click('.inv-addinst[data-add="Fortinet"]');
  const mb = await m.evaluate(() => { const r = document.getElementById('instform').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.top), Math.round(r.bottom), innerWidth, innerHeight]; });
  check('popup dentro lo schermo', mb[0] >= 0 && mb[1] <= mb[4] && mb[2] >= 0 && mb[3] <= mb[5], mb);

  console.log('Sola lettura');
  const rc = await browser.newContext({ viewport: { width: 1400, height: 900 } }); const r = await rc.newPage(); watch(r, 'lettore'); await login(r, 'lettore@example.com', 'Password-Valida-1');
  check('menu amministrazione nascosto', await r.evaluate(() => document.getElementById('nav-admin').hidden));
  await r.goto(BASE + '/?page=clienti&client=301245-BERTOLI+MECCANICA&view=detail'); await r.waitForSelector('#d-windowsserver tbody tr');
  check('nessun pulsante di modifica', !(await r.locator('#dettaglio .inv-editbtn').isVisible()) && !(await r.locator('.inv-editclient').isVisible()));
  const st = await r.evaluate(async () => { const c = (document.cookie.match(/csrf=([^;]+)/) || [])[1]; const x = await fetch('/api/clients/301245', { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': decodeURIComponent(c) }, body: JSON.stringify({ name: 'x' }) }); return x.status; });
  check('anche chiamando il server direttamente: rifiutato (403)', st === 403, st);

  check('nessun errore in console', errors.length === 0, errors.slice(0, 5));
  await browser.close();
  console.log(failed ? `\n${failed} controlli falliti` : '\ntutto ok');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('ERRORE NELLA PROVA:', e.message.split('\n').slice(0, 3).join(' | ')); process.exit(2); });
