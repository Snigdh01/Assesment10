from __future__ import annotations
from datetime import datetime, timezone
from typing import Dict, List, Optional
from app.models import (
    ETARequest,
    ETAResponse,
    GPSEventIn,
    GPSEventOut,
    LatestPositionOut,
)
from app.route_optimizer import haversine_km


def _normalize_dt(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


class TrackingEngine:
    """
    Assessment 06 & 15 (Capstone):
    - Idempotent GPS event ingestion (deduplicates by event_id)
    - Preserves full append-only event history
    - Out-of-order safe: only advances latest_position if recorded_at >= current latest
    """

    def __init__(self) -> None:
        self.seen_event_ids: set[str] = set()
        self.event_history: Dict[str, List[dict]] = {}
        self.latest_positions: Dict[str, dict] = {}
        self.late_counts: Dict[str, int] = {}

    def ingest_event(self, event: GPSEventIn) -> GPSEventOut:
        if event.event_id in self.seen_event_ids:
            current = self.latest_positions.get(event.shipment_id)
            return GPSEventOut(
                event_id=event.event_id,
                shipment_id=event.shipment_id,
                vehicle_id=event.vehicle_id,
                status="DUPLICATE_IGNORED",
                is_late=False,
                latest_position_updated=False,
                latest_recorded_at=current["last_recorded_at"]
                if current
                else _normalize_dt(event.recorded_at),
            )

        rec_at = _normalize_dt(event.recorded_at)
        current = self.latest_positions.get(event.shipment_id)
        is_late = False
        updated_latest = False

        if current is None or rec_at >= current["last_recorded_at"]:
            self.latest_positions[event.shipment_id] = {
                "shipment_id": event.shipment_id,
                "vehicle_id": event.vehicle_id,
                "lat": event.lat,
                "lng": event.lng,
                "speed_kmh": event.speed_kmh,
                "last_recorded_at": rec_at,
            }
            updated_latest = True
        else:
            is_late = True
            self.late_counts[event.shipment_id] = (
                self.late_counts.get(event.shipment_id, 0) + 1
            )

        self.seen_event_ids.add(event.event_id)
        self.event_history.setdefault(event.shipment_id, []).append(
            {
                "event_id": event.event_id,
                "vehicle_id": event.vehicle_id,
                "lat": event.lat,
                "lng": event.lng,
                "speed_kmh": event.speed_kmh,
                "heading_deg": event.heading_deg,
                "recorded_at": rec_at.isoformat(),
                "is_late": is_late,
            }
        )

        return GPSEventOut(
            event_id=event.event_id,
            shipment_id=event.shipment_id,
            vehicle_id=event.vehicle_id,
            status="ACCEPTED_LATE_OUT_OF_ORDER" if is_late else "ACCEPTED",
            is_late=is_late,
            latest_position_updated=updated_latest,
            latest_recorded_at=self.latest_positions[event.shipment_id][
                "last_recorded_at"
            ],
        )

    def get_latest(self, shipment_id: str) -> Optional[LatestPositionOut]:
        pos = self.latest_positions.get(shipment_id)
        if not pos:
            return None
        history = self.event_history.get(shipment_id, [])
        return LatestPositionOut(
            shipment_id=shipment_id,
            vehicle_id=pos["vehicle_id"],
            lat=pos["lat"],
            lng=pos["lng"],
            speed_kmh=pos["speed_kmh"],
            last_recorded_at=pos["last_recorded_at"],
            total_events=len(history),
            late_events_count=self.late_counts.get(shipment_id, 0),
        )

    def calculate_eta(self, shipment_id: str, req: ETARequest) -> Optional[ETAResponse]:
        pos = self.latest_positions.get(shipment_id)
        if not pos:
            return None
        dist_km = haversine_km(pos["lat"], pos["lng"], req.dest_lat, req.dest_lng)
        speed = pos["speed_kmh"] if pos["speed_kmh"] >= 10.0 else 45.0
        eta_min = max(1, int(round((dist_km / speed) * 60.0)))
        return ETAResponse(
            shipment_id=shipment_id,
            remaining_distance_km=round(dist_km, 2),
            eta_minutes=eta_min,
            assumed_speed_kmh=round(speed, 1),
            based_on_recorded_at=pos["last_recorded_at"],
        )

    def fleet_summary(self) -> dict:
        total_events = sum(len(v) for v in self.event_history.values())
        late_events = sum(self.late_counts.values())
        active_shipments = len(self.latest_positions)
        speeds = [p["speed_kmh"] for p in self.latest_positions.values()]
        avg_speed = round(sum(speeds) / len(speeds), 1) if speeds else 0.0
        return {
            "active_tracked_shipments": active_shipments,
            "total_events_ingested": total_events,
            "late_out_of_order_events": late_events,
            "average_speed_kmh": avg_speed,
        }


tracking_engine = TrackingEngine()
