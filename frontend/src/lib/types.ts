export type Role = 'admin' | 'tecnico' | 'lettura';
export interface Me { id: number; email: string; name: string; role: Role; canEdit: boolean; isAdmin: boolean }

export interface InstallRow {
  id: string; client: string; vendor: string; product: string; version: string; server: string;
  tipo: 'HW' | 'VM'; host: string; runs_on: string; cluster: string; collega: string;
  link_mon: string; link_sp: string; link_pw: string; dismessa: boolean;
}
export interface HostRow { id: string; client: string; host: string; ilo: string; dismessa: boolean }
export interface ClientRow {
  code: string; name: string; client: string; collega: string; status: 'attivo' | 'dismesso';
  link_mon: string; link_sp: string; link_pw: string;
}
export interface ActivityRow { id: string; client: string; first: string; last: string; desc: string; date: string; link: string; createdAt: number }
export interface CatalogItem { id: string; vendor: string; kind: 'asset' | 'fw'; name: string; builtin: boolean }
export interface Technician { id: number; name: string }

export type AssetStatus = 'magazzino' | 'in_uso' | 'in_riparazione' | 'dismesso';
export interface Asset {
  id: number; tag: string; vendor: string; model: string; serial: string; status: AssetStatus; statusLabel: string;
  client: { code: string; name: string; full: string } | null; location: string;
  purchase_date: string | null; warranty_end: string | null; warranty_days: number | null; notes: string;
  created_at: string; updated_at: string;
}
export interface AssetList { total: number; items: Asset[] }
export interface AssetSummary { byStatus: Record<AssetStatus, number>; total: number; warrantySoon: number }
export interface AssetEvent { at: string; user: string; action: string; from: string; to: string; client: string; note: string }
export interface UserRow { id: number; email: string; name: string; role: Role; active: boolean; provider: string; lastLogin: string | null }
export interface AuditRow { at: string; user: string; action: string; entity: string; id: string; detail: string }
