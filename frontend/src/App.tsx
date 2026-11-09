import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Layout } from './components/Layout';
import { Spinner, Button, Empty } from './components/ui';
import { useI18n } from './i18n';
import { onUnauthorized, ApiError } from './lib/api';
import { useMe } from './lib/queries';
import Login from './pages/Login';

const Overview = lazy(() => import('./pages/Overview'));
const VendorClients = lazy(() => import('./pages/VendorClients'));
const Detailed = lazy(() => import('./pages/Detailed'));
const Clients = lazy(() => import('./pages/Clients'));
const ClientDetail = lazy(() => import('./pages/ClientDetail'));
const ClientVendor = lazy(() => import('./pages/ClientVendor'));
const Assets = lazy(() => import('./pages/Assets'));
const AssetDetail = lazy(() => import('./pages/AssetDetail'));
const Catalog = lazy(() => import('./pages/Catalog'));
const Users = lazy(() => import('./pages/Users'));

/** Mostra l'app solo se c'è una sessione valida; altrimenti porta alla pagina di accesso. */
function RequireAuth({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const loc = useLocation();
  const { data, error, isPending, refetch } = useMe();
  if (isPending) return <Spinner />;
  if (error && (error as ApiError).status === 401) return <Navigate to={'/login?next=' + encodeURIComponent(loc.pathname + loc.search)} replace />;
  if (error || !data) return <div className="grid min-h-dvh place-items-center p-6 text-center"><div><Empty>{t('Server non raggiungibile: controlla la connessione.')}</Empty><Button onClick={() => refetch()}>{t('Riprova')}</Button></div></div>;
  return <>{children}</>;
}

export default function App() {
  const qc = useQueryClient();
  // se una chiamata risponde 401 (sessione scaduta) si riparte dall'accesso
  useEffect(() => onUnauthorized(() => { qc.setQueryData(['me'], undefined); qc.invalidateQueries({ queryKey: ['me'] }); }), [qc]);
  const { t } = useI18n();
  return (
    <Suspense fallback={<Spinner />}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route element={<RequireAuth><Layout /></RequireAuth>}>
          <Route index element={<Overview />} />
          <Route path="vendor/:vendor" element={<VendorClients />} />
          <Route path="dettagliata" element={<Detailed />} />
          <Route path="clienti" element={<Clients />} />
          <Route path="clienti/:code" element={<ClientDetail />} />
          <Route path="clienti/:code/v/:vendor" element={<ClientVendor />} />
          <Route path="asset" element={<Assets />} />
          <Route path="asset/:tag" element={<AssetDetail />} />
          <Route path="catalogo" element={<Catalog />} />
          <Route path="utenti" element={<Users />} />
          <Route path="*" element={<Empty>{t('Pagina non trovata.')}</Empty>} />
        </Route>
      </Routes>
    </Suspense>
  );
}
