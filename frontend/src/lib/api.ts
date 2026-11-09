export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

const csrf = () => {
  const m = document.cookie.match(/(?:^|;\s*)csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : '';
};

type Listener = () => void;
const unauthorized = new Set<Listener>();
/** Chiamata quando il server risponde 401 (sessione scaduta): l'app torna alla pagina di accesso. */
export const onUnauthorized = (fn: Listener) => { unauthorized.add(fn); return () => { unauthorized.delete(fn); }; };

export async function api<T = unknown>(method: string, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['X-CSRF-Token'] = csrf();
  let r: Response;
  try {
    r = await fetch(url, { method, headers, credentials: 'same-origin', body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError('Server non raggiungibile: controlla la connessione.', 0);
  }
  if (r.status === 401 && !url.startsWith('/api/auth/login') && !url.startsWith('/api/auth/me')) unauthorized.forEach((f) => f());
  if (!r.ok) {
    let msg = r.statusText || 'Errore';
    try {
      const j = await r.json();
      msg = typeof j.detail === 'string' ? j.detail : Array.isArray(j.detail) ? j.detail.map((d: { msg?: string }) => d.msg).join('; ') : msg;
    } catch { /* senza corpo */ }
    throw new ApiError(msg, r.status);
  }
  if (r.status === 204) return undefined as T;
  return (r.headers.get('content-type') ?? '').includes('json') ? ((await r.json()) as T) : ((await r.text()) as T);
}
export const get = <T,>(url: string) => api<T>('GET', url);
export const post = <T,>(url: string, body?: unknown) => api<T>('POST', url, body ?? {});
export const patch = <T,>(url: string, body: unknown) => api<T>('PATCH', url, body);
export const del = (url: string) => api<void>('DELETE', url);
