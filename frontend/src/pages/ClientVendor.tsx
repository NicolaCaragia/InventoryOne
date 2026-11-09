import { useMemo } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { colorAt } from '../components/Donut';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';
import { Button, Card, Empty, H1, H2, Spinner } from '../components/ui';
import { useI18n } from '../i18n';
import { countVersions, iloRows } from '../lib/derive';
import { useClients, useHosts, useInventory } from '../lib/queries';

/** Panoramica di un vendor presso un cliente: numeri, versioni e righe. */
export default function ClientVendor() {
  const { t } = useI18n();
  const { code = '', vendor = '' } = useParams();
  const nav = useNavigate();
  const inv = useInventory(), hosts = useHosts(), clients = useClients();
  const client = clients.data?.find((c) => c.code === code);
  const rows = useMemo(() => {
    if (!inv.data || !hosts.data || !client) return null;
    const own = inv.data.filter((r) => r.client === client.client && !r.dismessa);
    return own.concat(iloRows(hosts.data.filter((h) => h.client === client.client && !h.dismessa), new Map([[client.client, client.collega]]))).filter((r) => r.vendor === vendor);
  }, [inv.data, hosts.data, client, vendor]);
  if (clients.isPending || inv.isPending || hosts.isPending) return <Spinner />;
  if (!client || !rows) return <Empty>{t('Cliente non trovato.')}</Empty>;
  const vs = countVersions(rows);
  const kpis: [string, number][] = [[t('Installazioni'), rows.length], ['Server', new Set(rows.map((r) => r.server)).size], [t('Prodotti'), new Set(rows.map((r) => r.product)).size], [t('Versioni diverse'), vs.length]];
  return (
    <>
      <Button variant="ghost" small onClick={() => nav(-1)} className="mb-2 -ml-2"><Icon name="back" size={16} />{t('Torna al cliente')}</Button>
      <H1><span className="inline-flex items-center gap-3"><Logo vendor={vendor} size={30} />{vendor}</span></H1>
      <p className="-mt-3 mb-3 text-sm text-muted"><Link to={'/clienti/' + code} className="hover:underline">{client.client}</Link></p>
      <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4">
        {kpis.map(([l, n]) => <Card key={l} className="px-3 py-2"><span className="block text-xs text-muted">{l}</span><b className="font-serif text-2xl font-normal tabular-nums">{n}</b></Card>)}
      </div>
      <Card className="mb-3">
        <H2>{t('Versioni')}</H2>
        {vs.length === 0 ? <Empty>{t('Nessuna installazione.')}</Empty> : (
          <ul className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
            {vs.map((x, i) => (
              <li key={x.version} className="flex items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-sm"><span className="size-2.5 rounded-sm" style={{ background: colorAt(i) }} /><span className="flex-1">{x.version}</span><span className="tabular-nums text-muted">{x.count}</span></li>
            ))}
          </ul>
        )}
      </Card>
      <Card>
        <H2>{t('Installazioni')}</H2>
        <ul>
          {rows.sort((a, b) => a.server.localeCompare(b.server, 'en', { numeric: true })).map((r) => (
            <li key={r.id} className="flex items-center gap-3 border-t border-line py-2 text-sm">
              <div className="min-w-0 flex-1"><span className="font-medium">{r.server}</span> <span className="rounded border border-line px-1 text-[10px] text-muted">{r.tipo}</span><div className="truncate text-xs text-muted">{r.product}</div></div>
              <b className="font-medium tabular-nums">{r.version}</b>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
