/* Pagine aggiunte per il servizio: Asset (ciclo di vita, QR, etichette), Utenti e registro, barra utente. */
(function () {
  'use strict';
  const I = window.__inv;
  const root = document.querySelector('.inv');
  if (!root) return;

  // ---------- utilità ----------
  const h = (tag, props, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === false || v == null) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, '');
      else e.setAttribute(k, v);
    }
    kids.flat().forEach((c) => { if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c))); });
    return e;
  };
  const me = () => I.store.me || {};
  const canEdit = () => !!me().canEdit;
  const isAdmin = () => !!me().isAdmin;
  const D = (o) => Object.assign(DE, o);
  const fmtD = (iso) => (iso ? new Date(iso.length > 10 ? iso : iso + 'T00:00:00').toLocaleDateString(locale()) : '');
  const fmtDT = (iso) => (iso ? new Date(iso).toLocaleString(locale()) : '');
  const msg = (e) => (e && e.message) || String(e);

  D({
    'Asset': 'Assets', 'Nuovo asset': 'Neues Asset', 'Cerca': 'Suche', 'Tag, modello, seriale, cliente…': 'Tag, Modell, Seriennr., Kunde…', 'Stato': 'Status', 'Tutti gli stati': 'Alle Status',
    'Tutti i vendor': 'Alle Hersteller', 'Tutti i clienti': 'Alle Kunden', 'Garanzia in scadenza (90 giorni)': 'Garantie läuft ab (90 Tage)', 'Azzera filtri': 'Filter zurücksetzen',
    'Etichette QR': 'QR-Etiketten', 'Esporta in Excel': 'Nach Excel exportieren', 'In magazzino': 'Im Lager', 'In uso': 'Im Einsatz', 'In riparazione': 'In Reparatur', 'Dismesso': 'Ausgemustert',
    'Tag': 'Tag', 'Vendor': 'Hersteller', 'Modello': 'Modell', 'Seriale': 'Seriennr.', 'Cliente': 'Kunde', 'Garanzia': 'Garantie', 'Nessun asset corrisponde ai filtri.': 'Kein Asset entspricht den Filtern.',
    'asset': 'Assets', 'Totale': 'Gesamt', 'Garanzia ≤ 90 giorni': 'Garantie ≤ 90 Tage', 'scaduta': 'abgelaufen', 'tra': 'in', 'giorni': 'Tagen', 'Posizione': 'Standort', 'Acquisto': 'Kauf',
    'Fine garanzia': 'Garantieende', 'Note': 'Notizen', 'Salva modifiche': 'Änderungen speichern', 'Chiudi': 'Schließen', 'Annulla': 'Abbrechen', 'Crea asset': 'Asset anlegen',
    'Cambia stato': 'Status ändern', 'Nuovo stato': 'Neuer Status', 'Applica': 'Anwenden', 'Storico': 'Verlauf', 'Stampa etichetta': 'Etikett drucken', 'Elimina asset': 'Asset löschen',
    'Conferma eliminazione': 'Löschen bestätigen', 'Nessun cliente': 'Kein Kunde', 'Scegli il cliente': 'Kunde wählen', 'Nota (facoltativa)': 'Notiz (optional)', 'creato': 'angelegt',
    'modificato': 'geändert', 'Utenti': 'Benutzer', 'Nuovo utente': 'Neuer Benutzer', 'Email': 'E-Mail', 'Nome': 'Name', 'Ruolo': 'Rolle', 'Password': 'Passwort', 'Attivo': 'Aktiv',
    'Ultimo accesso': 'Letzter Zugriff', 'Reimposta password': 'Passwort zurücksetzen', 'Amministratore': 'Administrator', 'Tecnico': 'Techniker', 'Sola lettura': 'Nur Lesen',
    'Crea utente': 'Benutzer anlegen', 'Registro delle modifiche': 'Änderungsprotokoll', 'Quando': 'Wann', 'Utente': 'Benutzer', 'Azione': 'Aktion', 'Elemento': 'Element', 'Dettaglio': 'Detail',
    'Tecnici': 'Techniker', 'Aggiungi tecnico': 'Techniker hinzufügen', 'Esci': 'Abmelden', 'Cambia password': 'Passwort ändern', 'Password attuale': 'Aktuelles Passwort', 'Nuova password': 'Neues Passwort',
    'Password aggiornata.': 'Passwort aktualisiert.', 'Salvato.': 'Gespeichert.', 'Operazione non riuscita': 'Vorgang fehlgeschlagen', 'Salva': 'Speichern',
    'Etichette per ogni asset selezionato: stampa o salva in PDF dal browser.': 'Etiketten für jedes gewählte Asset: im Browser drucken oder als PDF speichern.',
    'Seleziona almeno un asset': 'Mindestens ein Asset wählen', 'Link copiato': 'Link kopiert', 'Copia link': 'Link kopieren', 'Vendor e modello sono obbligatori.': 'Hersteller und Modell sind Pflichtfelder.',
  });
  const STATUS = {magazzino: 'In magazzino', in_uso: 'In uso', in_riparazione: 'In riparazione', dismesso: 'Dismesso'};
  const ROLE = {admin: 'Amministratore', tecnico: 'Tecnico', lettura: 'Sola lettura'};

  const css = document.createElement('style');
  css.textContent = `
  .inv .as-badge { display: inline-block; border: 1px solid var(--color-border-line); border-radius: 999px; padding: 0 var(--cds-pad-sm); font-size: var(--cds-font-size-caption); white-space: nowrap; }
  .inv .as-badge.s-in_uso { color: var(--color-ok); border-color: currentColor; }
  .inv .as-badge.s-in_riparazione { color: var(--color-warn); border-color: currentColor; }
  .inv .as-badge.s-dismesso { color: var(--color-fg-muted); text-decoration: line-through; }
  .inv .inv-btn.as-primary, .inv .inv-btn.as-primary:hover:not(:disabled) { background: var(--color-fg); color: var(--color-bg); border-color: var(--color-fg); }
  .inv .inv-muted { color: var(--color-fg-muted); }
  .inv .as-warn { color: var(--color-warn); } .inv .as-bad { color: var(--color-bad); }
  .inv .as-tools { display: grid; grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr)); gap: var(--cds-gap-sm); margin-bottom: var(--cds-gap-sm); }
  .inv .as-tools label > span, .inv dialog .as-form label > span { display: block; color: var(--color-fg-muted); font-size: var(--cds-font-size-caption); margin-bottom: 2px; }
  .inv .as-tools input, .inv .as-tools select, .inv dialog .as-form input, .inv dialog .as-form select, .inv dialog .as-form textarea, .inv .us-form input, .inv .us-form select {
    font: inherit; font-size: var(--cds-font-size-body); color: var(--color-fg); background: var(--color-bg); border: 1px solid var(--color-border-line); border-radius: var(--cds-radius); padding: var(--cds-pad-xs) var(--cds-pad-sm); min-width: 0; width: 100%; box-sizing: border-box; }
  .inv .as-tools label.as-check { display: flex; align-items: center; gap: 8px; align-self: end; min-height: 36px; }
  .inv .as-tools label.as-check input { width: 18px; height: 18px; flex: 0 0 auto; margin: 0; }
  .inv .as-tools label.as-check > span { display: inline; margin: 0; color: var(--color-fg); font-size: var(--cds-font-size-body); }
  @media (max-width: 800px) { .inv .as-tools { grid-template-columns: 1fr 1fr; } .inv .as-tools label:first-child, .inv .as-tools label.as-check { grid-column: 1 / -1; } .inv dialog .as-qr img { width: 96px; height: 96px; } }
  .inv .as-actions { display: flex; flex-wrap: wrap; gap: var(--cds-gap-sm); align-items: center; }
  .inv table.as-table td, .inv table.as-table th { white-space: nowrap; }
  .inv table.as-table tbody tr[data-id] { cursor: pointer; }
  .inv table.as-table tbody tr[data-id]:hover td { background: color-mix(in srgb, var(--color-fg) 7%, transparent); }
  .inv table.as-table td.cb, .inv table.as-table th.cb { width: 1%; }
  .inv table.as-table td:last-child { white-space: normal; min-width: 9rem; }
  .inv dialog.as-dlg { width: min(720px, 94vw); }
  .inv dialog .as-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr)); gap: var(--cds-gap-sm); }
  .inv dialog .as-form .wide { grid-column: 1 / -1; }
  .inv dialog .as-qr { display: flex; gap: var(--cds-gap-md); align-items: center; flex-wrap: wrap; }
  .inv dialog .as-qr img { width: 120px; height: 120px; background: #fff; border: 1px solid var(--color-border-line); border-radius: 6px; padding: 4px; box-sizing: border-box; }
  .inv dialog .as-hist { margin: 0; padding: 0; list-style: none; max-height: 12rem; overflow: auto; font-size: var(--cds-font-size-caption); }
  .inv dialog .as-hist li { padding: 3px 0; border-top: 1px solid var(--color-border-line); }
  .inv dialog h3 { font-size: var(--cds-font-size-body); margin: var(--cds-gap-sm) 0 4px; }
  .inv .us-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr)); gap: var(--cds-gap-sm); align-items: end; }
  .inv .us-err { color: var(--color-bad); font-size: var(--cds-font-size-caption); margin: 4px 0 0; } .inv .us-err:empty { display: none; }
  .inv .us-ok { color: var(--color-ok); font-size: var(--cds-font-size-caption); margin: 4px 0 0; } .inv .us-ok:empty { display: none; }
  `;
  document.head.append(css);

  const api = (m, u, b) => I.api(m, u, b);
  const bi = (it, de) => h('span', null, h('span', {class: 't-it', text: it}), h('span', {class: 't-de', text: de}));

  // ---------- finestre di dialogo ----------
  const modal = (title, body, wide) => {
    const dlg = h('dialog', {class: 'inv-modal' + (wide ? ' as-dlg' : ''), 'aria-label': title});
    const box = h('div', {class: 'inv-actform inv-modal-box'}, h('p', {class: 'if-title', text: title}), body);
    dlg.append(box);
    dlg.addEventListener('close', () => dlg.remove());
    dlg.addEventListener('click', (ev) => { if (ev.target === dlg) dlg.close(); });
    root.append(dlg);
    dlg.showModal();
    return dlg;
  };

  // ---------- barra utente ----------
  const changePassword = (targetId) => {
    const cur = h('input', {type: 'password', autocomplete: 'current-password'});
    const nw = h('input', {type: 'password', autocomplete: 'new-password'});
    const err = h('p', {class: 'us-err', role: 'alert'});
    const body = h('div', {class: 'as-form'},
      !targetId ? h('label', {class: 'wide'}, h('span', {text: T('Password attuale')}), cur) : null,
      h('label', {class: 'wide'}, h('span', {text: T('Nuova password')}), nw), err);
    const dlg = modal(targetId ? T('Reimposta password') : T('Cambia password'), body);
    const save = h('button', {type: 'button', class: 'inv-btn', text: T('Salva'), onclick: async () => {
      err.textContent = '';
      try {
        if (targetId) await api('PATCH', '/api/users/' + targetId, {password: nw.value});
        else await api('POST', '/api/auth/password', {current: cur.value, new: nw.value});
        dlg.close();
      } catch (e) { err.textContent = msg(e); }
    }});
    dlg.querySelector('.inv-modal-box').append(h('div', {class: 'af-btns'}, save, h('button', {type: 'button', class: 'inv-btn', text: T('Annulla'), onclick: () => dlg.close()})));
  };
  dash.draw('userbar', (el) => {
    const u = me();
    el.replaceChildren(
      h('span', {text: (u.name || u.email || '') + ' · ' + T(ROLE[u.role] || u.role || '')}),
      h('button', {type: 'button', class: 'inv-btn', text: T('Cambia password'), onclick: () => changePassword(null)}),
      h('button', {type: 'button', class: 'inv-btn', text: T('Esci'), onclick: async () => { try { await api('POST', '/api/auth/logout'); } catch (e) { /* esce comunque */ } location.href = '/login'; }}));
  });

  // ===================================================================
  //  PAGINA ASSET
  // ===================================================================
  const as = {items: [], total: 0, sel: new Set(), summary: null, q: '', status: '', vendor: '', client: '', warranty: false, vendors: [], init: false, lang: null, openTag: null, timer: null};
  const pageAs = document.getElementById('pagina-assets');

  const warrantyCell = (a) => {
    if (!a.warranty_end) return h('span', {class: 'inv-muted', text: '—'});
    const d = a.warranty_days;
    const cls = d < 0 ? 'as-bad' : d <= 90 ? 'as-warn' : '';
    const note = d < 0 ? ' · ' + T('scaduta') : d <= 90 ? ' · ' + T('tra') + ' ' + d + ' ' + T('giorni') : '';
    return h('span', {class: cls, text: fmtD(a.warranty_end) + note});
  };
  const badge = (s) => h('span', {class: 'as-badge s-' + s, text: T(STATUS[s])});

  const query = (extra) => {
    const p = new URLSearchParams();
    if (as.q.trim()) p.set('q', as.q.trim());
    if (as.status) p.set('status', as.status);
    if (as.vendor) p.set('vendor', as.vendor);
    if (as.client) p.set('client', as.client);
    if (as.warranty) p.set('warranty_within', '90');
    Object.entries(extra || {}).forEach(([k, v]) => p.set(k, v));
    return p.toString();
  };
  const loadSummary = async () => { try { as.summary = await api('GET', '/api/assets/summary'); as.vendors = await api('GET', '/api/assets/vendors'); dash.draw('as_kpi'); dash.draw('as_sel'); } catch (e) { /* mostrato altrove */ } };
  const loadAssets = async () => {
    try {
      const r = await api('GET', '/api/assets?' + query({limit: 500}));
      as.items = r.items; as.total = r.total;
      const ids = new Set(r.items.map((x) => x.id));
      as.sel.forEach((id) => { if (!ids.has(id)) as.sel.delete(id); });
    } catch (e) { as.items = []; as.total = 0; }
    dash.draw('as_rows'); dash.draw('as_count'); dash.draw('as_tools_state');
  };
  const reloadAll = () => Promise.all([loadAssets(), loadSummary()]);

  const buildAssetsPage = () => {
    const sel = (f, ph) => h('select', {class: 'as-sel', 'data-f': f, 'data-draw': 'as_sel'});
    const kpi = h('div', {class: 'inv-kpis', 'data-draw': 'as_kpi'});
    const search = h('input', {type: 'search', class: 'as-q', autocomplete: 'off', placeholder: T('Tag, modello, seriale, cliente…'), 'aria-label': T('Cerca'), value: as.q});
    search.addEventListener('input', () => { as.q = search.value; clearTimeout(as.timer); as.timer = setTimeout(loadAssets, 250); });
    const warr = h('input', {type: 'checkbox', checked: as.warranty});
    warr.addEventListener('change', () => { as.warranty = warr.checked; loadAssets(); });
    const tools = h('section', {class: 'inv-card inv-list'},
      h('div', {class: 'inv-head'}, h('h2', null, bi('Filtri', 'Filter')), h('span', {class: 'inv-headr'},
        h('button', {type: 'button', class: 'inv-btn', text: T('Azzera filtri'), onclick: () => { Object.assign(as, {q: '', status: '', vendor: '', client: '', warranty: false}); buildAssetsPage(); loadAssets(); }}))),
      h('div', {class: 'as-tools'},
        h('label', null, h('span', {text: T('Cerca')}), search),
        h('label', null, h('span', {text: T('Stato')}), sel('status')),
        h('label', null, h('span', {text: 'Vendor'}), sel('vendor')),
        h('label', null, h('span', {text: T('Cliente')}), sel('client')),
        h('label', {class: 'as-check'}, warr, h('span', {text: T('Garanzia in scadenza (90 giorni)')}))));
    const labelBtn = h('button', {type: 'button', class: 'inv-btn', 'data-draw': 'as_tools_state', text: T('Etichette QR'), onclick: () => {
      if (!as.sel.size) { alert(T('Seleziona almeno un asset')); return; }
      window.open('/api/assets/labels?ids=' + [...as.sel].slice(0, 200).join(','), '_blank', 'noopener');
    }});
    const head = h('div', {class: 'inv-head'}, h('h2', null, bi('Asset', 'Assets')), h('span', {class: 'inv-headr'},
      h('span', {class: 'inv-count', 'data-draw': 'as_count'}, '—'),
      labelBtn,
      h('a', {class: 'inv-btn', style: 'text-decoration:none', text: T('Esporta in Excel'), href: '#', onclick: (ev) => { ev.preventDefault(); location.href = '/api/assets/export.xlsx?' + query(); }}),
      canEdit() ? h('button', {type: 'button', class: 'inv-btn as-primary', text: '+ ' + T('Nuovo asset'), onclick: () => openAsset(null)}) : null));
    const allCb = h('input', {type: 'checkbox', 'aria-label': T('Seleziona almeno un asset')});
    allCb.addEventListener('change', () => { as.sel = allCb.checked ? new Set(as.items.map((x) => x.id)) : new Set(); dash.draw('as_rows'); dash.draw('as_tools_state'); });
    const th = (t) => h('th', {text: t});
    const table = h('table', {class: 'as-table'}, h('thead', null, h('tr', null, h('th', {class: 'cb'}, allCb), th(T('Tag')), th('Vendor'), th(T('Modello')), th(T('Seriale')), th(T('Stato')), th(T('Cliente')), th(T('Garanzia')))),
      h('tbody', {'data-draw': 'as_rows'}));
    const list = h('section', {class: 'inv-card inv-list'}, head, h('div', {class: 'inv-scroll'}, table));
    list.querySelector('.inv-scroll').style.maxHeight = 'none';
    pageAs.replaceChildren(h('div', {class: 'inv-top'}, h('h1', null, bi('Asset', 'Assets'))), kpi, tools, list);
    as.lang = lang();
    ['as_kpi', 'as_sel', 'as_rows', 'as_count', 'as_tools_state'].forEach((n) => dash.draw(n));
  };

  dash.draw('as_kpi', (el) => {
    const s = as.summary;
    if (!s) { el.replaceChildren(); return; }
    const mk = (label, n, status, warranty) => {
      const b = h('button', {type: 'button', class: 'inv-kpi', style: 'text-align:left;cursor:pointer;font:inherit;color:inherit', onclick: () => {
        as.status = status || ''; as.warranty = !!warranty; if (!status && !warranty) { Object.assign(as, {q: '', vendor: '', client: ''}); }
        buildAssetsPage(); loadAssets();
      }}, h('span', {text: label}), h('b', {text: fmtInt(n)}));
      return b;
    };
    el.replaceChildren(mk(T('Totale'), s.total, ''), mk(T('In uso'), s.byStatus.in_uso, 'in_uso'), mk(T('In magazzino'), s.byStatus.magazzino, 'magazzino'),
      mk(T('In riparazione'), s.byStatus.in_riparazione, 'in_riparazione'), mk(T('Dismesso'), s.byStatus.dismesso, 'dismesso'), mk(T('Garanzia ≤ 90 giorni'), s.warrantySoon, '', true));
  });
  dash.draw('as_sel', (el) => {
    const f = el.dataset.f;
    let opts;
    if (f === 'status') opts = [['', T('Tutti gli stati')], ...Object.keys(STATUS).map((k) => [k, T(STATUS[k])])];
    else if (f === 'vendor') opts = [['', T('Tutti i vendor')], ...as.vendors.map((v) => [v, v])];
    else opts = [['', T('Tutti i clienti')], ...I.store.clients.map((c) => [c.code, c.client])];
    el.replaceChildren(...opts.map(([v, t]) => h('option', {value: v, text: t})));
    el.value = as[f] || '';
    el.classList.toggle('fl-on', !!as[f]);
    if (!el.dataset.bound) { el.dataset.bound = '1'; el.addEventListener('change', () => { as[f] = el.value; loadAssets(); }); }
  });
  dash.draw('as_count', (el) => { el.textContent = fmtInt(as.total) + ' ' + T('asset') + (as.total > as.items.length ? ' (' + as.items.length + ')' : ''); });
  dash.draw('as_tools_state', (el) => { el.textContent = T('Etichette QR') + (as.sel.size ? ' (' + as.sel.size + ')' : ''); });
  dash.draw('as_rows', (tb) => {
    if (!as.items.length) {
      tb.replaceChildren(h('tr', null, h('td', {colspan: 8, class: 'inv-muted', text: T('Nessun asset corrisponde ai filtri.')})));
      return;
    }
    tb.replaceChildren(...as.items.map((a) => {
      const cb = h('input', {type: 'checkbox', checked: as.sel.has(a.id), 'aria-label': a.tag});
      cb.addEventListener('click', (ev) => ev.stopPropagation());
      cb.addEventListener('change', () => { cb.checked ? as.sel.add(a.id) : as.sel.delete(a.id); dash.draw('as_tools_state'); });
      return h('tr', {'data-id': a.id, tabindex: 0, onclick: () => openAsset(a.tag), onkeydown: (ev) => { if (ev.key === 'Enter') openAsset(a.tag); }},
        h('td', {class: 'cb'}, cb), h('td', {class: 'inv-code', text: a.tag}), h('td', {text: a.vendor}), h('td', {text: a.model}), h('td', {text: a.serial}),
        h('td', null, badge(a.status)), h('td', {text: a.client ? a.client.full : '—', class: a.client ? '' : 'inv-muted'}), h('td', null, warrantyCell(a)));
    }));
  });

  // ---- finestra dell'asset (nuovo / dettaglio) ----
  const catVendors = () => [...new Set(I.store.catalog.filter((x) => x.vendor !== 'HPE iLO').map((x) => x.vendor).concat(['HPE']))].sort();
  const openAsset = async (tag) => {
    let a = null, events = [];
    if (tag) {
      try { [a, events] = await Promise.all([api('GET', '/api/assets/' + encodeURIComponent(tag)), api('GET', '/api/assets/' + encodeURIComponent(tag) + '/events')]); }
      catch (e) { alert(msg(e)); dash.setParams({asset: null}); return; }
      as.openTag = a.tag;
      dash.setParams({asset: a.tag});
    }
    const ro = !canEdit();
    const f = {
      vendor: h('input', {list: 'as-vendors', maxlength: 40, value: a ? a.vendor : '', disabled: ro}),
      model: h('input', {list: 'as-models', maxlength: 80, value: a ? a.model : '', disabled: ro}),
      serial: h('input', {maxlength: 80, value: a ? a.serial : '', disabled: ro}),
      location: h('input', {maxlength: 120, value: a ? a.location : '', disabled: ro}),
      purchase: h('input', {type: 'date', value: a && a.purchase_date ? a.purchase_date : '', disabled: ro}),
      warranty: h('input', {type: 'date', value: a && a.warranty_end ? a.warranty_end : '', disabled: ro}),
      notes: h('textarea', {rows: 3, maxlength: 4000, disabled: ro, text: a ? a.notes : ''}),
      client: h('select', {disabled: ro}, h('option', {value: '', text: T('Nessun cliente')}), ...I.store.clients.map((c) => h('option', {value: c.code, text: c.client}))),
    };
    const dvend = h('datalist', {id: 'as-vendors'}, ...catVendors().map((v) => h('option', {value: v})));
    const dmod = h('datalist', {id: 'as-models'});
    const fillModels = () => dmod.replaceChildren(...I.store.catalog.filter((x) => x.kind === 'asset' && x.vendor.toLowerCase() === f.vendor.value.trim().toLowerCase()).map((x) => h('option', {value: x.name})));
    f.vendor.addEventListener('input', fillModels); fillModels();
    const err = h('p', {class: 'us-err', role: 'alert'});
    const lab = (t, el, wide) => h('label', {class: wide ? 'wide' : ''}, h('span', {text: t}), el);
    const form = h('div', {class: 'as-form'}, lab('Vendor *', f.vendor), lab(T('Modello') + ' *', f.model), lab(T('Seriale'), f.serial), lab(T('Posizione'), f.location),
      lab(T('Acquisto'), f.purchase), lab(T('Fine garanzia'), f.warranty), !a ? lab(T('Cliente'), f.client) : null, lab(T('Note'), f.notes, true), dvend, dmod);
    const body = h('div', null, form, err);
    const dlg = modal(a ? a.tag + ' · ' + a.vendor + ' ' + a.model : T('Nuovo asset'), body, true);
    dlg.addEventListener('close', () => { if (dash.params().asset) dash.setParams({asset: null}); });
    const box = dlg.querySelector('.inv-modal-box');
    const done = () => { dlg.close(); return reloadAll(); };

    if (a) {
      // QR e stato
      const qr = h('div', {class: 'as-qr'}, h('img', {src: '/api/assets/' + a.id + '/qr.svg', alt: 'QR ' + a.tag}),
        h('div', null, h('div', null, badge(a.status), ' ', a.client ? h('span', {text: a.client.full}) : null), h('div', {class: 'inv-muted', style: 'margin-top:4px', text: T('Garanzia') + ': '}, warrantyCell(a)),
          h('div', {class: 'as-actions', style: 'margin-top:8px'},
            h('a', {class: 'inv-btn', style: 'text-decoration:none', target: '_blank', rel: 'noopener', href: '/api/assets/labels?ids=' + a.id, text: T('Stampa etichetta')}),
            h('button', {type: 'button', class: 'inv-btn', text: T('Copia link'), onclick: async () => { try { await navigator.clipboard.writeText(location.origin + '/asset/' + a.tag); } catch (e) { /* ignora */ } }}))));
      body.prepend(qr);
      if (canEdit()) {
        const st = h('select', null, ...Object.keys(STATUS).filter((k) => k !== a.status).map((k) => h('option', {value: k, text: T(STATUS[k])})));
        const cl = h('select', null, h('option', {value: '', text: T('Scegli il cliente')}), ...I.store.clients.filter((c) => c.status !== 'dismesso').map((c) => h('option', {value: c.code, text: c.client})));
        const note = h('input', {maxlength: 500, placeholder: T('Nota (facoltativa)')});
        const clWrap = h('label', null, h('span', {text: T('Cliente')}), cl);
        const sync = () => { clWrap.style.display = st.value === 'in_uso' ? '' : 'none'; };
        st.addEventListener('change', sync); sync();
        const serr = h('p', {class: 'us-err', role: 'alert'});
        const apply = h('button', {type: 'button', class: 'inv-btn', text: T('Applica'), onclick: async () => {
          serr.textContent = '';
          try { await api('POST', '/api/assets/' + a.id + '/status', {to: st.value, client: st.value === 'in_uso' ? cl.value || null : null, note: note.value}); await done(); openAsset(a.tag); }
          catch (e) { serr.textContent = msg(e); }
        }});
        const stForm = h('div', {class: 'as-form'}, h('label', null, h('span', {text: T('Nuovo stato')}), st), clWrap, h('label', {class: 'wide'}, h('span', {text: T('Nota (facoltativa)')}), note), h('div', {class: 'wide as-actions'}, apply), serr);
        body.append(h('h3', {text: T('Cambia stato')}), stForm);
      }
      body.append(h('h3', {text: T('Storico')}), h('ul', {class: 'as-hist'}, ...events.map((e) => h('li', null,
        h('b', {text: fmtDT(e.at)}), ' · ', e.user, ' · ',
        e.action === 'stato' ? T(STATUS[e.from] || e.from) + ' → ' + T(STATUS[e.to] || e.to) : T(e.action), e.client ? ' · ' + e.client : '', e.note ? ' · “' + e.note + '”' : ''))));
    }
    const btns = h('div', {class: 'af-btns'});
    if (canEdit()) {
      btns.append(h('button', {type: 'button', class: 'inv-btn as-primary', text: a ? T('Salva modifiche') : T('Crea asset'), onclick: async () => {
        err.textContent = '';
        if (!f.vendor.value.trim() || !f.model.value.trim()) { err.textContent = T('Vendor e modello sono obbligatori.'); return; }
        const data = {vendor: f.vendor.value, model: f.model.value, serial: f.serial.value, location: f.location.value, purchase_date: f.purchase.value || null,
          warranty_end: f.warranty.value || null, notes: f.notes.value};
        try {
          if (a) { await api('PATCH', '/api/assets/' + a.id, data); await done(); }
          else { const n = await api('POST', '/api/assets', Object.assign(data, {client: f.client.value || null})); await done(); openAsset(n.tag); }
        } catch (e) { err.textContent = msg(e); }
      }}));
    }
    btns.append(h('button', {type: 'button', class: 'inv-btn', text: T('Chiudi'), onclick: () => dlg.close()}));
    if (a && isAdmin() && a.status === 'dismesso') {
      let armed = false;
      const del = h('button', {type: 'button', class: 'inv-btn', style: 'margin-left:auto;color:var(--color-bad)', text: T('Elimina asset'), onclick: async () => {
        if (!armed) { armed = true; del.textContent = T('Conferma eliminazione'); setTimeout(() => { armed = false; del.textContent = T('Elimina asset'); }, 4000); return; }
        try { await api('DELETE', '/api/assets/' + a.id); await done(); } catch (e) { err.textContent = msg(e); }
      }});
      btns.append(del);
    }
    box.append(btns);
  };

  // ===================================================================
  //  PAGINA UTENTI E REGISTRO (solo amministratori)
  // ===================================================================
  const us = {users: [], techs: [], audit: [], init: false, lang: null};
  const pageUs = document.getElementById('pagina-utenti');
  const loadUsers = async () => {
    try {
      [us.users, us.techs, us.audit] = await Promise.all([api('GET', '/api/users'), api('GET', '/api/technicians'), api('GET', '/api/audit?limit=200')]);
    } catch (e) { us.users = []; }
    dash.draw('us_rows'); dash.draw('us_techs'); dash.draw('us_audit');
  };
  const buildUsersPage = () => {
    const email = h('input', {type: 'email', autocomplete: 'off'}), name = h('input', {autocomplete: 'off'}), pw = h('input', {type: 'password', autocomplete: 'new-password'});
    const role = h('select', null, ...Object.keys(ROLE).map((r) => h('option', {value: r, text: T(ROLE[r])})));
    role.value = 'tecnico';
    const err = h('p', {class: 'us-err', role: 'alert'});
    const lab = (t, el) => h('label', null, h('span', {class: 'inv-muted', style: 'display:block;font-size:var(--cds-font-size-caption)', text: t}), el);
    const create = h('section', {class: 'inv-card'}, h('h2', null, bi('Nuovo utente', 'Neuer Benutzer')),
      h('div', {class: 'us-form'}, lab(T('Email'), email), lab(T('Nome'), name), lab(T('Ruolo'), role), lab(T('Password'), pw),
        h('button', {type: 'button', class: 'inv-btn as-primary', text: T('Crea utente'), onclick: async () => {
          err.textContent = '';
          try { await api('POST', '/api/users', {email: email.value, name: name.value, role: role.value, password: pw.value}); email.value = name.value = pw.value = ''; await loadUsers(); }
          catch (e) { err.textContent = msg(e); }
        }})), err);
    const tn = h('input', {maxlength: 120, autocomplete: 'off'}), terr = h('p', {class: 'us-err', role: 'alert'});
    const techs = h('section', {class: 'inv-card'}, h('h2', null, bi('Tecnici', 'Techniker')), h('p', {class: 'inv-note'}, bi('Persone a cui si assegnano i clienti (non serve che abbiano un accesso).', 'Personen, denen Kunden zugewiesen werden (ein Zugang ist nicht nötig).')),
      h('div', {class: 'inv-navowners', 'data-draw': 'us_techs', style: 'margin-bottom:8px'}),
      h('div', {class: 'us-form'}, lab(T('Nome'), tn), h('button', {type: 'button', class: 'inv-btn', text: T('Aggiungi tecnico'), onclick: async () => {
        terr.textContent = '';
        try { await api('POST', '/api/technicians', {name: tn.value}); tn.value = ''; await loadUsers(); await I.reload(); } catch (e) { terr.textContent = msg(e); }
      }})), terr);
    const th = (t) => h('th', {text: t});
    const users = h('section', {class: 'inv-card inv-list'}, h('div', {class: 'inv-head'}, h('h2', null, bi('Utenti', 'Benutzer'))),
      h('div', {class: 'inv-scroll', style: 'max-height:none'}, h('table', null, h('thead', null, h('tr', null, th(T('Email')), th(T('Nome')), th(T('Ruolo')), th(T('Attivo')), th(T('Ultimo accesso')), th(''))), h('tbody', {'data-draw': 'us_rows'}))));
    const audit = h('section', {class: 'inv-card inv-list'}, h('div', {class: 'inv-head'}, h('h2', null, bi('Registro delle modifiche', 'Änderungsprotokoll'))),
      h('div', {class: 'inv-scroll'}, h('table', null, h('thead', null, h('tr', null, th(T('Quando')), th(T('Utente')), th(T('Azione')), th(T('Elemento')), th(T('Dettaglio')))), h('tbody', {'data-draw': 'us_audit'}))));
    pageUs.replaceChildren(h('div', {class: 'inv-top'}, h('h1', null, bi('Utenti e registro', 'Benutzer und Protokoll'))), users, create, techs, audit);
    us.lang = lang();
    ['us_rows', 'us_techs', 'us_audit'].forEach((n) => dash.draw(n));
  };
  dash.draw('us_rows', (tb) => {
    tb.replaceChildren(...us.users.map((u) => {
      const role = h('select', {disabled: u.provider !== 'local' && false}, ...Object.keys(ROLE).map((r) => h('option', {value: r, text: T(ROLE[r])})));
      role.value = u.role;
      const act = h('input', {type: 'checkbox', checked: u.active, 'aria-label': T('Attivo')});
      const patch = async (body, back) => { try { await api('PATCH', '/api/users/' + u.id, body); await loadUsers(); } catch (e) { alert(msg(e)); back && back(); } };
      role.addEventListener('change', () => patch({role: role.value}, () => { role.value = u.role; }));
      act.addEventListener('change', () => patch({active: act.checked}, () => { act.checked = u.active; }));
      return h('tr', null, h('td', {text: u.email}), h('td', {text: u.name}), h('td', null, role), h('td', null, act), h('td', {class: 'inv-muted', text: fmtDT(u.lastLogin)}),
        h('td', null, h('button', {type: 'button', class: 'inv-btn', text: T('Reimposta password'), onclick: () => changePassword(u.id)})));
    }));
  });
  dash.draw('us_techs', (el) => { el.replaceChildren(...us.techs.map((t) => h('span', {class: 'as-badge', text: t.name, style: 'margin:0 6px 6px 0'}))); });
  dash.draw('us_audit', (tb) => {
    tb.replaceChildren(...us.audit.map((r) => h('tr', null, h('td', {class: 'inv-muted', text: fmtDT(r.at)}), h('td', {text: r.user}), h('td', {text: r.action}), h('td', {text: r.entity + ' ' + r.id}), h('td', {class: 'inv-muted', text: r.detail}))));
  });

  // ===================================================================
  //  DATI DEL CLIENTE (nome, tecnico, collegamenti): si modificano dal dettaglio, in modalità modifica
  // ===================================================================
  D({'Modifica dati cliente': 'Kundendaten bearbeiten', 'Nome cliente': 'Kundenname', 'Tecnico assegnato': 'Zugewiesener Techniker', 'Collegamento al monitoraggio': 'Link zum Monitoring',
    'Collegamento a SharePoint': 'Link zu SharePoint', 'Collegamento alle password': 'Link zu den Passwörtern', 'Lascia vuoto se non c\'è. Deve iniziare con https://': 'Leer lassen, wenn nicht vorhanden. Muss mit https:// beginnen',
    'Il codice cliente non si può cambiare.': 'Der Kundencode kann nicht geändert werden.', 'Il nome è obbligatorio.': 'Der Name ist ein Pflichtfeld.'});
  const editClient = () => {
    if (!canEdit()) return;
    const c = I.store.clients.find((x) => x.client === dash.params().client);
    if (!c) return;
    const name = h('input', {maxlength: 60, value: c.name, autocomplete: 'off'});
    const names = [...new Set(I.store.technicians.map((t) => t.name).concat(c.collega ? [c.collega] : []))].sort((a, b) => a.localeCompare(b));
    const tech = h('select', null, ...names.map((n) => h('option', {value: n, text: n})));
    tech.value = c.collega;
    const mk = (v) => h('input', {type: 'url', inputmode: 'url', maxlength: 300, value: v || '', placeholder: 'https://', autocomplete: 'off'});
    const mon = mk(c.link_mon), sp = mk(c.link_sp), pw = mk(c.link_pw);
    const err = h('p', {class: 'us-err', role: 'alert'});
    const lab = (t, el, wide) => h('label', {class: wide ? 'wide' : ''}, h('span', {text: t}), el);
    const body = h('div', null, h('div', {class: 'as-form'}, lab(T('Nome cliente') + ' *', name), lab(T('Tecnico assegnato') + ' *', tech), lab(T('Collegamento al monitoraggio'), mon, true), lab(T('Collegamento a SharePoint'), sp, true),
      lab(T('Collegamento alle password'), pw, true)), h('p', {class: 'inv-note', style: 'margin:8px 0 0', text: T('Lascia vuoto se non c\'è. Deve iniziare con https://') + ' · ' + T('Il codice cliente non si può cambiare.')}), err);
    const dlg = modal(T('Modifica dati cliente') + ' · ' + c.code, body, true);
    const save = h('button', {type: 'button', class: 'inv-btn as-primary', text: T('Salva'), onclick: async () => {
      err.textContent = '';
      if (!name.value.trim()) { err.textContent = T('Il nome è obbligatorio.'); return; }
      save.disabled = true;
      try {
        const r = await api('PATCH', '/api/clients/' + encodeURIComponent(c.code), {name: name.value, technician: tech.value, link_mon: mon.value.trim(), link_sp: sp.value.trim(), link_pw: pw.value.trim()});
        dlg.close();
        if (r.client !== c.client) dash.setParams({client: r.client});   // il nome fa parte dell'indirizzo della pagina
        await I.reload();
      } catch (e) { err.textContent = msg(e); save.disabled = false; }
    }});
    dlg.querySelector('.inv-modal-box').append(h('div', {class: 'af-btns'}, save, h('button', {type: 'button', class: 'inv-btn', text: T('Annulla'), onclick: () => dlg.close()})));
    name.focus();
  };
  const editClientBtn = root.querySelector('.inv-editclient');
  if (editClientBtn) editClientBtn.addEventListener('click', editClient);

  // ---------- collegamento al router della pagina ----------
  dash.onData(() => {
    const nav = document.getElementById('nav-admin');
    if (nav) nav.hidden = !isAdmin();
    const p = dash.params();
    if (!I.store.me) return;
    if (p.page === 'assets') {
      if (!as.init) { as.init = true; buildAssetsPage(); reloadAll(); }
      else if (as.lang !== lang()) { buildAssetsPage(); }
      if (p.asset && as.openTag !== p.asset) { as.openTag = p.asset; openAsset(p.asset); }
      if (!p.asset) as.openTag = null;
    }
    if (p.page === 'utenti') {
      if (!isAdmin()) { dash.setParams({page: null}); return; }
      if (!us.init) { us.init = true; buildUsersPage(); loadUsers(); }
      else if (us.lang !== lang()) buildUsersPage();
    }
  });
})();
