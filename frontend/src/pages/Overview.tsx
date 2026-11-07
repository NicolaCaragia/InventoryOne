import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Donut, colorAt } from '../components/Donut';
import { Logo } from '../components/Logo';
import { Card, H1, Spinner } from '../components/ui';
import { useI18n } from '../i18n';
import { liveHosts, liveRows, vendorSummaries } from '../lib/derive';
import { useClients, useHosts, useInventory } from '../lib/queries';

export default function Overview() {
  const { t, fmtInt } = useI18n();
  const inv = useInventory(), hosts = useHosts(), clients = useClients();
  const data = useMemo(() => {
    if (!inv.data || !hosts.data || !clients.data) return null;
    const rows = liveRows(inv.data, hosts.data, clients.data);
    const hs = liveHosts(hosts.data, clients.data);
    return { vendors: vendorSummaries(rows), hosts: hs.length, hostClients: new Set(hs.map((h) => h.client)).size };
  }, [inv.data, hosts.data, clients.data]);
  if (!data) return <Spinner />;

  return (
    <>
      <H1>{t('Panoramica')}</H1>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Card aria-label={t('Host installati')} data-testid="w-host">
          <h2 className="flex items-center gap-2 text-base font-medium"><Logo vendor="Host" />{t('Host installati')}</h2>
          <p className="mt-2 font-serif text-5xl leading-none tabular-nums">{fmtInt(data.hosts)}</p>
          <p className="mt-1 text-xs text-muted">{t('presso')} {fmtInt(data.hostClients)} {t('clienti')}</p>
        </Card>
        {data.vendors.map((v) => (
          <Card key={v.vendor} data-testid={'w-' + v.vendor} className="min-w-0">
            <Link to={'/vendor/' + encodeURIComponent(v.vendor)} className="mb-2 flex items-center gap-2 text-base font-medium hover:underline">
              <Logo vendor={v.vendor} />{v.vendor}
            </Link>
            {v.total === 0 ? <p className="py-4 text-sm text-muted">{t('Nessuna installazione')}</p> : (
              <div className="flex items-center gap-3">
                <Link to={'/vendor/' + encodeURIComponent(v.vendor)} aria-label={`${v.vendor}: ${v.total}`}><Donut segments={v.versions.map((x) => ({ label: x.version, value: x.count }))} total={v.total} caption={t('installazioni')} /></Link>
                <ul className="min-w-0 flex-1 text-sm">
                  {v.versions.slice(0, 5).map((x, i) => (
                    <li key={x.version}>
                      <Link to={`/vendor/${encodeURIComponent(v.vendor)}?ver=${encodeURIComponent(x.version)}`} className="flex items-center gap-2 rounded py-0.5 hover:bg-fg/5">
                        <span className="size-2.5 shrink-0 rounded-sm" style={{ background: colorAt(i) }} />
                        <span className="min-w-0 flex-1 truncate">{x.version}</span>
                        <span className="tabular-nums text-muted">{x.count}</span>
                      </Link>
                    </li>
                  ))}
                  {v.versions.length > 5 && <li className="py-0.5 pl-4 text-xs text-muted">+{v.versions.length - 5} {t('altre versioni')}</li>}
                </ul>
              </div>
            )}
          </Card>
        ))}
      </div>
    </>
  );
}
