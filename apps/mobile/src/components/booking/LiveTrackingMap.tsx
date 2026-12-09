import React, { useEffect, useRef, useState } from "react";
import { View, Text, StyleSheet, Dimensions, ActivityIndicator, TouchableOpacity, Platform } from "react-native";
import MapView, { Marker, Polyline, PROVIDER_GOOGLE, PROVIDER_DEFAULT } from "react-native-maps";
import { GeoLocation } from "../../types";
import { MapPin, Navigation, Locate, Bike, Store } from "lucide-react-native";
import { LocationService } from "../../services/location.service";
import { isValidMapCoordinate } from "../location/DraggableLocationMap";

interface LiveTrackingMapProps {
  customerCoords: { latitude: number; longitude: number } | null;
  providerCoords: GeoLocation | null;
  shopCoords?: { latitude: number; longitude: number; name?: string } | null;
  routeCoordinates?: Array<{ latitude: number; longitude: number }> | null;
  directionsInfo?: {
    distanceKm?: number | null;
    durationMinutes?: number | null;
    routeSource?: string;
    legs?: Array<{ label: string; distanceText: string; durationText: string }>;
  } | null;
  hasAssignedPartner?: boolean;
  isLoading?: boolean;
  statusText?: string;
  vehicleNumber?: string;
}

