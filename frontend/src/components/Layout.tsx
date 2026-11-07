import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Icon } from './Icon';
import { Button, Field, Input, Modal, cn, ErrorText } from './ui';
import { useI18n } from '../i18n';
import { useChangePassword, useMe } from '../lib/queries';
import { post } from '../lib/api';

const MAIN = [
  { to: '/', label: 'Panoramica', short: 'Panoramica', icon: 'grid', end: true },
  { to: '/dettagliata', label: 'Panoramica dettagliata', short: 'Filtri', icon: 'filter' },
  { to: '/clienti', label: 'Clienti', short: 'Clienti', icon: 'users' },
  { to: '/asset', label: 'Asset', short: 'Asset', icon: 'server' },
] as const;
const EXTRA = [
  { to: '/catalogo', label: 'Catalogo asset', icon: 'lock', admin: false },
  { to: '/utenti', label: 'Utenti e registro', icon: 'user', admin: true },
] as const;

export function LangToggle({ className }: { className?: string }) {
  const { lang, setLang } = useI18n();
  return (
    <div role="group" aria-label="Lingua / Sprache" className={cn('inline-flex overflow-hidden rounded-full border border-line text-xs', className)}>
      {(['it', 'de'] as const).map((l) => (
        <button key={l} type="button" onClick={() => setLang(l)} aria-pressed={lang === l} title={l === 'it' ? 'Italiano' : 'Deutsch'}
          className={cn('min-w-10 px-3 py-1.5 font-semibold uppercase', lang === l ? 'bg-fg/10 text-fg' : 'text-muted')}>{l}</button>
      ))}
    </div>
  );
}

export function PasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const m = useChangePassword();
  const [cur, setCur] = useState(''); const [nw, setNw] = useState(''); const [err, setErr] = useState(''); const [ok, setOk] = useState(false);
  const submit = async () => {
    setErr(''); setOk(false);
    try { await m.mutateAsync({ current: cur, new: nw }); setOk(true); setCur(''); setNw(''); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <Modal open={open} onClose={onClose} title={t('Cambia password')}
      footer={<><Button variant="primary" onClick={submit} disabled={m.isPending || !cur || !nw}>{t('Salva')}</Button><Button onClick={onClose}>{t('Chiudi')}</Button></>}>
      <div className="grid gap-3">
        <Field label={t('Password attuale')}><Input type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></Field>
        <Field label={t('Nuova password')}><Input type="password" autoComplete="new-password" value={nw} onChange={(e) => setNw(e.target.value)} /></Field>
        <p className="text-xs text-muted">{t('Almeno 10 caratteri, con maiuscole, minuscole e un numero.')}</p>
        <ErrorText>{err}</ErrorText>
        {ok && <p className="text-sm text-ok" role="status">{t('Password aggiornata.')}</p>}
      </div>
    </Modal>
  );
}

function useLogout() {
  const qc = useQueryClient();
  const nav = useNavigate();
  return async () => {
    try { await post('/api/auth/logout'); } catch { /* esce comunque */ }
    qc.clear();
    nav('/login', { replace: true });
  };
}

/** Suggerimento per chi apre il sito da Safari su iPhone/iPad: come aggiungerlo alla schermata Home. */
function InstallTip() {
  const { t } = useI18n();
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('installTip') === '1'; } catch { return false; } });
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;
  if (!ios || standalone || hidden) return null;
  return (
    <div className="mb-3 flex items-start gap-3 rounded-xl border border-line bg-panel p-3 text-sm md:hidden" role="note">
      <p className="flex-1">{t('Per usarla come app: tocca Condividi, poi «Aggiungi alla schermata Home».')}</p>
      <button type="button" aria-label={t('Chiudi')} className="grid size-8 place-items-center text-muted"
        onClick={() => { setHidden(true); try { localStorage.setItem('installTip', '1'); } catch { /* ignora */ } }}><Icon name="x" size={16} /></button>
    </div>
  );
}

