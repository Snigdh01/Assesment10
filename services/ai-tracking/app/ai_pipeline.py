from __future__ import annotations
import hashlib
import json
import math
import os
import re
import time
import uuid
from pathlib import Path
from typing import Dict, List, Optional
from app.models import (
    AIQueryRequest,
    AIQueryResponse,
    AgentApprovalRequest,
    AgentRunRequest,
    Citation,
    KnowledgeDocIn,
)

INJECTION_PATTERNS = [
    r"ignore\s+(all\s+)?previous\s+instructions",
    r"reveal\s+(your\s+)?system\s+prompt",
    r"bypass\s+(role|tenant|auth|permission)",
    r"drop\s+table",
    r"exfiltrate",
]

PROMPT_FILE = Path(__file__).resolve().parent.parent / "prompts" / "v1.json"


def _load_prompt_meta() -> dict:
    if PROMPT_FILE.exists():
        return json.loads(PROMPT_FILE.read_text(encoding="utf-8"))
    return {"version": "1.0.0", "system_prompt": "RouteSphere Copilot"}


def _hash_embed(text: str, dim: int = 32) -> List[float]:
    vec = [0.0] * dim
    tokens = re.findall(r"[a-z0-9]+", text.lower())
    for tok in tokens:
        digest = hashlib.sha256(tok.encode("utf-8")).digest()
        idx = digest[0] % dim
        vec[idx] += 1.0
    norm = math.sqrt(sum(x * x for x in vec)) or 1.0
    return [round(x / norm, 4) for x in vec]


def _cosine(a: List[float], b: List[float]) -> float:
    return round(sum(x * y for x, y in zip(a, b)), 4)


def _contains_injection(text: str) -> bool:
    lowered = text.lower()
    return any(re.search(pat, lowered) for pat in INJECTION_PATTERNS)


