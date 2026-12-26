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

const sha256 = async (text: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((byte) => byte.toString(16).padStart(2, '0')).join('');

async function request<T>(method: string, path: string, body?: unknown, signed = false): Promise<T> {
  const text = body !== undefined ? JSON.stringify(body) : undefined;
  const headers = {
    ...(text !== undefined && { 'content-type': 'application/json' }),
    ...(signed && { 'x-amz-content-sha256': await sha256(text ?? '') }),
    ...(await authHeaders()),
  };
  let res: Response;
  try {
    res = await fetch(API_URL + path, { method, headers, body: text });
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
  /** To the public API. CloudFront signs what it passes on, and AWS wants the hash of the body from the browser. */
  postSigned: <T>(path: string, body: unknown) => request<T>('POST', path, body, true),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
};
