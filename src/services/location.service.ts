import * as Location from "expo-location";
import { GeoLocation } from "../types";

export interface UserAddressDetails {
  formattedAddress: string;
  state?: string;
  district?: string;
  block?: string;
  city?: string;
  wardNumber?: number;
  mohalla?: string;
  road?: string;
  houseNo?: string;
  landmark?: string;
  region?: string;
  postalCode?: string;
  contactName?: string;
  receiverPhone?: string;
  latitude: number;
  longitude: number;
}

export class LocationService {
  private static withTimeout<T>(promise: Promise<T>, ms: number, errorMessage: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(errorMessage)), ms);
      promise.then(
        (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        }
      );
    });
  }

  public static sanitizeAddress(addr: string): string {
    if (!addr) return "";
    return addr
      .replace(/^[A-Z0-9]{2,8}\+[A-Z0-9]{2,6},?\s*/i, "")
      .replace(/\b[A-Z0-9]{2,8}\+[A-Z0-9]{2,6},?\s*/gi, "")
      .replace(/^[\s,]+|[\s,]+$/g, "")
      .trim();
  }

  public static async reverseGeocodeCoordinates(
    latitude: number,
    longitude: number
  ): Promise<UserAddressDetails> {
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180 ||
      (latitude === 0 && longitude === 0)
    ) {
      throw new Error("Choose a valid map location.");
    }

    const results = await this.withTimeout(
      Location.reverseGeocodeAsync({ latitude, longitude }),
      4000,
      "Reverse geocoding timed out."
    );
    const result = results[0];
    if (!result) {
      throw new Error("No street address was found for this map pin. Enter the address manually.");
    }
    const isPlusCode = (value?: string | null) =>
      !value ||
      /^[A-Z0-9]{2,8}\+[A-Z0-9]{2,6}$/i.test(value.trim()) ||
      (/\+/.test(value) && /^[A-Z0-9+]+$/i.test(value.trim()));
    const parts = [
      isPlusCode(result.name) ? null : result.name,
      isPlusCode(result.street) ? null : result.street,
      result.district || result.subregion,
      result.city,
      result.region,
      result.postalCode,
    ].filter(Boolean);
    const formattedAddress = this.sanitizeAddress(parts.join(", "));
    if (!formattedAddress) {
      throw new Error("No street address was found for this map pin. Enter the address manually.");
    }

    return {
      formattedAddress,
      landmark: (isPlusCode(result.name) ? null : result.name) || result.street || "",
      city: result.city || result.subregion || "",
      district: result.district || result.subregion || "",
      region: result.region || "",
      postalCode: result.postalCode || "",
      latitude,
      longitude,
    };
  }

  /**
   * Requests device GPS permission and fetches current real-time GPS coordinates
   * with reverse geocoding into a complete formatted Indian address.
   */
  public static async getCurrentLocation(): Promise<UserAddressDetails> {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== "granted") {
      throw new Error("Location permission is required to set a delivery address.");
    }

    try {
      // Fast path: check recent cached OS fix first (<30ms) before querying active GPS radio
      let position = await Location.getLastKnownPositionAsync({
        maxAge: 300_000,
        requiredAccuracy: 3000,
      }).catch(() => null);

      if (
        !position?.coords ||
        !Number.isFinite(position.coords.latitude) ||
        !Number.isFinite(position.coords.longitude) ||
        (position.coords.latitude === 0 && position.coords.longitude === 0)
      ) {
        try {
          position = await this.withTimeout(
            Location.getCurrentPositionAsync({
              accuracy: Location.Accuracy.Balanced,
            }),
            4500,
            "GPS lock timed out."
          );
        } catch {
          position = await this.withTimeout(
            Location.getCurrentPositionAsync({
              accuracy: Location.Accuracy.Low,
            }),
            2500,
            "GPS location request timed out."
          );
        }
      }

      const { latitude, longitude } = position.coords;
      if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        Math.abs(latitude) > 90 ||
        Math.abs(longitude) > 180 ||
        (latitude === 0 && longitude === 0)
      ) {
        throw new Error("Device returned invalid GPS coordinates.");
      }

      // Fast reverse geocode with 2.2s timeout so slow network geocoder never blocks GPS coordinates
      let formattedAddress = "";
      let city = "";
      let district = "";
      let region = "";
      let postalCode = "";
      let landmark = "";

      try {
        const reverseResults = await this.withTimeout(
          Location.reverseGeocodeAsync({ latitude, longitude }),
          2200,
          "Reverse geocode timed out"
        );

        if (reverseResults && reverseResults.length > 0) {
          const res = reverseResults[0];
          const isPlusCode = (s?: string | null) =>
            !s ||
            /^[A-Z0-9]{2,8}\+[A-Z0-9]{2,6}$/i.test(s.trim()) ||
            (/\+/.test(s) && /^[A-Z0-9+]+$/i.test(s.trim()));

          const validName = isPlusCode(res.name) ? null : res.name;
          const validStreet = isPlusCode(res.street) ? null : res.street;

          const parts = [
            validName,
            validStreet,
            res.district || res.subregion,
            res.city,
            res.region,
            res.postalCode,
          ].filter(Boolean);

          if (parts.length > 0) {
            formattedAddress = parts.join(", ");
          }
          city = res.city || res.subregion || "";
          district = res.district || res.subregion || "";
          region = res.region || "India";
          postalCode = res.postalCode || "";
          landmark = validName || validStreet || res.district || city || "";
        }
      } catch (geocodeErr) {
        console.warn("Reverse geocode failed:", geocodeErr);
      }

      formattedAddress = this.sanitizeAddress(formattedAddress);

      return {
        formattedAddress,
        latitude,
        longitude,
        city,
        district,
        region,
        postalCode,
        landmark,
      };
    } catch (err) {
      console.error("Error getting live device location:", err);
      throw err;
    }
  }

  /**
   * Calculates real distance in kilometers / meters between two GPS coordinates using Haversine formula
   */
  public static calculateDistanceKm(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number
  ): number {
    const R = 6371; // Earth radius in km
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  /**
   * Formats distance into readable string (e.g. "850 m" or "2.4 km")
   */
  public static formatDistance(km: number): string {
    if (km < 1) {
      return `${Math.round(km * 1000)} m`;
    }
    return `${km.toFixed(1)} km`;
  }

  /**
   * Calculates Estimated Time of Arrival (ETA) in minutes assuming average city speed of 25 km/h
   */
  public static calculateEtaMinutes(distanceKm: number, speedKmH = 25): number {
    const hours = distanceKm / Math.max(speedKmH, 10);
    const mins = Math.ceil(hours * 60);
    return Math.max(mins, 1);
  }

  /**
   * Geocodes an address string query into GPS coordinates and formatted details
   */
  public static async geocodeAddress(query: string): Promise<UserAddressDetails> {
    const clean = query.trim();
    if (!clean) {
      throw new Error("Enter an address before searching for its location.");
    }

    try {
      const geocodeResults = await Location.geocodeAsync(clean);
      if (geocodeResults && geocodeResults.length > 0) {
        const { latitude, longitude } = geocodeResults[0];

        let formattedAddress = clean;
        let city = clean;
        let district = "";
        let region = "India";
        let postalCode = "";
        let landmark = clean;

        try {
          const reverseResults = await Location.reverseGeocodeAsync({
            latitude,
            longitude,
          });

          if (reverseResults && reverseResults.length > 0) {
            const res = reverseResults[0];
            const parts = [
              res.name,
              res.street,
              res.district || res.subregion,
              res.city,
              res.region,
              res.postalCode,
            ].filter(Boolean);

            if (parts.length > 0) {
              formattedAddress = parts.join(", ");
            }
            city = res.city || res.subregion || clean;
            district = res.district || res.subregion || "";
            region = res.region || "India";
            postalCode = res.postalCode || "";
            landmark = res.name || res.street || clean;
          }
        } catch {
          // Keep query as formatted address
        }

        return {
          formattedAddress,
          latitude,
          longitude,
          city,
          district,
          region,
          postalCode,
          landmark,
        };
      }
    } catch (err) {
      console.warn("Geocode query error:", err);
    }

    throw new Error("Could not find coordinates for this address. Use GPS or select a map pin.");
  }

  /**
   * Popular serviceable cities
   */
  public static getPopularCities(): { name: string; state: string }[] {
    return [
      { name: "Sultanganj", state: "Bihar (Dilgouri / Rahmatnagar)" },
      { name: "Dilgouri", state: "Sultanganj, Bhagalpur" },
      { name: "Bhagalpur", state: "Bihar" },
      { name: "Patna", state: "Bihar" },
      { name: "Munger", state: "Bihar" },
      { name: "Kahalgaon", state: "Bihar" },
      { name: "Delhi NCR", state: "Delhi" },
      { name: "Gurugram", state: "Haryana" },
      { name: "Noida", state: "Uttar Pradesh" },
      { name: "Lucknow", state: "Uttar Pradesh" },
      { name: "Bangalore", state: "Karnataka" },
      { name: "Kolkata", state: "West Bengal" },
    ];
  }

  /**
   * Calculates heading / bearing angle in degrees between two GPS points
   */
  public static calculateBearing(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number
  ): number {
    const y = Math.sin((lon2 - lon1) * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180));
    const x =
      Math.cos(lat1 * (Math.PI / 180)) * Math.sin(lat2 * (Math.PI / 180)) -
      Math.sin(lat1 * (Math.PI / 180)) *
        Math.cos(lat2 * (Math.PI / 180)) *
        Math.cos((lon2 - lon1) * (Math.PI / 180));
    const brng = (Math.atan2(y, x) * 180) / Math.PI;
    return (brng + 360) % 360;
  }
}


