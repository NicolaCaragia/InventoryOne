import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';
import { colorAt } from '../components/Donut';
import { Badge, Button, Card, ConfirmButton, Empty, ErrorText, Field, H1, H2, Input, Modal, Select, Spinner, Textarea, cn } from '../components/ui';
import { useI18n } from '../i18n';
import { INSTALL_VENDORS, countVersions, iloRows } from '../lib/derive';
import {
  useActivities, useCatalog, useClientAction, useClients, useCreateActivity, useCreateHost, useCreateInstall, useEditHost, useEditInstall, useHostAction, useHosts, useInstallAction,
  useInventory, useMe,
} from '../lib/queries';
import type { HostRow, InstallRow } from '../lib/types';

const VM_DEFAULT = ['Windows Server', 'Veeam', 'Citrix'];

// ---------- finestra: aggiungi / modifica installazione ----------
function InstallModal({ open, onClose, vendor, client, row, rows }: { open: boolean; onClose: () => void; vendor: string; client: string; row: InstallRow | null; rows: InstallRow[] }) {
  const { t } = useI18n();
  const cat = useCatalog();
  const create = useCreateInstall(), edit = useEditInstall();
  const [f, setF] = useState({ server: '', tipo: (VM_DEFAULT.includes(vendor) ? 'VM' : 'HW') as 'HW' | 'VM', product: '', version: '' });
  const [err, setErr] = useState('');
  const [key, setKey] = useState('');
  // la finestra riparte pulita a ogni apertura (anche per un'altra riga)
  const k = open ? `${vendor}|${row?.id ?? 'new'}` : '';
  if (k !== key) { setKey(k); if (open) { setErr(''); setF(row ? { server: row.server, tipo: row.tipo, product: row.product, version: row.version } : { server: '', tipo: VM_DEFAULT.includes(vendor) ? 'VM' : 'HW', product: '', version: '' }); } }

  const products = [...new Set([...rows.filter((r) => r.vendor === vendor).map((r) => r.product), ...(cat.data ?? []).filter((x) => x.vendor === vendor && x.kind === 'asset').map((x) => x.name)])];
  const versions = [...new Set([...rows.filter((r) => r.vendor === vendor).map((r) => r.version), ...(cat.data ?? []).filter((x) => x.vendor === vendor && x.kind === 'fw').map((x) => x.name)])];
  const save = async () => {
    setErr('');
    if (!f.server.trim() || !f.product.trim() || !f.version.trim()) { setErr(t('Server, prodotto e versione sono obbligatori.')); return; }
    try {
      if (row) await edit.mutateAsync({ id: row.id, ...f });
      else await create.mutateAsync({ client, vendor, ...f, host: f.tipo === 'HW' ? f.server : '', runs_on: vendor === 'Veeam' || vendor === 'Citrix' ? f.server : '', cluster: '' });
      onClose();
    } catch (e) { setErr((e as Error).message); }
  };
  return (
    <Modal open={open} onClose={onClose} title={`${row ? t('Modifica installazione') : t('Aggiungi installazione')} · ${vendor}`}
      footer={<><Button variant="primary" onClick={save} disabled={create.isPending || edit.isPending}>{t('Salva installazione')}</Button><Button onClick={onClose}>{t('Annulla')}</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Server" required><Input value={f.server} maxLength={60} autoComplete="off" onChange={(e) => setF({ ...f, server: e.target.value })} /></Field>
        <Field label={t('Tipo')} required><Select value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value as 'HW' | 'VM' })}><option>HW</option><option>VM</option></Select></Field>
        <Field label={t('Prodotto')} required><Input list="dl-prod" value={f.product} maxLength={80} autoComplete="off" onChange={(e) => setF({ ...f, product: e.target.value })} /></Field>
        <Field label={t('Versione')} required><Input list="dl-ver" value={f.version} maxLength={60} autoComplete="off" onChange={(e) => setF({ ...f, version: e.target.value })} /></Field>
        <datalist id="dl-prod">{products.map((p) => <option key={p} value={p} />)}</datalist>
        <datalist id="dl-ver">{versions.map((p) => <option key={p} value={p} />)}</datalist>
        <div className="col-span-2"><ErrorText>{err}</ErrorText></div>
      </div>
    </Modal>
  );
}