export function Layout() {
  const { t } = useI18n();
  const { data: me } = useMe();
  const logout = useLogout();
  const [more, setMore] = useState(false);
  const [pw, setPw] = useState(false);
  const extras = EXTRA.filter((e) => !e.admin || me?.isAdmin);

  const linkCls = ({ isActive }: { isActive: boolean }) =>
    cn('flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition', isActive ? 'bg-fg/10 font-semibold text-fg' : 'text-muted hover:bg-fg/5 hover:text-fg');

  return (
    <div className="min-h-dvh md:flex">
      {/* menu laterale (schermi larghi) */}
      <aside className="no-print sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-1 overflow-y-auto border-r border-line p-4 md:flex">
        <div className="mb-3 flex items-center gap-2 px-2 font-serif text-xl"><img src="/favicon.svg" alt="" width={26} height={26} />InventoryOne</div>
        {MAIN.map((n) => <NavLink key={n.to} to={n.to} end={'end' in n} className={linkCls}><Icon name={n.icon} />{t(n.label)}</NavLink>)}
        <div className="my-2 border-t border-line" />
        {extras.map((n) => <NavLink key={n.to} to={n.to} className={linkCls}><Icon name={n.icon} />{t(n.label)}</NavLink>)}
        <div className="mt-auto grid gap-2 pt-4">
          <div className="px-2 text-xs text-muted"><div className="truncate font-medium text-fg">{me?.name || me?.email}</div><div className="truncate">{me?.email}</div></div>
          <LangToggle className="self-start" />
          <div className="flex gap-2"><Button small onClick={() => setPw(true)}>{t('Cambia password')}</Button><Button small onClick={logout}>{t('Esci')}</Button></div>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="no-print sticky top-0 z-30 flex items-center justify-between border-b border-line bg-bg/90 px-4 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] backdrop-blur md:hidden">
          <div className="flex items-center gap-2 font-serif text-lg"><img src="/favicon.svg" alt="" width={24} height={24} />InventoryOne</div>
          <LangToggle />
        </header>
        <main className="mx-auto w-full max-w-6xl px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-4 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] md:px-8 md:pb-10 md:pt-6">
          <InstallTip />
          <Outlet />
        </main>
      </div>

      {/* barra in basso (telefono) */}
      <nav aria-label={t('Menu')} className="no-print fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-panel/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        {MAIN.map((n) => (
          <NavLink key={n.to} to={n.to} end={'end' in n} className={({ isActive }) => cn('flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px]', isActive ? 'font-semibold text-fg' : 'text-muted')}>
            <Icon name={n.icon} />{t(n.short)}
          </NavLink>
        ))}
        <button type="button" onClick={() => setMore(true)} className="flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] text-muted"><Icon name="more" />{t('Altro')}</button>
      </nav>

      <Modal open={more} onClose={() => setMore(false)} title={t('Altro')}>
        <div className="grid gap-1">
          {extras.map((n) => (
            <NavLink key={n.to} to={n.to} onClick={() => setMore(false)} className={linkCls}><Icon name={n.icon} />{t(n.label)}</NavLink>
          ))}
          <button type="button" onClick={() => { setMore(false); setPw(true); }} className="flex items-center gap-3 rounded-lg px-3 py-3 text-left text-sm text-muted hover:bg-fg/5"><Icon name="lock" />{t('Cambia password')}</button>
          <button type="button" onClick={logout} className="flex items-center gap-3 rounded-lg px-3 py-3 text-left text-sm text-muted hover:bg-fg/5"><Icon name="back" />{t('Esci')}</button>
          <p className="mt-2 px-3 text-xs text-muted">{me?.email} · {t(me?.role === 'admin' ? 'Amministratore' : me?.role === 'tecnico' ? 'Tecnico' : 'Sola lettura')}</p>
        </div>
      </Modal>
      <PasswordModal open={pw} onClose={() => setPw(false)} />
    </div>
  );
}
