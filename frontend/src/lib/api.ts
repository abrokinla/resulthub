export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'
).replace(/\/+$/, '');

const API_PREFIX = `${API_BASE_URL}/api/v1`;
const TOKEN_KEY = 'resulthub_token';
const REFRESH_KEY = 'resulthub_refresh';

export class ApiError extends Error {
  status: number;
  data: unknown;

  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (typeof window === 'undefined') return;
  if (token) window.localStorage.setItem(TOKEN_KEY, token);
  else window.localStorage.removeItem(TOKEN_KEY);
}

export function getRefreshToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(REFRESH_KEY);
}

export function setRefreshToken(token: string | null) {
  if (typeof window === 'undefined') return;
  if (token) window.localStorage.setItem(REFRESH_KEY, token);
  else window.localStorage.removeItem(REFRESH_KEY);
}

export function setTokens(access: string, refresh?: string | null) {
  setToken(access);
  if (refresh) setRefreshToken(refresh);
}

export function clearTokens() {
  setToken(null);
  setRefreshToken(null);
}

let refreshPromise: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  const refresh = getRefreshToken();
  if (!refresh) return null;
  refreshPromise = (async () => {
    let response: Response;
    try {
      response = await fetch(`${API_PREFIX}/auth/refresh/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ refresh }),
      });
    } catch {
      throw new ApiError('Cannot reach the server. Check your connection and try again.', 0);
    }
    if (response.status === 401 || response.status === 403 || response.status === 400) {
      clearTokens();
      return null;
    }
    if (!response.ok) return null;
    const data = (await response.json().catch(() => null)) as
      | { access?: string; refresh?: string }
      | null;
    if (!data?.access) {
      clearTokens();
      return null;
    }
    setTokens(data.access, data.refresh || null);
    return data.access;
  })().finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}

export function extractErrorMessage(data: unknown, fallback: string): string {
  if (data == null) return fallback;
  if (typeof data === 'string') return data || fallback;
  if (Array.isArray(data)) {
    const messages = data.map((item) => extractErrorMessage(item, '')).filter(Boolean);
    return messages.join(' ') || fallback;
  }
  if (typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    if (typeof obj.error === 'string') return obj.error;
    if (typeof obj.detail === 'string') return obj.detail;
    const messages: string[] = [];
    for (const [key, value] of Object.entries(obj)) {
      const text = extractErrorMessage(value, '');
      if (!text) continue;
      messages.push(key === 'non_field_errors' || key === 'detail' || key === 'error' ? text : `${key}: ${text}`);
    }
    return messages.join(' | ') || fallback;
  }
  return fallback;
}

type RequestOptions = {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  auth?: boolean;
};

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return executeRequest<T>(path, options, true);
}

async function executeRequest<T>(
  path: string,
  options: RequestOptions,
  allowRefresh: boolean,
): Promise<T> {
  const { method = 'GET', body, headers = {}, auth = true } = options;
  const finalHeaders: Record<string, string> = { Accept: 'application/json', ...headers };
  if (auth) {
    const token = getToken();
    if (token) finalHeaders.Authorization = `Bearer ${token}`;
  }
  let payload: BodyInit | undefined;
  if (body instanceof FormData) {
    payload = body;
  } else if (body !== undefined && body !== null) {
    finalHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(`${API_PREFIX}${path}`, {
      method,
      headers: finalHeaders,
      body: payload,
    });
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0);
  }

  if (response.status === 401 && auth && allowRefresh) {
    const token = await refreshAccessToken();
    if (token) return executeRequest<T>(path, options, false);
  }

  if (response.status === 204) return undefined as T;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new ApiError(extractErrorMessage(data, response.statusText || 'Request failed'), response.status, data);
    }
    return data as T;
  }
  const text = await response.text();
  if (!response.ok) {
    throw new ApiError(text || response.statusText || 'Request failed', response.status);
  }
  return text as unknown as T;
}

export function qs(params: Record<string, string | number | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '') continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

function filenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(header);
  return match ? decodeURIComponent(match[1]) : fallback;
}

export async function downloadFile(path: string, fallbackName: string): Promise<void> {
  async function fetchWithAuth(allowRefresh: boolean): Promise<Response> {
    const headers: Record<string, string> = {};
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    let response: Response;
    try {
      response = await fetch(`${API_PREFIX}${path}`, { headers });
    } catch {
      throw new ApiError('Cannot reach the server. Check your connection and try again.', 0);
    }
    if (response.status === 401 && allowRefresh) {
      const refreshed = await refreshAccessToken();
      if (refreshed) return fetchWithAuth(false);
    }
    return response;
  }
  const response = await fetchWithAuth(true);
  if (!response.ok) {
    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      // ignore
    }
    throw new ApiError(extractErrorMessage(data, 'Download failed'), response.status, data);
  }
  const blob = await response.blob();
  const filename = filenameFromDisposition(response.headers.get('content-disposition'), fallbackName);
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body }),
  put: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PUT', body }),
  delete: <T = void>(path: string) => request<T>(path, { method: 'DELETE' }),
};

export async function publicPost<T>(path: string, body?: unknown): Promise<T> {
  return request<T>(path, { method: 'POST', body, auth: false });
}
