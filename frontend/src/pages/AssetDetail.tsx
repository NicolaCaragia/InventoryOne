import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AssetForm, StatusBadge, STATUS_LABEL, STATUSES, Warranty, fromAsset, type AssetFormValue } from '../components/AssetBits';
import { Icon } from '../components/Icon';
import { Button, Card, ConfirmButton, Empty, ErrorText, Field, H1, H2, Input, Select, Spinner } from '../components/ui';
import { useI18n } from '../i18n';
import { useAsset, useAssetEvents, useAssetStatus, useClients, useDeleteAsset, useEditAsset, useMe } from '../lib/queries';
import { ApiError } from '../lib/api';
import type { Asset, AssetStatus } from '../lib/types';

/** Scheda dell'asset: è la pagina che si apre scansionando il QR dell'etichetta. */
export default function AssetDetail() {
  const { t, fmtDateTime } = useI18n();
  const { tag = '' } = useParams();
  const nav = useNavigate();
  const { data: me } = useMe();
  const q = useAsset(tag), ev = useAssetEvents(tag), clients = useClients();
  if (q.isPending) return <Spinner />;
  if (q.error || !q.data) {
    return <Empty>{(q.error as ApiError | null)?.status === 404 ? t('Asset non trovato.') : (q.error as Error | null)?.message}</Empty>;
  }
  const a = q.data;
  return (
    <>
      <Button variant="ghost" small onClick={() => (window.history.length > 1 ? nav(-1) : nav('/asset'))} className="mb-2 -ml-2"><Icon name="back" size={16} />{t('Torna indietro')}</Button>
      <H1 right={<StatusBadge status={a.status} />}><span className="block text-sm font-normal tabular-nums text-muted">{a.tag}</span>{a.vendor} {a.model}</H1>

      <div className="grid gap-3 lg:grid-cols-[18rem_1fr]">
        <div className="grid content-start gap-3">
          <Card className="flex items-center gap-4 lg:grid lg:place-items-center lg:gap-3">
            <img src={`/api/assets/${a.id}/qr.svg`} alt={`QR ${a.tag}`} width={180} height={180} className="size-28 shrink-0 rounded-lg bg-white p-1.5 lg:size-44 lg:p-2" />
            <div className="flex min-w-0 flex-1 flex-col gap-2 lg:flex-none lg:flex-row lg:flex-wrap lg:justify-center">
              <a href={`/api/assets/labels?ids=${a.id}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-sm hover:bg-fg/5 md:min-h-9"><Icon name="print" size={16} />{t('Stampa etichetta')}</a>
              <Button onClick={async () => { try { await navigator.clipboard.writeText(location.origin + '/asset/' + a.tag); } catch { /* ignora */ } }}><Icon name="link" size={16} />{t('Copia link')}</Button>
            </div>
          </Card>
          <Card className="text-sm">
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              <dt className="text-muted">{t('Cliente')}</dt><dd>{a.client ? <button type="button" className="text-left underline" onClick={() => nav('/clienti/' + a.client!.code)}>{a.client.full}</button> : '—'}</dd>
              <dt className="text-muted">{t('Seriale')}</dt><dd className="break-all">{a.serial || '—'}</dd>
              <dt className="text-muted">{t('Garanzia')}</dt><dd><Warranty a={a} /></dd>
            </dl>
          </Card>
        </div>

        <div className="grid content-start gap-3">
          {me?.canEdit && <StatusPanel a={a} clientsList={clients.data ?? []} />}
          <DataPanel a={a} canEdit={!!me?.canEdit} />
          <Card>
            <H2>{t('Storico')}</H2>
            {ev.data?.length ? (
              <ul className="text-sm">
                {ev.data.map((e, i) => (
                  <li key={i} className="border-t border-line py-2">
                    <div className="text-xs text-muted">{fmtDateTime(e.at)} · {e.user}</div>
                    <div>{e.action === 'stato' ? `${t(STATUS_LABEL[e.from as AssetStatus] ?? e.from)} → ${t(STATUS_LABEL[e.to as AssetStatus] ?? e.to)}` : t(e.action === 'creato' ? 'creato' : 'modificato')}{e.client && ` · ${e.client}`}</div>
                    {e.note && <div className="text-muted">“{e.note}”</div>}
                  </li>
                ))}
              </ul>
            ) : <Empty>{t('Nessun movimento.')}</Empty>}
          </Card>
          {me?.isAdmin && a.status === 'dismesso' && <DeletePanel a={a} />}
        </div>
      </div>
    </>
  );
}

function StatusPanel({ a, clientsList }: { a: Asset; clientsList: { code: string; client: string; status: string }[] }) {
  const { t } = useI18n();
  const m = useAssetStatus();
  const options = STATUSES.filter((k) => k !== a.status);
  const [to, setTo] = useState<AssetStatus>(options[0]);
  const [client, setClient] = useState(''); const [note, setNote] = useState(''); const [err, setErr] = useState('');
  useEffect(() => { setTo(STATUSES.filter((k) => k !== a.status)[0]); setClient(''); setNote(''); setErr(''); }, [a.status, a.id]);
  const allowed: Record<AssetStatus, AssetStatus[]> = { magazzino: ['in_uso', 'in_riparazione', 'dismesso'], in_uso: ['magazzino', 'in_riparazione', 'dismesso'], in_riparazione: ['magazzino', 'in_uso', 'dismesso'], dismesso: ['magazzino'] };
  const opts = allowed[a.status];
  const cur = opts.includes(to) ? to : opts[0];
  const apply = async () => {
    setErr('');
    if (cur === 'in_uso' && !client && !a.client) { setErr(t('Per mettere l\'asset in uso scegli il cliente.')); return; }
    try { await m.mutateAsync({ id: a.id, to: cur, client: cur === 'in_uso' ? client || null : null, note }); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <Card>
      <H2>{t('Cambia stato')}</H2>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Nuovo stato')}><Select value={cur} onChange={(e) => setTo(e.target.value as AssetStatus)}>{opts.map((k) => <option key={k} value={k}>{t(STATUS_LABEL[k])}</option>)}</Select></Field>
        {cur === 'in_uso' && (
          <Field label={t('Cliente')}><Select value={client} onChange={(e) => setClient(e.target.value)}>
            <option value="">{a.client ? a.client.full : t('Scegli il cliente')}</option>{clientsList.filter((c) => c.status !== 'dismesso').map((c) => <option key={c.code} value={c.code}>{c.client}</option>)}
          </Select></Field>
        )}
        <Field label={t('Nota (facoltativa)')} className="sm:col-span-2"><Input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3"><Button variant="primary" onClick={apply} disabled={m.isPending}>{t('Applica')}</Button><ErrorText>{err}</ErrorText></div>
    </Card>
  );
}

function DataPanel({ a, canEdit }: { a: Asset; canEdit: boolean }) {
  const { t } = useI18n();
  const m = useEditAsset();
  const [v, setV] = useState<AssetFormValue>(fromAsset(a));
  const [err, setErr] = useState(''); const [saved, setSaved] = useState(false);
  useEffect(() => { setV(fromAsset(a)); }, [a]);
  const save = async () => {
    setErr(''); setSaved(false);
    if (!v.vendor.trim() || !v.model.trim()) { setErr(t('Vendor e modello sono obbligatori.')); return; }
    try { await m.mutateAsync({ id: a.id, vendor: v.vendor, model: v.model, serial: v.serial, location: v.location, purchase_date: v.purchase_date || null, warranty_end: v.warranty_end || null, notes: v.notes }); setSaved(true); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <Card>
      <H2>{t('Dati')}</H2>
      <AssetForm value={v} onChange={(x) => { setV(x); setSaved(false); }} disabled={!canEdit} error={err} />
      {canEdit && <div className="mt-3 flex items-center gap-3"><Button variant="primary" onClick={save} disabled={m.isPending}>{t('Salva modifiche')}</Button>{saved && <span className="text-sm text-ok" role="status">{t('Salvato.')}</span>}</div>}
    </Card>
  );
}

function DeletePanel({ a }: { a: Asset }) {
  const { t } = useI18n();
  const nav = useNavigate();
  const m = useDeleteAsset();
  return (
    <Card className="flex flex-wrap items-center justify-between gap-2 py-3">
      <span className="text-sm text-muted">{t('Un asset dismesso si può eliminare per sempre.')}</span>
      <ConfirmButton label={t('Elimina asset')} confirmLabel={t('Conferma eliminazione')} onConfirm={async () => { await m.mutateAsync(a.id); nav('/asset', { replace: true }); }} />
    </Card>
  );
}
