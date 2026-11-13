// Prova completa dell'interfaccia con Chromium (Playwright), a schermo largo e su telefono.
//   BASE=http://localhost:8765 node e2e.js        (server avviato con i dati di esempio: SEED_DEMO=1)
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8765';
let failed = 0;
const check = (name, cond, extra) => { if (!cond) failed++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond || extra === undefined ? '' : '  → ' + JSON.stringify(extra))); };
const errors = [];
const watch = (page, tag) => { page.on('pageerror', (e) => errors.push(tag + ': ' + e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/status of (401|403|404|409|422)/.test(m.text())) errors.push(tag + ': ' + m.text()); }); };
const api = (pg, method, url, body) => pg.evaluate(async ([method, url, body]) => { const c = decodeURIComponent((document.cookie.match(/csrf=([^;]+)/) || [])[1]); const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': c }, body: JSON.stringify(body) }); return r.status; }, [method, url, body]);
const centered = (pg, id) => pg.evaluate((id) => { const d = document.getElementById(id), r = d.getBoundingClientRect(); return d.open && Math.abs(r.left + r.width / 2 - document.documentElement.clientWidth / 2) < 3 && Math.abs(r.top + r.height / 2 - document.documentElement.clientHeight / 2) < 3; }, id);
const login = async (page, email = 'admin@example.com', pw = 'Admin-Password-1') => { await page.goto(BASE + '/login'); await page.fill('#email', email); await page.fill('#pw', pw); await page.click('#go'); await page.waitForURL((u) => !u.pathname.startsWith('/login')); await page.waitForSelector('#w-host'); };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage(); watch(page, 'desktop');
  const txt = async (sel) => ((await page.locator(sel).first().innerText()) || '').replace(/\s+/g, ' ');

  console.log('Accesso');
  await page.goto(BASE + '/?page=clienti&client=301245-BERTOLI+MECCANICA&view=detail'); await page.waitForURL(/\/login\?next=/);
  check('pagina richiesta senza accesso: si passa dal login', true);
  await page.fill('#email', 'admin@example.com'); await page.fill('#pw', 'sbagliata'); await page.click('#go'); await page.waitForFunction(() => document.getElementById('err').textContent !== '');
  check('password errata: messaggio', /non corretti/.test(await txt('#err')));
  await page.fill('#pw', 'Admin-Password-1'); await page.click('#go'); await page.waitForSelector('#d-windowsserver tbody tr');
  check('dopo l\'accesso si apre la pagina richiesta (il cliente)', /301245-BERTOLI MECCANICA/.test(await txt('[data-draw="d_title"]')));

  console.log('Panoramica e filtri');
  await page.goto(BASE + '/'); await page.waitForFunction(() => /\d/.test((document.querySelector('#w-host') || {}).textContent || ''));
  check('widget host: gli 8 host del cliente dimostrativo', /\b8\b/.test(await txt('#w-host')), await txt('#w-host'));
  check('c\'è un solo cliente dimostrativo', (await page.evaluate(() => window.__inv.store.clients.length)) === 1);
  check('widget Linux nella panoramica', await page.locator('#w-linux .inv-pie svg').count() === 1);
  await page.click('[data-vlist="Palo Alto"] h2'); await page.waitForSelector('#vl-t-vendor tbody tr');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.inv-export')]);
  check('elenco clienti per vendor + export Excel', /^clienti-palo-alto-.*\.xlsx$/.test(dl.suggestedFilename()), dl.suggestedFilename());
  await page.click('[data-nav="filtri"]'); await page.waitForSelector('tbody[data-draw="fl_rows"] tr');
  const n0 = await page.locator('tbody[data-draw="fl_rows"] tr').count();
  await page.selectOption('.fl-sel[data-f="vendor"]', 'Palo Alto'); await page.selectOption('.fl-sel[data-f="tipo"]', 'HW'); await page.waitForTimeout(300);
  const n1 = await page.locator('tbody[data-draw="fl_rows"] tr').count();
  check('panoramica dettagliata: i filtri restringono', n1 > 0 && n1 < n0, [n0, n1]);

  console.log('Cliente nuovo da zero');
  check('una collega creata per le prove', (await api(page, 'POST', '/api/users', { email: 'chiara.fontana@example.com', name: 'Chiara Fontana', role: 'tecnico', password: 'Password-Valida-1' })) === 201);
  await page.reload(); await page.waitForSelector('tbody[data-draw="fl_rows"] tr');
  await page.click('[data-nav="clienti-all"]'); await page.click('.inv-addcl');
  await page.fill('.cf-code', '999001'); await page.fill('.cf-name', 'Test Srl'); await page.selectOption('.cf-tech', { index: 1 }); await page.click('.cf-save');
  await page.waitForSelector('.inv-clients tbody tr:has-text("999001")');
  await page.click('.inv-addcl'); await page.fill('.cf-code', '999001'); await page.fill('.cf-name', 'Doppione'); await page.selectOption('.cf-tech', { index: 1 }); await page.click('.cf-save'); await page.waitForTimeout(400);
  check('codice già usato: messaggio chiaro', /Esiste già/.test(await txt('[data-draw="cl_err"]')), await txt('[data-draw="cl_err"]'));
  await page.click('.cf-cancel');
  await page.click('.inv-clients tbody tr:has-text("999001")'); await page.waitForSelector('#dettaglio:not([hidden])');
  check('senza modifica il pulsante «Modifica dati cliente» non si vede', !(await page.locator('.inv-editclient').isVisible()));
  check('cliente vuoto, senza modifica: «Nessuna installazione registrata», nessun «+»', (await page.locator('.inv-noinst').isVisible()) && !(await page.locator('.inv-addtile').isVisible()) && (await page.locator('#d-elenco .inv-vcard:visible').count()) === 0);
  check('il riquadro si chiama «Panoramica»', (await txt('#d-versioni h2')) === 'Panoramica', await txt('#d-versioni h2'));
  await page.click('#dettaglio .inv-editbtn');
  const tileBox = await page.evaluate(() => { const t = document.querySelector('.inv-addtile').getBoundingClientRect(), g = document.querySelector('#d-elenco .inv-grid').getBoundingClientRect(); return Math.abs((t.left + t.width / 2) - (g.left + g.width / 2)); });
  check('cliente vuoto in modifica: nessuna scheda, solo un «+» al centro', (await page.locator('#d-elenco .inv-vcard:visible').count()) === 0 && (await page.locator('.inv-addtile').isVisible()) && tileBox < 3, tileBox);

  console.log('Dati del cliente (nome, tecnico, collegamenti)');
  await page.click('.inv-editclient');
  const ed = page.locator('dialog.as-dlg[open]');
  await ed.locator('input').nth(0).fill('Test Rinominato'); await ed.locator('select').selectOption('Chiara Fontana');
  await ed.locator('input[type=url]').nth(0).fill('non-un-indirizzo'); await ed.locator('button:has-text("Salva")').click(); await page.waitForTimeout(400);
  check('collegamento non valido: spiegazione del server', /http/.test(await ed.locator('.us-err').innerText()), await ed.locator('.us-err').innerText());
  await ed.locator('input[type=url]').nth(0).fill('https://monitor.example.com/999001'); await ed.locator('input[type=url]').nth(1).fill('https://sharepoint.example.com/999001');
  await ed.locator('button:has-text("Salva")').click(); await page.waitForSelector('dialog.as-dlg', { state: 'detached' }); await page.waitForTimeout(500);
  check('nome aggiornato nel titolo e nell\'indirizzo', /999001-TEST RINOMINATO/.test(await txt('[data-draw="d_title"]')) && /TEST\+RINOMINATO/.test(page.url()), [await txt('[data-draw="d_title"]'), page.url()]);
  const links = await page.locator('[data-draw="d_links"] a').evaluateAll((a) => a.map((x) => x.href));
  check('collegamenti attivi (monitoraggio e SharePoint), password ancora vuoto', links.length === 2 && links[0] === 'https://monitor.example.com/999001' && (await page.locator('[data-draw="d_links"] .off').count()) === 1, links);
  const tech = await txt('[data-draw="d_tech"]');
  check('tecnico cambiato', /Chiara Fontana/.test(tech), tech);

  console.log('Installazioni, host, attività');
  const pick = async (pg, what) => { await pg.click('.inv-addtile'); await pg.waitForFunction(() => document.getElementById('addpick').open); await pg.click(`.inv-picktile[data-pick="${what}"]`); };
  await page.click('.inv-addtile'); await page.waitForFunction(() => document.getElementById('addpick').open);
  check('il «+» apre la scelta del tipo, al centro', await centered(page, 'addpick'));
  check('nella scelta: Host e i 10 vendor (anche Linux)', (await page.locator('.inv-picktile').count()) === 11 && (await page.locator('.inv-picktile[data-pick="Linux"]').count()) === 1);
  await page.click('.inv-picktile[data-pick="Palo Alto"]'); await page.waitForFunction(() => document.getElementById('instform').open);
  check('scelto Palo Alto: si apre il modulo al centro e la scelta si chiude', (await centered(page, 'instform')) && !(await page.evaluate(() => document.getElementById('addpick').open)));
  check('Palo Alto è un firewall: «Nome firewall», «Modello»', (await txt('[data-draw="if_lname"]')) === 'Nome firewall *' && (await txt('[data-draw="if_lmodel"]')) === 'Modello *' && (await page.inputValue('.if-tipo')) === 'HW', [await txt('[data-draw="if_lname"]'), await txt('[data-draw="if_lmodel"]')]);
  await page.fill('.if-server', 'PA-01'); await page.fill('.if-product', 'PA-440'); await page.fill('.if-version', '11.1.2'); await page.click('.if-save');
  await page.waitForSelector('#d-paloalto tbody tr:has-text("PA-01")');
  check('Palo Alto aggiunto: colonne Firewall, Tipo, Modello, Versione', (await page.locator('#d-paloalto thead th').allInnerTexts()).slice(0, 4).join('|') === 'Firewall|Tipo|Modello|Versione', await page.locator('#d-paloalto thead th').allInnerTexts());
  check('si vede solo la scheda che ha righe', (await page.locator('#d-elenco .inv-vcard:visible').count()) === 1);
  await pick(page, 'Windows Server'); await page.waitForFunction(() => document.getElementById('instform').open);
  check('Windows Server: «Nome server», il modello non si chiede, tipo VM', (await txt('[data-draw="if_lname"]')) === 'Nome server *' && !(await page.locator('.if-product').isVisible()) && (await page.inputValue('.if-tipo')) === 'VM');
  await page.fill('.if-server', 'SRV-DC01'); await page.fill('.if-version', '2025'); await page.click('.if-save'); await page.waitForSelector('#d-windowsserver tbody tr:has-text("SRV-DC01")');
  check('Windows Server aggiunto: colonne Server, Tipo, Versione', (await page.locator('#d-windowsserver thead th').allInnerTexts()).slice(0, 3).join('|') === 'Server|Tipo|Versione' && (await page.locator('#d-windowsserver tbody tr td').count()) === 4, await page.locator('#d-windowsserver thead th').allInnerTexts());
  await pick(page, 'Linux'); await page.waitForFunction(() => document.getElementById('instform').open);
  check('Linux: al posto del modello c\'è «Distro», tipo VM', (await txt('[data-draw="if_lmodel"]')) === 'Distro *' && (await page.inputValue('.if-tipo')) === 'VM');
  await page.fill('.if-server', 'SRV-LNX01'); await page.fill('.if-product', 'Debian'); await page.fill('.if-version', '12'); await page.click('.if-save'); await page.waitForSelector('#d-linux tbody tr:has-text("Debian")');
  check('VM Linux aggiunta: colonna Distro', (await page.locator('#d-linux thead th').allInnerTexts())[2] === 'Distro');
  await pick(page, 'Palo Alto'); await page.fill('.if-server', 'PA-01'); await page.fill('.if-product', 'PA-440'); await page.fill('.if-version', '11.1.2'); await page.click('.if-save'); await page.waitForTimeout(400);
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
  await pick(page, '__host'); await page.waitForFunction(() => document.getElementById('hostform').open);
  check('anche l\'host si aggiunge da un popup al centro', await centered(page, 'hostform'));
  await page.fill('.hf-name', 'HOST-01'); await page.selectOption('.hf-gen', '6'); await page.fill('.hf-rel', '1.64'); await page.click('.hf-save');
  await page.waitForSelector('#d-host tbody tr:has-text("iLO 6 1.64")');
  check('host con iLO', !(await page.evaluate(() => document.getElementById('hostform').open)));
  check('numero di installazioni: conta anche l\'host (3 + 1)', (await txt('[data-draw="k_installs"]')) === '4', await txt('[data-draw="k_installs"]'));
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

  console.log('Menu, utenti, lingua');
  check('nel menu non ci sono più Asset e Catalogo', (await page.locator('[data-nav="assets"], [data-nav="catalogo"]').count()) === 0 && (await page.locator('.inv-nav:first-child .inv-navitem').count()) === 3);
  await page.click('[data-nav="utenti"]'); await page.waitForSelector('tbody[data-draw="us_audit"] tr');
  check('un solo elenco di utenti: non c\'è più la sezione «Tecnici» a parte', (await page.locator('#pagina-utenti h2').allInnerTexts()).join('|') === 'Utenti|Nuovo utente|Registro delle modifiche', await page.locator('#pagina-utenti h2').allInnerTexts());
  const f = page.locator('#pagina-utenti .us-form').first();
  const newUser = async (name, email, role) => { await f.locator('input').nth(0).fill(name); await f.locator('input').nth(1).fill(email); await f.locator('select').selectOption(role); await f.locator('input').nth(2).fill('Password-Valida-1'); await f.locator('button').click(); await page.waitForSelector(`tbody[data-draw="us_rows"] tr[data-user="${email}"]`); };
  check('ruoli disponibili: solo Tecnico e Amministratore', (await f.locator('select option').allInnerTexts()).join('|') === 'Tecnico|Amministratore');
  await newUser('Mario Verdi', 'mario@example.com', 'tecnico'); await newUser('Da Eliminare', 'elimina@example.com', 'tecnico');
  check('nuovo tecnico creato', /Mario Verdi.*Tecnico/.test(await txt('tr[data-user="mario@example.com"]')));
  // modifica: nome ed email
  await page.click('tr[data-user="elimina@example.com"] .inv-rowbtn:has-text("Modifica")');
  const ud = page.locator('dialog.as-dlg[open]'); await ud.locator('input').nth(0).fill('Tecnico Rinominato'); await ud.locator('button:has-text("Salva")').click();
  await page.waitForSelector('tr[data-user="elimina@example.com"] >> text=Tecnico Rinominato');
  check('tecnico modificato', true);
  // eliminazione in due passaggi
  await page.click('tr[data-user="elimina@example.com"] .inv-rowbtn.danger'); await page.click('tr[data-user="elimina@example.com"] .inv-rowbtn.danger.confirm');
  await page.waitForSelector('tr[data-user="elimina@example.com"]', { state: 'detached' });
  check('tecnico eliminato', true);
  check('non puoi eliminare te stesso (nessun pulsante)', (await page.locator('tr[data-user="admin@example.com"] .inv-rowbtn.danger').count()) === 0);
  // l'amministratore crea un cliente e lo assegna al nuovo tecnico dal dettaglio del cliente
  check('secondo cliente creato', (await api(page, 'POST', '/api/clients', { code: '888001', name: 'Cliente di Mario', technician: 'Admin' })) === 201);
  await page.goto(BASE + '/?page=clienti&client=888001-CLIENTE+DI+MARIO&view=detail&edit=1'); await page.waitForSelector('.inv-addtile');
  await page.click('.inv-editclient'); const cd = page.locator('dialog.as-dlg[open]');
  check('l\'amministratore può scegliere il tecnico', await cd.locator('select').isEnabled());
  await cd.locator('select').selectOption('Mario Verdi'); await cd.locator('button:has-text("Salva")').click(); await page.waitForSelector('dialog.as-dlg', { state: 'detached' });
  await page.waitForFunction(() => /Mario Verdi/.test(document.querySelector('[data-draw="d_tech"]').textContent));
  check('cliente assegnato a Mario Verdi', true);
  await page.click('#dettaglio .inv-editbtn'); await page.click('[data-nav="utenti"]'); await page.waitForSelector('tbody[data-draw="us_rows"] tr');
  // un tecnico con clienti non si elimina: prima vanno riassegnati
  await page.click('tr[data-user="mario@example.com"] .inv-rowbtn.danger'); await page.click('tr[data-user="mario@example.com"] .inv-rowbtn.danger.confirm'); await page.waitForTimeout(500);
  check('tecnico con clienti: spiega che vanno riassegnati', /clienti assegnati/.test(await txt('[data-draw="us_err"]')), await txt('[data-draw="us_err"]'));
  await page.click('.inv-lang button[data-lang="de"]'); await page.waitForTimeout(300);
  check('tedesco', /Benutzer und Protokoll/.test(await txt('#pagina-utenti h1')));
  await page.click('.inv-lang button[data-lang="it"]');

  console.log('Telefono (390 px)');
  const pc = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
  const m = await pc.newPage(); watch(m, 'telefono'); await login(m);
  const over = () => m.evaluate(() => document.documentElement.scrollWidth - 390);
  for (const [name, path] of [['panoramica', '/'], ['dettagliata', '/?page=filtri'], ['clienti', '/?page=clienti'], ['cliente', '/?page=clienti&client=301245-BERTOLI+MECCANICA&view=detail'], ['utenti', '/?page=utenti']]) {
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
  const inside = (id) => m.evaluate((id) => { const r = document.getElementById(id).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.top), Math.round(r.bottom), innerWidth, innerHeight]; }, id);
  await m.click('.inv-addtile'); await m.waitForFunction(() => document.getElementById('addpick').open);
  let mb = await inside('addpick');
  check('scelta del tipo dentro lo schermo', mb[0] >= 0 && mb[1] <= mb[4] && mb[2] >= 0 && mb[3] <= mb[5], mb);
  await m.click('.inv-picktile[data-pick="Fortinet"]'); await m.waitForFunction(() => document.getElementById('instform').open);
  mb = await inside('instform');
  check('popup dentro lo schermo', mb[0] >= 0 && mb[1] <= mb[4] && mb[2] >= 0 && mb[3] <= mb[5], mb);

  console.log('Tecnico: modifica solo i suoi clienti');
  const rc = await browser.newContext({ viewport: { width: 1400, height: 900 } }); const r = await rc.newPage(); watch(r, 'tecnico'); await login(r, 'mario@example.com', 'Password-Valida-1');
  const rt = async (sel) => ((await r.locator(sel).first().innerText()) || '').replace(/\s+/g, ' ');
  check('menu «Utenti e registro» nascosto', await r.evaluate(() => document.getElementById('nav-admin').hidden));
  await r.goto(BASE + '/?page=clienti'); await r.waitForSelector('.inv-clients tbody tr');
  check('elenco clienti: niente «Aggiungi cliente» né «Abilita Modifica»', !(await r.locator('.inv-addcl').isVisible()) && !(await r.locator('#clienti .inv-editbtn').isVisible()));
  await r.goto(BASE + '/?page=clienti&client=301245-BERTOLI+MECCANICA&view=detail'); await r.waitForSelector('#d-windowsserver tbody tr');
  check('cliente di un altro: si legge ma non si modifica', !(await r.locator('#dettaglio .inv-editbtn').isVisible()) && !(await r.locator('#d-attivita .inv-act-add').isVisible()));
  await r.goto(BASE + '/?page=clienti&client=301245-BERTOLI+MECCANICA&view=detail&edit=1'); await r.waitForSelector('#d-windowsserver tbody tr'); await r.waitForTimeout(300);
  check('nemmeno forzando la modifica dall\'indirizzo', !(await r.evaluate(() => document.getElementById('dettaglio').classList.contains('edit-on'))) && !(await r.locator('.inv-addtile').isVisible()));
  const st = await r.evaluate(async () => { const c = decodeURIComponent((document.cookie.match(/csrf=([^;]+)/) || [])[1]); const h = { 'Content-Type': 'application/json', 'X-CSRF-Token': c };
    const a = await fetch('/api/clients/301245', { method: 'PATCH', headers: h, body: JSON.stringify({ name: 'x' }) });
    const b = await fetch('/api/installations', { method: 'POST', headers: h, body: JSON.stringify({ client: '301245', vendor: 'Fortinet', product: 'x', version: '1', server: 'S' }) });
    const c2 = await fetch('/api/clients', { method: 'POST', headers: h, body: JSON.stringify({ code: 'ZZZ999', name: 'x', technician: 'Mario Verdi' }) }); return [a.status, b.status, c2.status]; });
  check('anche chiamando il server direttamente: rifiutato (403)', st.join() === '403,403,403', st);
  // il suo cliente
  await r.goto(BASE + '/?page=clienti&client=888001-CLIENTE+DI+MARIO&view=detail'); await r.waitForSelector('#dettaglio:not([hidden]) .inv-noinst');
  check('il suo cliente: «Abilita Modifica» c\'è', await r.locator('#dettaglio .inv-editbtn').isVisible());
  await r.click('#dettaglio .inv-editbtn'); await r.click('.inv-addtile'); await r.click('.inv-picktile[data-pick="Veeam"]');
  await r.fill('.if-server', 'VBR-MARIO'); await r.fill('.if-product', 'Backup & Replication'); await r.fill('.if-version', '12.3.0'); await r.click('.if-save');
  await r.waitForSelector('#d-veeam tbody tr:has-text("VBR-MARIO")');
  check('sul suo cliente aggiunge un\'installazione', true);
  await r.click('.inv-editclient'); const md = r.locator('dialog.as-dlg[open]');
  check('può cambiare i dati del suo cliente ma non il tecnico assegnato', !(await md.locator('select').isEnabled()) && (await md.locator('input').first().isEnabled()));
  await md.locator('input[type=url]').nth(0).fill('https://monitor.example.com/888001'); await md.locator('button:has-text("Salva")').click(); await r.waitForSelector('dialog.as-dlg', { state: 'detached' });
  await r.waitForSelector('[data-draw="d_links"] a[href="https://monitor.example.com/888001"]');
  check('collegamento salvato dal tecnico', true);
  check('barra utente: «Mario Verdi · Tecnico»', /Mario Verdi · Tecnico/.test(await rt('[data-draw="userbar"]')), await rt('[data-draw="userbar"]'));

  check('nessun errore in console', errors.length === 0, errors.slice(0, 5));
  await browser.close();
  console.log(failed ? `\n${failed} controlli falliti` : '\ntutto ok');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('ERRORE NELLA PROVA:', e.message.split('\n').slice(0, 3).join(' | ')); process.exit(2); });
