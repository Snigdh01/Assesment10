from __future__ import annotations
from datetime import datetime
from typing import Any, Literal, Optional
from pydantic import BaseModel, Field, field_validator


class GeoPoint(BaseModel):
    lat: float = Field(..., ge=-90.0, le=90.0)
    lng: float = Field(..., ge=-180.0, le=180.0)


class RouteStopInput(BaseModel):
    shipment_id: str
    lat: float = Field(..., ge=-90.0, le=90.0)
    lng: float = Field(..., ge=-180.0, le=180.0)
    weight_kg: float = Field(..., gt=0.0)
    window_start_min: int = Field(0, ge=0)
    window_end_min: int = Field(1440, ge=1)
    service_time_min: int = Field(10, ge=0, le=120)

    @field_validator("window_end_min")
    @classmethod
    def check_window(cls, v: int, info: Any) -> int:
        start = info.data.get("window_start_min", 0)
        if v < start:
            raise ValueError("window_end_min must be >= window_start_min")
        return v


class RouteOptimizeRequest(BaseModel):
    depot: GeoPoint
    vehicle_id: str
    vehicle_capacity_kg: float = Field(..., gt=0.0)
    average_speed_kmh: float = Field(50.0, gt=5.0, le=130.0)
    stops: list[RouteStopInput] = Field(..., min_length=1, max_length=100)


class OptimizedStop(BaseModel):
    sequence: int
    shipment_id: str
    lat: float
    lng: float
    distance_from_prev_km: float
    arrival_min: int
    within_window: bool


class RouteOptimizeResponse(BaseModel):
    vehicle_id: str
    total_distance_km: float
    estimated_duration_min: int
    total_weight_kg: float
    capacity_utilization_pct: float
    ordered_stops: list[OptimizedStop]
    limitations: list[str]


class GPSEventIn(BaseModel):
    event_id: str = Field(..., min_length=3, max_length=128)
    shipment_id: str = Field(..., min_length=1)
    vehicle_id: str = Field(..., min_length=1)
    lat: float = Field(..., ge=-90.0, le=90.0)
    lng: float = Field(..., ge=-180.0, le=180.0)
    speed_kmh: float = Field(0.0, ge=0.0, le=220.0)
    heading_deg: float = Field(0.0, ge=0.0, le=360.0)
    recorded_at: datetime


class GPSEventOut(BaseModel):
    event_id: str
    shipment_id: str
    vehicle_id: str
    status: Literal["ACCEPTED", "DUPLICATE_IGNORED", "ACCEPTED_LATE_OUT_OF_ORDER"]
    is_late: bool
    latest_position_updated: bool
    latest_recorded_at: datetime


class LatestPositionOut(BaseModel):
    shipment_id: str
    vehicle_id: str
    lat: float
    lng: float
    speed_kmh: float
    last_recorded_at: datetime
    total_events: int
    late_events_count: int


class ETARequest(BaseModel):
    dest_lat: float = Field(..., ge=-90.0, le=90.0)
    dest_lng: float = Field(..., ge=-180.0, le=180.0)


class ETAResponse(BaseModel):
    shipment_id: str
    remaining_distance_km: float
    eta_minutes: int
    assumed_speed_kmh: float
    based_on_recorded_at: datetime


class KnowledgeDocIn(BaseModel):
    tenant_id: str = Field(..., min_length=1)
    source_type: Literal["SHIPMENT_NOTE", "ROUTE_POLICY", "MAINTENANCE_LOG", "INCIDENT_RCA", "SOP"]
    source_ref: str = Field(..., min_length=1)
    allowed_roles: list[str] = Field(..., min_length=1)
    content: str = Field(..., min_length=1)
    is_revoked: bool = False


class AIQueryRequest(BaseModel):
    tenant_id: str
    user_role: str
    query: str = Field(..., min_length=2, max_length=1000)
    correlation_id: Optional[str] = None


class Citation(BaseModel):
    source_ref: str
    source_type: str
    score: float
    snippet: str


class AIQueryResponse(BaseModel):
    correlation_id: str
    prompt_version: str
    model: str
    status: Literal["SUCCESS", "DEGRADED", "REFUSED"]
    answer: str
    confidence: float
    citations: list[Citation]
    is_verified_fact: bool = False


class AgentRunRequest(BaseModel):
    tenant_id: str
    user_id: str
    user_role: str
    goal: str = Field(..., min_length=3, max_length=500)
    shipment_id: Optional[str] = None
    idempotency_key: str = Field(..., min_length=4, max_length=128)


class AgentApprovalRequest(BaseModel):
    run_id: str
    approver_id: str
    approver_role: str
    approved: bool
    reason: Optional[str] = None
