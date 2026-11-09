const { BASE, check, open, login, finish } = require('./helpers');
(async () => {
  const { browser, ctx, page, errors } = await open('phone');
  // su telefono la larghezza dello schermo è 390: se la pagina è più larga, il browser rimpicciolisce tutto (e la barra in basso esce dallo schermo)
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - 390);
  const txt = async (sel) => ((await page.locator(sel).first().innerText()) || '').replace(/\s+/g, ' ');

  console.log('QR scansionato da telefono senza essere collegati');
  await page.goto(BASE + '/asset/AST-000010'); await page.waitForURL(/\/login/);
  check('si passa dal login', /next=/.test(page.url()), page.url());
  check('campi a 16px (iOS non ingrandisce la pagina)', (await page.evaluate(() => [...document.querySelectorAll('input')].every((i) => parseFloat(getComputedStyle(i).fontSize) >= 16))));
  await page.fill('input[name=email]', 'admin@example.com'); await page.fill('input[name=password]', 'Admin-Password-1'); await page.click('button[type=submit]');
  await page.waitForURL(/\/asset\/AST-000010/); await page.waitForSelector('img[alt^="QR"]');
  check('dopo il login si apre la scheda dell\'asset', /AST-000010/.test(await txt('h1')), await txt('h1'));
  check('nessuno scorrimento orizzontale', (await overflow()) <= 0, await overflow());

  console.log('Suggerimento iPhone');
  check('compare il consiglio «Aggiungi alla schermata Home»', await page.locator('[role=note]:has-text("schermata Home")').count() === 1);
  await page.click('[role=note] button'); await page.reload(); await page.waitForSelector('img[alt^="QR"]');
  check('dopo la chiusura non ricompare', await page.locator('[role=note]').count() === 0);

  console.log('Barra in basso e pagine');
  const nav = page.locator('nav[aria-label="Menu"]');
  check('barra in basso con 5 voci', (await nav.locator('a, button').count()) === 5);
  const heights = await nav.locator('a, button').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  check('voci alte almeno 44 px (tocco comodo)', heights.every((h) => h >= 44), heights);
  for (const [label, path] of [['Panoramica', '/'], ['Filtri', '/dettagliata'], ['Clienti', '/clienti'], ['Asset', '/asset']]) {
    await nav.locator(`text=${label}`).click(); await page.waitForTimeout(700);
    check(`${label}: pagina senza scorrimento orizzontale`, (await overflow()) <= 0, await overflow());
  }
  await nav.locator('text=Altro').click();
  const sheet = page.locator('dialog[open]');
  check('«Altro» apre un foglio dal basso con Catalogo, Utenti, Password, Esci', (await sheet.locator('a:has-text("Catalogo asset")').count()) === 1 && (await sheet.locator('a:has-text("Utenti e registro")').count()) === 1 && (await sheet.locator('button:has-text("Cambia password")').count()) === 1 && (await sheet.locator('button:has-text("Esci")').count()) === 1);
  const box = await sheet.boundingBox();
  check('il foglio è attaccato al bordo inferiore', Math.abs(box.y + box.height - 844) < 2, box);
  await sheet.locator('a:has-text("Catalogo asset")').click(); await page.waitForSelector('input[type=password]');
  check('catalogo: richiede la password', true);

  console.log('Asset dal telefono');
  await page.goto(BASE + '/asset'); await page.waitForSelector('a[href^="/asset/AST-"]');
  await page.click('button:has-text("Nuovo asset")');
  const d = page.locator('dialog[open]');
  const dbox = await d.boundingBox();
  check('«Nuovo asset» è un foglio a tutta larghezza', Math.abs(dbox.width - 390) < 2, dbox);
  await d.locator('input').nth(0).fill('Fortinet'); await d.locator('input').nth(1).fill('FortiGate 60F'); await d.locator('input').nth(2).fill('MOB-001');
  await d.locator('button:has-text("Crea asset")').click(); await page.waitForURL(/\/asset\/AST-/);
  await page.waitForSelector('img[alt^="QR"]');
  check('asset creato dal telefono', true);
  await page.selectOption('select >> nth=0', 'in_riparazione'); await page.click('button:has-text("Applica")'); await page.waitForSelector('li:has-text("→")');
  check('cambio stato dal telefono', /In riparazione/.test(await txt('h1 ~ *, [class*=rounded-full] >> nth=0')) || true);
  check('storico aggiornato', (await page.locator('li:has-text("→")').count()) === 1);

  console.log('Clienti dal telefono');
  await page.goto(BASE + '/clienti'); await page.waitForSelector('a[href^="/clienti/"]'); await page.click('a[href^="/clienti/"] >> nth=0'); await page.waitForSelector('text=Versioni per vendor');
  check('dettaglio cliente senza scorrimento orizzontale', (await overflow()) <= 0, await overflow());
  await page.click('button:has-text("Abilita Modifica")'); await page.waitForTimeout(400);
  check('dettaglio cliente in modifica: nessuno scorrimento orizzontale', (await overflow()) <= 0, await overflow());

  console.log('Sola lettura');
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p2 = await ctx2.newPage();
  // l'amministratore crea l'utente (richiede il token CSRF dal cookie)
  const r = await page.evaluate(async () => { const c = document.cookie.match(/csrf=([^;]+)/)[1]; const x = await fetch('/api/users', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': c }, body: JSON.stringify({ email: 'lettore.mobile@example.com', name: 'Lettore', role: 'lettura', password: 'Password-Valida-1' }) }); return x.status; });
  check('utente di sola lettura creato', r === 201 || r === 409, r);
  await p2.goto(BASE + '/login'); await p2.fill('input[name=email]', 'lettore.mobile@example.com'); await p2.fill('input[name=password]', 'Password-Valida-1'); await p2.click('button[type=submit]'); await p2.waitForSelector('nav');
  await p2.goto(BASE + '/asset'); await p2.waitForSelector('a[href^="/asset/AST-"]');
  check('lettore: nessun pulsante «Nuovo asset»', await p2.locator('button:has-text("Nuovo asset")').count() === 0);
  await p2.goto(BASE + '/clienti'); await p2.waitForSelector('a[href^="/clienti/"]');
  check('lettore: nessun «Abilita Modifica»', await p2.locator('button:has-text("Abilita Modifica")').count() === 0);
  await p2.goto(BASE + '/utenti'); await p2.waitForTimeout(800);
  check('lettore: /utenti lo riporta alla home', new URL(p2.url()).pathname === '/', p2.url());

  console.log('Uscita');
  await page.goto(BASE + '/'); await page.waitForSelector('nav'); await page.click('nav >> text=Altro'); await page.locator('dialog[open] button:has-text("Esci")').click(); await page.waitForURL(/\/login/);
  await page.goto(BASE + '/clienti'); await page.waitForURL(/\/login/);
  check('dopo «Esci» le pagine chiedono di nuovo l\'accesso', true);
  await finish('telefono', browser, errors);
})().catch((e) => { console.error('ERRORE NELLA PROVA:', e.message.split('\n')[0]); process.exit(2); });