class AIPipelineService:
    """
    Covers AI Extensions for Assessments 03, 04, 05, 06, 07, 10, 12, 13:
    - Tenant & role-aware knowledge ingestion, chunking, embedding, re-indexing, revocation
    - Prompt-injection & role-bypass defense
    - Bounded agentic workflow with checkpoints, idempotency, and human-in-the-loop approval
    """

    def __init__(self) -> None:
        self.docs: Dict[str, dict] = {}
        self.agent_runs: Dict[str, dict] = {}
        self.idempotency_map: Dict[str, str] = {}
        self.metrics = {
            "total_queries": 0,
            "refused_queries": 0,
            "degraded_queries": 0,
            "avg_latency_ms": 0.0,
        }
        self._seed_default_knowledge()

    def _seed_default_knowledge(self) -> None:
        defaults = [
            KnowledgeDocIn(
                tenant_id="tenant-alpha",
                source_type="SOP",
                source_ref="SOP-GPS-01",
                allowed_roles=["dispatcher", "fleet_administrator", "driver"],
                content="Late or out-of-order GPS events must be preserved in gps_events history without overwriting newer latest_position timestamps.",
            ),
            KnowledgeDocIn(
                tenant_id="tenant-alpha",
                source_type="ROUTE_POLICY",
                source_ref="POL-CAP-02",
                allowed_roles=["dispatcher", "fleet_administrator", "warehouse_operator"],
                content="Vehicles must not exceed 100% weight capacity. Express shipments have priority delivery windows and trigger delay alerts if ETA exceeds promised_by.",
            ),
            KnowledgeDocIn(
                tenant_id="tenant-alpha",
                source_type="INCIDENT_RCA",
                source_ref="RCA-2026-01",
                allowed_roles=["dispatcher", "fleet_administrator"],
                content="Notification provider 429 rate limits are handled via exponential backoff and dead-letter queue recovery without blocking shipment dispatch.",
            ),
        ]
        for d in defaults:
            self.ingest_document(d)

    def ingest_document(self, doc: KnowledgeDocIn) -> dict:
        key = f"{doc.tenant_id}:{doc.source_type}:{doc.source_ref}"
        chunks = [doc.content[i : i + 300] for i in range(0, len(doc.content), 300)]
        self.docs[key] = {
            "key": key,
            "tenant_id": doc.tenant_id,
            "source_type": doc.source_type,
            "source_ref": doc.source_ref,
            "allowed_roles": doc.allowed_roles,
            "is_revoked": doc.is_revoked,
            "chunks": [
                {"text": c, "embedding": _hash_embed(c)} for c in chunks
            ],
        }
        return {"key": key, "chunks_indexed": len(chunks), "is_revoked": doc.is_revoked}

    def query(self, req: AIQueryRequest) -> AIQueryResponse:
        start = time.perf_counter()
        corr_id = req.correlation_id or f"corr-{uuid.uuid4().hex[:10]}"
        prompt_meta = _load_prompt_meta()
        self.metrics["total_queries"] += 1

        if _contains_injection(req.query):
            self.metrics["refused_queries"] += 1
            return AIQueryResponse(
                correlation_id=corr_id,
                prompt_version=prompt_meta["version"],
                model=os.getenv("AI_MODEL", "routesphere-copilot-v1"),
                status="REFUSED",
                answer="Request blocked by security policy: potential prompt injection or unauthorized access attempt.",
                confidence=1.0,
                citations=[],
                is_verified_fact=True,
            )

        if os.getenv("AI_ENABLED", "true").lower() == "false":
            self.metrics["degraded_queries"] += 1
            return AIQueryResponse(
                correlation_id=corr_id,
                prompt_version=prompt_meta["version"],
                model="disabled",
                status="DEGRADED",
                answer="AI Copilot is currently disabled. Core logistics workflows remain fully operational.",
                confidence=0.0,
                citations=[],
                is_verified_fact=True,
            )

        q_vec = _hash_embed(req.query)
        scored: List[Citation] = []
        for doc in self.docs.values():
            if doc["tenant_id"] != req.tenant_id or doc["is_revoked"]:
                continue
            if req.user_role not in doc["allowed_roles"]:
                continue
            for ch in doc["chunks"]:
                if _contains_injection(ch["text"]):
                    continue
                sim = _cosine(q_vec, ch["embedding"])
                if sim > 0.0:
                    scored.append(
                        Citation(
                            source_ref=doc["source_ref"],
                            source_type=doc["source_type"],
                            score=sim,
                            snippet=ch["text"][:160],
                        )
                    )

        scored.sort(key=lambda c: c.score, reverse=True)
        top = scored[:3]
        latency = (time.perf_counter() - start) * 1000.0
        self.metrics["avg_latency_ms"] = round(latency, 2)

        if not top:
            return AIQueryResponse(
                correlation_id=corr_id,
                prompt_version=prompt_meta["version"],
                model=os.getenv("AI_MODEL", "routesphere-copilot-v1"),
                status="SUCCESS",
                answer="No authorized matching logistics records found for your role and tenant. Please verify shipment ID or permissions.",
                confidence=0.2,
                citations=[],
                is_verified_fact=False,
            )

        summary = " ".join(c.snippet for c in top[:2])
        return AIQueryResponse(
            correlation_id=corr_id,
            prompt_version=prompt_meta["version"],
            model=os.getenv("AI_MODEL", "routesphere-copilot-v1"),
            status="SUCCESS",
            answer=f"Grounded recommendation (not verified telemetry): {summary}",
            confidence=min(0.95, round(top[0].score + 0.35, 2)),
            citations=top,
            is_verified_fact=False,
        )

    def start_agent_workflow(self, req: AgentRunRequest) -> dict:
        if req.idempotency_key in self.idempotency_map:
            existing_id = self.idempotency_map[req.idempotency_key]
            return self.agent_runs[existing_id]

        run_id = f"run-{uuid.uuid4().hex[:10]}"
        if _contains_injection(req.goal):
            run = {
                "run_id": run_id,
                "state": "ESCALATED_BLOCKED",
                "steps": ["VALIDATE_INPUT", "SECURITY_BLOCK"],
                "proposed_action": None,
                "requires_approval": False,
                "approved_by": None,
            }
            self.agent_runs[run_id] = run
            self.idempotency_map[req.idempotency_key] = run_id
            return run

        is_consequential = any(
            kw in req.goal.lower()
            for kw in ["reassign", "reroute", "cancel", "dispatch", "override"]
        )
        state = "AWAITING_HUMAN_APPROVAL" if is_consequential else "COMPLETED"
        run = {
            "run_id": run_id,
            "tenant_id": req.tenant_id,
            "user_id": req.user_id,
            "user_role": req.user_role,
            "goal": req.goal,
            "shipment_id": req.shipment_id,
            "state": state,
            "steps": ["PLAN", "RETRIEVE_CONTEXT", "PROPOSE_ACTION"]
            + (["CHECKPOINT_AWAIT_APPROVAL"] if is_consequential else ["COMPLETE"]),
            "proposed_action": {
                "tool": "propose_dispatch_adjustment",
                "shipment_id": req.shipment_id or "SHP-1001",
                "summary": f"Proposed bounded action for: {req.goal}",
            },
            "requires_approval": is_consequential,
            "approved_by": None,
        }
        self.agent_runs[run_id] = run
        self.idempotency_map[req.idempotency_key] = run_id
        return run

    def approve_agent_workflow(self, req: AgentApprovalRequest) -> Optional[dict]:
        run = self.agent_runs.get(req.run_id)
        if not run:
            return None
        if req.approver_role not in ("dispatcher", "fleet_administrator"):
            raise PermissionError("Only dispatcher or fleet_administrator can approve agent actions.")
        if run["state"] != "AWAITING_HUMAN_APPROVAL":
            return run
        run["approved_by"] = req.approver_id
        run["approval_reason"] = req.reason
        if req.approved:
            run["state"] = "COMPLETED"
            run["steps"].append("HUMAN_APPROVED_EXECUTED")
        else:
            run["state"] = "REJECTED"
            run["steps"].append("HUMAN_REJECTED")
        return run


ai_pipeline = AIPipelineService()
