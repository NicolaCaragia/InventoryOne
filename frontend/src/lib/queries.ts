import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { del, get, patch, post } from './api';
import type {
  ActivityRow, Asset, AssetEvent, AssetList, AssetStatus, AssetSummary, AuditRow, CatalogItem, ClientRow, HostRow, InstallRow, Me, Technician, UserRow,
} from './types';

// ---------- letture ----------
export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => get<Me>('/api/auth/me'), retry: false, staleTime: 5 * 60_000 });
export const useInventory = () => useQuery({ queryKey: ['inventory'], queryFn: () => get<InstallRow[]>('/api/datasets/inventory') });
export const useHosts = () => useQuery({ queryKey: ['hosts'], queryFn: () => get<HostRow[]>('/api/datasets/hosts') });
export const useClients = () => useQuery({ queryKey: ['clients'], queryFn: () => get<ClientRow[]>('/api/clients') });
export const useCatalog = () => useQuery({ queryKey: ['catalog'], queryFn: () => get<CatalogItem[]>('/api/catalog') });
export const useTechnicians = () => useQuery({ queryKey: ['technicians'], queryFn: () => get<Technician[]>('/api/technicians') });
export const useActivities = (code: string) => useQuery({ queryKey: ['activities', code], queryFn: () => get<ActivityRow[]>('/api/activities?client=' + encodeURIComponent(code)), enabled: !!code });

export interface AssetFilters { q: string; status: string; vendor: string; client: string; warranty: boolean }
export const assetQuery = (f: AssetFilters, extra: Record<string, string> = {}) => {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set('q', f.q.trim());
  if (f.status) p.set('status', f.status);
  if (f.vendor) p.set('vendor', f.vendor);
  if (f.client) p.set('client', f.client);
  if (f.warranty) p.set('warranty_within', '90');
  Object.entries(extra).forEach(([k, v]) => p.set(k, v));
  return p.toString();
};
export const useAssets = (f: AssetFilters) => useQuery({ queryKey: ['assets', f], queryFn: () => get<AssetList>('/api/assets?' + assetQuery(f, { limit: '500' })), placeholderData: keepPreviousData });
export const useAssetSummary = () => useQuery({ queryKey: ['assetSummary'], queryFn: () => get<AssetSummary>('/api/assets/summary') });
export const useAssetVendors = () => useQuery({ queryKey: ['assetVendors'], queryFn: () => get<string[]>('/api/assets/vendors') });
export const useAsset = (tag: string) => useQuery({ queryKey: ['asset', tag], queryFn: () => get<Asset>('/api/assets/' + encodeURIComponent(tag)), retry: false });
export const useAssetEvents = (tag: string) => useQuery({ queryKey: ['assetEvents', tag], queryFn: () => get<AssetEvent[]>('/api/assets/' + encodeURIComponent(tag) + '/events') });
export const useUsers = (enabled: boolean) => useQuery({ queryKey: ['users'], queryFn: () => get<UserRow[]>('/api/users'), enabled });
export const useAudit = (enabled: boolean) => useQuery({ queryKey: ['audit'], queryFn: () => get<AuditRow[]>('/api/audit?limit=200'), enabled });

// ---------- scritture: dopo ognuna si ricaricano tutti i dati (sono pochi) ----------
function useWrite<V, R = unknown>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'me' }) });
}

export interface InstallInput { client: string; vendor: string; product: string; version: string; server: string; tipo: 'HW' | 'VM'; host?: string; runs_on?: string; cluster?: string }

export const useCreateClient = () => useWrite((v: { code: string; name: string; technician: string }) => post<ClientRow>('/api/clients', v));
export const useClientAction = () => useWrite((v: { code: string; action: 'dismiss' | 'restore' | 'delete' }) => (v.action === 'delete' ? del('/api/clients/' + v.code) : post('/api/clients/' + v.code + '/' + v.action)));

export const useCreateInstall = () => useWrite((v: InstallInput) => post<InstallRow>('/api/installations', v));
export const useEditInstall = () => useWrite((v: { id: string; server: string; tipo: string; product: string; version: string }) => patch<InstallRow>('/api/installations/' + v.id, { server: v.server, tipo: v.tipo, product: v.product, version: v.version }));
export const useInstallAction = () => useWrite((v: { id: string; action: 'dismiss' | 'restore' | 'delete' }) => (v.action === 'delete' ? del('/api/installations/' + v.id) : post('/api/installations/' + v.id + '/' + v.action)));

export const useCreateHost = () => useWrite((v: { client: string; host: string; ilo: string }) => post<HostRow>('/api/hosts', v));
export const useEditHost = () => useWrite((v: { id: string; host: string; ilo: string }) => patch<HostRow>('/api/hosts/' + v.id, { host: v.host, ilo: v.ilo }));
export const useHostAction = () => useWrite((v: { id: string; action: 'dismiss' | 'restore' | 'delete' }) => (v.action === 'delete' ? del('/api/hosts/' + v.id) : post('/api/hosts/' + v.id + '/' + v.action)));

export const useCreateActivity = () => useWrite((v: { client: string; first: string; last: string; desc: string; date: string; link: string }) => post<ActivityRow>('/api/activities', v));

export const useAddCatalog = () => useWrite((v: { vendor: string; kind: 'asset' | 'fw'; name: string }) => post<CatalogItem>('/api/catalog', v));
export const useDelCatalog = () => useWrite((id: string) => del('/api/catalog/' + id));

export interface AssetInput { vendor: string; model: string; serial: string; location: string; purchase_date: string | null; warranty_end: string | null; notes: string; client?: string | null }
export const useCreateAsset = () => useWrite((v: AssetInput) => post<Asset>('/api/assets', v));
export const useEditAsset = () => useWrite((v: { id: number } & Omit<AssetInput, 'client'>) => { const { id, ...b } = v; return patch<Asset>('/api/assets/' + id, b); });
export const useAssetStatus = () => useWrite((v: { id: number; to: AssetStatus; client?: string | null; note?: string }) => post<Asset>('/api/assets/' + v.id + '/status', { to: v.to, client: v.client ?? null, note: v.note ?? '' }));
export const useDeleteAsset = () => useWrite((id: number) => del('/api/assets/' + id));

export const useCreateUser = () => useWrite((v: { email: string; name: string; role: string; password: string }) => post<UserRow>('/api/users', v));
export const usePatchUser = () => useWrite((v: { id: number; role?: string; active?: boolean; password?: string }) => { const { id, ...b } = v; return patch<UserRow>('/api/users/' + id, b); });
export const useAddTechnician = () => useWrite((name: string) => post<Technician>('/api/technicians', { name }));
export const useChangePassword = () => useMutation({ mutationFn: (v: { current: string; new: string }) => post('/api/auth/password', v) });
