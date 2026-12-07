import { isFakeOrDefaultCoordinate, haversineDistanceKm, estimateEtaMinutes } from "./partnerDispatch.service";

export interface RoutePoint {
  latitude: number;
  longitude: number;
  label?: string;
}

export interface RouteLegSummary {
  label: string;
  startAddress: string;
  endAddress: string;
  distanceKm: number;
  durationMinutes: number;
  distanceText: string;
  durationText: string;
  encodedPolyline: string | null;
}

export interface DirectionsResult {
  routeSource: "google_directions" | "haversine";
  cached: boolean;
  totalDistanceKm: number;
  totalDurationMinutes: number;
  distanceText: string;
  durationText: string;
  encodedPolyline: string | null;
  legs: RouteLegSummary[];
}

interface CacheEntry {
  expiresAt: number;
  value: DirectionsResult;
}

const CACHE_TTL_MS = 45 * 1000;
const MAX_CACHE_ENTRIES = 500;
const RATE_WINDOW_MS = 60 * 1000;
const MAX_LIVE_CALLS_PER_WINDOW = 30;

const routeCache = new Map<string, CacheEntry>();
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

const quantize = (coord: number): string => coord.toFixed(4);

const formatKmText = (km: number): string =>
  km < 1 ? `${Math.max(10, Math.round(km * 1000))} m` : `${km.toFixed(1)} km`;

export class DirectionsRateLimitError extends Error {
  statusCode = 429;
  constructor(message = "Too many route requests. Please wait a moment and retry.") {
    super(message);
    this.name = "DirectionsRateLimitError";
  }
}

export class DirectionsValidationError extends Error {
  statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = "DirectionsValidationError";
  }
}

export function clearDirectionsCacheAndLimits() {
  routeCache.clear();
  rateBuckets.clear();
}

function assertValidPoint(point: RoutePoint, fieldName: string) {
  if (
    !point ||
    !Number.isFinite(Number(point.latitude)) ||
    !Number.isFinite(Number(point.longitude)) ||
    isFakeOrDefaultCoordinate(Number(point.latitude), Number(point.longitude))
  ) {
    throw new DirectionsValidationError(`Valid non-placeholder coordinates are required for ${fieldName}.`);
  }
}

function consumeRateLimit(callerKey: string) {
  const now = Date.now();
  const existing = rateBuckets.get(callerKey);
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(callerKey, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return;
  }
  if (existing.count >= MAX_LIVE_CALLS_PER_WINDOW) {
    throw new DirectionsRateLimitError();
  }
  existing.count += 1;
}

function buildHaversineLegs(
  origin: RoutePoint,
  destination: RoutePoint,
  waypoint?: RoutePoint | null
): DirectionsResult {
  const points: RoutePoint[] = waypoint ? [origin, waypoint, destination] : [origin, destination];
  const legs: RouteLegSummary[] = [];
  let totalDistanceKm = 0;
  let totalDurationMinutes = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dist = haversineDistanceKm(a.latitude, a.longitude, b.latitude, b.longitude);
    const eta = estimateEtaMinutes(dist);
    totalDistanceKm += dist;
    totalDurationMinutes += eta;
    legs.push({
      label:
        waypoint && i === 0
          ? "Partner to Shop"
          : waypoint && i === 1
          ? "Shop to Customer"
          : "Partner to Customer",
      startAddress: a.label || "",
      endAddress: b.label || "",
      distanceKm: Number(dist.toFixed(2)),
      durationMinutes: eta,
      distanceText: formatKmText(dist),
      durationText: `${eta} min`,
      encodedPolyline: null,
    });
  }

  return {
    routeSource: "haversine",
    cached: false,
    totalDistanceKm: Number(totalDistanceKm.toFixed(2)),
    totalDurationMinutes: Math.max(1, totalDurationMinutes),
    distanceText: formatKmText(totalDistanceKm),
    durationText: `${Math.max(1, totalDurationMinutes)} min`,
    encodedPolyline: null,
    legs,
  };
}

/**
 * Computes road route via server-side Google Directions API (with TTL cache + per-caller rate limit).
 * Supports single-leg service routes and two-leg delivery routes (partner -> shop -> customer).
 */
