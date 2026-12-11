# RouteSphere Incident Simulation RCA & Operational Runbook (Assessment 15)

## 1. Out-of-Order & Duplicate GPS Telemetry (Capstone Challenge)
- **Symptom**: Vehicle marker jumps backward on dispatcher map or duplicate GPS events inflate telemetry counts.
- **Root Cause**: Mobile/cellular gateways buffer pings during dead zones and deliver older events after newer events arrive, or retry identical `event_id` payloads.
- **Remediation**:
  1. Deduplicate by `event_id` in `gps_events` (`UNIQUE` constraint + in-memory `seen_event_ids` set).
  2. Append every valid event to `gps_events` with `is_late = true` when `recorded_at < latest_position.last_recorded_at`.
  3. Only update `shipment_latest_positions` when `recorded_at >= last_recorded_at`.
- **Verification**: Automated tests in `services/ai-tracking/tests/test_routesphere_python.py` and `apps/api/tests/api.test.ts`.

## 2. Notification Provider 503 Outage
- **Symptom**: Dispatch succeeds, but customer/driver notifications fail with `503`.
- **Remediation**: `sendNotificationWithRetry` retries up to 3 times with idempotency key and moves failed messages to `DEAD_LETTER` status without blocking shipment dispatch.
- **Recovery**: Toggle `notificationOutage: false` via `POST /api/v1/incidents/simulate` and replay dead-letter items.

## 3. AI Provider Degradation / Prompt Injection
- **Symptom**: Suspected prompt injection or LLM provider timeout.
- **Containment**: Prompt-injection regex & role-scoped retrieval block unauthorized queries (`status: REFUSED`); setting `AI_ENABLED=false` degrades AI Copilot gracefully while keeping all core logistics workflows 100% operational.
