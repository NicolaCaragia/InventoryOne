import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ExportButton, slug, today } from '../components/ExportButton';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';
import { Button, Card, Empty, H1, Input, Spinner, cn } from '../components/ui';
import { useI18n } from '../i18n';
import { byVersionDesc, clientsWith, countVersions, liveRows, type ClientLine } from '../lib/derive';
import { useClients, useHosts, useInventory } from '../lib/queries';

type Key = 'installs' | 'code' | 'name' | 'collega';

export default function VendorClients() {
  const { t, fmtInt } = useI18n();
  const { vendor = '' } = useParams();
  const [sp] = useSearchParams();
  const ver = sp.get('ver') ?? '';
  const nav = useNavigate();
  const inv = useInventory(), hosts = useHosts(), clients = useClients();
  const [q, setQ] = useState('');
  const [key, setKey] = useState<Key>('installs');
  const [dir, setDir] = useState<1 | -1>(-1);

  const rows = useMemo(() => (inv.data && hosts.data && clients.data ? liveRows(inv.data, hosts.data, clients.data) : null), [inv.data, hosts.data, clients.data]);
  const list = useMemo(() => {
    if (!rows) return [];
    const s = q.trim().toLowerCase();
    return clientsWith(rows, vendor, ver || undefined)
      .filter((c) => !s || (c.client + ' ' + c.collega).toLowerCase().includes(s))
      .sort((a: ClientLine, b: ClientLine) => dir * (key === 'installs' ? a.installs - b.installs : String(a[key]).localeCompare(String(b[key]), 'en', { numeric: true })) || a.code.localeCompare(b.code, 'en', { numeric: true }));
  }, [rows, vendor, ver, q, key, dir]);
  if (!rows) return <Spinner />;

  const versions = countVersions(rows.filter((r) => r.vendor === vendor)).sort((a, b) => byVersionDesc(a.version, b.version));
  const total = list.reduce((n, c) => n + c.installs, 0);
  const sort = (k: Key) => { if (k === key) setDir((d) => (d === 1 ? -1 : 1)); else { setKey(k); setDir(k === 'installs' ? -1 : 1); } };
  const th = (k: Key, label: string, cls = '') => (
    <th className={cn('px-2 py-2 text-left text-xs font-medium text-muted', cls)} aria-sort={key === k ? (dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => sort(k)} className="hover:text-fg">{label}{key === k ? (dir === 1 ? ' ↑' : ' ↓') : ''}</button>
    </th>
  );

  return (
    <>
      <Button variant="ghost" small onClick={() => nav(-1)} className="mb-2 -ml-2"><Icon name="back" size={16} />{t('Indietro')}</Button>
      <H1 right={<ExportButton filename={`clienti-${slug(vendor)}${ver ? '-' + slug(ver) : ''}-${today()}.xlsx`} sheet={t('Clienti')} header={[t('Codice'), t('Cliente'), t('Installazioni'), t('Responsabile'), t('Versioni in uso')]}
        rows={list.map((c) => [c.code, c.name, c.installs, c.collega, c.versions.join(', ')])} />}>
        <span className="inline-flex items-center gap-3"><Logo vendor={vendor} size={30} />{vendor}{ver && <span className="text-muted"> · {ver}</span>}</span>
      </H1>

      <div className="mb-3 flex gap-2 overflow-x-auto pb-1" role="group" aria-label={t('Versione')}>
        <Link to={'/vendor/' + encodeURIComponent(vendor)} className={cn('shrink-0 rounded-full border px-3 py-1 text-sm', !ver ? 'border-fg bg-fg/10 font-semibold' : 'border-line text-muted')}>{t('Tutte')}</Link>
        {versions.map((v) => (
          <Link key={v.version} replace to={`/vendor/${encodeURIComponent(vendor)}?ver=${encodeURIComponent(v.version)}`}
            className={cn('shrink-0 rounded-full border px-3 py-1 text-sm', ver === v.version ? 'border-fg bg-fg/10 font-semibold' : 'border-line text-muted')}>{v.version} <span className="tabular-nums text-muted">{v.count}</span></Link>
        ))}
      </div>

      <div className="mb-3 grid gap-3 sm:grid-cols-[minmax(9rem,14rem)_1fr]">
        <Card className="flex items-baseline justify-between py-3"><span className="text-xs text-muted">{t('Installazioni')}</span><b className="font-serif text-2xl font-normal tabular-nums">{fmtInt(total)}</b></Card>
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Cerca per codice o nome')} aria-label={t('Cerca cliente')} />
      </div>
      <p className="mb-2 text-xs text-muted">{fmtInt(list.length)} {t('clienti')} · {t('Tocca un cliente per aprire il suo dettaglio.')}</p>

      {list.length === 0 ? <Empty>{t('Nessun cliente.')}</Empty> : (
        <>
          <ul className="grid gap-2 md:hidden">
            {list.map((c) => (
              <li key={c.client}>
                <Link to={'/clienti/' + c.code} className="block rounded-xl border border-line bg-panel p-3 active:bg-fg/5">
                  <div className="flex items-baseline justify-between gap-2"><span className="font-medium">{c.name}</span><span className="text-xs tabular-nums text-muted">{c.code}</span></div>
                  <div className="mt-1 flex justify-between gap-2 text-xs text-muted"><span>{c.collega}</span><span>{c.installs} · {c.versions.join(', ')}</span></div>
                </Link>
              </li>
            ))}
          </ul>
          <Card className="hidden overflow-x-auto p-0 md:block">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-line">{th('code', t('Codice'))}{th('name', t('Cliente'))}{th('installs', t('Installazioni'), 'text-right')}{th('collega', t('Responsabile'))}<th className="px-2 py-2 text-left text-xs font-medium text-muted">{t('Versioni in uso')}</th></tr></thead>
              <tbody>
                {list.map((c) => (
                  <tr key={c.client} className="cursor-pointer border-b border-line/60 last:border-0 hover:bg-fg/5" onClick={() => nav('/clienti/' + c.code)}>
                    <td className="px-2 py-2 tabular-nums text-muted">{c.code}</td>
                    <td className="px-2 py-2"><Link to={'/clienti/' + c.code} className="hover:underline">{c.name}</Link></td>
                    <td className="px-2 py-2 text-right tabular-nums">{c.installs}</td>
                    <td className="px-2 py-2 text-muted">{c.collega}</td>
                    <td className="px-2 py-2 text-muted">{c.versions.join(', ')}</td>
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