export async function getDirectionsRoute(params: {
  origin: RoutePoint;
  destination: RoutePoint;
  waypoint?: RoutePoint | null;
  callerKey?: string;
}): Promise<DirectionsResult> {
  const { origin, destination, waypoint, callerKey = "anonymous" } = params;

  assertValidPoint(origin, "origin");
  assertValidPoint(destination, "destination");
  if (waypoint) {
    assertValidPoint(waypoint, "waypoint");
  }

  const cacheKey = [
    `${quantize(origin.latitude)},${quantize(origin.longitude)}`,
    waypoint ? `${quantize(waypoint.latitude)},${quantize(waypoint.longitude)}` : "-",
    `${quantize(destination.latitude)},${quantize(destination.longitude)}`,
  ].join("|");

  const now = Date.now();
  const cached = routeCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return {
      ...cached.value,
      cached: true,
    };
  }

  consumeRateLimit(callerKey);

  const apiKey = String(process.env.GOOGLE_MAPS_API_KEY || "").trim();
  if (!apiKey) {
    const fallback = buildHaversineLegs(origin, destination, waypoint);
    if (routeCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = routeCache.keys().next().value;
      if (oldestKey) routeCache.delete(oldestKey);
    }
    routeCache.set(cacheKey, { expiresAt: now + CACHE_TTL_MS, value: fallback });
    return fallback;
  }

  try {
    const query = new URLSearchParams({
      origin: `${origin.latitude},${origin.longitude}`,
      destination: `${destination.latitude},${destination.longitude}`,
      mode: "driving",
      key: apiKey,
    });
    if (waypoint) {
      query.set("waypoints", `${waypoint.latitude},${waypoint.longitude}`);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const response = await fetch(`https://maps.googleapis.com/maps/api/directions/json?${query.toString()}`, {
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    let payload: any = response.ok ? await response.json() : null;
    let route = Array.isArray(payload?.routes) ? payload.routes[0] : null;

    if (response.ok && payload?.status === "OK" && route) {
      const rawLegs: any[] = Array.isArray(route.legs) ? route.legs : [];
      const legs: RouteLegSummary[] = rawLegs.map((leg: any, index: number) => {
        const meters = Number(leg?.distance?.value || 0);
        const seconds = Number(leg?.duration?.value || 0);
        const km = Number((meters / 1000).toFixed(2));
        const mins = Math.max(1, Math.round(seconds / 60));
        return {
          label:
            waypoint && index === 0
              ? "Partner to Shop"
              : waypoint && index === 1
              ? "Shop to Customer"
              : "Partner to Customer",
          startAddress: String(leg?.start_address || ""),
          endAddress: String(leg?.end_address || ""),
          distanceKm: km,
          durationMinutes: mins,
          distanceText: String(leg?.distance?.text || formatKmText(km)),
          durationText: String(leg?.duration?.text || `${mins} min`),
          encodedPolyline: null,
        };
      });

      const totalDistanceKm = Number(legs.reduce((sum, l) => sum + l.distanceKm, 0).toFixed(2));
      const totalDurationMinutes = Math.max(1, legs.reduce((sum, l) => sum + l.durationMinutes, 0));
      const encodedPolyline =
        typeof route.overview_polyline?.points === "string" && route.overview_polyline.points.length > 0
          ? route.overview_polyline.points
          : null;

      const result: DirectionsResult = {
        routeSource: "google_directions",
        cached: false,
        totalDistanceKm,
        totalDurationMinutes,
        distanceText: formatKmText(totalDistanceKm),
        durationText: `${totalDurationMinutes} min`,
        encodedPolyline,
        legs,
      };

      if (routeCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = routeCache.keys().next().value;
        if (oldestKey) routeCache.delete(oldestKey);
      }
      routeCache.set(cacheKey, { expiresAt: now + CACHE_TTL_MS, value: result });
      return result;
    }

    // Fallback to Google Routes API v2 (routes.googleapis.com) for newer projects where Legacy Directions is disabled
    const routesCtrl = new AbortController();
    const routesTimer = setTimeout(() => routesCtrl.abort(), 8000);
    const routesResp = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": "routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.legs.distanceMeters,routes.legs.duration",
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: origin.latitude, longitude: origin.longitude } } },
        destination: { location: { latLng: { latitude: destination.latitude, longitude: destination.longitude } } },
        ...(waypoint
          ? { intermediates: [{ location: { latLng: { latitude: waypoint.latitude, longitude: waypoint.longitude } } }] }
          : {}),
        travelMode: "DRIVE",
      }),
      signal: routesCtrl.signal,
    }).finally(() => clearTimeout(routesTimer));

    if (!routesResp.ok) {
      throw new Error(`Google Directions/Routes HTTP ${routesResp.status}`);
    }
    const routesData: any = await routesResp.json();
    const v2Route = Array.isArray(routesData?.routes) ? routesData.routes[0] : null;
    if (!v2Route) {
      throw new Error(`Google Directions/Routes returned no route (legacy=${payload?.status || response.status})`);
    }

    const v2RawLegs: any[] = Array.isArray(v2Route.legs) ? v2Route.legs : [v2Route];
    const legs: RouteLegSummary[] = v2RawLegs.map((leg: any, index: number) => {
      const meters = Number(leg?.distanceMeters || 0);
      const seconds = Number(String(leg?.duration || "0s").replace(/s$/i, "")) || 0;
      const km = Number((meters / 1000).toFixed(2));
      const mins = Math.max(1, Math.round(seconds / 60));
      return {
        label:
          waypoint && index === 0
            ? "Partner to Shop"
            : waypoint && index === 1
            ? "Shop to Customer"
            : "Partner to Customer",
        startAddress: origin.label || "",
        endAddress: destination.label || "",
        distanceKm: km,
        durationMinutes: mins,
        distanceText: formatKmText(km),
        durationText: `${mins} min`,
        encodedPolyline: null,
      };
    });

    const totalDistanceKm = Number(legs.reduce((sum, l) => sum + l.distanceKm, 0).toFixed(2));
    const totalDurationMinutes = Math.max(1, legs.reduce((sum, l) => sum + l.durationMinutes, 0));
    const encodedPolyline =
      typeof v2Route.polyline?.encodedPolyline === "string" && v2Route.polyline.encodedPolyline.length > 0
        ? v2Route.polyline.encodedPolyline
        : null;

    const result: DirectionsResult = {
      routeSource: "google_directions",
      cached: false,
      totalDistanceKm,
      totalDurationMinutes,
      distanceText: formatKmText(totalDistanceKm),
      durationText: `${totalDurationMinutes} min`,
      encodedPolyline,
      legs,
    };

    if (routeCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = routeCache.keys().next().value;
      if (oldestKey) routeCache.delete(oldestKey);
    }
    routeCache.set(cacheKey, { expiresAt: now + CACHE_TTL_MS, value: result });
    return result;
  } catch (err: any) {
    console.warn("[Directions] Falling back to real-GPS Haversine ETA:", err?.message || err);
    const fallback = buildHaversineLegs(origin, destination, waypoint);
    return fallback;
  }
}