const isValidRecentGps = (loc: GeoLocation | null): loc is GeoLocation => {
  if (!loc) return false;
  const lat = Number(loc.latitude);
  const lng = Number(loc.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (Math.abs(lat) < 0.001 && Math.abs(lng) < 0.001) return false;
  const ts = Number(loc.timestamp || 0);
  if (!ts || Date.now() - ts > 15 * 60 * 1000) return false;
  return true;
};

export default function LiveTrackingMap({
  customerCoords,
  providerCoords,
  shopCoords = null,
  routeCoordinates = null,
  directionsInfo = null,
  hasAssignedPartner = true,
  isLoading = false,
  statusText = "Partner is en route",
  vehicleNumber = "",
}: LiveTrackingMapProps) {
  const mapRef = useRef<MapView>(null);
  const [mapReady, setMapReady] = useState(false);

  const validCustomerCoords =
    customerCoords && isValidMapCoordinate(customerCoords.latitude, customerCoords.longitude)
      ? customerCoords
      : null;

  const validShopCoords =
    shopCoords && isValidMapCoordinate(shopCoords.latitude, shopCoords.longitude) ? shopCoords : null;

  const validProviderCoords = hasAssignedPartner && isValidRecentGps(providerCoords) ? providerCoords : null;

  // Calculate live distance & ETA ONLY when partner is assigned AND has real, recent GPS telemetry
  const haversineKm =
    validCustomerCoords && validProviderCoords
      ? LocationService.calculateDistanceKm(
          validCustomerCoords.latitude,
          validCustomerCoords.longitude,
          validProviderCoords.latitude,
          validProviderCoords.longitude
        )
      : null;

  const distanceKm =
    hasAssignedPartner && validProviderCoords
      ? directionsInfo?.distanceKm !== undefined && directionsInfo?.distanceKm !== null
        ? Number(directionsInfo.distanceKm)
        : haversineKm
      : null;

  const distanceFormatted =
    distanceKm !== null ? LocationService.formatDistance(distanceKm) : null;
  const etaMins =
    distanceKm !== null
      ? directionsInfo?.durationMinutes !== undefined && directionsInfo?.durationMinutes !== null
        ? Number(directionsInfo.durationMinutes)
        : LocationService.calculateEtaMinutes(distanceKm)
      : null;

  const validPolyline =
    hasAssignedPartner && validProviderCoords && Array.isArray(routeCoordinates) && routeCoordinates.length >= 2
      ? routeCoordinates
      : null;

  // Auto-center coordinates
  const handleRecenter = () => {
    if (!mapRef.current || !validCustomerCoords) return;
    const coords = [validCustomerCoords];
    if (validShopCoords) {
      coords.push({ latitude: validShopCoords.latitude, longitude: validShopCoords.longitude });
    }
    if (validProviderCoords) {
      coords.push({
        latitude: validProviderCoords.latitude,
        longitude: validProviderCoords.longitude,
      });
    }

    mapRef.current.fitToCoordinates(coords, {
      edgePadding: { top: 90, right: 60, bottom: 60, left: 60 },
      animated: true,
    });
  };

  useEffect(() => {
    if (mapReady && validCustomerCoords) {
      handleRecenter();
    }
  }, [mapReady, validProviderCoords?.latitude, validProviderCoords?.longitude, validCustomerCoords?.latitude, validCustomerCoords?.longitude]);

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#ef4444" />
        <Text style={styles.loadingText}>Initializing live GPS coordinates...</Text>
      </View>
    );
  }

  if (!validCustomerCoords) {
    return (
      <View style={styles.loadingContainer}>
        <MapPin size={28} color="#94a3b8" />
        <Text style={styles.loadingText}>Customer location not available yet</Text>
      </View>
    );
  }

  const initialRegion = {
    latitude: validProviderCoords
      ? (validCustomerCoords.latitude + validProviderCoords.latitude) / 2
      : validCustomerCoords.latitude,
    longitude: validProviderCoords
      ? (validCustomerCoords.longitude + validProviderCoords.longitude) / 2
      : validCustomerCoords.longitude,
    latitudeDelta: 0.02,
    longitudeDelta: 0.02,
  };

  return (
    <View style={styles.container}>
      <MapView
        ref={mapRef}
        provider={Platform.OS === "android" ? PROVIDER_GOOGLE : PROVIDER_DEFAULT}
        style={StyleSheet.absoluteFillObject}
        initialRegion={initialRegion}
        onMapReady={() => setMapReady(true)}
        showsCompass={false}
        showsTraffic={false}
      >
        {/* Customer Home Marker */}
        <Marker
          coordinate={validCustomerCoords}
          title="Your Service Location"
          description="Doorstep delivery point"
        >
          <View style={styles.customerMarkerContainer}>
            <View style={styles.customerMarkerPin}>
              <MapPin size={22} color="#ef4444" />
            </View>
            <View style={styles.customerMarkerLabel}>
              <Text style={styles.customerMarkerText}>YOU</Text>
            </View>
          </View>
        </Marker>

        {/* Optional Pickup Shop Marker for Delivery Orders */}
        {validShopCoords && (
          <Marker
            coordinate={{
              latitude: validShopCoords.latitude,
              longitude: validShopCoords.longitude,
            }}
            title={validShopCoords.name || "Pickup Shop"}
            description="Pickup store location"
          >
            <View style={styles.customerMarkerContainer}>
              <View style={[styles.customerMarkerPin, { borderColor: "#2563eb" }]}>
                <Store size={19} color="#2563eb" />
              </View>
              <View style={[styles.customerMarkerLabel, { backgroundColor: "#2563eb" }]}>
                <Text style={styles.customerMarkerText}>SHOP</Text>
              </View>
            </View>
          </Marker>
        )}

        {/* Real Road Route Polyline from Google Directions Proxy */}
        {validPolyline && (
          <Polyline
            coordinates={validPolyline}
            strokeColor="#ef4444"
            strokeWidth={4}
            lineCap="round"
            lineJoin="round"
          />
        )}

        {/* Partner Live Moving Marker (ONLY when real recent GPS exists) */}
        {validProviderCoords && (
          <Marker
            coordinate={{
              latitude: validProviderCoords.latitude,
              longitude: validProviderCoords.longitude,
            }}
            title="Service Partner"
            description={vehicleNumber ? `Vehicle: ${vehicleNumber}` : "Assigned Partner"}
            flat
          >
            <View style={styles.partnerMarkerContainer}>
              <View
                style={[
                  styles.partnerMarkerVehicle,
                  {
                    transform: [{ rotate: `${validProviderCoords.heading || 45}deg` }],
                  },
                ]}
              >
                <Navigation size={22} color="#ffffff" />
              </View>
              <View style={styles.partnerMarkerBadge}>
                <Text style={styles.partnerMarkerText}>PARTNER</Text>
              </View>
            </View>
          </Marker>
        )}

      </MapView>

      {/* Bottom Floating Live ETA & Distance HUD Card */}
      <View style={styles.hudCard}>
        <View style={styles.hudLeft}>
          <View style={styles.hudIconBox}>
            <Bike size={20} color="#ef4444" />
          </View>
          <View style={{ flex: 1 }}>
            {hasAssignedPartner ? (
              <View style={styles.hudDistanceRow}>
                <Text style={styles.hudDistanceText}>
                  {distanceFormatted ||
                    (/delivered|cancelled/i.test(statusText) ? statusText : "Partner location not available yet")}
                </Text>
                {distanceKm !== null && etaMins !== null && (
                  <View style={styles.etaPill}>
                    <Text style={styles.etaPillText}>
                      {distanceKm < 0.05 ? "Arrived" : `${etaMins} Min ETA`}
                    </Text>
                  </View>
                )}
              </View>
            ) : (
              <Text style={styles.hudDistanceText}>
                {/delivered|cancelled|approved/i.test(statusText) ? statusText : "Awaiting partner assignment"}
              </Text>
            )}
            <Text style={styles.hudStatusText} numberOfLines={1}>
              {hasAssignedPartner && Array.isArray(directionsInfo?.legs) && directionsInfo!.legs!.length > 1
                ? directionsInfo!.legs!.map((l) => `${l.label}: ${l.distanceText}`).join(" • ")
                : statusText}
            </Text>
          </View>
        </View>

        {/* Recenter Button */}
        <TouchableOpacity
          onPress={handleRecenter}
          style={styles.recenterBtn}
          activeOpacity={0.75}
        >
          <Locate size={18} color="#0f172a" />
        </TouchableOpacity>
      </View>

      {/* Map loading placeholder overlay */}
      {!mapReady && (
        <View style={[StyleSheet.absoluteFillObject, styles.placeholderOverlay]}>
          <ActivityIndicator size="large" color="#ef4444" />
          <Text style={styles.placeholderText}>Connecting to Google Maps GPS...</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    overflow: "hidden",
    borderRadius: 32,
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    backgroundColor: "#f8fafc",
    position: "relative",
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: "#f8fafc",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 32,
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
  },
  loadingText: {
    color: "#64748b",
    fontSize: 13,
    fontWeight: "700",
    marginTop: 10,
  },
  customerMarkerContainer: {
    alignItems: "center",
  },
  customerMarkerPin: {
    width: 46,
    height: 46,
    backgroundColor: "#ffffff",
    borderWidth: 3,
    borderColor: "#ef4444",
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#ef4444",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
  },
  customerMarkerLabel: {
    backgroundColor: "#0f172a",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    marginTop: 2,
  },
  customerMarkerText: {
    color: "#ffffff",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  partnerMarkerContainer: {
    alignItems: "center",
  },
  partnerMarkerVehicle: {
    width: 46,
    height: 46,
    backgroundColor: "#ef4444",
    borderWidth: 3,
    borderColor: "#ffffff",
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 6,
  },
  partnerMarkerBadge: {
    backgroundColor: "#16a34a",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    marginTop: 2,
  },
  partnerMarkerText: {
    color: "#ffffff",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  hudCard: {
    position: "absolute",
    bottom: 14,
    left: 16,
    right: 16,
    zIndex: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    padding: 12,
    borderRadius: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 5,
  },
  hudLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginRight: 8,
  },
  hudIconBox: {
    width: 40,
    height: 40,
    backgroundColor: "#fef2f2",
    borderWidth: 1,
    borderColor: "#fecaca",
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  hudDistanceRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  hudDistanceText: {
    fontSize: 16,
    fontWeight: "900",
    color: "#0f172a",
    marginRight: 6,
  },
  etaPill: {
    backgroundColor: "#f0fdf4",
    borderWidth: 1,
    borderColor: "#bbf7d0",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  etaPillText: {
    color: "#16a34a",
    fontSize: 10,
    fontWeight: "900",
    textTransform: "uppercase",
  },
  hudStatusText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#64748b",
    marginTop: 2,
  },
  recenterBtn: {
    width: 40,
    height: 40,
    backgroundColor: "#f8fafc",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  placeholderOverlay: {
    backgroundColor: "#f8fafc",
    alignItems: "center",
    justifyContent: "center",
  },
  placeholderText: {
    color: "#64748b",
    fontSize: 13,
    fontWeight: "700",
    marginTop: 10,
  },
});
