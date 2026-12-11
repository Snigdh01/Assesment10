# RouteSphere — Fleet, Shipment, Dispatch & Real-Time Delivery Tracking Platform

Unified 15-Assessment Capstone + AI & Agentic Engineering Extensions.

## Architecture Overview

```mermaid
flowchart LR
  UI["Next.js 15 App Router (apps/web)"] -->|REST + JWT| API["Express TypeScript API (apps/api)"]
  API -->|Route Opt / GPS / AI| PY["FastAPI Python Service (services/ai-tracking)"]
  API --> PG["PostgreSQL + pgvector (db/migrations)"]
  API --> RD["Redis (Queue / Cache)"]
```

## Core Modules & User Roles
- **Roles**: `dispatcher`, `driver`, `warehouse_operator`, `customer`, `fleet_administrator`
- **Modules**: Shipment Orders, Fleet, Drivers, Warehouse, Route Planning (Haversine + 2-opt), GPS Events (out-of-order & duplicate safe), ETA, Dispatch (idempotent), Proof of Delivery (POD), Maintenance, Notifications (retry + dead-letter), Analytics, and AI Copilot (role-scoped RAG + Human-in-the-Loop Agentic Workflow).

## Quick Start (Local Development)

### 1. Python FastAPI Service (`:8000`)
```bash
cd services/ai-tracking
pip install -r requirements.txt
python -m pytest -v
uvicorn app.main:app --reload --port 8000
```

### 2. Express REST API (`:4000`)
```bash
cd apps/api
npm install
npm run typecheck
npm run test
npm run dev
```

### 3. Next.js Command Center UI (`:3000`)
```bash
cd apps/web
npm install
npm run typecheck
npm run test
npm run dev
```

### 4. Docker Compose (Full Stack + PostgreSQL/pgvector + Redis)
```bash
cp .env.example .env
docker compose up --build
```

## Known Limitations & Trade-Offs
- **Local Standalone Mode**: Express API uses an in-memory seeded store by default so reviewers can run and test immediately without a local Postgres daemon; production PostgreSQL + `pgvector` schemas are provided in `db/migrations/`.
- **Route Optimization**: Uses Haversine distance + Nearest-Neighbor + 2-opt heuristic (`O(N^2)`), which is fast and deterministic but does not use live road-network traffic graphs.
- **External Integrations**: Maps geocoding, shipping labels, and carrier notifications use deterministic sandbox mocks with configurable failure simulation.
