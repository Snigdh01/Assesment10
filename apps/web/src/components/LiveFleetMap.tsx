'use client';

import { MapPin, Navigation, Radio } from 'lucide-react';

interface Position {
  shipmentId: string;
  vehicleId: string;
  lat: number;
  lng: number;
  speedKmh: number;
  lastRecordedAt: string;
}

interface Shipment {
  id: string;
  trackingNumber: string;
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  status: string;
  priority: string;
  etaMinutes: number | null;
}

function projectToSvg(lat: number, lng: number): { x: number; y: number } {
  // Bay Area bounds: lat [37.28, 37.86], lng [-122.52, -121.82]
  const minLat = 37.28;
  const maxLat = 37.86;
  const minLng = -122.52;
  const maxLng = -121.82;
  const x = ((lng - minLng) / (maxLng - minLng)) * 560 + 40;
  const y = 320 - ((lat - minLat) / (maxLat - minLat)) * 280;
  return { x: Math.max(24, Math.min(616, x)), y: Math.max(24, Math.min(336, y)) };
}

export function LiveFleetMap({
  shipments,
  positions,
}: {
  shipments: Shipment[];
  positions: Position[];
}) {
  const hubs = [
    { name: 'SFO-HUB-01', lat: 37.7749, lng: -122.4194 },
    { name: 'OAK-DC-02', lat: 37.8044, lng: -122.2712 },
    { name: 'SJC-DEP-03', lat: 37.3382, lng: -121.8863 },
  ];

  return (
    <div className="glass-panel rounded-2xl p-4 relative overflow-hidden">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-2.5 w-2.5 rounded-full bg-cyan-400 animate-pulse" />
          <h3 className="text-sm font-semibold tracking-wide text-slate-100 uppercase">
            Live Telemetry Radar — Bay Area Corridor
          </h3>
        </div>
        <span className="text-xs text-cyan-300/80 font-mono flex items-center gap-1">
          <Radio className="w-3.5 h-3.5" /> {positions.length} active beacons
        </span>
      </div>

      <div className="relative rounded-xl bg-slate-950/90 border border-slate-800/80 overflow-hidden">
        <svg viewBox="0 0 640 360" className="w-full h-72 select-none">
          <defs>
            <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse">
              <path d="M 32 0 L 0 0 0 32" fill="none" stroke="rgba(56,189,248,0.07)" strokeWidth="1" />
            </pattern>
            <radialGradient id="radarGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="rgba(6,182,212,0.16)" />
              <stop offset="100%" stopColor="rgba(2,6,23,0)" />
            </radialGradient>
          </defs>

          <rect width="640" height="360" fill="url(#grid)" />
          <circle cx="320" cy="180" r="180" fill="url(#radarGlow)" />

          {/* Active Shipment Route Polylines */}
          {shipments.map((s) => {
            const orig = projectToSvg(s.originLat, s.originLng);
            const dest = projectToSvg(s.destLat, s.destLng);
            const isDelayed = s.status === 'DELAYED';
            return (
              <g key={s.id}>
                <line
                  x1={orig.x}
                  y1={orig.y}
                  x2={dest.x}
                  y2={dest.y}
                  stroke={isDelayed ? '#f59e0b' : '#22d3ee'}
                  strokeWidth="2"
                  strokeOpacity="0.45"
                  className="animate-route-flow"
                />
                <circle cx={dest.x} cy={dest.y} r="4" fill={isDelayed ? '#f59e0b' : '#38bdf8'} opacity="0.7" />
              </g>
            );
          })}

          {/* Warehouse Hubs */}
          {hubs.map((h) => {
            const p = projectToSvg(h.lat, h.lng);
            return (
              <g key={h.name} transform={`translate(${p.x}, ${p.y})`}>
                <rect x="-6" y="-6" width="12" height="12" rx="3" fill="#8b5cf6" fillOpacity="0.3" stroke="#a78bfa" strokeWidth="1.5" />
                <text x="10" y="4" fill="#cbd5e1" fontSize="10" fontFamily="monospace">
                  {h.name}
                </text>
              </g>
            );
          })}

          {/* Live Vehicle Beacons */}
          {positions.map((pos) => {
            const p = projectToSvg(pos.lat, pos.lng);
            return (
              <g key={pos.shipmentId} transform={`translate(${p.x}, ${p.y})`}>
                <circle r="10" fill="#10b981" fillOpacity="0.25" className="animate-radar" />
                <circle r="5" fill="#10b981" stroke="#ecfdf5" strokeWidth="1.5" />
                <text x="9" y="-6" fill="#6ee7b7" fontSize="10" fontWeight="bold" fontFamily="monospace">
                  {pos.vehicleId.toUpperCase()} ({pos.speedKmh} km/h)
                </text>
              </g>
            );
          })}
        </svg>

        <div className="flex flex-wrap items-center gap-4 px-4 py-2 bg-slate-900/80 border-t border-slate-800/80 text-xs text-slate-400">
          <span className="flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-violet-400" /> Warehouse Hub
          </span>
          <span className="flex items-center gap-1.5">
            <Navigation className="w-3.5 h-3.5 text-emerald-400" /> Live GPS Vehicle
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-cyan-400 inline-block" /> On-Schedule Route
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-amber-400 inline-block" /> Delayed Route
          </span>
        </div>
      </div>
    </div>
  );
}
