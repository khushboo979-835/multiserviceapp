import { apiClient } from "./apiClient";

export interface ServiceAreaWard {
  number: number;
  name?: string;
  mohallas: string[];
}

export interface PublicServiceArea {
  areaId: string;
  state: string;
  district: string;
  block: string;
  city: string;
  pincodes: string[];
  wards: ServiceAreaWard[];
  centerLat: number;
  centerLng: number;
  radiusKm: number;
  isActive: boolean;
}

export interface ServiceabilityCheckResponse {
  success: boolean;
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

export const fetchServiceAreas = async (): Promise<PublicServiceArea[]> => {
  const res = await apiClient.get("/serviceability/areas", { timeout: 10000 });
  return Array.isArray(res.data?.areas) ? res.data.areas : [];
};

export const checkAreaServiceability = async (payload: {
  lat?: number;
  lng?: number;
  pincode?: string;
  state?: string;
  district?: string;
  block?: string;
  city?: string;
  wardNumber?: number;
}): Promise<ServiceabilityCheckResponse> => {
  const res = await apiClient.post("/serviceability/check", payload, { timeout: 10000 });
  return {
    success: Boolean(res.data?.success),
    serviceable: Boolean(res.data?.serviceable),
    area: res.data?.area || null,
    message: res.data?.message || "",
  };
};
