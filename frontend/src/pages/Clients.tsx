import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, Card, ConfirmButton, Empty, ErrorText, Field, H1, Input, Modal, Select, Spinner, cn, Badge } from '../components/ui';
import { Icon } from '../components/Icon';
import { useI18n } from '../i18n';
import { useClientAction, useClients, useCreateClient, useMe, useTechnicians } from '../lib/queries';

export default function Clients() {
  const { t, fmtInt } = useI18n();
  const { data: me } = useMe();
  const clients = useClients(), techs = useTechnicians();
  const create = useCreateClient(), act = useClientAction();
  const [sp, setSp] = useSearchParams();
  const coll = sp.get('coll') ?? '';
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(false);
  const [sort, setSort] = useState<'code' | 'name'>('code');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ code: '', name: '', technician: '' });
  const [err, setErr] = useState('');

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (clients.data ?? [])
      .filter((c) => (edit || c.status !== 'dismesso') && (!coll || c.collega === coll) && (!s || c.client.toLowerCase().includes(s)))
      .sort((a, b) => String(a[sort]).localeCompare(String(b[sort]), 'en', { numeric: true }) || a.code.localeCompare(b.code, 'en', { numeric: true }));
  }, [clients.data, q, coll, edit, sort]);
  if (!clients.data) return <Spinner />;

  const canEdit = !!me?.canEdit;
  const names = [...new Set([...(techs.data ?? []).map((x) => x.name), ...clients.data.map((c) => c.collega).filter(Boolean)])].sort();
  const submit = async () => {
    setErr('');
    try { await create.mutateAsync(form); setOpen(false); setForm({ code: '', name: '', technician: '' }); } catch (e) { setErr((e as Error).message); }
  };

  return (
    <>
      <H1 right={canEdit && <>
        <Button onClick={() => setEdit((e) => !e)} aria-pressed={edit} className={cn(edit && 'border-fg bg-fg/10')}>{edit ? t('Disabilita Modifica') : t('Abilita Modifica')}</Button>
        <Button variant="primary" onClick={() => { setErr(''); setOpen(true); }}><Icon name="plus" size={16} />{t('Aggiungi cliente')}</Button>
      </>}>{t('Clienti')}</H1>

      <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_12rem_9rem]">
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Cerca per codice o nome')} aria-label={t('Cerca cliente')} />
        <Select value={coll} onChange={(e) => { const n = new URLSearchParams(sp); if (e.target.value) n.set('coll', e.target.value); else n.delete('coll'); setSp(n, { replace: true }); }} aria-label={t('Tecnico')}>
          <option value="">{t('Tutti i tecnici')}</option>{names.map((n) => <option key={n}>{n}</option>)}
        </Select>
        <Select value={sort} onChange={(e) => setSort(e.target.value as 'code' | 'name')} aria-label={t('Ordina per')}>
          <option value="code">{t('Ordina per codice')}</option><option value="name">{t('Ordina per nome')}</option>
        </Select>
      </div>
      <p className="mb-2 text-xs text-muted">{fmtInt(list.length)} {t('clienti')}</p>

      {list.length === 0 ? <Empty>{t('Nessun cliente.')}</Empty> : (
        <Card className="p-0">
          <ul>
            {list.map((c) => (
              <li key={c.code} className={cn('flex items-center gap-2 border-b border-line/60 last:border-0', c.status === 'dismesso' && 'opacity-70')}>
                <Link to={'/clienti/' + c.code} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-4 py-2 hover:bg-fg/5">
                  <span className="w-16 shrink-0 text-sm tabular-nums text-muted">{c.code}</span>
                  <span className="min-w-0 flex-1"><span className={cn('block truncate font-medium', c.status === 'dismesso' && 'line-through')}>{c.name}</span><span className="block truncate text-xs text-muted">{c.collega}</span></span>
                  {c.status === 'dismesso' ? <Badge tone="muted">{t('Dismesso')}</Badge> : <Icon name="chevron" size={16} className="text-muted" />}
                </Link>
                {edit && canEdit && (
                  <div className="flex shrink-0 gap-1 pr-3">
                    {c.status === 'dismesso' ? (<>
                      <Button small onClick={() => act.mutate({ code: c.code, action: 'restore' })}>{t('Ripristina')}</Button>
                      <ConfirmButton small label={t('Elimina')} confirmLabel={t('Conferma eliminazione')} onConfirm={() => act.mutate({ code: c.code, action: 'delete' })} />
                    </>) : <Button small onClick={() => act.mutate({ code: c.code, action: 'dismiss' })}>{t('Dismetti')}</Button>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {act.error && <ErrorText>{(act.error as Error).message}</ErrorText>}

      <Modal open={open} onClose={() => setOpen(false)} title={t('Aggiungi cliente')}
        footer={<><Button variant="primary" onClick={submit} disabled={create.isPending}>{t('Salva cliente')}</Button><Button onClick={() => setOpen(false)}>{t('Annulla')}</Button></>}>
        <div className="grid gap-3">
          <Field label={t('Codice cliente')} required><Input value={form.code} maxLength={12} autoCapitalize="characters" autoComplete="off" onChange={(e) => setForm({ ...form, code: e.target.value })} /></Field>
          <Field label={t('Nome cliente')} required><Input value={form.name} maxLength={60} autoComplete="off" onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label={t('Tecnico assegnato')} required>
            <Select value={form.technician} onChange={(e) => setForm({ ...form, technician: e.target.value })}>
              <option value="">{t('Scegli il tecnico')}</option>{names.map((n) => <option key={n}>{n}</option>)}
            </Select>
          </Field>
          <ErrorText>{err}</ErrorText>
        </div>
      </Modal>
    </>
  );
}
