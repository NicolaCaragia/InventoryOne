import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, ErrorText, Field, Input } from '../components/ui';
import { LangToggle } from '../components/Layout';
import { useI18n } from '../i18n';
import { post } from '../lib/api';
import { useMe } from '../lib/queries';
import type { Me } from '../lib/types';

export default function Login() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const nav = useNavigate();
  const loc = useLocation();
  const { data: me } = useMe();
  const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const from = new URLSearchParams(loc.search).get('next') ?? '/';
  const target = from.startsWith('/') && !from.startsWith('//') && !from.startsWith('/login') ? from : '/';
  if (me) return <Navigate to={target} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(''); setBusy(true);
    try {
      const u = await post<Me>('/api/auth/login', { email, password: pw });
      qc.setQueryData(['me'], u);
      nav(target, { replace: true });
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  };
  return (
    <div className="grid min-h-dvh place-items-center p-4 pt-safe pb-safe">
      <div className="absolute right-4 top-[max(1rem,env(safe-area-inset-top))]"><LangToggle /></div>
      <form onSubmit={submit} className="w-full max-w-sm rounded-xl border border-line bg-panel p-6" aria-label={t('Accedi')}>
        <img src="/favicon.svg" alt="" width={44} height={44} className="mb-3" />
        <h1 className="font-serif text-2xl">InventoryOne</h1>
        <p className="mb-4 text-sm text-muted">{t('Accedi con il tuo account.')}</p>
        <div className="grid gap-3">
          <Field label="Email"><Input type="email" name="email" autoComplete="username" autoCapitalize="none" autoCorrect="off" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label="Password"><Input type="password" name="password" autoComplete="current-password" required value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
          <ErrorText>{err}</ErrorText>
          <Button type="submit" variant="primary" disabled={busy}>{t('Accedi')}</Button>
        </div>
      </form>
    </div>
  );
}
