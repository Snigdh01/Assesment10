'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  Box,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  Navigation,
  Package,
  Plus,
  Search,
  Shield,
  Truck,
  Warehouse,
  Wrench,
} from 'lucide-react';
import { apiFetch, AuthSession, DEMO_ACCOUNTS, UserRole } from '@/lib/api';
import { LiveFleetMap } from './LiveFleetMap';
import { AiCopilotPanel } from './AiCopilotPanel';

interface Shipment {
  id: string;
  trackingNumber: string;
  originWarehouseId: string;
  originAddress: string;
  destinationAddress: string;
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  weightKg: number;
  status: string;
  priority: string;
  etaMinutes: number | null;
  assignedDriverId: string | null;
  assignedVehicleId: string | null;
}

interface Vehicle {
  id: string;
  plateNumber: string;
  model: string;
  capacityKg: number;
  status: string;
  fuelLevelPct: number;
  odometerKm: number;
}

interface WarehouseItem {
  id: string;
  code: string;
  name: string;
  city: string;
  capacityPallets: number;
  activeDocks: number;
}

interface MaintenanceItem {
  id: string;
  vehicleId: string;
  maintenanceType: string;
  description: string;
  status: string;
  costUsd: number;
}

type TabKey = 'dispatch' | 'driver' | 'warehouse' | 'customer' | 'fleet';

const STATUS_BADGE: Record<string, string> = {
  CREATED: 'bg-slate-700/60 text-slate-200 border-slate-600',
  STAGED: 'bg-violet-500/20 text-violet-300 border-violet-500/30',
  ASSIGNED: 'bg-blue-500/20 text-blue-300 border-blue-500/30',
  IN_TRANSIT: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30',
  DELAYED: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  DELIVERED: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  CANCELLED: 'bg-rose-500/20 text-rose-300 border-rose-500/30',
};

