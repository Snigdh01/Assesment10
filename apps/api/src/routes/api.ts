import crypto from 'crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  authenticate,
  requireRole,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../middleware/auth';
import {
  approveAgenticWorkflow,
  MCP_TOOLS,
  runAiCopilotChat,
  startAgenticReassignment,
} from '../services/aiOrchestrator';
import {
  generateShippingLabelMock,
  geocodeSandbox,
  sendNotificationWithRetry,
  verifyWebhookSignature,
} from '../services/integrations';
import {
  detectDelayedShipments,
  dispatchShipmentIdempotent,
  ingestGpsEventSafe,
  transitionShipmentStatus,
} from '../services/stateMachine';
import { store } from '../store';

export const apiRouter = Router();

// --- Auth ---
apiRouter.post('/auth/login', (req, res) => {
  const schema = z.object({ email: z.string().email(), password: z.string().min(6) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid credentials format', details: parsed.error.flatten() });
    return;
  }
  const user = store.users.find(
    (u) => u.email.toLowerCase() === parsed.data.email.toLowerCase() && u.password === parsed.data.password
  );
  if (!user) {
    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }
  const payload = {
    userId: user.id,
    tenantId: user.tenantId,
    email: user.email,
    role: user.role,
    fullName: user.fullName,
  };
  res.json({
    accessToken: signAccessToken(payload),
    refreshToken: signRefreshToken(payload),
    user: payload,
  });
});

apiRouter.post('/auth/refresh', (req, res) => {
  const schema = z.object({ refreshToken: z.string().min(10) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Refresh token required' });
    return;
  }
  try {
    const decoded = verifyRefreshToken(parsed.data.refreshToken);
    const user = store.users.find((u) => u.id === decoded.userId);
    if (!user) {
      res.status(401).json({ error: 'User no longer exists' });
      return;
    }
    const payload = {
      userId: user.id,
      tenantId: user.tenantId,
      email: user.email,
      role: user.role,
      fullName: user.fullName,
    };
    res.json({ accessToken: signAccessToken(payload) });
  } catch {
    res.status(401).json({ error: 'Invalid or revoked refresh token' });
  }
});

apiRouter.post('/auth/logout', (req, res) => {
  const token = req.body?.refreshToken;
  if (typeof token === 'string' && token.length > 0) {
    store.revokedRefreshTokens.add(token);
  }
  res.json({ ok: true });
});

// --- Public / Customer Tracking Lookup (Redacts sensitive GPS history & driver PII) ---
apiRouter.get('/tracking/public/:trackingNumber', (req, res) => {
  const shipment = store.shipments.find(
    (s) => s.trackingNumber.toUpperCase() === req.params.trackingNumber.toUpperCase()
  );
  if (!shipment) {
    res.status(404).json({ error: 'Tracking number not found' });
    return;
  }
  const pod = store.deliveryProofs.find((p) => p.shipmentId === shipment.id);
  res.json({
    trackingNumber: shipment.trackingNumber,
    status: shipment.status,
    priority: shipment.priority,
    destinationAddress: shipment.destinationAddress,
    etaMinutes: shipment.etaMinutes,
    promisedBy: shipment.promisedBy,
    deliveryProof: pod ? { recipientName: pod.recipientName, capturedAt: pod.capturedAt } : null,
  });
});

// --- Shipments (RBAC + Resource-level Authorization) ---
apiRouter.get('/shipments', authenticate, (req, res) => {
  const user = req.user!;
  let list = store.shipments.filter((s) => s.tenantId === user.tenantId);

  if (user.role === 'customer') {
    list = list.filter((s) => s.customerId === user.userId);
  } else if (user.role === 'driver') {
    const drv = store.drivers.find((d) => d.userId === user.userId);
    list = drv ? list.filter((s) => s.assignedDriverId === drv.id) : [];
  }

  const statusFilter = req.query.status;
  if (typeof statusFilter === 'string' && statusFilter.length > 0) {
    list = list.filter((s) => s.status === statusFilter);
  }

  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));
  const items = list.slice((page - 1) * limit, page * limit);
  res.json({ items, total: list.length, page, limit });
});

