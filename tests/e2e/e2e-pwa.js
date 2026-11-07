const { BASE, check, open, login, finish } = require('./helpers');
(async () => {
  const { browser, ctx, page, errors } = await open('desktop');
  await login(page);
  console.log('Manifest e icone');
  const href = await page.getAttribute('link[rel=manifest]', 'href');
  check('manifest collegato', !!href, href);
  const m = await (await page.request.get(BASE + href)).json();
  check('nome e modalità a schermo intero', m.name === 'InventoryOne' && m.display === 'standalone' && m.start_url === '/' && m.scope === '/', m);
  check('colori e lingua', /^#/.test(m.theme_color) && /^#/.test(m.background_color) && m.lang === 'it');
  const sizes = {};
  for (const ic of m.icons) {
    const r = await page.request.get(BASE + ic.src);
    const dim = await page.evaluate(async (u) => { const i = new Image(); i.src = u; await i.decode(); return [i.naturalWidth, i.naturalHeight]; }, ic.src);
    sizes[ic.src] = [r.status(), r.headers()['content-type'], dim.join('x'), ic.purpose || 'any'];
  }
  check('icone 192, 512 e «maskable» raggiungibili', Object.values(sizes).every((v) => v[0] === 200 && v[1] === 'image/png') && m.icons.some((i) => i.sizes === '192x192') && m.icons.some((i) => i.sizes === '512x512') && m.icons.some((i) => i.purpose === 'maskable'), sizes);
  check('le icone hanno le dimensioni dichiarate', m.icons.every((i) => sizes[i.src][2] === i.sizes), sizes);

  console.log('iPhone (aggiunta alla schermata Home)');
  const apple = await page.getAttribute('link[rel=apple-touch-icon]', 'href');
  const dim = await page.evaluate(async (u) => { const i = new Image(); i.src = u; await i.decode(); return [i.naturalWidth, i.naturalHeight]; }, apple);
  check('apple-touch-icon 180×180', dim[0] === 180 && dim[1] === 180, dim);
  const meta = (n) => page.getAttribute(`meta[name="${n}"]`, 'content');
  check('modalità app a tutto schermo', (await meta('apple-mobile-web-app-capable')) === 'yes');
  check('titolo sotto l\'icona', (await meta('apple-mobile-web-app-title')) === 'InventoryOne');
  check('viewport-fit=cover (zone sicure)', /viewport-fit=cover/.test(await meta('viewport')));
  check('theme-color chiaro e scuro', (await page.locator('meta[name=theme-color]').count()) === 2);

  console.log('Service worker e uso senza rete');
  await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller !== undefined, null, { timeout: 15000 });
  const reg = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return { scope: r.scope, state: r.active && r.active.state }; });
  check('service worker attivo su tutto il sito', reg.scope === BASE + '/' && reg.state === 'activated', reg);
  await page.reload(); await page.waitForSelector('main');
  const cached = await page.evaluate(async () => { const out = []; for (const k of await caches.keys()) { const c = await caches.open(k); for (const r of await c.keys()) out.push(new URL(r.url).pathname); } return out; });
  check('in cache solo il «guscio» dell\'app (pagina, script, stili, icone)', cached.length > 5 && cached.some((u) => u === '/index.html' || u === '/') && cached.some((u) => u.endsWith('.js')) , cached.slice(0, 5));
  check('nessun dato (/api) in cache sul telefono', cached.every((u) => !u.startsWith('/api/')), cached.filter((u) => u.startsWith('/api/')));
  await ctx.setOffline(true);
  await page.goto(BASE + '/clienti').catch(() => {}); await page.waitForTimeout(1500);
  const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  check('senza rete l\'app si apre e lo dice (non resta bianca)', /Server non raggiungibile|Accedi|Panoramica/.test(body) && body.length > 20, body.slice(0, 120));
  await ctx.setOffline(false);
  await page.goto(BASE + '/'); await page.waitForSelector('main');
  check('con la rete torna tutto', true);

  console.log('Le pagine del server non vengono scambiate per l\'app');
  const r = await page.goto(BASE + '/api/assets/labels?ids=1'); 
  check('etichette: pagina del server (non index.html)', r.status() === 200 && (await page.locator('.lb svg').count()) === 1);
  const sw = await page.request.get(BASE + '/sw.js');
  check('sw.js non resta in cache del browser', /no-cache/.test(sw.headers()['cache-control'] || ''), sw.headers()['cache-control']);
  await finish('PWA', browser, errors);
})().catch((e) => { console.error('ERRORE NELLA PROVA:', e.message.split('\n')[0]); process.exit(2); });
