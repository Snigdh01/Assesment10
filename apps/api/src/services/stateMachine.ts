import crypto from 'crypto';
import { store } from '../store';
import { GpsEvent, Shipment, ShipmentStatus } from '../types';

const ALLOWED_TRANSITIONS: Record<ShipmentStatus, ShipmentStatus[]> = {
  CREATED: ['STAGED', 'ASSIGNED', 'CANCELLED'],
  STAGED: ['ASSIGNED', 'CANCELLED'],
  ASSIGNED: ['IN_TRANSIT', 'DELAYED', 'CANCELLED'],
  IN_TRANSIT: ['DELAYED', 'DELIVERED', 'CANCELLED'],
  DELAYED: ['IN_TRANSIT', 'DELIVERED', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: [],
};

export function canTransition(from: ShipmentStatus, to: ShipmentStatus): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function transitionShipmentStatus(
  shipmentId: string,
  toStatus: ShipmentStatus,
  actorId: string,
  actorRole: string,
  correlationId: string,
  expectedVersion?: number,
  reason?: string
): Shipment {
  const shipment = store.shipments.find((s) => s.id === shipmentId);
  if (!shipment) {
    throw Object.assign(new Error('Shipment not found'), { statusCode: 404 });
  }
  if (expectedVersion !== undefined && shipment.version !== expectedVersion) {
    throw Object.assign(new Error('Concurrent modification conflict: stale shipment version'), { statusCode: 409 });
  }
  if (!canTransition(shipment.status, toStatus)) {
    throw Object.assign(
      new Error(`Invalid status transition from ${shipment.status} to ${toStatus}`),
      { statusCode: 400 }
    );
  }
  const prev = shipment.status;
  shipment.status = toStatus;
  shipment.version += 1;
  shipment.updatedAt = new Date().toISOString();

  store.auditLogs.push({
    id: `aud-${crypto.randomUUID().slice(0, 8)}`,
    correlationId,
    actorId,
    actorRole,
    action: 'SHIPMENT_STATUS_TRANSITION',
    entityType: 'shipment',
    entityId: shipment.id,
    details: `${prev} -> ${toStatus}${reason ? ` (${reason})` : ''}`,
    createdAt: shipment.updatedAt,
  });

  return shipment;
}

export function dispatchShipmentIdempotent(params: {
  shipmentId: string;
  driverId: string;
  vehicleId: string;
  idempotencyKey: string;
  actorId: string;
  actorRole: string;
  correlationId: string;
}): { shipment: Shipment; deduplicated: boolean } {
  const existing = store.dispatchIdempotency.get(params.idempotencyKey);
  if (existing) {
    return { shipment: existing, deduplicated: true };
  }

  const shipment = store.shipments.find((s) => s.id === params.shipmentId);
  if (!shipment) {
    throw Object.assign(new Error('Shipment not found'), { statusCode: 404 });
  }
  const driver = store.drivers.find((d) => d.id === params.driverId);
  if (!driver) {
    throw Object.assign(new Error('Driver not found'), { statusCode: 404 });
  }
  const vehicle = store.vehicles.find((v) => v.id === params.vehicleId);
  if (!vehicle) {
    throw Object.assign(new Error('Vehicle not found'), { statusCode: 404 });
  }
  if (vehicle.status === 'MAINTENANCE' || vehicle.status === 'RETIRED') {
    throw Object.assign(new Error(`Vehicle ${vehicle.plateNumber} is in ${vehicle.status}`), { statusCode: 400 });
  }
  if (shipment.weightKg > vehicle.capacityKg) {
    throw Object.assign(new Error('Shipment weight exceeds vehicle capacity'), { statusCode: 400 });
  }
  if (!['CREATED', 'STAGED'].includes(shipment.status)) {
    throw Object.assign(new Error(`Cannot dispatch shipment in ${shipment.status} state`), { statusCode: 409 });
  }

  shipment.assignedDriverId = driver.id;
  shipment.assignedVehicleId = vehicle.id;
  shipment.status = 'ASSIGNED';
  shipment.version += 1;
  shipment.updatedAt = new Date().toISOString();
  driver.status = 'ON_ROUTE';
  driver.assignedVehicleId = vehicle.id;
  vehicle.status = 'IN_USE';

  store.dispatchIdempotency.set(params.idempotencyKey, shipment);
  store.auditLogs.push({
    id: `aud-${crypto.randomUUID().slice(0, 8)}`,
    correlationId: params.correlationId,
    actorId: params.actorId,
    actorRole: params.actorRole,
    action: 'DISPATCH_ASSIGNMENT',
    entityType: 'shipment',
    entityId: shipment.id,
    details: `Assigned driver=${driver.id}, vehicle=${vehicle.id}`,
    createdAt: shipment.updatedAt,
  });

  return { shipment, deduplicated: false };
}

export function ingestGpsEventSafe(input: {
  eventId: string;
  shipmentId: string;
  vehicleId: string;
  lat: number;
  lng: number;
  speedKmh: number;
  headingDeg: number;
  recordedAt: string;
}): {
  status: 'ACCEPTED' | 'DUPLICATE_IGNORED' | 'ACCEPTED_LATE_OUT_OF_ORDER';
  isLate: boolean;
  latestPositionUpdated: boolean;
} {
  if (store.gpsEventIds.has(input.eventId)) {
    return { status: 'DUPLICATE_IGNORED', isLate: false, latestPositionUpdated: false };
  }
  const shipment = store.shipments.find((s) => s.id === input.shipmentId);
  if (!shipment) {
    throw Object.assign(new Error('Shipment not found for GPS event'), { statusCode: 404 });
  }

  const incomingTime = Date.parse(input.recordedAt);
  const currentLatest = store.latestPositions.get(input.shipmentId);
  const isLate = currentLatest ? incomingTime < Date.parse(currentLatest.lastRecordedAt) : false;

  const evt: GpsEvent = { ...input, isLate };
  store.gpsEventIds.add(input.eventId);
  store.gpsHistory.push(evt);

  let latestPositionUpdated = false;
  if (!isLate) {
    store.latestPositions.set(input.shipmentId, {
      shipmentId: input.shipmentId,
      vehicleId: input.vehicleId,
      lat: input.lat,
      lng: input.lng,
      speedKmh: input.speedKmh,
      lastRecordedAt: input.recordedAt,
    });
    latestPositionUpdated = true;
    // Update ETA estimate
    const dLat = shipment.destLat - input.lat;
    const dLng = shipment.destLng - input.lng;
    const approxKm = Math.sqrt(dLat * dLat + dLng * dLng) * 111;
    const speed = input.speedKmh >= 10 ? input.speedKmh : 45;
    shipment.etaMinutes = Math.max(1, Math.round((approxKm / speed) * 60));
  }

  return {
    status: isLate ? 'ACCEPTED_LATE_OUT_OF_ORDER' : 'ACCEPTED',
    isLate,
    latestPositionUpdated,
  };
}

export function detectDelayedShipments(): Shipment[] {
  const nowMs = Date.now();
  const delayed: Shipment[] = [];
  for (const s of store.shipments) {
    if (['IN_TRANSIT', 'ASSIGNED'].includes(s.status) && Date.parse(s.promisedBy) < nowMs) {
      s.status = 'DELAYED';
      s.updatedAt = new Date().toISOString();
      delayed.push(s);
    }
  }
  return delayed;
}
