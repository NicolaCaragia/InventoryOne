import { useState } from 'react';
import { Badge, ErrorText, Field, Input, Select, Textarea } from './ui';
import { useI18n } from '../i18n';
import { useCatalog, useClients } from '../lib/queries';
import type { Asset, AssetStatus } from '../lib/types';

export const STATUS_LABEL: Record<AssetStatus, string> = { magazzino: 'In magazzino', in_uso: 'In uso', in_riparazione: 'In riparazione', dismesso: 'Dismesso' };
export const STATUSES = Object.keys(STATUS_LABEL) as AssetStatus[];

export function StatusBadge({ status }: { status: AssetStatus }) {
  const { t } = useI18n();
  return <Badge tone={status === 'in_uso' ? 'ok' : status === 'in_riparazione' ? 'warn' : status === 'dismesso' ? 'muted' : 'default'}>{t(STATUS_LABEL[status])}</Badge>;
}

/** Data di fine garanzia con avviso: rosso se scaduta, arancione se scade entro 90 giorni. */
export function Warranty({ a }: { a: Pick<Asset, 'warranty_end' | 'warranty_days'> }) {
  const { t, fmtDate } = useI18n();
  if (!a.warranty_end) return <span className="text-muted">—</span>;
  const d = a.warranty_days ?? 0;
  const tone = d < 0 ? 'text-bad' : d <= 90 ? 'text-warn' : '';
  return <span className={tone}>{fmtDate(a.warranty_end)}{d < 0 ? ` · ${t('scaduta')}` : d <= 90 ? ` · ${t('tra')} ${d} ${t('giorni')}` : ''}</span>;
}

export interface AssetFormValue { vendor: string; model: string; serial: string; location: string; purchase_date: string; warranty_end: string; notes: string; client: string }
export const emptyAsset = (): AssetFormValue => ({ vendor: '', model: '', serial: '', location: '', purchase_date: '', warranty_end: '', notes: '', client: '' });
export const fromAsset = (a: Asset): AssetFormValue => ({ vendor: a.vendor, model: a.model, serial: a.serial, location: a.location, purchase_date: a.purchase_date ?? '', warranty_end: a.warranty_end ?? '', notes: a.notes, client: '' });

/** Campi di un asset (usati sia per crearne uno sia per modificarlo). */
export function AssetForm({ value, onChange, withClient, disabled, error }: { value: AssetFormValue; onChange: (v: AssetFormValue) => void; withClient?: boolean; disabled?: boolean; error?: string }) {
  const { t } = useI18n();
  const cat = useCatalog(), clients = useClients();
  const [vendorsId] = useState('dl-asset-vendors');
  const vendors = [...new Set((cat.data ?? []).filter((x) => x.vendor !== 'HPE iLO').map((x) => x.vendor).concat('HPE'))].sort();
  const models = (cat.data ?? []).filter((x) => x.kind === 'asset' && x.vendor.toLowerCase() === value.vendor.trim().toLowerCase()).map((x) => x.name);
  const set = (p: Partial<AssetFormValue>) => onChange({ ...value, ...p });
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label="Vendor" required><Input list={vendorsId} value={value.vendor} maxLength={40} disabled={disabled} autoComplete="off" onChange={(e) => set({ vendor: e.target.value })} /></Field>
      <Field label={t('Modello')} required><Input list="dl-asset-models" value={value.model} maxLength={80} disabled={disabled} autoComplete="off" onChange={(e) => set({ model: e.target.value })} /></Field>
      <datalist id={vendorsId}>{vendors.map((v) => <option key={v} value={v} />)}</datalist>
      <datalist id="dl-asset-models">{models.map((m) => <option key={m} value={m} />)}</datalist>
      <Field label={t('Seriale')}><Input value={value.serial} maxLength={80} disabled={disabled} autoComplete="off" autoCapitalize="characters" onChange={(e) => set({ serial: e.target.value })} /></Field>
      <Field label={t('Posizione')}><Input value={value.location} maxLength={120} disabled={disabled} autoComplete="off" onChange={(e) => set({ location: e.target.value })} /></Field>
      <Field label={t('Acquisto')}><Input type="date" value={value.purchase_date} disabled={disabled} onChange={(e) => set({ purchase_date: e.target.value })} /></Field>
      <Field label={t('Fine garanzia')}><Input type="date" value={value.warranty_end} disabled={disabled} onChange={(e) => set({ warranty_end: e.target.value })} /></Field>
      {withClient && (
        <Field label={t('Cliente (se è già installato)')} className="col-span-2">
          <Select value={value.client} onChange={(e) => set({ client: e.target.value })}>
            <option value="">{t('Nessun cliente: resta in magazzino')}</option>
            {(clients.data ?? []).filter((c) => c.status !== 'dismesso').map((c) => <option key={c.code} value={c.code}>{c.client}</option>)}
          </Select>
        </Field>
      )}
      <Field label={t('Note')} className="col-span-2"><Textarea rows={3} value={value.notes} maxLength={4000} disabled={disabled} onChange={(e) => set({ notes: e.target.value })} /></Field>
      <div className="col-span-2"><ErrorText>{error}</ErrorText></div>
    </div>
  );
}