apiRouter.post(
  '/shipments',
  authenticate,
  requireRole('dispatcher', 'warehouse_operator', 'fleet_administrator', 'customer'),
  (req, res) => {
    const schema = z.object({
      originWarehouseId: z.string().min(1),
      originAddress: z.string().min(3),
      destinationAddress: z.string().min(3),
      weightKg: z.number().positive().max(25000),
      priority: z.enum(['STANDARD', 'EXPRESS', 'CRITICAL']).default('STANDARD'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid shipment payload', details: parsed.error.flatten() });
      return;
    }
    const wh = store.warehouses.find((w) => w.id === parsed.data.originWarehouseId) ?? store.warehouses[0];
    const destGeo = geocodeSandbox(parsed.data.destinationAddress);
    const now = new Date().toISOString();
    const id = `shp-${crypto.randomUUID().slice(0, 6)}`;
    const trackingNumber = `RS-2026-${Math.floor(1000 + Math.random() * 9000)}`;
    const shipment = {
      id,
      tenantId: req.user!.tenantId,
      trackingNumber,
      customerId: req.user!.role === 'customer' ? req.user!.userId : 'usr-cust-1',
      originWarehouseId: wh.id,
      originAddress: parsed.data.originAddress,
      destinationAddress: parsed.data.destinationAddress,
      originLat: wh.lat,
      originLng: wh.lng,
      destLat: destGeo.lat,
      destLng: destGeo.lng,
      weightKg: parsed.data.weightKg,
      status: 'CREATED' as const,
      priority: parsed.data.priority,
      promisedBy: new Date(Date.now() + 6 * 3600_000).toISOString(),
      etaMinutes: null,
      assignedDriverId: null,
      assignedVehicleId: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    store.shipments.unshift(shipment);
    res.status(201).json(shipment);
  }
);

apiRouter.patch(
  '/shipments/:id/status',
  authenticate,
  requireRole('dispatcher', 'driver', 'warehouse_operator', 'fleet_administrator'),
  (req, res, next) => {
    const schema = z.object({
      status: z.enum(['CREATED', 'STAGED', 'ASSIGNED', 'IN_TRANSIT', 'DELAYED', 'DELIVERED', 'CANCELLED']),
      version: z.number().int().positive().optional(),
      reason: z.string().max(240).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid status update', details: parsed.error.flatten() });
      return;
    }
    try {
      const shipment = store.shipments.find((s) => s.id === req.params.id);
      if (req.user!.role === 'driver' && shipment) {
        const drv = store.drivers.find((d) => d.userId === req.user!.userId);
        if (!drv || shipment.assignedDriverId !== drv.id) {
          res.status(403).json({ error: 'Drivers can only update their assigned shipments' });
          return;
        }
      }
      const updated = transitionShipmentStatus(
        req.params.id,
        parsed.data.status,
        req.user!.userId,
        req.user!.role,
        req.correlationId || 'corr-na',
        parsed.data.version,
        parsed.data.reason
      );
      res.json(updated);
    } catch (err) {
      next(err);
    }
  }
);

// --- Dispatch & Delay Detection ---
apiRouter.post(
  '/dispatch/assign',
  authenticate,
  requireRole('dispatcher', 'fleet_administrator'),
  (req, res, next) => {
    const schema = z.object({
      shipmentId: z.string().min(1),
      driverId: z.string().min(1),
      vehicleId: z.string().min(1),
      idempotencyKey: z.string().min(4),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid dispatch request', details: parsed.error.flatten() });
      return;
    }
    try {
      const result = dispatchShipmentIdempotent({
        ...parsed.data,
        actorId: req.user!.userId,
        actorRole: req.user!.role,
        correlationId: req.correlationId || 'corr-na',
      });
      sendNotificationWithRetry({
        tenantId: req.user!.tenantId,
        shipmentId: result.shipment.id,
        channel: 'IN_APP',
        message: `Shipment ${result.shipment.trackingNumber} assigned to driver ${parsed.data.driverId}.`,
        idempotencyKey: `ntf-disp-${parsed.data.idempotencyKey}`,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

apiRouter.post('/dispatch/detect-delays', authenticate, requireRole('dispatcher', 'fleet_administrator'), (_req, res) => {
  const delayed = detectDelayedShipments();
  res.json({ delayedCount: delayed.length, delayed });
});

// --- Fleet, Drivers, Warehouses, Maintenance ---
apiRouter.get('/fleet/vehicles', authenticate, requireRole('dispatcher', 'fleet_administrator', 'warehouse_operator', 'driver'), (_req, res) => {
  res.json({ items: store.vehicles });
});

apiRouter.get('/fleet/drivers', authenticate, requireRole('dispatcher', 'fleet_administrator', 'warehouse_operator'), (_req, res) => {
  res.json({ items: store.drivers });
});

apiRouter.get('/warehouses', authenticate, (_req, res) => {
  res.json({ items: store.warehouses });
});

apiRouter.get('/maintenance', authenticate, requireRole('dispatcher', 'fleet_administrator'), (_req, res) => {
  res.json({ items: store.maintenanceRecords });
});

apiRouter.post('/maintenance', authenticate, requireRole('fleet_administrator', 'dispatcher'), (req, res) => {
  const schema = z.object({
    vehicleId: z.string().min(1),
    maintenanceType: z.enum(['ROUTINE', 'REPAIR', 'INSPECTION', 'TIRE', 'BRAKE']),
    description: z.string().min(3),
    scheduledFor: z.string().min(4),
    costUsd: z.number().nonnegative(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid maintenance record', details: parsed.error.flatten() });
    return;
  }
  const rec = {
    id: `mnt-${crypto.randomUUID().slice(0, 6)}`,
    ...parsed.data,
    status: 'SCHEDULED' as const,
  };
  store.maintenanceRecords.unshift(rec);
  res.status(201).json(rec);
});

// --- GPS Tracking & Proof of Delivery ---
apiRouter.post('/tracking/gps', authenticate, requireRole('driver', 'dispatcher', 'fleet_administrator'), (req, res, next) => {
  const schema = z.object({
    eventId: z.string().min(3),
    shipmentId: z.string().min(1),
    vehicleId: z.string().min(1),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    speedKmh: z.number().min(0).max(220),
    headingDeg: z.number().min(0).max(360).default(0),
    recordedAt: z.string().datetime(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid GPS coordinates or telemetry', details: parsed.error.flatten() });
    return;
  }
  try {
    const result = ingestGpsEventSafe(parsed.data);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/tracking/positions', authenticate, requireRole('dispatcher', 'fleet_administrator', 'warehouse_operator', 'driver'), (_req, res) => {
  res.json({
    positions: Array.from(store.latestPositions.values()),
    historyCount: store.gpsHistory.length,
    lateEventsCount: store.gpsHistory.filter((g) => g.isLate).length,
  });
});

apiRouter.post('/delivery-proof', authenticate, requireRole('driver', 'dispatcher'), (req, res) => {
  const schema = z.object({
    shipmentId: z.string().min(1),
    recipientName: z.string().min(2),
    signatureData: z.string().min(2),
    notes: z.string().max(300).default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid delivery proof payload' });
    return;
  }
  const shipment = store.shipments.find((s) => s.id === parsed.data.shipmentId);
  if (!shipment) {
    res.status(404).json({ error: 'Shipment not found' });
    return;
  }
  const pod = {
    id: `pod-${crypto.randomUUID().slice(0, 6)}`,
    shipmentId: shipment.id,
    driverId: shipment.assignedDriverId || 'drv-1',
    recipientName: parsed.data.recipientName,
    signatureHash: `sha256:${crypto.createHash('sha256').update(parsed.data.signatureData).digest('hex').slice(0, 16)}`,
    notes: parsed.data.notes,
    capturedAt: new Date().toISOString(),
  };
  store.deliveryProofs.unshift(pod);
  if (shipment.status !== 'DELIVERED') {
    shipment.status = 'DELIVERED';
    shipment.etaMinutes = 0;
    shipment.version += 1;
    shipment.updatedAt = new Date().toISOString();
  }
  res.status(201).json(pod);
});

// --- Notifications, Analytics, Integrations & Webhooks ---
apiRouter.get('/notifications', authenticate, (_req, res) => {
  res.json({ items: store.notifications });
});

apiRouter.get('/analytics/overview', authenticate, requireRole('dispatcher', 'fleet_administrator', 'warehouse_operator'), (_req, res) => {
  const total = store.shipments.length;
  const delivered = store.shipments.filter((s) => s.status === 'DELIVERED').length;
  const delayed = store.shipments.filter((s) => s.status === 'DELAYED').length;
  const inTransit = store.shipments.filter((s) => s.status === 'IN_TRANSIT').length;
  const onTimeRate = total > 0 ? Math.round(((total - delayed) / total) * 100) : 100;
  res.json({
    totalShipments: total,
    inTransit,
    delayed,
    delivered,
    onTimeRatePct: onTimeRate,
    activeVehicles: store.vehicles.filter((v) => v.status === 'IN_USE').length,
    gpsEventsTotal: store.gpsHistory.length,
    lateGpsEvents: store.gpsHistory.filter((g) => g.isLate).length,
    deadLetterNotifications: store.notifications.filter((n) => n.status === 'DEAD_LETTER').length,
  });
});

apiRouter.post('/integrations/label', authenticate, requireRole('dispatcher', 'warehouse_operator'), (req, res) => {
  const schema = z.object({ trackingNumber: z.string().min(3), destination: z.string().min(3) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid label request' });
    return;
  }
  res.json(generateShippingLabelMock(parsed.data.trackingNumber, parsed.data.destination));
});

apiRouter.post('/webhooks/carrier', (req, res) => {
  const raw = JSON.stringify(req.body || {});
  const sig = req.headers['x-routesphere-signature'] as string | undefined;
  if (!verifyWebhookSignature(raw, sig)) {
    res.status(401).json({ error: 'Invalid webhook HMAC signature' });
    return;
  }
  const eventId = String(req.body?.eventId || '');
  if (!eventId) {
    res.status(400).json({ error: 'Missing eventId' });
    return;
  }
  if (store.webhookEventIds.has(eventId)) {
    res.json({ status: 'DUPLICATE_IGNORED', eventId });
    return;
  }
  store.webhookEventIds.add(eventId);
  res.json({ status: 'PROCESSED', eventId });
});

// --- Incident Simulation (Assessment 15) ---
apiRouter.post('/incidents/simulate', authenticate, requireRole('dispatcher', 'fleet_administrator'), (req, res) => {
  const schema = z.object({
    notificationOutage: z.boolean().optional(),
    gpsDelaySimulation: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid incident flags' });
    return;
  }
  if (parsed.data.notificationOutage !== undefined) {
    store.incidentFlags.notificationOutage = parsed.data.notificationOutage;
  }
  if (parsed.data.gpsDelaySimulation !== undefined) {
    store.incidentFlags.gpsDelaySimulation = parsed.data.gpsDelaySimulation;
  }
  res.json({ incidentFlags: store.incidentFlags });
});

// --- AI Copilot, MCP Tools & Agentic Workflow ---
apiRouter.get('/ai/tools', authenticate, (_req, res) => {
  res.json({ tools: MCP_TOOLS });
});

apiRouter.post('/ai/chat', authenticate, (req, res) => {
  const schema = z.object({ message: z.string().min(2).max(1000) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Message must be 2-1000 characters' });
    return;
  }
  const result = runAiCopilotChat({
    userId: req.user!.userId,
    tenantId: req.user!.tenantId,
    role: req.user!.role,
    message: parsed.data.message,
  });
  res.json(result);
});

apiRouter.post('/ai/agent/run', authenticate, (req, res, next) => {
  const schema = z.object({ goal: z.string().min(3), shipmentId: z.string().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid agent request' });
    return;
  }
  try {
    const wf = startAgenticReassignment({ role: req.user!.role, ...parsed.data });
    res.status(201).json(wf);
  } catch (err) {
    next(err);
  }
});

apiRouter.post('/ai/agent/approve', authenticate, (req, res, next) => {
  const schema = z.object({ runId: z.string().min(3), approved: z.boolean() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid approval payload' });
    return;
  }
  try {
    const wf = approveAgenticWorkflow(parsed.data.runId, req.user!.userId, req.user!.role, parsed.data.approved);
    res.json(wf);
  } catch (err) {
    next(err);
  }
});

apiRouter.post('/ai/feedback', authenticate, (req, res) => {
  const schema = z.object({
    correlationId: z.string().min(3),
    rating: z.enum(['up', 'down']),
    correction: z.string().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid feedback payload' });
    return;
  }
  store.aiFeedback.push({ ...parsed.data, userId: req.user!.userId });
  res.json({ ok: true });
});

// --- OpenAPI Spec (Assessment 13) ---
apiRouter.get('/openapi.json', (_req, res) => {
  res.json({
    openapi: '3.0.3',
    info: { title: 'RouteSphere Logistics & AI API', version: '1.0.0' },
    paths: {
      '/api/v1/auth/login': { post: { summary: 'Authenticate and obtain JWT access + refresh tokens' } },
      '/api/v1/shipments': { get: { summary: 'List role-scoped shipments' }, post: { summary: 'Create shipment order' } },
      '/api/v1/dispatch/assign': { post: { summary: 'Idempotently assign driver & vehicle to shipment' } },
      '/api/v1/tracking/gps': { post: { summary: 'Ingest GPS telemetry (idempotent & out-of-order safe)' } },
      '/api/v1/delivery-proof': { post: { summary: 'Submit Proof of Delivery (POD)' } },
      '/api/v1/ai/chat': { post: { summary: 'Grounded AI Logistics Copilot query' } },
      '/api/v1/ai/agent/run': { post: { summary: 'Start bounded agentic dispatch workflow' } },
    },
  });
});
