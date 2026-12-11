import crypto from 'crypto';
import { store } from '../store';
import { NotificationItem } from '../types';

const WEBHOOK_SECRET = process.env.WEBHOOK_HMAC_SECRET || 'dev-only-webhook-hmac-secret';

export function geocodeSandbox(address: string): { lat: number; lng: number; provider: string } {
  // Deterministic sandbox geocoder (Bay Area bounds)
  const hash = crypto.createHash('sha256').update(address).digest();
  const lat = 37.3 + (hash[0] / 255) * 0.55;
  const lng = -122.45 + (hash[1] / 255) * 0.6;
  return { lat: Number(lat.toFixed(4)), lng: Number(lng.toFixed(4)), provider: 'routesphere-maps-mock' };
}

export function generateShippingLabelMock(trackingNumber: string, destination: string): {
  labelId: string;
  barcode: string;
  carrier: string;
  destination: string;
} {
  return {
    labelId: `LBL-${trackingNumber}`,
    barcode: `|| ||| | |||| ${trackingNumber} ||| ||`,
    carrier: 'RouteSphere Express Freight',
    destination,
  };
}

export function sendNotificationWithRetry(params: {
  tenantId: string;
  shipmentId: string | null;
  channel: 'EMAIL' | 'SMS' | 'WEBHOOK' | 'IN_APP';
  message: string;
  idempotencyKey: string;
}): NotificationItem {
  const existing = store.notifications.find((n) => n.idempotencyKey === params.idempotencyKey);
  if (existing) {
    return existing;
  }

  const maxAttempts = 3;
  let attempts = 0;
  let status: NotificationItem['status'] = 'PENDING';
  let lastError: string | null = null;

  while (attempts < maxAttempts) {
    attempts += 1;
    if (store.incidentFlags.notificationOutage) {
      lastError = 'Simulated 503 Notification Provider Outage';
    } else {
      status = 'SENT';
      lastError = null;
      break;
    }
  }

  if (status !== 'SENT') {
    status = 'DEAD_LETTER';
  }

  const item: NotificationItem = {
    id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
    tenantId: params.tenantId,
    shipmentId: params.shipmentId,
    channel: params.channel,
    status,
    attempts,
    idempotencyKey: params.idempotencyKey,
    message: params.message,
    lastError,
    createdAt: new Date().toISOString(),
  };
  store.notifications.unshift(item);
  return item;
}

export function verifyWebhookSignature(rawBody: string, signatureHeader: string | undefined): boolean {
  if (!signatureHeader) return false;
  const expected = crypto.createHmac('sha256', WEBHOOK_SECRET).update(rawBody).digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signatureHeader));
  } catch {
    return false;
  }
}
