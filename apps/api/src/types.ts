export type Role =
  | 'dispatcher'
  | 'driver'
  | 'warehouse_operator'
  | 'customer'
  | 'fleet_administrator';

export type ShipmentStatus =
  | 'CREATED'
  | 'STAGED'
  | 'ASSIGNED'
  | 'IN_TRANSIT'
  | 'DELAYED'
  | 'DELIVERED'
  | 'CANCELLED';

export interface User {
  id: string;
  tenantId: string;
  email: string;
  password: string; // Demo-only synthetic password; hashed in PostgreSQL migration
  fullName: string;
  role: Role;
}

export interface Warehouse {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  city: string;
  lat: number;
  lng: number;
  capacityPallets: number;
  activeDocks: number;
}

export interface Vehicle {
  id: string;
  tenantId: string;
  plateNumber: string;
  model: string;
  capacityKg: number;
  status: 'AVAILABLE' | 'IN_USE' | 'MAINTENANCE' | 'RETIRED';
  fuelLevelPct: number;
  odometerKm: number;
}

export interface Driver {
  id: string;
  userId: string;
  tenantId: string;
  name: string;
  licenseNumber: string;
  status: 'AVAILABLE' | 'ON_ROUTE' | 'OFF_DUTY';
  assignedVehicleId: string | null;
  rating: number;
}

export interface Shipment {
  id: string;
  tenantId: string;
  trackingNumber: string;
  customerId: string;
  originWarehouseId: string;
  originAddress: string;
  destinationAddress: string;
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  weightKg: number;
  status: ShipmentStatus;
  priority: 'STANDARD' | 'EXPRESS' | 'CRITICAL';
  promisedBy: string;
  etaMinutes: number | null;
  assignedDriverId: string | null;
  assignedVehicleId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface GpsEvent {
  eventId: string;
  shipmentId: string;
  vehicleId: string;
  lat: number;
  lng: number;
  speedKmh: number;
  headingDeg: number;
  recordedAt: string;
  isLate: boolean;
}

export interface LatestPosition {
  shipmentId: string;
  vehicleId: string;
  lat: number;
  lng: number;
  speedKmh: number;
  lastRecordedAt: string;
}

export interface DeliveryProof {
  id: string;
  shipmentId: string;
  driverId: string;
  recipientName: string;
  signatureHash: string;
  notes: string;
  capturedAt: string;
}

export interface MaintenanceRecord {
  id: string;
  vehicleId: string;
  maintenanceType: 'ROUTINE' | 'REPAIR' | 'INSPECTION' | 'TIRE' | 'BRAKE';
  description: string;
  status: 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED';
  scheduledFor: string;
  costUsd: number;
}

export interface NotificationItem {
  id: string;
  tenantId: string;
  shipmentId: string | null;
  channel: 'EMAIL' | 'SMS' | 'WEBHOOK' | 'IN_APP';
  status: 'PENDING' | 'SENT' | 'FAILED' | 'DEAD_LETTER';
  attempts: number;
  idempotencyKey: string;
  message: string;
  lastError: string | null;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  correlationId: string;
  actorId: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: string;
}
