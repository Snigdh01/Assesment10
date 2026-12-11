import {
  AuditLog,
  DeliveryProof,
  Driver,
  GpsEvent,
  LatestPosition,
  MaintenanceRecord,
  NotificationItem,
  Shipment,
  User,
  Vehicle,
  Warehouse,
} from './types';

export interface RouteSphereStore {
  users: User[];
  revokedRefreshTokens: Set<string>;
  warehouses: Warehouse[];
  vehicles: Vehicle[];
  drivers: Driver[];
  shipments: Shipment[];
  dispatchIdempotency: Map<string, Shipment>;
  gpsEventIds: Set<string>;
  gpsHistory: GpsEvent[];
  latestPositions: Map<string, LatestPosition>;
  deliveryProofs: DeliveryProof[];
  maintenanceRecords: MaintenanceRecord[];
  notifications: NotificationItem[];
  webhookEventIds: Set<string>;
  auditLogs: AuditLog[];
  aiFeedback: Array<{ correlationId: string; rating: 'up' | 'down'; correction?: string; userId: string }>;
  incidentFlags: { notificationOutage: boolean; gpsDelaySimulation: boolean };
}

export function createSeedStore(): RouteSphereStore {
  const now = new Date().toISOString();
  const future4h = new Date(Date.now() + 4 * 3600_000).toISOString();
  const past1h = new Date(Date.now() - 1 * 3600_000).toISOString();

  return {
    users: [
      { id: 'usr-disp-1', tenantId: 'tenant-alpha', email: 'dispatcher@routesphere.io', password: 'Password123!', fullName: 'Elena Vance', role: 'dispatcher' },
      { id: 'usr-drv-1', tenantId: 'tenant-alpha', email: 'driver1@routesphere.io', password: 'Password123!', fullName: 'Marcus Chen', role: 'driver' },
      { id: 'usr-drv-2', tenantId: 'tenant-alpha', email: 'driver2@routesphere.io', password: 'Password123!', fullName: 'Sofia Patel', role: 'driver' },
      { id: 'usr-wh-1', tenantId: 'tenant-alpha', email: 'warehouse@routesphere.io', password: 'Password123!', fullName: 'Liam OConnor', role: 'warehouse_operator' },
      { id: 'usr-cust-1', tenantId: 'tenant-alpha', email: 'customer@routesphere.io', password: 'Password123!', fullName: 'Acme Retail Corp', role: 'customer' },
      { id: 'usr-admin-1', tenantId: 'tenant-alpha', email: 'admin@routesphere.io', password: 'Password123!', fullName: 'Nadia Sterling', role: 'fleet_administrator' },
    ],
    revokedRefreshTokens: new Set(),
    warehouses: [
      { id: 'wh-sf', tenantId: 'tenant-alpha', code: 'SFO-HUB-01', name: 'San Francisco Bay Hub', city: 'San Francisco, CA', lat: 37.7749, lng: -122.4194, capacityPallets: 1200, activeDocks: 8 },
      { id: 'wh-oak', tenantId: 'tenant-alpha', code: 'OAK-DC-02', name: 'Oakland Port Cross-Dock', city: 'Oakland, CA', lat: 37.8044, lng: -122.2712, capacityPallets: 900, activeDocks: 6 },
      { id: 'wh-sj', tenantId: 'tenant-alpha', code: 'SJC-DEP-03', name: 'San Jose Tech Depot', city: 'San Jose, CA', lat: 37.3382, lng: -121.8863, capacityPallets: 750, activeDocks: 5 },
    ],
    vehicles: [
      { id: 'veh-101', tenantId: 'tenant-alpha', plateNumber: 'RS-8842-CA', model: 'Freightliner eCascadia', capacityKg: 4500, status: 'IN_USE', fuelLevelPct: 84, odometerKm: 41250 },
      { id: 'veh-102', tenantId: 'tenant-alpha', plateNumber: 'RS-9104-CA', model: 'Rivian EDV-700', capacityKg: 2200, status: 'IN_USE', fuelLevelPct: 68, odometerKm: 19400 },
      { id: 'veh-103', tenantId: 'tenant-alpha', plateNumber: 'RS-3319-CA', model: 'Ford E-Transit Cargo', capacityKg: 1800, status: 'AVAILABLE', fuelLevelPct: 96, odometerKm: 8210 },
      { id: 'veh-104', tenantId: 'tenant-alpha', plateNumber: 'RS-5501-CA', model: 'Mercedes eSprinter', capacityKg: 1600, status: 'MAINTENANCE', fuelLevelPct: 45, odometerKm: 63800 },
    ],
    drivers: [
      { id: 'drv-1', userId: 'usr-drv-1', tenantId: 'tenant-alpha', name: 'Marcus Chen', licenseNumber: 'CDL-CA-99210', status: 'ON_ROUTE', assignedVehicleId: 'veh-101', rating: 4.92 },
      { id: 'drv-2', userId: 'usr-drv-2', tenantId: 'tenant-alpha', name: 'Sofia Patel', licenseNumber: 'CDL-CA-77412', status: 'ON_ROUTE', assignedVehicleId: 'veh-102', rating: 4.88 },
      { id: 'drv-3', userId: 'usr-drv-3', tenantId: 'tenant-alpha', name: 'Devon Brooks', licenseNumber: 'CDL-CA-55109', status: 'AVAILABLE', assignedVehicleId: 'veh-103', rating: 4.75 },
    ],
    shipments: [
      {
        id: 'shp-1001',
        tenantId: 'tenant-alpha',
        trackingNumber: 'RS-2026-1001',
        customerId: 'usr-cust-1',
        originWarehouseId: 'wh-sf',
        originAddress: 'Pier 70 Logistics Way, San Francisco, CA',
        destinationAddress: '450 Mission St, San Jose, CA',
        originLat: 37.7749,
        originLng: -122.4194,
        destLat: 37.3382,
        destLng: -121.8863,
        weightKg: 620,
        status: 'IN_TRANSIT',
        priority: 'EXPRESS',
        promisedBy: future4h,
        etaMinutes: 42,
        assignedDriverId: 'drv-1',
        assignedVehicleId: 'veh-101',
        version: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'shp-1002',
        tenantId: 'tenant-alpha',
        trackingNumber: 'RS-2026-1002',
        customerId: 'usr-cust-1',
        originWarehouseId: 'wh-oak',
        originAddress: '1400 Maritime St, Oakland, CA',
        destinationAddress: '2100 University Ave, Palo Alto, CA',
        originLat: 37.8044,
        originLng: -122.2712,
        destLat: 37.4419,
        destLng: -122.1430,
        weightKg: 480,
        status: 'DELAYED',
        priority: 'CRITICAL',
        promisedBy: past1h,
        etaMinutes: 28,
        assignedDriverId: 'drv-2',
        assignedVehicleId: 'veh-102',
        version: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'shp-1003',
        tenantId: 'tenant-alpha',
        trackingNumber: 'RS-2026-1003',
        customerId: 'usr-cust-1',
        originWarehouseId: 'wh-sf',
        originAddress: 'Pier 70 Logistics Way, San Francisco, CA',
        destinationAddress: '800 Broadway, Oakland, CA',
        originLat: 37.7749,
        originLng: -122.4194,
        destLat: 37.8044,
        destLng: -122.2712,
        weightKg: 310,
        status: 'STAGED',
        priority: 'STANDARD',
        promisedBy: future4h,
        etaMinutes: null,
        assignedDriverId: null,
        assignedVehicleId: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'shp-1004',
        tenantId: 'tenant-alpha',
        trackingNumber: 'RS-2026-1004',
        customerId: 'usr-cust-1',
        originWarehouseId: 'wh-sj',
        originAddress: '100 Coleman Ave, San Jose, CA',
        destinationAddress: '500 Howard St, San Francisco, CA',
        originLat: 37.3382,
        originLng: -121.8863,
        destLat: 37.7897,
        destLng: -122.3965,
        weightKg: 190,
        status: 'DELIVERED',
        priority: 'STANDARD',
        promisedBy: future4h,
        etaMinutes: 0,
        assignedDriverId: 'drv-1',
        assignedVehicleId: 'veh-101',
        version: 2,
        createdAt: now,
        updatedAt: now,
      },
    ],
    dispatchIdempotency: new Map(),
    gpsEventIds: new Set(['evt-seed-1', 'evt-seed-2']),
    gpsHistory: [
      { eventId: 'evt-seed-1', shipmentId: 'shp-1001', vehicleId: 'veh-101', lat: 37.5630, lng: -122.3255, speedKmh: 74, headingDeg: 145, recordedAt: now, isLate: false },
      { eventId: 'evt-seed-2', shipmentId: 'shp-1002', vehicleId: 'veh-102', lat: 37.6688, lng: -122.0808, speedKmh: 38, headingDeg: 210, recordedAt: now, isLate: false },
    ],
    latestPositions: new Map([
      ['shp-1001', { shipmentId: 'shp-1001', vehicleId: 'veh-101', lat: 37.5630, lng: -122.3255, speedKmh: 74, lastRecordedAt: now }],
      ['shp-1002', { shipmentId: 'shp-1002', vehicleId: 'veh-102', lat: 37.6688, lng: -122.0808, speedKmh: 38, lastRecordedAt: now }],
    ]),
    deliveryProofs: [
      { id: 'pod-1', shipmentId: 'shp-1004', driverId: 'drv-1', recipientName: 'J. Morales (Dock B)', signatureHash: 'sha256:9f82a1c4b77d', notes: 'Left with receiving manager, seal intact.', capturedAt: now },
    ],
    maintenanceRecords: [
      { id: 'mnt-1', vehicleId: 'veh-104', maintenanceType: 'BRAKE', description: 'Regenerative brake pad & rotor service', status: 'IN_PROGRESS', scheduledFor: now, costUsd: 640 },
      { id: 'mnt-2', vehicleId: 'veh-101', maintenanceType: 'INSPECTION', description: '60k km HV battery thermal inspection', status: 'SCHEDULED', scheduledFor: future4h, costUsd: 220 },
    ],
    notifications: [
      { id: 'ntf-1', tenantId: 'tenant-alpha', shipmentId: 'shp-1002', channel: 'EMAIL', status: 'SENT', attempts: 1, idempotencyKey: 'ntf-seed-1', message: 'Shipment RS-2026-1002 delayed due to Bay Bridge congestion.', lastError: null, createdAt: now },
    ],
    webhookEventIds: new Set(),
    auditLogs: [],
    aiFeedback: [],
    incidentFlags: { notificationOutage: false, gpsDelaySimulation: false },
  };
}

export const store = createSeedStore();
