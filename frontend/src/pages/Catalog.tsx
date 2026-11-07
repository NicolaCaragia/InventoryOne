import { useMemo, useState, type FormEvent } from 'react';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';
import { Button, Card, ErrorText, H1, Input, Spinner, cn } from '../components/ui';
import { useI18n } from '../i18n';
import { VENDORS, liveRows } from '../lib/derive';
import { useAddCatalog, useCatalog, useClients, useDelCatalog, useHosts, useInventory, useMe } from '../lib/queries';
import type { CatalogItem, InstallRow } from '../lib/types';

// Il blocco con password è solo una chiusura dell'interfaccia (la password è nel codice della pagina): non protegge i dati.
const CATALOG_PASSWORD = '1111';

function Gate({ onOpen }: { onOpen: () => void }) {
  const { t } = useI18n();
  const [pw, setPw] = useState(''); const [err, setErr] = useState('');
  const submit = (e: FormEvent) => { e.preventDefault(); if (pw === CATALOG_PASSWORD) onOpen(); else { setErr(t('Password errata.')); setPw(''); } };
  return (
    <form onSubmit={submit}>
      <Card className="max-w-md">
        <h2 className="mb-1 text-base font-medium">{t('Area protetta')}</h2>
        <p className="mb-3 text-sm text-muted">{t('Inserisci la password per vedere gli asset disponibili e le versioni installabili.')}</p>
        <div className="flex gap-2">
          <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Password" aria-label="Password" autoComplete="off" autoFocus />
          <Button type="submit" variant="primary">{t('Sblocca')}</Button>
        </div>
        <div className="mt-2"><ErrorText>{err}</ErrorText></div>
      </Card>
    </form>
  );
}

function Group({ vendor, kind, items, rows, canEdit }: { vendor: string; kind: 'asset' | 'fw'; items: CatalogItem[]; rows: InstallRow[]; canEdit: boolean }) {
  const { t } = useI18n();
  const add = useAddCatalog(), del = useDelCatalog();
  const [adding, setAdding] = useState(false); const [name, setName] = useState(''); const [err, setErr] = useState('');
  const use = (n: string) => rows.filter((r) => r.vendor === vendor && (kind === 'asset' ? r.product === n : r.version === n)).length;
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr('');
    if (!name.trim()) { setErr(t('Scrivi il nome.')); return; }
    try { await add.mutateAsync({ vendor, kind, name: name.trim() }); setName(''); setAdding(false); } catch (x) { setErr((x as Error).message); }
  };
  const label = kind === 'asset' ? t('Asset fisici') : 'Firmware';
  return (
    <div className="min-w-0 border-t border-line pt-2">
      <div className="mb-1.5 flex items-center justify-between"><span className="text-sm font-medium">{label}</span>
        {canEdit && <Button small aria-label={`${t('Aggiungi')} · ${label} · ${vendor}`} onClick={() => { setAdding(true); setErr(''); }}><Icon name="plus" size={14} /></Button>}</div>
      <div className="flex flex-wrap gap-1.5">
        {items.length === 0 && <span className="text-xs text-muted">{t('Nessuna voce')}</span>}
        {items.map((it) => {
          const n = use(it.name);
          return (
            <span key={it.id} className={cn('inline-flex items-baseline gap-1.5 rounded-lg border border-line px-2 py-0.5 text-sm tabular-nums', n > 0 && 'bg-fg/10')}>
              {it.name}{n > 0 && <i className="text-xs not-italic text-muted">×{n}</i>}
              {canEdit && !it.builtin && <button type="button" aria-label={`${t('Rimuovi')} ${it.name}`} className="text-muted hover:text-bad" onClick={() => del.mutate(it.id)}>×</button>}
            </span>
          );
        })}
      </div>
      {adding && (
        <form onSubmit={submit} className="mt-2 flex flex-wrap gap-2">
          <Input value={name} maxLength={60} autoFocus autoComplete="off" onChange={(e) => setName(e.target.value)} placeholder={kind === 'asset' ? t('Es. nome del modello') : t('Es. versione del firmware')} aria-label={label} className="min-w-40 flex-1" />
          <Button type="submit" small variant="primary" disabled={add.isPending}>{t('Aggiungi')}</Button>
          <Button small onClick={() => { setAdding(false); setName(''); }}>{t('Annulla')}</Button>
          <div className="w-full"><ErrorText>{err}</ErrorText></div>
        </form>
      )}
    </div>
  );
}

export default function Catalog() {
  const { t, fmtInt } = useI18n();
  const { data: me } = useMe();
  const cat = useCatalog(), inv = useInventory(), hosts = useHosts(), clients = useClients();
  const [open, setOpen] = useState(false);   // si richiude ogni volta che si esce dalla pagina
  const rows = useMemo(() => (inv.data && hosts.data && clients.data ? liveRows(inv.data, hosts.data, clients.data) : []), [inv.data, hosts.data, clients.data]);
  return (
    <>
      <H1 right={open && <Button small onClick={() => setOpen(false)}>{t('Blocca')}</Button>}>{t('Catalogo asset')}</H1>
      {!open ? <Gate onOpen={() => setOpen(true)} /> : !cat.data ? <Spinner /> : (
        <>
          <p className="mb-1 text-xs text-muted">{fmtInt(cat.data.filter((x) => x.kind === 'asset').length)} {t('asset fisici')} · {fmtInt(cat.data.filter((x) => x.kind === 'fw').length)} firmware</p>
          <p className="mb-3 text-sm text-muted">{t('Per ogni vendor due elenchi separati e non collegati tra loro: asset fisici e firmware. In grigio le voci già in uso presso i clienti, con il numero di installazioni.')}</p>
          <div className="grid gap-3">
            {VENDORS.map((v) => (
              <Card key={v} data-testid={'cat-' + v}>
                <h2 className="mb-2 flex items-center gap-2 text-base font-medium"><Logo vendor={v} />{v}</h2>
                <div className="grid gap-3 md:grid-cols-2">
                  {(['asset', 'fw'] as const).map((k) => <Group key={k} vendor={v} kind={k} rows={rows} canEdit={!!me?.canEdit} items={cat.data.filter((x) => x.vendor === v && x.kind === k)} />)}
                </div>
              </Card>
            ))}
          </div>
        </>
      )}
    </>
  );
}
