export interface AuthUser {
  id: number;
  fullName: string;
  email: string;
  phone: string | null;
  roleId: number;
  roleName: 'ADMIN' | 'PHARMACIST' | 'BILLING_STAFF' | 'STOCK_MANAGER' | string;
  permissions: Record<string, { view: boolean; create: boolean; edit: boolean; delete: boolean }>;
}

let inMemoryToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function registerUnauthorizedHandler(cb: () => void): void {
  onUnauthorizedCallback = cb;
}

export async function apiRequest<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, { ...options, headers });
  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text || 'Invalid server response' };
  }

  if (!res.ok) {
    if (res.status === 401 && inMemoryToken && onUnauthorizedCallback) {
      inMemoryToken = null;
      onUnauthorizedCallback();
    }
    throw new Error(data?.error || `Request failed (${res.status})`);
  }

  return data as T;
}

export function hasModuleAccess(user: AuthUser | null, module: string, action: 'view' | 'create' | 'edit' | 'delete' = 'view'): boolean {
  if (!user) return false;
  if (user.roleName === 'ADMIN') return true;
  return Boolean(user.permissions[module]?.[action]);
}
