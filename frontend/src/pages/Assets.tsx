import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AssetForm, StatusBadge, STATUS_LABEL, STATUSES, Warranty, emptyAsset, type AssetFormValue } from '../components/AssetBits';
import { Icon } from '../components/Icon';
import { Button, Card, Empty, Field, H1, Input, KpiButton, Modal, Select, Spinner, cn } from '../components/ui';
import { useI18n } from '../i18n';
import { assetQuery, useAssetSummary, useAssetVendors, useAssets, useClients, useCreateAsset, useMe, type AssetFilters } from '../lib/queries';

export default function Assets() {
  const { t, fmtInt } = useI18n();
  const nav = useNavigate();
  const { data: me } = useMe();
  const [sp, setSp] = useSearchParams();
  const f: AssetFilters = { q: sp.get('q') ?? '', status: sp.get('status') ?? '', vendor: sp.get('vendor') ?? '', client: sp.get('client') ?? '', warranty: sp.get('w') === '1' };
  const setF = (p: Partial<AssetFilters>) => {
    const n = new URLSearchParams(sp);
    const m = { ...f, ...p };
    (['q', 'status', 'vendor', 'client'] as const).forEach((k) => { if (m[k]) n.set(k, m[k]); else n.delete(k); });
    if (m.warranty) n.set('w', '1'); else n.delete('w');
    setSp(n, { replace: true });
  };
  const list = useAssets(f), summary = useAssetSummary(), vendors = useAssetVendors(), clients = useClients();
  const create = useCreateAsset();
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<AssetFormValue>(emptyAsset());
  const [err, setErr] = useState('');
  const canEdit = !!me?.canEdit;
  const items = list.data?.items ?? [];
  const s = summary.data;

  const toggle = (id: number) => setSel((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const submit = async () => {
    setErr('');
    if (!form.vendor.trim() || !form.model.trim()) { setErr(t('Vendor e modello sono obbligatori.')); return; }
    try {
      const a = await create.mutateAsync({ ...form, purchase_date: form.purchase_date || null, warranty_end: form.warranty_end || null, client: form.client || null });
      setOpen(false); setForm(emptyAsset());
      nav('/asset/' + (a as { tag: string }).tag);
    } catch (e) { setErr((e as Error).message); }
  };
  const anyFilter = f.q || f.status || f.vendor || f.client || f.warranty;

  return (
    <>
      <H1 right={canEdit && <Button variant="primary" onClick={() => { setErr(''); setOpen(true); }}><Icon name="plus" size={16} />{t('Nuovo asset')}</Button>}>{t('Asset')}</H1>

      {s && (
        <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
          <KpiButton label={t('Totale')} value={fmtInt(s.total)} active={!f.status && !f.warranty} onClick={() => setF({ status: '', warranty: false })} />
          {STATUSES.map((k) => <KpiButton key={k} label={t(STATUS_LABEL[k])} value={fmtInt(s.byStatus[k])} active={f.status === k} onClick={() => setF({ status: f.status === k ? '' : k, warranty: false })} />)}
          <KpiButton label={t('Garanzia ≤ 90 giorni')} value={fmtInt(s.warrantySoon)} active={f.warranty} onClick={() => setF({ warranty: !f.warranty, status: '' })} />
        </div>
      )}

      <Card className="mb-3">
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <Field label={t('Cerca')} className="col-span-2 lg:col-span-1"><Input type="search" value={f.q} onChange={(e) => setF({ q: e.target.value })} placeholder={t('Tag, modello, seriale, cliente…')} /></Field>
          <Field label={t('Stato')}><Select value={f.status} onChange={(e) => setF({ status: e.target.value })}><option value="">{t('Tutti')}</option>{STATUSES.map((k) => <option key={k} value={k}>{t(STATUS_LABEL[k])}</option>)}</Select></Field>
          <Field label="Vendor"><Select value={f.vendor} onChange={(e) => setF({ vendor: e.target.value })}><option value="">{t('Tutti')}</option>{(vendors.data ?? []).map((v) => <option key={v}>{v}</option>)}</Select></Field>
          <Field label={t('Cliente')}><Select value={f.client} onChange={(e) => setF({ client: e.target.value })}><option value="">{t('Tutti')}</option>{(clients.data ?? []).map((c) => <option key={c.code} value={c.code}>{c.client}</option>)}</Select></Field>
        </div>
        {anyFilter && <div className="mt-2"><Button small onClick={() => setSp(new URLSearchParams(), { replace: true })}>{t('Azzera filtri')}</Button></div>}
      </Card>

      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted">{list.data ? `${fmtInt(list.data.total)} ${t('asset')}` : ''}</span>
        <div className="flex flex-wrap gap-2">
          <Button small disabled={!sel.size} onClick={() => window.open('/api/assets/labels?ids=' + [...sel].slice(0, 200).join(','), '_blank', 'noopener')}><Icon name="qr" size={14} />{t('Etichette QR')}{sel.size ? ` (${sel.size})` : ''}</Button>
          <a href={'/api/assets/export.xlsx?' + assetQuery(f)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1 text-xs font-medium hover:bg-fg/5"><Icon name="download" size={14} />{t('Esporta in Excel')}</a>
        </div>
      </div>

      {list.isPending ? <Spinner /> : items.length === 0 ? <Empty>{t('Nessun asset corrisponde ai filtri.')}</Empty> : (
        <>
          <ul className="grid gap-2 md:hidden">
            {items.map((a) => (
              <li key={a.id} className="flex items-stretch gap-2 rounded-xl border border-line bg-panel">
                <label className="grid w-11 shrink-0 place-items-center"><input type="checkbox" className="size-5" checked={sel.has(a.id)} onChange={() => toggle(a.id)} aria-label={a.tag} /></label>
                <Link to={'/asset/' + a.tag} className="min-w-0 flex-1 py-3 pr-3 active:bg-fg/5">
                  <div className="flex items-center justify-between gap-2"><span className="text-xs tabular-nums text-muted">{a.tag}</span><StatusBadge status={a.status} /></div>
                  <div className="truncate font-medium">{a.vendor} {a.model}</div>
                  <div className="truncate text-xs text-muted">{a.client ? a.client.full : t('In magazzino')}{a.serial && ` · ${a.serial}`}</div>
                  {a.warranty_end && <div className="mt-0.5 text-xs"><Warranty a={a} /></div>}
                </Link>
              </li>
            ))}
          </ul>
          <Card className="hidden overflow-x-auto p-0 md:block">
            <table className="w-full whitespace-nowrap text-sm">
              <thead><tr className="border-b border-line text-left text-xs text-muted">
                <th className="w-8 px-3 py-2"><input type="checkbox" aria-label={t('Seleziona tutti')} checked={sel.size > 0 && sel.size === items.length} onChange={(e) => setSel(e.target.checked ? new Set(items.map((i) => i.id)) : new Set())} /></th>
                {[t('Tag'), 'Vendor', t('Modello'), t('Seriale'), t('Stato'), t('Cliente'), t('Garanzia')].map((h) => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}
              </tr></thead>
              <tbody>
                {items.map((a) => (
                  <tr key={a.id} className={cn('cursor-pointer border-b border-line/60 last:border-0 hover:bg-fg/5')} onClick={() => nav('/asset/' + a.tag)}>
                    <td className="px-3 py-1.5" onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={sel.has(a.id)} onChange={() => toggle(a.id)} aria-label={a.tag} /></td>
                    <td className="px-2 py-1.5 tabular-nums text-muted"><Link to={'/asset/' + a.tag} className="hover:underline">{a.tag}</Link></td>
                    <td className="px-2 py-1.5">{a.vendor}</td><td className="px-2 py-1.5">{a.model}</td><td className="px-2 py-1.5 text-muted">{a.serial}</td>
                    <td className="px-2 py-1.5"><StatusBadge status={a.status} /></td>
                    <td className="px-2 py-1.5">{a.client ? a.client.full : <span className="text-muted">—</span>}</td>
                    <td className="px-2 py-1.5"><Warranty a={a} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title={t('Nuovo asset')} wide
        footer={<><Button variant="primary" onClick={submit} disabled={create.isPending}>{t('Crea asset')}</Button><Button onClick={() => setOpen(false)}>{t('Annulla')}</Button></>}>
        <AssetForm value={form} onChange={setForm} withClient error={err} />
      </Modal>
    </>
  );
}
