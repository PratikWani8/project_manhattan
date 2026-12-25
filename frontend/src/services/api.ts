const API_BASE =
  import.meta.env.VITE_API_URL !== undefined
    ? import.meta.env.VITE_API_URL
    : import.meta.env.DEV
      ? 'http://localhost:5000'
      : '';

const TOKEN_KEY = 'threeshots_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string, remember: boolean): void {
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  if (remember) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    sessionStorage.setItem(TOKEN_KEY, token);
  }
}

export function clearStoredToken(): void {
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  status: number;
  details?: unknown;
  isNetworkError: boolean;

  constructor(message: string, status: number, details?: unknown, isNetworkError = false) {
    super(message);
    this.status = status;
    this.details = details;
    this.isNetworkError = isNetworkError;
  }
}

export type ClassifiedErrorKind =
  | 'not_found'
  | 'server_error'
  | 'forbidden'
  | 'unauthorized'
  | 'service_unavailable'
  | 'network_error';

export function classifyErrorKind(err: unknown): ClassifiedErrorKind {
  if (err instanceof ApiError) {
    if (err.isNetworkError || err.status === 0) return 'network_error';
    if (err.status === 401) return 'unauthorized';
    if (err.status === 403) return 'forbidden';
    if (err.status === 404 || err.status === 400) return 'not_found';
    if (err.status === 503) return 'service_unavailable';
    return 'server_error';
  }
  if (err instanceof TypeError) {
    return 'network_error';
  }
  return 'server_error';
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
    });
  } catch {
    throw new ApiError(
      'Unable to reach the ThreeShots server. Check your connection and try again.',
      0,
      undefined,
      true
    );
  }

  const payload = await res.json().catch(() => ({}));

  if (!res.ok) {
    if (res.status === 401 && path !== '/api/auth/login' && path !== '/api/auth/register') {
      clearStoredToken();
    }
    throw new ApiError(
      payload.error || `Request failed (${res.status})`,
      res.status,
      payload.details
    );
  }

  return payload as T;
}

export async function apiUploadFormData<T>(
  path: string,
  formData: FormData,
  onProgress?: (percent: number) => void
): Promise<T> {
  const token = getStoredToken();

  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE}${path}`);
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }

    if (xhr.upload && onProgress) {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          onProgress(Math.round((event.loaded / event.total) * 100));
        }
      };
    }

    xhr.onload = () => {
      let payload: Record<string, unknown> = {};
      try {
        payload = JSON.parse(xhr.responseText || '{}') as Record<string, unknown>;
      } catch {
        payload = {};
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(payload as T);
        return;
      }
      if (xhr.status === 401) {
        clearStoredToken();
      }
      reject(
        new ApiError(
          (typeof payload.error === 'string' && payload.error) ||
            `Upload failed (${xhr.status})`,
          xhr.status,
          payload
        )
      );
    };

    xhr.onerror = () => {
      reject(
        new ApiError(
          'Unable to reach the ThreeShots server. Check your connection and try again.',
          0,
          undefined,
          true
        )
      );
    };

    xhr.send(formData);
  });
}

export { API_BASE };
