import { describe, expect, it } from 'vitest';
import { clientsWith, countVersions, liveRows, matchDetail, vendorSummaries } from './derive';
import { crc32, makeXlsx, zipStore } from './xlsx';
import type { ClientRow, HostRow, InstallRow } from './types';

const row = (o: Partial<InstallRow>): InstallRow => ({ id: 'i1', client: '100-A', vendor: 'Fortinet', product: 'FG', version: '7.4.5', server: 'FW-01', tipo: 'HW', host: '', runs_on: '', cluster: '', collega: 'Anna', link_mon: '', link_sp: '', link_pw: '', dismessa: false, ...o });
const client = (o: Partial<ClientRow>): ClientRow => ({ code: '100', name: 'A', client: '100-A', collega: 'Anna', status: 'attivo', link_mon: '', link_sp: '', link_pw: '', ...o });
const host = (o: Partial<HostRow>): HostRow => ({ id: 'h1', client: '100-A', host: 'HOST-01', ilo: 'iLO 5 2.96', dismessa: false, ...o });

describe('righe da mostrare', () => {
  it('nasconde installazioni dismesse e clienti dismessi, e aggiunge l\'iLO degli host come vendor', () => {
    const inv = [row({ id: 'i1' }), row({ id: 'i2', dismessa: true }), row({ id: 'i3', client: '200-B' })];
    const clients = [client({}), client({ code: '200', name: 'B', client: '200-B', status: 'dismesso' })];
    const rows = liveRows(inv, [host({}), host({ id: 'h2', dismessa: true }), host({ id: 'h3', client: '200-B' })], clients);
    expect(rows.filter((r) => r.vendor === 'Fortinet').map((r) => r.id)).toEqual(['i1']);
    expect(rows.filter((r) => r.vendor === 'HPE iLO').map((r) => r.version)).toEqual(['iLO 5 2.96']);
  });
  it('in modifica restano anche le dismesse', () => {
    const rows = liveRows([row({ id: 'i1' }), row({ id: 'i2', dismessa: true })], [], [client({})], { includeDismissed: true });
    expect(rows).toHaveLength(2);
  });
});

describe('conteggi', () => {
  const rows = [row({ version: '7.4.5' }), row({ id: 'i2', version: '7.4.5', client: '200-B', collega: 'Luca' }), row({ id: 'i3', version: '7.2.8' }), row({ id: 'i4', vendor: 'Veeam', version: '12.1.2' })];
  it('versioni ordinate per numero di installazioni', () => expect(countVersions(rows.filter((r) => r.vendor === 'Fortinet'))).toEqual([{ version: '7.4.5', count: 2 }, { version: '7.2.8', count: 1 }]));
  it('riepilogo per vendor', () => { const s = vendorSummaries(rows); expect(s.find((x) => x.vendor === 'Fortinet')?.total).toBe(3); expect(s.find((x) => x.vendor === 'Proxmox')?.total).toBe(0); });
  it('clienti con un vendor e una versione', () => {
    expect(clientsWith(rows, 'Fortinet').map((c) => [c.code, c.installs])).toEqual([['100', 2], ['200', 1]]);
    expect(clientsWith(rows, 'Fortinet', '7.2.8').map((c) => c.code)).toEqual(['100']);
  });
  it('filtri della panoramica dettagliata', () => {
    const f = { coll: '', client: '', vendor: 'Fortinet', ver: '', tipo: '', q: 'fw-01' };
    expect(rows.filter((r) => matchDetail(r, f))).toHaveLength(3);
    expect(rows.filter((r) => matchDetail(r, { ...f, coll: 'Luca' }))).toHaveLength(1);
    expect(rows.filter((r) => matchDetail(r, { ...f, coll: 'Luca' }, 'coll'))).toHaveLength(3);   // «skip»: le opzioni di un menu ignorano il proprio filtro
  });
});

describe('esportazione Excel', () => {
  it('crc32 noto', () => expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926));
  it('crea uno zip valido con i file dell\'xlsx', () => {
    const x = makeXlsx('Prova', ['A', 'B'], [['uno', 2]]);
    expect(String.fromCharCode(x[0], x[1])).toBe('PK');
    const text = new TextDecoder().decode(x);
    expect(text).toContain('xl/worksheets/sheet1.xml');
    expect(text).toContain('<t xml:space="preserve">uno</t>');
    expect(text).toContain('<v>2</v>');
  });
  it('protegge i caratteri speciali e il nome del foglio', () => {
    const text = new TextDecoder().decode(makeXlsx('A/B:C', ['x'], [['<a>&"']]));
    expect(text).toContain('&lt;a&gt;&amp;&quot;');
    expect(text).toContain('name="A B C"');
  });
  it('zipStore con più file', () => expect(zipStore([['a.txt', 'a'], ['b.txt', 'b']]).length).toBeGreaterThan(100));
});
