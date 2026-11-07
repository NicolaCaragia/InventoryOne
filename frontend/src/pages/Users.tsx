import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Badge, Button, Card, ErrorText, Field, H1, H2, Input, Modal, Select, Spinner } from '../components/ui';
import { useI18n } from '../i18n';
import { useAddTechnician, useAudit, useCreateUser, useMe, usePatchUser, useTechnicians, useUsers } from '../lib/queries';
import type { UserRow } from '../lib/types';

const ROLES = { admin: 'Amministratore', tecnico: 'Tecnico', lettura: 'Sola lettura' } as const;

function ResetPassword({ user, onClose }: { user: UserRow | null; onClose: () => void }) {
  const { t } = useI18n();
  const m = usePatchUser();
  const [pw, setPw] = useState(''); const [err, setErr] = useState('');
  return (
    <Modal open={!!user} onClose={onClose} title={`${t('Reimposta password')} · ${user?.email ?? ''}`}
      footer={<><Button variant="primary" disabled={m.isPending || !pw} onClick={async () => { setErr(''); try { await m.mutateAsync({ id: user!.id, password: pw }); setPw(''); onClose(); } catch (e) { setErr((e as Error).message); } }}>{t('Salva')}</Button><Button onClick={onClose}>{t('Annulla')}</Button></>}>
      <Field label={t('Nuova password')}><Input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
      <p className="mt-2 text-xs text-muted">{t('Almeno 10 caratteri, con maiuscole, minuscole e un numero.')}</p><ErrorText>{err}</ErrorText>
    </Modal>
  );
}

export default function Users() {
  const { t, fmtDateTime } = useI18n();
  const { data: me } = useMe();
  const admin = !!me?.isAdmin;
  const users = useUsers(admin), techs = useTechnicians(), audit = useAudit(admin);
  const create = useCreateUser(), patch = usePatchUser(), addTech = useAddTechnician();
  const [f, setF] = useState({ email: '', name: '', role: 'tecnico', password: '' });
  const [err, setErr] = useState(''); const [tn, setTn] = useState(''); const [terr, setTerr] = useState(''); const [reset, setReset] = useState<UserRow | null>(null); const [perr, setPerr] = useState('');
  if (me && !admin) return <Navigate to="/" replace />;
  if (!users.data) return <Spinner />;

  return (
    <>
      <H1>{t('Utenti e registro')}</H1>
      <Card className="mb-3 p-0">
        <div className="p-4 pb-2"><H2>{t('Utenti')}</H2></div>
        <ul>
          {users.data.map((u) => (
            <li key={u.id} className="grid items-center gap-2 border-t border-line px-4 py-3 text-sm md:grid-cols-[1.4fr_1fr_11rem_5rem_9rem_auto]">
              <span className="min-w-0 break-all font-medium">{u.email}</span>
              <span className="text-muted">{u.name}</span>
              <Select aria-label={t('Ruolo')} value={u.role} onChange={async (e) => { setPerr(''); try { await patch.mutateAsync({ id: u.id, role: e.target.value }); } catch (x) { setPerr((x as Error).message); } }}>
                {Object.entries(ROLES).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}
              </Select>
              <label className="flex items-center gap-2"><input type="checkbox" className="size-5" checked={u.active} onChange={async (e) => { setPerr(''); try { await patch.mutateAsync({ id: u.id, active: e.target.checked }); } catch (x) { setPerr((x as Error).message); } }} />{t('Attivo')}</label>
              <span className="text-xs text-muted">{u.lastLogin ? fmtDateTime(u.lastLogin) : '—'}</span>
              <Button small onClick={() => setReset(u)}>{t('Reimposta password')}</Button>
            </li>
          ))}
        </ul>
        <div className="px-4 pb-3"><ErrorText>{perr}</ErrorText></div>
      </Card>

      <Card className="mb-3">
        <H2>{t('Nuovo utente')}</H2>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Email"><Input type="email" autoCapitalize="none" autoComplete="off" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label={t('Nome')}><Input value={f.name} autoComplete="off" onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label={t('Ruolo')}><Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{Object.entries(ROLES).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</Select></Field>
          <Field label="Password"><Input type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
        </div>
        <div className="mt-3 flex items-center gap-3"><Button variant="primary" disabled={create.isPending} onClick={async () => { setErr(''); try { await create.mutateAsync(f); setF({ email: '', name: '', role: 'tecnico', password: '' }); } catch (e) { setErr((e as Error).message); } }}>{t('Crea utente')}</Button><ErrorText>{err}</ErrorText></div>
      </Card>

      <Card className="mb-3">
        <H2>{t('Tecnici')}</H2>
        <p className="mb-2 text-xs text-muted">{t('Persone a cui si assegnano i clienti (non serve che abbiano un accesso).')}</p>
        <div className="mb-3 flex flex-wrap gap-1.5">{(techs.data ?? []).map((x) => <Badge key={x.id}>{x.name}</Badge>)}</div>
        <div className="flex flex-wrap items-end gap-2"><Field label={t('Nome')} className="min-w-48 flex-1"><Input value={tn} maxLength={120} autoComplete="off" onChange={(e) => setTn(e.target.value)} /></Field>
          <Button onClick={async () => { setTerr(''); try { await addTech.mutateAsync(tn); setTn(''); } catch (e) { setTerr((e as Error).message); } }}>{t('Aggiungi tecnico')}</Button></div>
        <ErrorText>{terr}</ErrorText>
      </Card>

      <Card className="p-0">
        <div className="p-4 pb-2"><H2>{t('Registro delle modifiche')}</H2></div>
        <ul className="max-h-[32rem] overflow-y-auto text-sm">
          {(audit.data ?? []).map((r, i) => (
            <li key={i} className="border-t border-line px-4 py-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3"><b className="font-medium">{r.action} · {r.entity} {r.id}</b><span className="text-xs text-muted">{fmtDateTime(r.at)}</span></div>
              <div className="text-xs text-muted">{r.user}{r.detail && ` · ${r.detail}`}</div>
            </li>
          ))}
        </ul>
      </Card>
      <ResetPassword user={reset} onClose={() => setReset(null)} />
    </>
  );
}
