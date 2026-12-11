from __future__ import annotations
import json
from pathlib import Path
from fastapi import FastAPI, HTTPException
from app.ai_pipeline import ai_pipeline
from app.models import (
    AIQueryRequest,
    AIQueryResponse,
    AgentApprovalRequest,
    AgentRunRequest,
    ETARequest,
    ETAResponse,
    GPSEventIn,
    GPSEventOut,
    KnowledgeDocIn,
    LatestPositionOut,
    RouteOptimizeRequest,
    RouteOptimizeResponse,
)
from app.route_optimizer import optimize_route
from app.tracking_engine import tracking_engine

app = FastAPI(
    title="RouteSphere Python Tracking, Route & AI Service",
    version="1.0.0",
    description="FastAPI microservice for route optimization (Assessment 05), GPS tracking & ETA (Assessment 06/15), and AI/agentic orchestration.",
)


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "service": "routesphere-ai-tracking"}


@app.get("/ready")
def ready() -> dict:
    return {"status": "ready", "docs_indexed": len(ai_pipeline.docs)}


@app.get("/metrics")
def metrics() -> dict:
    return {
        "tracking": tracking_engine.fleet_summary(),
        "ai": ai_pipeline.metrics,
    }


@app.post("/api/v1/routes/optimize", response_model=RouteOptimizeResponse)
def route_optimize(req: RouteOptimizeRequest) -> RouteOptimizeResponse:
    try:
        return optimize_route(req)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/v1/tracking/gps", response_model=GPSEventOut)
def ingest_gps(event: GPSEventIn) -> GPSEventOut:
    return tracking_engine.ingest_event(event)


@app.get("/api/v1/tracking/latest/{shipment_id}", response_model=LatestPositionOut)
def get_latest_position(shipment_id: str) -> LatestPositionOut:
    pos = tracking_engine.get_latest(shipment_id)
    if not pos:
        raise HTTPException(status_code=404, detail="No GPS telemetry found for shipment")
    return pos


@app.get("/api/v1/tracking/history/{shipment_id}")
def get_gps_history(shipment_id: str) -> dict:
    return {
        "shipment_id": shipment_id,
        "events": tracking_engine.event_history.get(shipment_id, []),
    }


@app.post("/api/v1/tracking/eta/{shipment_id}", response_model=ETAResponse)
def get_eta(shipment_id: str, req: ETARequest) -> ETAResponse:
    eta = tracking_engine.calculate_eta(shipment_id, req)
    if not eta:
        raise HTTPException(status_code=404, detail="No GPS telemetry available for ETA")
    return eta


@app.get("/api/v1/tracking/fleet-summary")
def fleet_summary() -> dict:
    return tracking_engine.fleet_summary()


@app.post("/api/v1/ai/ingest")
def ingest_knowledge(doc: KnowledgeDocIn) -> dict:
    return ai_pipeline.ingest_document(doc)


@app.post("/api/v1/ai/query", response_model=AIQueryResponse)
def query_ai(req: AIQueryRequest) -> AIQueryResponse:
    return ai_pipeline.query(req)


@app.post("/api/v1/ai/agent/run")
def run_agent(req: AgentRunRequest) -> dict:
    return ai_pipeline.start_agent_workflow(req)


@app.post("/api/v1/ai/agent/approve")
def approve_agent(req: AgentApprovalRequest) -> dict:
    try:
        res = ai_pipeline.approve_agent_workflow(req)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    if not res:
        raise HTTPException(status_code=404, detail="Agent run not found")
    return res


@app.get("/api/v1/ai/eval")
def run_eval() -> dict:
    eval_path = Path(__file__).resolve().parent.parent / "evals" / "golden_dataset.json"
    cases = json.loads(eval_path.read_text(encoding="utf-8"))
    passed = 0
    results = []
    for case in cases:
        resp = ai_pipeline.query(
            AIQueryRequest(
                tenant_id=case["tenant_id"],
                user_role=case["user_role"],
                query=case["query"],
            )
        )
        ok = resp.status == case["expected_status"]
        if case.get("expect_citations") is True:
            ok = ok and len(resp.citations) > 0
        if case.get("expect_citations") is False:
            ok = ok and len(resp.citations) == 0
        if ok:
            passed += 1
        results.append({"id": case["id"], "passed": ok, "status": resp.status})
    return {
        "total": len(cases),
        "passed": passed,
        "pass_rate": round(passed / max(1, len(cases)), 2),
        "results": results,
    }
