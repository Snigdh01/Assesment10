from __future__ import annotations
import math
from app.models import (
    GeoPoint,
    OptimizedStop,
    RouteOptimizeRequest,
    RouteOptimizeResponse,
    RouteStopInput,
)

EARTH_RADIUS_KM = 6371.0

LIMITATIONS = [
    "Uses Haversine great-circle distance rather than live road-network graph.",
    "Nearest-neighbor + 2-opt heuristic is fast O(N^2) but not guaranteed globally optimal for >20 stops.",
    "Assumes constant average vehicle speed without real-time traffic feeds.",
]


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)
    a = (
        math.sin(d_phi / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    )
    return 2 * EARTH_RADIUS_KM * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def _route_distance(depot: GeoPoint, stops: list[RouteStopInput]) -> float:
    if not stops:
        return 0.0
    total = haversine_km(depot.lat, depot.lng, stops[0].lat, stops[0].lng)
    for i in range(len(stops) - 1):
        total += haversine_km(
            stops[i].lat, stops[i].lng, stops[i + 1].lat, stops[i + 1].lng
        )
    return total


def optimize_route(req: RouteOptimizeRequest) -> RouteOptimizeResponse:
    total_weight = sum(s.weight_kg for s in req.stops)
    if total_weight > req.vehicle_capacity_kg:
        raise ValueError(
            f"Total cargo weight ({total_weight:.1f} kg) exceeds vehicle capacity ({req.vehicle_capacity_kg:.1f} kg)"
        )

    # Nearest-neighbor initial tour weighted by delivery window urgency
    remaining = list(req.stops)
    ordered: list[RouteStopInput] = []
    cur_lat, cur_lng = req.depot.lat, req.depot.lng

    while remaining:
        best_idx = 0
        best_score = float("inf")
        for idx, candidate in enumerate(remaining):
            dist = haversine_km(cur_lat, cur_lng, candidate.lat, candidate.lng)
            # Slight urgency bias for tighter delivery windows
            score = dist + (candidate.window_end_min * 0.01)
            if score < best_score:
                best_score = score
                best_idx = idx
        chosen = remaining.pop(best_idx)
        ordered.append(chosen)
        cur_lat, cur_lng = chosen.lat, chosen.lng

    # 2-opt local improvement for distance reduction
    improved = True
    while improved and len(ordered) >= 3:
        improved = False
        best_dist = _route_distance(req.depot, ordered)
        for i in range(len(ordered) - 1):
            for j in range(i + 1, len(ordered)):
                candidate = ordered[:i] + list(reversed(ordered[i : j + 1])) + ordered[j + 1 :]
                cand_dist = _route_distance(req.depot, candidate)
                if cand_dist + 1e-6 < best_dist:
                    ordered = candidate
                    best_dist = cand_dist
                    improved = True
                    break
            if improved:
                break

    # Compute arrival times & window compliance
    result_stops: list[OptimizedStop] = []
    cur_lat, cur_lng = req.depot.lat, req.depot.lng
    elapsed_min = 0.0
    total_dist = 0.0

    for seq, stop in enumerate(ordered, start=1):
        leg_km = haversine_km(cur_lat, cur_lng, stop.lat, stop.lng)
        travel_min = (leg_km / req.average_speed_kmh) * 60.0
        elapsed_min += travel_min
        arrival = int(round(elapsed_min))
        if arrival < stop.window_start_min:
            arrival = stop.window_start_min
            elapsed_min = float(arrival)
        within_window = arrival <= stop.window_end_min
        result_stops.append(
            OptimizedStop(
                sequence=seq,
                shipment_id=stop.shipment_id,
                lat=stop.lat,
                lng=stop.lng,
                distance_from_prev_km=round(leg_km, 2),
                arrival_min=arrival,
                within_window=within_window,
            )
        )
        total_dist += leg_km
        elapsed_min += stop.service_time_min
        cur_lat, cur_lng = stop.lat, stop.lng

    return RouteOptimizeResponse(
        vehicle_id=req.vehicle_id,
        total_distance_km=round(total_dist, 2),
        estimated_duration_min=int(round(elapsed_min)),
        total_weight_kg=round(total_weight, 2),
        capacity_utilization_pct=round((total_weight / req.vehicle_capacity_kg) * 100.0, 1),
        ordered_stops=result_stops,
        limitations=LIMITATIONS,
    )