export function RouteSphereDashboard() {
  const qc = useQueryClient();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('dispatch');
  const [authError, setAuthError] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<string | null>(null);

  // Forms
  const [newOrigin, setNewOrigin] = useState('Pier 70, San Francisco, CA');
  const [newDest, setNewDest] = useState('2500 El Camino Real, Palo Alto, CA');
  const [newWeight, setNewWeight] = useState(420);
  const [trackQuery, setTrackQuery] = useState('RS-2026-1001');
  const [trackResult, setTrackResult] = useState<Record<string, unknown> | null>(null);
  const [podRecipient, setPodRecipient] = useState('');
  const [podShipmentId, setPodShipmentId] = useState('shp-1001');

  const token = session?.accessToken ?? null;
  const role: UserRole = session?.user.role ?? 'customer';

  async function loginDemo(email: string, defaultTab: TabKey) {
    setAuthError(null);
    try {
      const res = await apiFetch<AuthSession>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password: 'Password123!' }),
      });
      setSession(res);
      setActiveTab(defaultTab);
      qc.invalidateQueries();
    } catch (err) {
      setAuthError((err as Error).message);
    }
  }

  const shipmentsQuery = useQuery({
    queryKey: ['shipments', token],
    queryFn: () => apiFetch<{ items: Shipment[] }>('/shipments', {}, token),
    enabled: !!token,
  });

  const positionsQuery = useQuery({
    queryKey: ['positions', token],
    queryFn: () =>
      apiFetch<{
        positions: Array<{ shipmentId: string; vehicleId: string; lat: number; lng: number; speedKmh: number; lastRecordedAt: string }>;
        historyCount: number;
        lateEventsCount: number;
      }>('/tracking/positions', {}, token),
    enabled: !!token && role !== 'customer',
  });

  const vehiclesQuery = useQuery({
    queryKey: ['vehicles', token],
    queryFn: () => apiFetch<{ items: Vehicle[] }>('/fleet/vehicles', {}, token),
    enabled: !!token && role !== 'customer',
  });

  const warehousesQuery = useQuery({
    queryKey: ['warehouses', token],
    queryFn: () => apiFetch<{ items: WarehouseItem[] }>('/warehouses', {}, token),
    enabled: !!token,
  });

  const analyticsQuery = useQuery({
    queryKey: ['analytics', token],
    queryFn: () =>
      apiFetch<{
        totalShipments: number;
        inTransit: number;
        delayed: number;
        delivered: number;
        onTimeRatePct: number;
        activeVehicles: number;
        gpsEventsTotal: number;
        lateGpsEvents: number;
      }>('/analytics/overview', {}, token),
    enabled: !!token && ['dispatcher', 'fleet_administrator', 'warehouse_operator'].includes(role),
  });

  const maintenanceQuery = useQuery({
    queryKey: ['maintenance', token],
    queryFn: () => apiFetch<{ items: MaintenanceItem[] }>('/maintenance', {}, token),
    enabled: !!token && ['dispatcher', 'fleet_administrator'].includes(role),
  });

  async function createShipment(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    const created = await apiFetch<Shipment>(
      '/shipments',
      {
        method: 'POST',
        body: JSON.stringify({
          originWarehouseId: 'wh-sf',
          originAddress: newOrigin,
          destinationAddress: newDest,
          weightKg: Number(newWeight),
          priority: 'EXPRESS',
        }),
      },
      token
    );
    setActionBanner(`Created shipment ${created.trackingNumber}`);
    qc.invalidateQueries({ queryKey: ['shipments'] });
  }

  async function dispatchShipment(shipmentId: string) {
    if (!token) return;
    try {
      await apiFetch(
        '/dispatch/assign',
        {
          method: 'POST',
          body: JSON.stringify({
            shipmentId,
            driverId: 'drv-3',
            vehicleId: 'veh-103',
            idempotencyKey: `ui-disp-${shipmentId}-${Date.now()}`,
          }),
        },
        token
      );
      setActionBanner(`Dispatched ${shipmentId} to Devon Brooks (RS-3319-CA)`);
      qc.invalidateQueries();
    } catch (err) {
      setActionBanner(`Dispatch error: ${(err as Error).message}`);
    }
  }

  async function sendGpsPing(isOutOfOrder: boolean) {
    if (!token) return;
    const ts = isOutOfOrder
      ? new Date(Date.now() - 3600_000).toISOString()
      : new Date().toISOString();
    const res = await apiFetch<{ status: string; latestPositionUpdated: boolean }>(
      '/tracking/gps',
      {
        method: 'POST',
        body: JSON.stringify({
          eventId: `evt-ui-${Date.now()}`,
          shipmentId: 'shp-1001',
          vehicleId: 'veh-101',
          lat: 37.48 + Math.random() * 0.04,
          lng: -122.25 + Math.random() * 0.04,
          speedKmh: 68,
          headingDeg: 145,
          recordedAt: ts,
        }),
      },
      token
    );
    setActionBanner(`GPS Ping: ${res.status} (latest_updated=${res.latestPositionUpdated})`);
    qc.invalidateQueries({ queryKey: ['positions'] });
    qc.invalidateQueries({ queryKey: ['analytics'] });
  }

  async function submitPod(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !podRecipient.trim()) return;
    await apiFetch(
      '/delivery-proof',
      {
        method: 'POST',
        body: JSON.stringify({
          shipmentId: podShipmentId,
          recipientName: podRecipient.trim(),
          signatureData: `sig-${podRecipient.trim()}-${Date.now()}`,
          notes: 'Delivered via RouteSphere Driver Console',
        }),
      },
      token
    );
    setPodRecipient('');
    setActionBanner(`Proof of Delivery captured for ${podShipmentId}`);
    qc.invalidateQueries();
  }

  async function lookupTracking(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiFetch<Record<string, unknown>>(`/tracking/public/${trackQuery.trim()}`);
      setTrackResult(res);
    } catch (err) {
      setTrackResult({ error: (err as Error).message });
    }
  }

  async function toggleIncident(notificationOutage: boolean) {
    if (!token) return;
    await apiFetch('/incidents/simulate', { method: 'POST', body: JSON.stringify({ notificationOutage }) }, token);
    setActionBanner(notificationOutage ? 'Incident Simulated: Notification Provider 503 Outage' : 'Incident Resolved: Notification Provider Restored');
  }

  const shipments = shipmentsQuery.data?.items ?? [];
  const positions = positionsQuery.data?.positions ?? [];
  const vehicles = vehiclesQuery.data?.items ?? [];
  const warehouses = warehousesQuery.data?.items ?? [];
  const analytics = analyticsQuery.data;

  if (!session) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-cyan-950/40 via-slate-950 to-slate-950">
        <div className="glass-panel max-w-2xl w-full rounded-3xl p-8 space-y-6">
          <div className="flex items-center gap-3">
            <div className="p-3 rounded-2xl bg-cyan-500/20 border border-cyan-400/30 text-cyan-300">
              <Compass className="w-7 h-7" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-white">RouteSphere Command Center</h1>
              <p className="text-sm text-slate-400">Fleet, Shipment, Dispatch & Real-Time Delivery Tracking Platform</p>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-3">
            {DEMO_ACCOUNTS.map((acc) => {
              const tabMap: Record<UserRole, TabKey> = {
                dispatcher: 'dispatch',
                driver: 'driver',
                warehouse_operator: 'warehouse',
                customer: 'customer',
                fleet_administrator: 'fleet',
              };
              return (
                <button
                  key={acc.email}
                  onClick={() => loginDemo(acc.email, tabMap[acc.role])}
                  className="p-4 rounded-2xl bg-slate-900/80 hover:bg-slate-800/80 border border-slate-800 hover:border-cyan-500/40 text-left transition group"
                >
                  <span className={`inline-block text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full border mb-2 ${acc.badge}`}>
                    {acc.label}
                  </span>
                  <div className="text-sm font-medium text-slate-100 group-hover:text-cyan-300 transition">
                    Enter as {acc.label}
                  </div>
                  <div className="text-xs text-slate-500 truncate">{acc.email}</div>
                </button>
              );
            })}
          </div>

          {authError && (
            <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-xs text-rose-200">
              {authError} — Ensure the API server is running on port 4000.
            </div>
          )}

          <div className="pt-4 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
            <span>Unified 15-Assessment Capstone + AI Extensions</span>
            <span className="font-mono text-cyan-400">JWT RBAC • Out-of-Order GPS Safe</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-cyan-950/25 via-slate-950 to-slate-950 text-slate-100">
      {/* Top Command Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/85 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-cyan-500/20 border border-cyan-500/30 text-cyan-300">
              <Compass className="w-5 h-5" />
            </div>
            <div>
              <span className="font-bold tracking-tight text-white">RouteSphere</span>
              <span className="ml-2 text-xs px-2 py-0.5 rounded-full bg-slate-800 text-cyan-300 border border-slate-700 font-mono">
                {session.user.role}
              </span>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-1 bg-slate-900/80 p-1 rounded-xl border border-slate-800">
            {(['dispatch', 'driver', 'warehouse', 'customer', 'fleet'] as TabKey[]).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition ${
                  activeTab === tab
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/30'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-400 hidden sm:inline">{session.user.fullName}</span>
            <button
              onClick={() => setSession(null)}
              className="text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
            >
              Switch Role
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {actionBanner && (
          <div className="p-3 rounded-xl bg-cyan-950/50 border border-cyan-500/30 text-xs text-cyan-200 flex items-center justify-between">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-cyan-400" /> {actionBanner}
            </span>
            <button onClick={() => setActionBanner(null)} className="text-slate-400 hover:text-white">
              Dismiss
            </button>
          </div>
        )}

        {/* KPI Strip */}
        {analytics && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="glass-panel rounded-2xl p-4">
              <div className="text-xs text-slate-400 flex items-center gap-1.5">
                <Package className="w-4 h-4 text-cyan-400" /> Active Shipments
              </div>
              <div className="text-2xl font-bold mt-1 text-white">{analytics.totalShipments}</div>
              <div className="text-[11px] text-cyan-300/80 mt-0.5">{analytics.inTransit} in transit</div>
            </div>
            <div className="glass-panel rounded-2xl p-4">
              <div className="text-xs text-slate-400 flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-emerald-400" /> On-Time SLA
              </div>
              <div className="text-2xl font-bold mt-1 text-emerald-300">{analytics.onTimeRatePct}%</div>
              <div className="text-[11px] text-slate-400 mt-0.5">{analytics.delayed} delayed</div>
            </div>
            <div className="glass-panel rounded-2xl p-4">
              <div className="text-xs text-slate-400 flex items-center gap-1.5">
                <Navigation className="w-4 h-4 text-violet-400" /> GPS Telemetry
              </div>
              <div className="text-2xl font-bold mt-1 text-white">{analytics.gpsEventsTotal}</div>
              <div className="text-[11px] text-amber-300/90 mt-0.5">{analytics.lateGpsEvents} out-of-order preserved</div>
            </div>
            <div className="glass-panel rounded-2xl p-4">
              <div className="text-xs text-slate-400 flex items-center gap-1.5">
                <Truck className="w-4 h-4 text-sky-400" /> Fleet Utilization
              </div>
              <div className="text-2xl font-bold mt-1 text-white">{analytics.activeVehicles} / {vehicles.length}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">Active vehicles on road</div>
            </div>
          </div>
        )}

        <div className="grid lg:grid-cols-3 gap-6">
          {/* Main Left 2-Column Workspace */}
          <div className="lg:col-span-2 space-y-6">
            {activeTab === 'dispatch' && (
              <>
                <LiveFleetMap shipments={shipments} positions={positions} />

                <div className="glass-panel rounded-2xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
                      Shipment Orders & Dispatch Queue
                    </h2>
                    <form onSubmit={createShipment} className="flex flex-wrap gap-2">
                      <input
                        value={newDest}
                        onChange={(e) => setNewDest(e.target.value)}
                        placeholder="Destination address"
                        className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                      />
                      <input
                        type="number"
                        value={newWeight}
                        onChange={(e) => setNewWeight(Number(e.target.value))}
                        className="w-20 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                      />
                      <button
                        type="submit"
                        className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-xs font-medium text-white flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" /> New Order
                      </button>
                    </form>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="text-slate-400 border-b border-slate-800">
                        <tr>
                          <th className="py-2 pr-3">Tracking</th>
                          <th className="py-2 pr-3">Destination</th>
                          <th className="py-2 pr-3">Weight</th>
                          <th className="py-2 pr-3">Status</th>
                          <th className="py-2 pr-3">ETA</th>
                          <th className="py-2">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {shipments.map((s) => (
                          <tr key={s.id} className="hover:bg-slate-900/40">
                            <td className="py-2.5 pr-3 font-mono text-cyan-300">{s.trackingNumber}</td>
                            <td className="py-2.5 pr-3 text-slate-300 max-w-[180px] truncate">{s.destinationAddress}</td>
                            <td className="py-2.5 pr-3 text-slate-400">{s.weightKg} kg</td>
                            <td className="py-2.5 pr-3">
                              <span className={`px-2 py-0.5 rounded-full text-[10px] border ${STATUS_BADGE[s.status] || ''}`}>
                                {s.status}
                              </span>
                            </td>
                            <td className="py-2.5 pr-3 text-slate-300">{s.etaMinutes !== null ? `${s.etaMinutes} min` : '—'}</td>
                            <td className="py-2.5">
                              {['CREATED', 'STAGED'].includes(s.status) && ['dispatcher', 'fleet_administrator'].includes(role) ? (
                                <button
                                  onClick={() => dispatchShipment(s.id)}
                                  className="px-2.5 py-1 rounded-md bg-emerald-600/80 hover:bg-emerald-500 text-[11px] text-white"
                                >
                                  Dispatch
                                </button>
                              ) : (
                                <span className="text-slate-500 text-[11px]">{s.assignedDriverId || '—'}</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

            {activeTab === 'driver' && (
              <div className="glass-panel rounded-2xl p-5 space-y-5">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200 flex items-center gap-2">
                  <Navigation className="w-4 h-4 text-emerald-400" /> Driver Task & Telemetry Console
                </h2>
                <div className="flex flex-wrap gap-3">
                  <button
                    onClick={() => sendGpsPing(false)}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white"
                  >
                    Send Live GPS Ping
                  </button>
                  <button
                    onClick={() => sendGpsPing(true)}
                    className="px-4 py-2 rounded-xl bg-amber-600/80 hover:bg-amber-500 text-xs font-medium text-white"
                  >
                    Simulate Out-of-Order Late GPS (-1h)
                  </button>
                </div>

                <form onSubmit={submitPod} className="p-4 rounded-xl bg-slate-900/70 border border-slate-800 space-y-3">
                  <h3 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                    <ClipboardCheck className="w-4 h-4 text-cyan-400" /> Capture Proof of Delivery (POD)
                  </h3>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <select
                      value={podShipmentId}
                      onChange={(e) => setPodShipmentId(e.target.value)}
                      className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
                    >
                      {shipments.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.trackingNumber} ({s.status})
                        </option>
                      ))}
                    </select>
                    <input
                      value={podRecipient}
                      onChange={(e) => setPodRecipient(e.target.value)}
                      placeholder="Recipient full name"
                      required
                      className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
                    />
                  </div>
                  <button type="submit" className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-xs font-medium text-white">
                    Sign & Complete Delivery
                  </button>
                </form>
              </div>
            )}

            {activeTab === 'warehouse' && (
              <div className="glass-panel rounded-2xl p-5 space-y-4">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200 flex items-center gap-2">
                  <Warehouse className="w-4 h-4 text-violet-400" /> Warehouse Hubs & Dock Staging
                </h2>
                <div className="grid sm:grid-cols-3 gap-4">
                  {warehouses.map((w) => (
                    <div key={w.id} className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1">
                      <div className="text-xs font-mono text-violet-300">{w.code}</div>
                      <div className="text-sm font-semibold text-white">{w.name}</div>
                      <div className="text-xs text-slate-400">{w.city}</div>
                      <div className="text-xs text-slate-300 pt-2">
                        {w.activeDocks} active docks • {w.capacityPallets} pallets
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'customer' && (
              <div className="glass-panel rounded-2xl p-5 space-y-4">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200 flex items-center gap-2">
                  <Box className="w-4 h-4 text-amber-400" /> Customer Shipment Tracking (Privacy-Redacted)
                </h2>
                <form onSubmit={lookupTracking} className="flex gap-2">
                  <input
                    value={trackQuery}
                    onChange={(e) => setTrackQuery(e.target.value)}
                    placeholder="Enter tracking number (e.g. RS-2026-1001)"
                    className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100"
                  />
                  <button type="submit" className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-xs font-medium text-white flex items-center gap-1.5">
                    <Search className="w-3.5 h-3.5" /> Track
                  </button>
                </form>
                {trackResult && (
                  <pre className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs text-cyan-200 overflow-x-auto">
                    {JSON.stringify(trackResult, null, 2)}
                  </pre>
                )}
              </div>
            )}

            {activeTab === 'fleet' && (
              <div className="glass-panel rounded-2xl p-5 space-y-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200 flex items-center gap-2">
                    <Wrench className="w-4 h-4 text-rose-400" /> Fleet Health, Maintenance & Incident Lab
                  </h2>
                  <div className="flex gap-2">
                    <button
                      onClick={() => toggleIncident(true)}
                      className="px-3 py-1.5 rounded-lg bg-rose-600/80 hover:bg-rose-500 text-xs text-white flex items-center gap-1"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" /> Simulate Outage
                    </button>
                    <button
                      onClick={() => toggleIncident(false)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600/80 hover:bg-emerald-500 text-xs text-white flex items-center gap-1"
                    >
                      <Shield className="w-3.5 h-3.5" /> Restore
                    </button>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  {vehicles.map((v) => (
                    <div key={v.id} className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs text-cyan-300">{v.plateNumber}</span>
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">{v.status}</span>
                      </div>
                      <div className="text-sm font-medium text-white">{v.model}</div>
                      <div className="text-xs text-slate-400">
                        Capacity: {v.capacityKg} kg • Fuel/SOC: {v.fuelLevelPct}%
                      </div>
                    </div>
                  ))}
                </div>

                {maintenanceQuery.data && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-slate-400 uppercase">Maintenance Schedule</h3>
                    {maintenanceQuery.data.items.map((m) => (
                      <div key={m.id} className="p-3 rounded-xl bg-slate-900/60 border border-slate-800 text-xs flex justify-between">
                        <span>
                          <strong className="text-slate-200">{m.maintenanceType}</strong> — {m.description}
                        </span>
                        <span className="font-mono text-amber-300">${m.costUsd} ({m.status})</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Column: AI Copilot */}
          <div className="lg:col-span-1">
            <AiCopilotPanel token={token!} userRole={role} />
          </div>
        </div>
      </main>
    </div>
  );
}
