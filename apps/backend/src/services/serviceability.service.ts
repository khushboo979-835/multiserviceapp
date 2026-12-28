import { ServiceArea, IServiceArea } from "../models/ServiceArea";
import { isFakeOrDefaultCoordinate } from "./partnerDispatch.service";

export interface ServiceabilityQuery {
  lat?: number | string | null;
  lng?: number | string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  pincode?: string | null;
  state?: string | null;
  district?: string | null;
  block?: string | null;
  city?: string | null;
  wardNumber?: number | string | null;
}

export interface ServiceabilityResult {
  serviceable: boolean;
  area: {
    areaId: string;
    state: string;
    district: string;
    block: string;
    city: string;
    pincodes: string[];
    radiusKm: number;
    distanceKm?: number;
  } | null;
  message: string;
}

const EARTH_RADIUS_KM = 6371;

export function calculateDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

const norm = (v: unknown): string => String(v || "").trim().toLowerCase();

const formatAreaSummary = (area: IServiceArea, distanceKm?: number) => ({
  areaId: area.areaId,
  state: area.state,
  district: area.district,
  block: area.block,
  city: area.city,
  pincodes: Array.isArray(area.pincodes) ? area.pincodes : [],
  radiusKm: Number(area.radiusKm || 10),
  ...(distanceKm !== undefined ? { distanceKm: Number(distanceKm.toFixed(2)) } : {}),
});

/**
 * Checks whether coordinates, pincode, or structured city/ward fall within an active ServiceArea.
 * Backward compatible with Play Store 1.1.0 requests that omit structured address fields:
 * coordinate-only requests are evaluated against active areas' center + radiusKm.
 */
export async function checkServiceability(
  input: ServiceabilityQuery,
  options: { requireCoordinates?: boolean; bypassZeroAreaInTest?: boolean } = {}
): Promise<ServiceabilityResult> {
  const rawLat = input.lat ?? input.latitude;
  const rawLng = input.lng ?? input.longitude;
  const hasCoordsInput =
    rawLat !== undefined &&
    rawLat !== null &&
    rawLat !== "" &&
    rawLng !== undefined &&
    rawLng !== null &&
    rawLng !== "";

  const lat = hasCoordsInput ? Number(rawLat) : NaN;
  const lng = hasCoordsInput ? Number(rawLng) : NaN;
  const coordsValid =
    hasCoordsInput &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    !isFakeOrDefaultCoordinate(lat, lng);

  if (options.requireCoordinates && !coordsValid) {
    return {
      serviceable: false,
      area: null,
      message: "Valid delivery latitude and longitude are required.",
    };
  }

  const stateQ = norm(input.state);
  const districtQ = norm(input.district);
  const blockQ = norm(input.block);
  const cityQ = norm(input.city);
  const pinQ = norm(input.pincode);
  const wardNum =
    input.wardNumber !== undefined && input.wardNumber !== null && String(input.wardNumber).trim() !== ""
      ? Number(input.wardNumber)
      : NaN;
  const hasWard = Number.isInteger(wardNum) && wardNum > 0;
  const hasStructured = Boolean(stateQ || districtQ || blockQ || cityQ || hasWard);

  if (!coordsValid && !pinQ && !hasStructured) {
    return {
      serviceable: false,
      area: null,
      message: "Provide GPS location, pincode, or city/ward to check serviceability.",
    };
  }

  const totalAreas = await ServiceArea.countDocuments({});
  if (totalAreas === 0) {
    if (
      options.bypassZeroAreaInTest &&
      process.env.NODE_ENV === "test" &&
      process.env.STRICT_ZERO_AREA_IN_TEST !== "true"
    ) {
      return {
        serviceable: true,
        area: null,
        message: "Serviceable (no test service areas configured).",
      };
    }
    return {
      serviceable: false,
      area: null,
      message: "No service area configured — all orders and bookings are currently blocked.",
    };
  }

  const activeAreas = await ServiceArea.find({ isActive: true }).lean<IServiceArea[]>();
  if (activeAreas.length === 0) {
    return {
      serviceable: false,
      area: null,
      message: "No active service area configured — all orders and bookings are currently blocked.",
    };
  }

  // Evaluate structured city/ward/state/district/block match when provided
  if (hasStructured) {
    for (const area of activeAreas) {
      if (stateQ && norm(area.state) !== stateQ) continue;
      if (districtQ && norm(area.district) !== districtQ) continue;
      if (blockQ && norm(area.block) !== blockQ) continue;
      if (cityQ && norm(area.city) !== cityQ) continue;

      if (hasWard && Array.isArray(area.wards) && area.wards.length > 0) {
        const wardExists = area.wards.some((w) => Number(w.number) === wardNum);
        if (!wardExists) continue;
      }

      if (pinQ && Array.isArray(area.pincodes) && area.pincodes.length > 0) {
        const pinMatches = area.pincodes.some((p) => norm(p) === pinQ);
        if (!pinMatches) continue;
      }

      if (coordsValid) {
        const dist = calculateDistanceKm(lat, lng, Number(area.centerLat), Number(area.centerLng));
        if (dist > Number(area.radiusKm || 10)) {
          return {
            serviceable: false,
            area: null,
            message: `Selected GPS pin is outside ${area.city} delivery perimeter (${dist.toFixed(1)} km away).`,
          };
        }
        return {
          serviceable: true,
          area: formatAreaSummary(area, dist),
          message: `Serviceable in ${area.city}, ${area.district}`,
        };
      }

      return {
        serviceable: true,
        area: formatAreaSummary(area),
        message: `Serviceable in ${area.city}, ${area.district}`,
      };
    }

    // Wait: What if a legacy client sends street city field e.g. "Sultanganj, Bihar" or minor text variation without ward?
    // If no ward/state/district/block were explicitly sent, fall through to coordinate geofence check if coordinates are inside an active radius!
    const hasExplicitHierarchy = Boolean(stateQ || districtQ || blockQ || hasWard);
    if (hasExplicitHierarchy || !coordsValid) {
      return {
        serviceable: false,
        area: null,
        message: "Currently unserviceable in this address area. We currently operate in Sultanganj (Wards 1-26).",
      };
    }
  }

  // Coordinate-based geofence check (also covers old Play Store 1.1.0 payloads with coords only)
  if (coordsValid) {
    let bestArea: IServiceArea | null = null;
    let bestDist = Infinity;

    for (const area of activeAreas) {
      const dist = calculateDistanceKm(lat, lng, Number(area.centerLat), Number(area.centerLng));
      if (dist <= Number(area.radiusKm || 10) && dist < bestDist) {
        bestArea = area;
        bestDist = dist;
      }
    }

    if (bestArea) {
      return {
        serviceable: true,
        area: formatAreaSummary(bestArea, bestDist),
        message: `Serviceable in ${bestArea.city}, ${bestArea.district}`,
      };
    }

    return {
      serviceable: false,
      area: null,
      message: "Currently unserviceable in your area. We currently serve Sultanganj, Bhagalpur (Bihar).",
    };
  }

  // Pincode-only check (for quick UI checks before GPS pin is placed)
  if (pinQ) {
    const matchedPinArea = activeAreas.find(
      (area) => Array.isArray(area.pincodes) && area.pincodes.some((p) => norm(p) === pinQ)
    );
    if (matchedPinArea) {
      return {
        serviceable: true,
        area: formatAreaSummary(matchedPinArea),
        message: `Serviceable for PIN ${input.pincode} (${matchedPinArea.city})`,
      };
    }
  }

  return {
    serviceable: false,
    area: null,
    message: "Currently unserviceable in your area. We are expanding soon!",
  };
}
