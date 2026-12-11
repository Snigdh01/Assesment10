const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

export type UserRole =
  | 'dispatcher'
  | 'driver'
  | 'warehouse_operator'
  | 'customer'
  | 'fleet_administrator';

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  user: {
    userId: string;
    tenantId: string;
    email: string;
    role: UserRole;
    fullName: string;
  };
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const DEMO_ACCOUNTS: Array<{ label: string; email: string; role: UserRole; badge: string }> = [
  { label: 'Dispatcher', email: 'dispatcher@routesphere.io', role: 'dispatcher', badge: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30' },
  { label: 'Driver', email: 'driver1@routesphere.io', role: 'driver', badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
  { label: 'Warehouse', email: 'warehouse@routesphere.io', role: 'warehouse_operator', badge: 'bg-violet-500/20 text-violet-300 border-violet-500/30' },
  { label: 'Customer', email: 'customer@routesphere.io', role: 'customer', badge: 'bg-amber-500/20 text-amber-300 border-amber-500/30' },
  { label: 'Fleet Admin', email: 'admin@routesphere.io', role: 'fleet_administrator', badge: 'bg-rose-500/20 text-rose-300 border-rose-500/30' },
];
