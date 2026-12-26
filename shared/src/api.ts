// One HTTP client for both apps. The admin console's auth layer registers how to sign each request.
const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

type HeaderProvider = () => Promise<Record<string, string>>;
let authHeaders: HeaderProvider = async () => ({});
export function setAuthHeaderProvider(provider: HeaderProvider) {
  authHeaders = provider;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers = { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(await authHeaders()) };
  let res: Response;
  try {
    res = await fetch(API_URL + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError('Cannot reach the dashboard. Check your connection and try again.', 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || data.message || 'Request failed.', res.status);
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
};
