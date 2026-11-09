import logos from '../lib/logos.json';

const MAP: Record<string, [string, string | null]> = {
  Fortinet: ['fortinet', '#EE3124'], 'Palo Alto': ['paloalto', '#F04E23'], Citrix: ['citrix', null], 'Windows Server': ['windows', '#0078D4'],
  SonicWall: ['sonicwall', '#FF791A'], Veeam: ['veeam', '#00B336'], 'HPE iLO': ['hpe', '#01A982'], 'Broadcom ESXi': ['broadcom', '#E31837'],
  Proxmox: ['proxmox', '#E57000'], 'Hyper-V': ['hyperv', '#0078D4'], Host: ['host', null],
};
const L = logos as Record<string, { viewBox: string; inner: string }>;

/** Logo del vendor (SVG incorporati nell'app, nessuna richiesta di rete). */
export function Logo({ vendor, size = 20, className = '' }: { vendor: string; size?: number; className?: string }) {
  const m = MAP[vendor];
  if (!m || !L[m[0]]) return null;
  const { viewBox, inner } = L[m[0]];
  return (
    <svg viewBox={viewBox} width={size} height={size} aria-hidden="true" className={'inline-block shrink-0 fill-current ' + className}
      style={m[1] ? { color: m[1] } : undefined} dangerouslySetInnerHTML={{ __html: inner }} />
  );
}
