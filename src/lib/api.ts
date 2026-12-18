let inMemoryAuthToken: string | null = null;

export function setAuthToken(token: string | null) {
  inMemoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryAuthToken;
}

const rawApiBase =
  typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_BASE_URL
    ? String((import.meta as any).env.VITE_API_BASE_URL).trim().replace(/\/+$/, '')
    : '';

export function resolveApiUrl(url: string): string {
  if (!url) return url;
  if (/^https?:\/\//i.test(url)) return url;
  if (rawApiBase && url.startsWith('/api')) {
    return `${rawApiBase}${url}`;
  }
  return url;
}

export async function apiFetch<T = any>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'BAZAROOO');
  if (inMemoryAuthToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryAuthToken}`);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(resolveApiUrl(url), {
    ...options,
    headers,
    credentials: 'include',
  });

  const text = await res.text();
  const contentType = res.headers.get('content-type') || '';
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    // Cloudflare Pages SPA fallback can return index.html with HTTP 200 for
    // an unconfigured /api route. Never treat that HTML response as success.
    const preview = text.replace(/\s+/g, ' ').slice(0, 160);
    const error = new Error(
      contentType.includes('text/html')
        ? 'BAZAROOO API is not connected. Configure VITE_API_BASE_URL to the independent BAZAROOO API service.'
        : `The API returned an invalid response (${res.status}): ${preview}`
    ) as Error & { status?: number; code?: string; codes?: string[] };
    error.status = res.status;
    throw error;
  }

  if (!contentType.toLowerCase().includes('application/json') && !contentType.toLowerCase().includes('+json')) {
    const error = new Error(
      'BAZAROOO API returned a non-JSON response. The frontend may be deployed, but its API backend is not connected.'
    ) as Error & { status?: number; code?: string; codes?: string[] };
    error.status = res.status;
    throw error;
  }

  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`) as Error & {
      status?: number;
      code?: string;
      codes?: string[];
    };
    err.status = res.status;
    err.code = data?.code;
    err.codes = data?.codes;
    throw err;
  }

  return data as T;
}