// ---------- finestra: aggiungi / modifica host ----------
function HostModal({ open, onClose, client, host }: { open: boolean; onClose: () => void; client: string; host: HostRow | null }) {
  const { t } = useI18n();
  const create = useCreateHost(), edit = useEditHost();
  const [f, setF] = useState({ name: '', gen: '5', rel: '' });
  const [err, setErr] = useState(''); const [key, setKey] = useState('');
  const k = open ? (host?.id ?? 'new') : '';
  if (k !== key) {
    setKey(k);
    if (open) { setErr(''); const m = host?.ilo.match(/^iLO ([4-8]) (.+)$/); setF(host ? { name: host.host, gen: m?.[1] ?? '5', rel: m?.[2] ?? '' } : { name: '', gen: '5', rel: '' }); }
  }
  const save = async () => {
    setErr('');
    if (!f.name.trim() || !f.rel.trim()) { setErr(t('Nome host e release iLO sono obbligatori.')); return; }
    const ilo = `iLO ${f.gen} ${f.rel.trim()}`;
    try { if (host) await edit.mutateAsync({ id: host.id, host: f.name.trim(), ilo }); else await create.mutateAsync({ client, host: f.name.trim(), ilo }); onClose(); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <Modal open={open} onClose={onClose} title={host ? t('Modifica host') : t('Aggiungi host')}
      footer={<><Button variant="primary" onClick={save} disabled={create.isPending || edit.isPending}>{t('Salva host')}</Button><Button onClick={onClose}>{t('Annulla')}</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('Nome host')} required className="col-span-2"><Input value={f.name} maxLength={30} autoComplete="off" onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label={t('Versione iLO')} required><Select value={f.gen} onChange={(e) => setF({ ...f, gen: e.target.value })}>{[4, 5, 6, 7, 8].map((g) => <option key={g} value={g}>iLO {g}</option>)}</Select></Field>
        <Field label={t('Release')} required><Input value={f.rel} maxLength={30} placeholder="2.96" autoComplete="off" onChange={(e) => setF({ ...f, rel: e.target.value })} /></Field>
        <div className="col-span-2"><ErrorText>{err}</ErrorText></div>
      </div>
    </Modal>
  );
}

// ---------- finestra: nuova attività ----------
function ActivityModal({ open, onClose, client }: { open: boolean; onClose: () => void; client: string }) {
  const { t } = useI18n();
  const { data: me } = useMe();
  const create = useCreateActivity();
  const [f, setF] = useState({ first: '', last: '', desc: '', date: '', link: '' });
  const [err, setErr] = useState(''); const [was, setWas] = useState(false);
  if (open !== was) {
    setWas(open);
    if (open) { setErr(''); const [first = '', ...rest] = (me?.name || '').split(' '); setF({ first: me?.name && me.name !== 'Admin' ? first : '', last: me?.name && me.name !== 'Admin' ? rest.join(' ') : '', desc: '', date: new Date().toLocaleDateString('sv-SE'), link: '' }); }
  }
  const save = async () => {
    setErr('');
    if (!f.first.trim() || !f.last.trim()) { setErr(t('Nome e cognome sono obbligatori.')); return; }
    if (!f.desc.trim()) { setErr(t('Scrivi cosa è stato fatto.')); return; }
    try { await create.mutateAsync({ client, ...f }); onClose(); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <Modal open={open} onClose={onClose} title={t('Aggiungi attività')}
      footer={<><Button variant="primary" onClick={save} disabled={create.isPending}>{t('Salva')}</Button><Button onClick={onClose}>{t('Annulla')}</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('Nome')} required><Input value={f.first} autoComplete="given-name" onChange={(e) => setF({ ...f, first: e.target.value })} /></Field>
        <Field label={t('Cognome')} required><Input value={f.last} autoComplete="family-name" onChange={(e) => setF({ ...f, last: e.target.value })} /></Field>
        <Field label={t('Descrizione')} required className="col-span-2"><Textarea rows={3} value={f.desc} maxLength={2000} onChange={(e) => setF({ ...f, desc: e.target.value })} /></Field>
        <Field label={t('Data')} required><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label={t('Link al ticket (facoltativo)')}><Input type="url" inputMode="url" placeholder="https://" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} /></Field>
        <div className="col-span-2"><ErrorText>{err}</ErrorText></div>
      </div>
    </Modal>
  );
}

export default function ClientDetail() {
  const { t, fmtDate } = useI18n();
  const { code = '' } = useParams();
  const nav = useNavigate();
  const { data: me } = useMe();
  const inv = useInventory(), hosts = useHosts(), clients = useClients(), acts = useActivities(code);
  const instAct = useInstallAction(), hostAct = useHostAction(), clAct = useClientAction();
  const [edit, setEdit] = useState(false);
  const [hl, setHl] = useState<{ vendor: string; version: string } | null>(null);
  const [instModal, setInstModal] = useState<{ vendor: string; row: InstallRow | null } | null>(null);
  const [hostModal, setHostModal] = useState<{ host: HostRow | null } | null>(null);
  const [actModal, setActModal] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const client = clients.data?.find((c) => c.code === code);
  const data = useMemo(() => {
    if (!inv.data || !hosts.data || !client) return null;
    const own = inv.data.filter((r) => r.client === client.client);
    const ownHosts = hosts.data.filter((h) => h.client === client.client);
    const shownHosts = ownHosts.filter((h) => edit || !h.dismessa);
    const shownRows = own.filter((r) => edit || !r.dismessa);
    const activeHosts = ownHosts.filter((h) => !h.dismessa);
    const stats = [...own.filter((r) => !r.dismessa), ...iloRows(activeHosts, new Map([[client.client, client.collega]]))];
    return { own, shownRows, shownHosts, stats };
  }, [inv.data, hosts.data, client, edit]);

  if (clients.isPending || inv.isPending || hosts.isPending) return <Spinner />;
  if (!client || !data) return <Empty>{t('Cliente non trovato.')}</Empty>;
  const canEdit = !!me?.canEdit;
  const editing = edit && canEdit;
  const dismissed = client.status === 'dismesso';
  const activityList = acts.data ?? [];
  const links: [string, string, 'pulse' | 'folder' | 'lock', boolean][] = [[t('Apri monitoraggio'), client.link_mon, 'pulse', false], [t('Apri SharePoint'), client.link_sp, 'folder', false], [t('Apri password'), client.link_pw, 'lock', true]];
  const installs = data.stats.filter((r) => r.vendor !== 'HPE iLO').length;
  const vendors = INSTALL_VENDORS.filter((v) => editing || data.shownRows.some((r) => r.vendor === v));

  return (
    <>
      <Button variant="ghost" small onClick={() => (window.history.length > 1 ? nav(-1) : nav('/clienti'))} className="mb-2 -ml-2"><Icon name="back" size={16} />{t('Torna indietro')}</Button>
      <H1 right={<>
        <Badge className="gap-1.5 py-1"><Icon name="user" size={14} /><span className="text-muted">{t('Tecnico')}</span> <b className="font-medium">{client.collega || t('Non assegnato')}</b></Badge>
        {canEdit && <Button small aria-pressed={edit} onClick={() => setEdit((e) => !e)} className={cn(edit && 'border-fg bg-fg/10')}>{edit ? t('Disabilita Modifica') : t('Abilita Modifica')}</Button>}
      </>}>
        <span className={cn(dismissed && 'line-through opacity-70')}>{client.client}</span>
      </H1>
      {dismissed && <Card className="mb-3 flex flex-wrap items-center justify-between gap-2 border-warn/50 py-2 text-sm"><span className="text-warn">{t('Cliente dismesso: non compare più nelle liste.')}</span>
        {editing && <Button small onClick={() => clAct.mutate({ code, action: 'restore' })}>{t('Ripristina')}</Button>}</Card>}

      <div className="mb-3 flex flex-wrap gap-2">
        {links.map(([label, url, icon, beta]) => /^https?:\/\//i.test(url)
          ? <a key={label} href={url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-panel px-3 text-sm hover:bg-fg/5 md:min-h-9"><Icon name={icon} size={16} />{label}{beta && <Badge>beta</Badge>}<Icon name="link" size={14} className="text-muted" /></a>
          : <span key={label} title={t('Collegamento non disponibile per questo cliente')} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-dashed border-line px-3 text-sm text-muted md:min-h-9"><Icon name={icon} size={16} />{label}</span>)}
      </div>
      <Card className="mb-3 flex w-fit min-w-44 items-baseline justify-between gap-6 py-2"><span className="text-xs text-muted">{t('Installazioni')}</span><b className="font-serif text-2xl font-normal tabular-nums">{installs}</b></Card>

      <Card className="mb-3">
        <H2 right={<span>{t('Tocca una versione per evidenziare i server su cui è installata.')}</span>}>{t('Versioni per vendor')}</H2>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
          {(['Fortinet', 'Palo Alto', 'Citrix', 'Windows Server', 'SonicWall', 'Veeam', 'HPE iLO', 'Broadcom ESXi', 'Proxmox', 'Hyper-V'] as const).map((v) => {
            const rows = data.stats.filter((r) => r.vendor === v);
            if (!rows.length) return null;
            const vs = countVersions(rows);
            return (
              <div key={v} className="rounded-lg border border-line p-2">
                <div className="mb-1 flex items-center justify-between gap-2 text-sm font-medium">
                  <Link to={`/clienti/${code}/v/${encodeURIComponent(v)}`} className="flex min-w-0 items-center gap-1.5 hover:underline"><Logo vendor={v} size={16} /><span className="truncate">{v}</span></Link>
                  <span className="text-muted">{rows.length}</span>
                </div>
                {vs.map((x, i) => (
                  <button key={x.version} type="button" onClick={() => setHl(hl?.vendor === v && hl.version === x.version ? null : { vendor: v, version: x.version })}
                    className={cn('mb-1 flex w-full items-center gap-2 rounded-md border px-2 py-1 text-left text-sm last:mb-0', hl?.vendor === v && hl.version === x.version ? 'border-fg bg-fg/10' : 'border-line hover:bg-fg/5')}>
                    <span className="size-2.5 shrink-0 rounded-sm" style={{ background: colorAt(i) }} /><span className="min-w-0 flex-1 truncate">{x.version}</span><span className="tabular-nums text-muted">{x.count}</span>
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      </Card>

      <H2>{t('Elenco installazioni')}</H2>
      <div className="mb-3 grid gap-3 lg:grid-cols-2">
        {/* Host */}
        <Card>
          <H2 right={editing && <Button small variant="default" aria-label={t('Aggiungi host')} onClick={() => setHostModal({ host: null })}><Icon name="plus" size={14} /></Button>}><span className="inline-flex items-center gap-2"><Logo vendor="Host" />Host</span></H2>
          {data.shownHosts.length === 0 ? <Muted2>{t('Nessun host.')}</Muted2> : (
            <ul>
              {data.shownHosts.map((h) => (
                <li key={h.id} onClick={() => editing && !h.dismessa && setHostModal({ host: h })}
                  className={cn('flex items-center gap-2 border-t border-line py-2 text-sm', editing && !h.dismessa && 'cursor-pointer hover:bg-fg/5', h.dismessa && 'opacity-60')}>
                  <span className={cn('min-w-0 flex-1 font-medium', h.dismessa && 'line-through')}>{h.host}</span>
                  <span className="text-muted">{h.ilo}</span>
                  {editing && <RowActions dismessa={h.dismessa} onEdit={() => setHostModal({ host: h })} onDismiss={() => hostAct.mutate({ id: h.id, action: 'dismiss' })} onRestore={() => hostAct.mutate({ id: h.id, action: 'restore' })} onDelete={() => hostAct.mutate({ id: h.id, action: 'delete' })} />}
                </li>
              ))}
            </ul>
          )}
        </Card>

        {vendors.map((v) => {
          const rows = data.shownRows.filter((r) => r.vendor === v).sort((a, b) => a.server.localeCompare(b.server, 'en', { numeric: true }));
          return (
            <Card key={v} data-testid={'card-' + v}>
              <H2 right={<>
                <Link to={`/clienti/${code}/v/${encodeURIComponent(v)}`} className="hover:underline">{t('Apri panoramica')} ›</Link>
                {editing && <Button small aria-label={`${t('Aggiungi installazione')} · ${v}`} data-testid={'add-' + v} onClick={() => setInstModal({ vendor: v, row: null })}><Icon name="plus" size={14} /></Button>}
              </>}><span className="inline-flex items-center gap-2"><Logo vendor={v} />{v}</span></H2>
              {rows.length === 0 ? <Muted2>{t('Nessuna installazione.')}</Muted2> : (
                <ul>
                  {rows.map((r) => (
                    <li key={r.id} onClick={() => editing && !r.dismessa && setInstModal({ vendor: v, row: r })}
                      className={cn('flex items-center gap-2 border-t border-line py-2 text-sm', editing && !r.dismessa && 'cursor-pointer hover:bg-fg/5', r.dismessa && 'opacity-60', hl?.vendor === v && hl.version === r.version && 'bg-accent/15')}>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2"><span className={cn('font-medium', r.dismessa && 'line-through')}>{r.server}</span><span className="rounded border border-line px-1 text-[10px] text-muted">{r.tipo}</span></div>
                        <div className="truncate text-xs text-muted">{r.product}</div>
                      </div>
                      <b className="font-medium tabular-nums">{r.version}</b>
                      {editing && <RowActions dismessa={r.dismessa} onEdit={() => setInstModal({ vendor: v, row: r })} onDismiss={() => instAct.mutate({ id: r.id, action: 'dismiss' })} onRestore={() => instAct.mutate({ id: r.id, action: 'restore' })} onDelete={() => instAct.mutate({ id: r.id, action: 'delete' })} />}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          );
        })}
      </div>
      <ErrorText>{((instAct.error || hostAct.error || clAct.error) as Error | null)?.message}</ErrorText>

      <Card className="mb-3">
        <H2 right={canEdit && activityList.length > 0 && <Button small onClick={() => setActModal(true)}><Icon name="plus" size={14} />{t('Aggiungi attività')}</Button>}>{t('Ultime attività')}</H2>
        <p className="mb-2 text-xs text-muted">{t('Registro di chi ha fatto cosa su questo cliente.')}</p>
        {activityList.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-4 text-sm text-muted">
            <span>{t('Nessuna attività registrata.')}</span>
            {canEdit && <Button onClick={() => setActModal(true)}><Icon name="plus" size={16} />{t('Aggiungi attività')}</Button>}
          </div>
        ) : (
          <ul className={cn(!showAll && activityList.length > 7 && 'max-h-[34rem] overflow-y-auto')}>
            {(showAll ? activityList : activityList).map((a) => (
              <li key={a.id} className="grid gap-x-3 border-t border-line py-2 text-sm sm:grid-cols-[7rem_1fr_auto]">
                <span className="text-xs text-muted sm:pt-0.5">{fmtDate(a.date)}</span>
                <span><b className="block font-medium">{a.first} {a.last}</b>{a.desc}</span>
                {/^https?:\/\//i.test(a.link) && <a href={a.link} target="_blank" rel="noopener noreferrer" className="text-xs underline">{t('Apri ticket')} ↗</a>}
              </li>
            ))}
          </ul>
        )}
        {activityList.length > 7 && <button type="button" onClick={() => setShowAll((s) => !s)} className="mt-2 text-xs text-muted underline">{showAll ? t('Mostra meno') : t('Scorri per vedere le altre')}</button>}
      </Card>

      {editing && !dismissed && (
        <Card className="mb-3 flex flex-wrap items-center justify-between gap-2 py-3">
          <span className="text-sm text-muted">{t('Il cliente dismesso sparisce dalle liste ma si può ripristinare.')}</span>
          <ConfirmButton label={t('Dismetti cliente')} confirmLabel={t('Conferma: dismetti')} onConfirm={() => clAct.mutate({ code, action: 'dismiss' })} />
        </Card>
      )}
      {editing && dismissed && (
        <Card className="mb-3 flex flex-wrap items-center justify-between gap-2 py-3">
          <span className="text-sm text-muted">{t('Eliminando il cliente si perdono anche installazioni, host e attività.')}</span>
          <ConfirmButton label={t('Elimina cliente')} confirmLabel={t('Conferma eliminazione')} onConfirm={async () => { await clAct.mutateAsync({ code, action: 'delete' }); nav('/clienti', { replace: true }); }} />
        </Card>
      )}

      <InstallModal open={!!instModal} onClose={() => setInstModal(null)} vendor={instModal?.vendor ?? ''} client={client.client} row={instModal?.row ?? null} rows={inv.data ?? []} />
      <HostModal open={!!hostModal} onClose={() => setHostModal(null)} client={client.client} host={hostModal?.host ?? null} />
      <ActivityModal open={actModal} onClose={() => setActModal(false)} client={client.client} />
    </>
  );
}

const Muted2 = ({ children }: { children: string }) => <p className="border-t border-line py-3 text-sm text-muted">{children}</p>;

function RowActions({ dismessa, onEdit, onDismiss, onRestore, onDelete }: { dismessa: boolean; onEdit: () => void; onDismiss: () => void; onRestore: () => void; onDelete: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex shrink-0 gap-1" onClick={(e) => e.stopPropagation()}>
      {dismessa ? (<>
        <Badge tone="muted" className="no-underline">{t('Dismessa')}</Badge>
        <Button small onClick={onRestore}>{t('Ripristina')}</Button>
        <ConfirmButton small label={t('Elimina')} confirmLabel={t('Conferma eliminazione')} onConfirm={onDelete} />
      </>) : (<>
        <Button small onClick={onEdit}>{t('Modifica')}</Button>
        <Button small onClick={onDismiss}>{t('Dismetti')}</Button>
      </>)}
    </div>
  );
}
