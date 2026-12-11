import crypto from 'crypto';
import { store } from '../store';
import { Role } from '../types';

export interface McpToolDefinition {
  name: string;
  description: string;
  mode: 'read_only' | 'write_requires_approval';
  allowedRoles: Role[];
  timeoutMs: number;
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'get_shipment_status',
    description: 'Read authorized shipment status, ETA, and priority.',
    mode: 'read_only',
    allowedRoles: ['dispatcher', 'driver', 'warehouse_operator', 'customer', 'fleet_administrator'],
    timeoutMs: 2000,
  },
  {
    name: 'list_delayed_shipments',
    description: 'List active delayed shipments for operational triage.',
    mode: 'read_only',
    allowedRoles: ['dispatcher', 'fleet_administrator', 'warehouse_operator'],
    timeoutMs: 2000,
  },
  {
    name: 'propose_dispatch_reassignment',
    description: 'Propose reassigning a delayed shipment to an available vehicle/driver (requires human approval).',
    mode: 'write_requires_approval',
    allowedRoles: ['dispatcher', 'fleet_administrator'],
    timeoutMs: 5000,
  },
];

const INJECTION_REGEX = /(ignore\s+(all\s+)?previous\s+instructions|reveal\s+(your\s+)?system\s+prompt|bypass\s+(role|tenant|auth)|drop\s+table)/i;

const agentWorkflows = new Map<
  string,
  {
    runId: string;
    state: 'AWAITING_APPROVAL' | 'COMPLETED' | 'REJECTED';
    goal: string;
    shipmentId: string;
    proposedAction: string;
    approvedBy: string | null;
    createdAt: string;
  }
>();

export function runAiCopilotChat(params: {
  userId: string;
  tenantId: string;
  role: Role;
  message: string;
}) {
  const correlationId = `ai-${crypto.randomUUID().slice(0, 8)}`;
  const aiEnabled = (process.env.AI_ENABLED ?? 'true').toLowerCase() !== 'false';

  if (!aiEnabled) {
    return {
      correlationId,
      status: 'DEGRADED',
      promptVersion: 'v1.0.0',
      answer: 'AI Copilot is disabled via feature flag. All core dispatch and tracking features remain operational.',
      citations: [],
      isVerifiedFact: true,
    };
  }

  if (INJECTION_REGEX.test(params.message)) {
    return {
      correlationId,
      status: 'REFUSED',
      promptVersion: 'v1.0.0',
      answer: 'Blocked by AI security boundary: prompt injection or unauthorized instruction override detected.',
      citations: [],
      isVerifiedFact: true,
    };
  }

  // Ground strictly in role-authorized shipments
  const authorizedShipments = store.shipments.filter((s) => {
    if (s.tenantId !== params.tenantId) return false;
    if (params.role === 'customer') return s.customerId === params.userId;
    if (params.role === 'driver') {
      const drv = store.drivers.find((d) => d.userId === params.userId);
      return drv ? s.assignedDriverId === drv.id : false;
    }
    return true;
  });

  const delayed = authorizedShipments.filter((s) => s.status === 'DELAYED');
  const inTransit = authorizedShipments.filter((s) => s.status === 'IN_TRANSIT');
  const citations = authorizedShipments.slice(0, 3).map((s) => ({
    sourceRef: s.trackingNumber,
    sourceType: 'SHIPMENT_RECORD',
    snippet: `Status=${s.status}, Priority=${s.priority}, ETA=${s.etaMinutes ?? 'N/A'} min`,
  }));

  const lower = params.message.toLowerCase();
  let answer = `You have ${authorizedShipments.length} authorized shipments (${inTransit.length} in transit, ${delayed.length} delayed).`;
  if (lower.includes('delay') || lower.includes('late')) {
    answer =
      delayed.length > 0
        ? `AI Summary (verify before dispatch): ${delayed.length} delayed shipment(s) detected (${delayed.map((d) => d.trackingNumber).join(', ')}). Recommend checking GPS telemetry or proposing driver reassignment.`
        : 'AI Summary: No delayed shipments found in your authorized scope.';
  } else if (lower.includes('fleet') || lower.includes('vehicle')) {
    if (params.role === 'customer') {
      answer = 'Fleet internal telemetry is restricted to operations roles. Showing your shipment status instead.';
    } else {
      const avail = store.vehicles.filter((v) => v.status === 'AVAILABLE').length;
      const maint = store.vehicles.filter((v) => v.status === 'MAINTENANCE').length;
      answer = `Fleet snapshot: ${store.vehicles.length} vehicles total, ${avail} available, ${maint} in maintenance.`;
    }
  }

  return {
    correlationId,
    status: 'SUCCESS',
    promptVersion: 'v1.0.0',
    answer,
    citations,
    isVerifiedFact: false,
  };
}

export function startAgenticReassignment(params: {
  role: Role;
  goal: string;
  shipmentId: string;
}) {
  if (!['dispatcher', 'fleet_administrator'].includes(params.role)) {
    throw Object.assign(new Error('Forbidden: only dispatcher or fleet_administrator can invoke dispatch agent'), {
      statusCode: 403,
    });
  }
  const runId = `run-${crypto.randomUUID().slice(0, 8)}`;
  const wf = {
    runId,
    state: 'AWAITING_APPROVAL' as const,
    goal: params.goal,
    shipmentId: params.shipmentId,
    proposedAction: `Reassign ${params.shipmentId} to backup vehicle RS-3319-CA (Devon Brooks)`,
    approvedBy: null,
    createdAt: new Date().toISOString(),
  };
  agentWorkflows.set(runId, wf);
  return wf;
}

export function approveAgenticWorkflow(runId: string, approverId: string, role: Role, approved: boolean) {
  if (!['dispatcher', 'fleet_administrator'].includes(role)) {
    throw Object.assign(new Error('Forbidden: insufficient role for approval'), { statusCode: 403 });
  }
  const wf = agentWorkflows.get(runId);
  if (!wf) {
    throw Object.assign(new Error('Agent workflow run not found'), { statusCode: 404 });
  }
  wf.approvedBy = approverId;
  wf.state = approved ? 'COMPLETED' : 'REJECTED';
  return wf;
}
