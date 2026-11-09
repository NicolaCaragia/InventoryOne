import { useState } from 'react';
import { Button } from './ui';
import { Icon } from './Icon';
import { useT } from '../i18n';
import { makeXlsx, saveXlsx } from '../lib/xlsx';

/** Esporta le righe mostrate in un file Excel. */
export function ExportButton({ filename, sheet, header, rows }: { filename: string; sheet: string; header: string[]; rows: (string | number)[][] }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  return (
    <Button small disabled={busy || !rows.length} onClick={async () => { setBusy(true); try { await saveXlsx(filename, makeXlsx(sheet, header, rows)); } finally { setBusy(false); } }}>
      <Icon name="download" size={14} />{t('Esporta in Excel')}
    </Button>
  );
}
export const today = () => new Date().toISOString().slice(0, 10);
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
