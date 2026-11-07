import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ExportButton, today } from '../components/ExportButton';
import { Button, Card, Empty, Field, H1, H2, Input, Select, Spinner, cn } from '../components/ui';
import { useI18n } from '../i18n';
import { byVersionDesc, codeOf, liveHosts, liveRows, matchDetail, nameOf, type DetailFilters } from '../lib/derive';
import { useClients, useHosts, useInventory } from '../lib/queries';
import type { InstallRow } from '../lib/types';

type SortKey = 'client' | 'collega' | 'vendor' | 'product' | 'version' | 'server' | 'tipo';

export default function Detailed() {
  const { t, fmtInt } = useI18n();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const inv = useInventory(), hosts = useHosts(), clients = useClients();
  const [key, setKey] = useState<SortKey>('client');
  const [dir, setDir] = useState<1 | -1>(1);
  const [qLocal, setQLocal] = useState(sp.get('q') ?? '');

  // i filtri stanno nell'indirizzo della pagina: tornando indietro dal dettaglio di un cliente restano com'erano
  const f: DetailFilters = { coll: sp.get('coll') ?? '', client: sp.get('client') ?? '', vendor: sp.get('vendor') ?? '', ver: sp.get('ver') ?? '', tipo: sp.get('tipo') ?? '', q: sp.get('q') ?? '' };
  const setF = (patch: Partial<DetailFilters>) => {
    const n = new URLSearchParams(sp);
    Object.entries(patch).forEach(([k, v]) => { if (v) n.set(k, v); else n.delete(k); });
    if ('vendor' in patch) n.delete('ver');   // la versione vale solo per il vendor scelto
    setSp(n, { replace: true });
  };

  const rows = useMemo(() => (inv.data && hosts.data && clients.data ? liveRows(inv.data, hosts.data, clients.data) : null), [inv.data, hosts.data, clients.data]);
  const activeClients = useMemo(() => (clients.data ?? []).filter((c) => c.status !== 'dismesso'), [clients.data]);
  const rowFilters = !!(f.vendor || f.ver || f.tipo || f.q.trim());

  const result = useMemo(() => {
    if (!rows) return [];
    const val = (r: InstallRow) => String(r[key]);
    return rows.filter((r) => matchDetail(r, f)).sort((a, b) => dir * val(a).localeCompare(val(b), 'en', { numeric: true }) || a.client.localeCompare(b.client, 'en', { numeric: true }) || a.vendor.localeCompare(b.vendor));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sp, key, dir]);

  if (!rows || !hosts.data) return <Spinner />;

  // ogni menu offre solo i valori ancora possibili con gli altri filtri attivi
  const options = (field: 'coll' | 'client' | 'vendor' | 'ver' | 'tipo') => {
    const src = { coll: 'collega', client: 'client', vendor: 'vendor', ver: 'version', tipo: 'tipo' } as const;
    const set = new Set(rows.filter((r) => matchDetail(r, f, field)).map((r) => r[src[field]]).filter(Boolean));
    if (!rowFilters) activeClients.forEach((c) => { if (field === 'coll' && c.collega && (!f.client || c.client === f.client)) set.add(c.collega); if (field === 'client' && (!f.coll || c.collega === f.coll)) set.add(c.client); });
    if (f[field]) set.add(f[field]);
    return [...set].sort(field === 'ver' ? byVersionDesc : (a, b) => a.localeCompare(b, 'en', { numeric: true }));
  };

  const clientSet = rowFilters ? new Set(result.map((r) => r.client)) : new Set(activeClients.filter((c) => (!f.coll || c.collega === f.coll) && (!f.client || c.client === f.client)).map((c) => c.client));
  const hostCount = liveHosts(hosts.data, clients.data ?? []).filter((h) => clientSet.has(h.client)).length;
  const sort = (k: SortKey) => { if (k === key) setDir((d) => (d === 1 ? -1 : 1)); else { setKey(k); setDir(1); } };
  const th = (k: SortKey, label: string) => (
    <th className="px-2 py-2 text-left text-xs font-medium text-muted" aria-sort={key === k ? (dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => sort(k)} className="hover:text-fg">{label}{key === k ? (dir === 1 ? ' ↑' : ' ↓') : ''}</button>
    </th>
  );
  const anyFilter = Object.values(f).some(Boolean);

  const sel = (field: 'coll' | 'client' | 'vendor' | 'ver' | 'tipo', label: string, all: string) => (
    <Field label={label}>
      <Select value={f[field]} onChange={(e) => setF({ [field]: e.target.value })} className={cn(f[field] && 'border-fg')}>
        <option value="">{all}</option>
        {options(field).map((o) => <option key={o} value={o}>{o}</option>)}
      </Select>
    </Field>
  );

  return (
    <>
      <H1>{t('Panoramica dettagliata')}</H1>
      <Card className="mb-3">
        <H2 right={anyFilter && <Button small onClick={() => { setQLocal(''); setSp(new URLSearchParams(), { replace: true }); }}>{t('Azzera filtri')}</Button>}>{t('Filtri')}</H2>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-6">
          {sel('coll', t('Tecnico'), t('Tutti i tecnici'))}
          {sel('client', t('Cliente'), t('Tutti i clienti'))}
          {sel('vendor', 'Vendor', t('Tutti i vendor'))}
          {sel('ver', t('Versione'), t('Tutte le versioni'))}
          {sel('tipo', t('Tipo'), t('Tutti i tipi'))}
          <Field label={t('Cerca')} className="col-span-2 lg:col-span-1">
            <Input type="search" value={qLocal} onChange={(e) => { setQLocal(e.target.value); setF({ q: e.target.value }); }} placeholder={t('Server, prodotto, cliente…')} />
          </Field>
        </div>
      </Card>

      <div className="mb-3 grid grid-cols-3 gap-2">
        {[[t('Clienti'), clientSet.size], [t('Installazioni'), result.length], [t('Host'), hostCount]].map(([l, n]) => (
          <Card key={l as string} className="px-3 py-2"><span className="block text-xs text-muted">{l}</span><b className="font-serif text-2xl font-normal tabular-nums">{fmtInt(n as number)}</b></Card>
        ))}
      </div>

      <H2 right={<ExportButton filename={`panoramica-dettagliata-${today()}.xlsx`} sheet={t('Installazioni')} header={[t('Codice'), t('Cliente'), t('Tecnico'), 'Vendor', t('Prodotto'), t('Versione'), 'Server', t('Tipo')]}
        rows={result.map((r) => [codeOf(r.client), nameOf(r.client), r.collega, r.vendor, r.product, r.version, r.server, r.tipo])} />}>
        {fmtInt(result.length)} {result.length === 1 ? t('installazione') : t('installazioni')}
      </H2>
      {result.length === 0 ? <Empty>{t('Nessuna installazione corrisponde ai filtri.')}</Empty> : (
        <>
          <ul className="grid gap-2 md:hidden">
            {result.slice(0, 300).map((r) => (
              <li key={r.id}>
                <Link to={'/clienti/' + codeOf(r.client)} className="block rounded-xl border border-line bg-panel p-3 active:bg-fg/5">
                  <div className="flex items-baseline justify-between gap-2"><span className="font-medium">{nameOf(r.client)}</span><span className="text-xs tabular-nums text-muted">{codeOf(r.client)}</span></div>
                  <div className="mt-1 text-sm">{r.vendor} · {r.product} <b>{r.version}</b></div>
                  <div className="mt-0.5 flex justify-between text-xs text-muted"><span>{r.server} · {r.tipo}</span><span>{r.collega}</span></div>
                </Link>
              </li>
            ))}
            {result.length > 300 && <li className="py-2 text-center text-xs text-muted">{t('Mostro le prime 300: restringi i filtri o esporta in Excel.')}</li>}
          </ul>
          <Card className="hidden overflow-x-auto p-0 md:block">
            <table className="w-full whitespace-nowrap text-sm">
              <thead><tr className="border-b border-line"><th className="px-2 py-2 text-left text-xs font-medium text-muted">{t('Codice')}</th>{th('client', t('Cliente'))}{th('collega', t('Tecnico'))}{th('vendor', 'Vendor')}{th('product', t('Prodotto'))}{th('version', t('Versione'))}{th('server', 'Server')}{th('tipo', t('Tipo'))}</tr></thead>
              <tbody>
                {result.map((r) => (
                  <tr key={r.id} className="cursor-pointer border-b border-line/60 last:border-0 hover:bg-fg/5" onClick={() => nav('/clienti/' + codeOf(r.client))}>
                    <td className="px-2 py-1.5 tabular-nums text-muted">{codeOf(r.client)}</td><td className="px-2 py-1.5">{nameOf(r.client)}</td><td className="px-2 py-1.5 text-muted">{r.collega}</td>
                    <td className="px-2 py-1.5">{r.vendor}</td><td className="px-2 py-1.5">{r.product}</td><td className="px-2 py-1.5 font-medium">{r.version}</td><td className="px-2 py-1.5">{r.server}</td><td className="px-2 py-1.5">{r.tipo}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}
    </>
  );
}
