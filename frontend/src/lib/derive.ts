import type { ClientRow, HostRow, InstallRow } from './types';

export const VENDORS = ['Fortinet', 'Palo Alto', 'Citrix', 'Windows Server', 'SonicWall', 'Veeam', 'HPE iLO', 'Broadcom ESXi', 'Proxmox', 'Hyper-V'] as const;
export const INSTALL_VENDORS = VENDORS.filter((v) => v !== 'HPE iLO');
export const ILO = 'HPE iLO';

export const codeOf = (full: string) => full.split('-')[0];
export const nameOf = (full: string) => full.slice(full.indexOf('-') + 1);
export const byVersionDesc = (a: string, b: string) => b.localeCompare(a, 'en', { numeric: true });
export const byVersionAsc = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

/** Riga «virtuale» per l'iLO di un host: nelle statistiche conta come un vendor (HPE iLO). */
export const iloRows = (hosts: HostRow[], techByClient: Map<string, string>): InstallRow[] =>
  hosts.filter((h) => h.ilo).map((h) => ({
    id: 'ilo:' + h.id, client: h.client, vendor: ILO, product: 'ProLiant iLO', version: h.ilo, server: h.host, tipo: 'HW', host: h.host, runs_on: h.host,
    cluster: '', collega: techByClient.get(h.client) ?? '', link_mon: '', link_sp: '', link_pw: '', dismessa: false,
  }));

export interface LiveOptions { includeDismissed?: boolean }

/**
 * Le righe da mostrare: solo ciò che è attivo (installazioni e host di clienti attivi), più le righe iLO degli host.
 * In modalità modifica (includeDismissed) restano anche le installazioni dismesse, così si possono ripristinare o eliminare.
 */
export function liveRows(inv: InstallRow[], hosts: HostRow[], clients: ClientRow[], opt: LiveOptions = {}): InstallRow[] {
  const dismissedClients = new Set(clients.filter((c) => c.status === 'dismesso').map((c) => c.client));
  const tech = new Map(clients.map((c) => [c.client, c.collega]));
  const rows = inv.filter((r) => !dismissedClients.has(r.client) && (opt.includeDismissed || !r.dismessa));
  const activeHosts = hosts.filter((h) => !h.dismessa && !dismissedClients.has(h.client));
  return rows.concat(iloRows(activeHosts, tech));
}
export const liveHosts = (hosts: HostRow[], clients: ClientRow[], includeDismissed = false): HostRow[] => {
  const dismissedClients = new Set(clients.filter((c) => c.status === 'dismesso').map((c) => c.client));
  return hosts.filter((h) => !dismissedClients.has(h.client) && (includeDismissed || !h.dismessa));
};

export interface VersionCount { version: string; count: number }
export interface VendorSummary { vendor: string; total: number; versions: VersionCount[] }

export function countVersions(rows: InstallRow[]): VersionCount[] {
  const m = new Map<string, number>();
  rows.forEach((r) => m.set(r.version, (m.get(r.version) ?? 0) + 1));
  return [...m.entries()].map(([version, count]) => ({ version, count })).sort((a, b) => b.count - a.count || byVersionDesc(a.version, b.version));
}
export function vendorSummaries(rows: InstallRow[], vendors: readonly string[] = VENDORS): VendorSummary[] {
  return vendors.map((vendor) => {
    const own = rows.filter((r) => r.vendor === vendor);
    return { vendor, total: own.length, versions: countVersions(own) };
  });
}

export interface ClientLine { client: string; code: string; name: string; collega: string; installs: number; versions: string[] }
/** Clienti che hanno un vendor (e, se indicata, una certa versione), con quante installazioni e quali versioni. */
export function clientsWith(rows: InstallRow[], vendor: string, version?: string): ClientLine[] {
  const m = new Map<string, ClientLine & { set: Set<string> }>();
  for (const r of rows) {
    if (r.vendor !== vendor || (version && r.version !== version)) continue;
    let e = m.get(r.client);
    if (!e) { e = { client: r.client, code: codeOf(r.client), name: nameOf(r.client), collega: r.collega, installs: 0, versions: [], set: new Set() }; m.set(r.client, e); }
    e.installs += 1; e.set.add(r.version);
  }
  return [...m.values()].map(({ set, ...e }) => ({ ...e, versions: [...set].sort(byVersionDesc) }));
}

export interface DetailFilters { coll: string; client: string; vendor: string; ver: string; tipo: string; q: string }
export const matchDetail = (r: InstallRow, f: DetailFilters, skip?: keyof DetailFilters) => {
  if (skip !== 'coll' && f.coll && r.collega !== f.coll) return false;
  if (skip !== 'client' && f.client && r.client !== f.client) return false;
  if (skip !== 'vendor' && f.vendor && r.vendor !== f.vendor) return false;
  if (skip !== 'ver' && f.ver && r.version !== f.ver) return false;
  if (skip !== 'tipo' && f.tipo && r.tipo !== f.tipo) return false;
  const q = f.q.trim().toLowerCase();
  if (skip !== 'q' && q && ![r.client, r.collega, r.vendor, r.product, r.version, r.server].join(' ').toLowerCase().includes(q)) return false;
  return true;
};
