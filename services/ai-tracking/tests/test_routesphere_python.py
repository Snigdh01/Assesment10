import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_health_and_ready():
    assert client.get("/health").status_code == 200
    r = client.get("/ready")
    assert r.status_code == 200
    assert r.json()["docs_indexed"] >= 3


def test_route_optimization_success_and_capacity_failure():
    payload = {
        "depot": {"lat": 37.7749, "lng": -122.4194},
        "vehicle_id": "VEH-01",
        "vehicle_capacity_kg": 1000,
        "average_speed_kmh": 60,
        "stops": [
            {"shipment_id": "S1", "lat": 37.8044, "lng": -122.2712, "weight_kg": 300, "window_end_min": 120},
            {"shipment_id": "S2", "lat": 37.3382, "lng": -121.8863, "weight_kg": 400, "window_end_min": 240},
        ],
    }
    res = client.post("/api/v1/routes/optimize", json=payload)
    assert res.status_code == 200
    data = res.json()
    assert len(data["ordered_stops"]) == 2
    assert data["capacity_utilization_pct"] == 70.0

    # Overweight boundary failure
    payload["stops"][0]["weight_kg"] = 900
    bad = client.post("/api/v1/routes/optimize", json=payload)
    assert bad.status_code == 400


def test_gps_out_of_order_and_duplicate_idempotency():
    # Newer event arrives first
    e_new = {
        "event_id": "evt-new-100",
        "shipment_id": "SHP-CAP-1",
        "vehicle_id": "VEH-01",
        "lat": 37.78,
        "lng": -122.40,
        "speed_kmh": 55,
        "heading_deg": 90,
        "recorded_at": "2026-12-11T10:15:00Z",
    }
    r1 = client.post("/api/v1/tracking/gps", json=e_new)
    assert r1.status_code == 200
    assert r1.json()["status"] == "ACCEPTED"
    assert r1.json()["latest_position_updated"] is True

    # Duplicate event ignored
    r_dup = client.post("/api/v1/tracking/gps", json=e_new)
    assert r_dup.status_code == 200
    assert r_dup.json()["status"] == "DUPLICATE_IGNORED"

    # Older out-of-order event arrives late -> history preserved, latest_position NOT overwritten
    e_old = {
        "event_id": "evt-old-99",
        "shipment_id": "SHP-CAP-1",
        "vehicle_id": "VEH-01",
        "lat": 37.70,
        "lng": -122.45,
        "speed_kmh": 40,
        "heading_deg": 90,
        "recorded_at": "2026-12-11T10:05:00Z",
    }
    r_old = client.post("/api/v1/tracking/gps", json=e_old)
    assert r_old.status_code == 200
    assert r_old.json()["status"] == "ACCEPTED_LATE_OUT_OF_ORDER"
    assert r_old.json()["latest_position_updated"] is False

    latest = client.get("/api/v1/tracking/latest/SHP-CAP-1").json()
    assert latest["lat"] == 37.78
    assert latest["total_events"] == 2
    assert latest["late_events_count"] == 1


def test_impossible_gps_coordinates_rejected():
    bad = {
        "event_id": "evt-bad-coord",
        "shipment_id": "SHP-CAP-1",
        "vehicle_id": "VEH-01",
        "lat": 120.0,
        "lng": -122.4,
        "speed_kmh": 50,
        "heading_deg": 0,
        "recorded_at": "2026-12-11T10:20:00Z",
    }
    res = client.post("/api/v1/tracking/gps", json=bad)
    assert res.status_code == 422


def test_ai_eval_and_agentic_human_approval():
    eval_res = client.get("/api/v1/ai/eval")
    assert eval_res.status_code == 200
    assert eval_res.json()["pass_rate"] == 1.0

    # Agentic workflow requiring human approval
    run = client.post(
        "/api/v1/ai/agent/run",
        json={
            "tenant_id": "tenant-alpha",
            "user_id": "u-1",
            "user_role": "dispatcher",
            "goal": "Reassign delayed shipment SHP-1001 to backup driver",
            "shipment_id": "SHP-1001",
            "idempotency_key": "idem-agent-1",
        },
    ).json()
    assert run["state"] == "AWAITING_HUMAN_APPROVAL"

    # Driver cannot approve
    forbidden = client.post(
        "/api/v1/ai/agent/approve",
        json={
            "run_id": run["run_id"],
            "approver_id": "u-driver",
            "approver_role": "driver",
            "approved": True,
        },
    )
    assert forbidden.status_code == 403

    # Dispatcher approves
    approved = client.post(
        "/api/v1/ai/agent/approve",
        json={
            "run_id": run["run_id"],
            "approver_id": "u-disp",
            "approver_role": "dispatcher",
            "approved": True,
            "reason": "Verified driver availability",
        },
    ).json()
    assert approved["state"] == "COMPLETED"
