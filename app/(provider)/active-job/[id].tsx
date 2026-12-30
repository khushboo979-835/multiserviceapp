import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Linking,
  Platform,
  StyleSheet,
  Alert,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Location from "expo-location";
import { apiClient } from "../../../src/api/apiClient";
import {
  ArrowLeft,
  Navigation,
  Phone,
  MessageSquare,
  ShieldCheck,
  CheckCircle2,
  MapPin,
  Clock,
  Wrench,
  Key,
  CreditCard,
} from "lucide-react-native";
import ChatModal from "../../../src/components/chat/ChatModal";
import LiveTrackingMap from "../../../src/components/booking/LiveTrackingMap";
import { decodeGooglePolyline, MapCoordinate } from "../../../src/utils/googlePolyline";
import { GeoLocation } from "../../../src/types";

const normalizeServerBooking = (job: any, id: string) => ({
  ...job,
  id: job.bookingId || job._id || id,
  customerName: job.customerName || "",
  customerPhone: job.customerPhone || "",
  serviceName: job.serviceTitle || job.serviceName || "",
  address: job.selectedAddress?.formattedAddress || "",
  latitude: Number(job.selectedAddress?.latitude),
  longitude: Number(job.selectedAddress?.longitude),
  amount: Number(job.pricing?.finalAmount ?? 0),
});

export default function ProviderActiveJobScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [booking, setBooking] = useState<any | null>(null);

  useEffect(() => {
    if (!id) return;
    apiClient.get(`/bookings/${encodeURIComponent(String(id))}`)
      .then((res) => {
        const job = res.data?.booking;
        if (!job) throw new Error("Booking was not found on the server.");
        setBooking(normalizeServerBooking(job, String(id)));
      })
      .catch((error: any) => {
        Alert.alert("Job unavailable", error?.response?.data?.message || error?.message || "Could not load this assigned job.");
        setBooking(null);
      });
  }, [id]);

  const [otp, setOtp] = useState("");
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [error, setError] = useState("");
  const [chatVisible, setChatVisible] = useState(false);
  const [broadcasting, setBroadcasting] = useState(true);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [partnerLoc, setPartnerLoc] = useState<GeoLocation | null>(null);
  const [routeCoordinates, setRouteCoordinates] = useState<MapCoordinate[] | null>(null);
  const [directionsInfo, setDirectionsInfo] = useState<{
    distanceKm?: number | null;
    durationMinutes?: number | null;
    routeSource?: string;
  } | null>(null);

  const locationSubscription = useRef<Location.LocationSubscription | null>(null);

  // Background/Foreground GPS Telemetry Broadcaster
  useEffect(() => {
    let isMounted = true;

    if (!booking || !id || !["ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"].includes(String(booking.status).toUpperCase())) {
      return;
    }

    const startLocationBroadcast = async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== "granted") {
          console.warn("Foreground location permission not granted");
          return;
        }
        locationSubscription.current = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.High,
            distanceInterval: 10,
            timeInterval: 6000,
          },
          async (location) => {
            if (!isMounted) return;
            const { latitude, longitude, heading } = location.coords;
            setPartnerLoc({
              latitude,
              longitude,
              heading: heading ?? 0,
              timestamp: Date.now(),
            });

            // Broadcast telemetry to backend with auth token
            try {
              await apiClient.post(`/bookings/${encodeURIComponent(String(id))}/telemetry`, {
                latitude,
                longitude,
                heading: heading ?? 0,
              });
              } catch (error) {
                console.warn("Partner location update failed:", error);
            }
          }
        );
      } catch (err) {
        console.warn("Error watching location:", err);
      }
    };

    startLocationBroadcast();

    return () => {
      isMounted = false;
      locationSubscription.current?.remove();
    };
  }, [id, booking?.status]);

  useEffect(() => {
    let active = true;
    const refId = booking?.bookingId || booking?.id || id;
    if (!refId || !partnerLoc) {
      setRouteCoordinates(null);
      setDirectionsInfo(null);
      return;
    }
    apiClient
      .get(`/location/directions?kind=BOOKING&referenceId=${encodeURIComponent(String(refId))}`)
      .then((res) => {
        if (!active) return;
        const d = res.data;
        if (!d?.routeAvailable) {
          setRouteCoordinates(null);
          setDirectionsInfo(null);
          return;
        }
        setDirectionsInfo({
          distanceKm: d.totalDistanceKm ?? d.distanceKm ?? null,
          durationMinutes: d.totalDurationMinutes ?? d.etaMinutes ?? null,
          routeSource: d.routeSource,
        });
        if (typeof d.encodedPolyline === "string" && d.encodedPolyline.length > 0) {
          try {
            setRouteCoordinates(decodeGooglePolyline(d.encodedPolyline));
          } catch {
            setRouteCoordinates(null);
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [booking?.bookingId, booking?.id, id, partnerLoc?.latitude, partnerLoc?.longitude]);

  const handleTransitionStatus = async (nextStatus: "EN_ROUTE" | "ARRIVED", note: string) => {
    if (!booking || !id) return;
    setUpdatingStatus(true);
    try {
      await apiClient.put(`/bookings/${encodeURIComponent(String(id))}/status`, {
        status: nextStatus,
        note,
      });
      const refreshed = await apiClient.get(`/bookings/${encodeURIComponent(String(id))}`);
      if (refreshed.data?.booking) {
        setBooking(normalizeServerBooking(refreshed.data.booking, String(id)));
      }
    } catch (err: any) {
      Alert.alert("Update Failed", err?.response?.data?.message || "Could not update job status.");
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleOpenNavigation = () => {
    const lat = Number(booking?.latitude);
    const lng = Number(booking?.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
      Alert.alert("Location unavailable", "The server has no valid customer coordinates for this job.");
      return;
    }
    const label = encodeURIComponent(booking.address);

    const url = Platform.select({
      ios: `maps:0,0?q=${label}@${lat},${lng}`,
      android: `google.navigation:q=${lat},${lng}`,
    }) || `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;

    Linking.openURL(url).catch(() => {
      Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`);
    });
  };

  const handleVerifyStartOtp = async () => {
    if (otp.length < 4) {
      setError("Please enter the 4-digit code provided by customer");
      return;
    }

    setVerifyingOtp(true);
    setError("");

    try {
      const res = await apiClient.post(
        `/bookings/${encodeURIComponent(String(id))}/verify-start-otp`,
        { otp: otp.trim() }
      );
      if (res.data?.success) {
        const refreshed = await apiClient.get(`/bookings/${encodeURIComponent(String(id))}`);
        if (refreshed.data?.booking) setBooking(normalizeServerBooking(refreshed.data.booking, String(id)));
        Alert.alert("OTP Verified", "Doorstep work has officially started.");
      } else {
        setError(res.data?.message || "Invalid OTP code. Please verify with customer.");
      }
    } catch (err: any) {
      setError(
        err?.response?.data?.message ||
          "Verification failed. Check network connection."
      );
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleAdvanceRepairStage = async (
    stage: "AT_REPAIR_SHOP" | "REPAIRED_READY" | "OUT_FOR_RETURN" | "DELIVERED",
    confirmMsg?: string
  ) => {
    if (!booking || !id) return;
    const isCash =
      stage === "DELIVERED" &&
      (booking.paymentMethod === "CASH_AFTER_SERVICE" || booking.paymentMethod === "COD");
    const run = async () => {
      setUpdatingStatus(true);
      try {
        await apiClient.put(`/bookings/${encodeURIComponent(String(id))}/repair-stage`, {
          stage,
          cashCollected: isCash ? true : undefined,
        });
        const refreshed = await apiClient.get(`/bookings/${encodeURIComponent(String(id))}`);
        if (refreshed.data?.booking) {
          setBooking(normalizeServerBooking(refreshed.data.booking, String(id)));
        }
        if (stage === "DELIVERED") {
          Alert.alert("Phone Delivered!", "Mobile repair pickup & return completed cleanly.", [
            { text: "Done", onPress: () => router.replace("/(provider)/(tabs)/dashboard") },
          ]);
        }
      } catch (err: any) {
        Alert.alert("Update Failed", err?.response?.data?.message || "Could not update repair stage.");
      } finally {
        setUpdatingStatus(false);
      }
    };
    if (confirmMsg) {
      Alert.alert(
        isCash ? "Collect Cash & Deliver" : "Confirm Stage Update",
        confirmMsg,
        [
          { text: "Cancel", style: "cancel" },
          { text: "Confirm", onPress: () => void run() },
        ]
      );
    } else {
      await run();
    }
  };

  const handleCompleteJob = async () => {
    const isCash =
      booking.paymentMethod === "CASH_AFTER_SERVICE" || booking.paymentMethod === "COD";
    Alert.alert(
      isCash ? "Confirm Cash Collected & Complete" : "Complete Service",
      isCash
        ? `Confirm customer service completion and that you collected ₹${booking.amount} in cash?`
        : "Confirm customer service completion?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: isCash ? "Cash Collected & Complete" : "Yes, Mark Completed",
          onPress: async () => {
            try {
              await apiClient.put(`/bookings/${encodeURIComponent(String(id))}/status`, {
                status: "COMPLETED",
                cashCollected: isCash ? true : undefined,
                note: "Completed by partner on active job screen",
              });
              const refreshed = await apiClient.get(`/bookings/${encodeURIComponent(String(id))}`);
              if (!refreshed.data?.booking) throw new Error("Server did not return the completed booking.");
              setBooking(normalizeServerBooking(refreshed.data.booking, String(id)));
              Alert.alert(
                "Job Completed!",
                "Booking completed and settled cleanly.",
                [{ text: "Done", onPress: () => router.replace("/(provider)/(tabs)/dashboard") }]
              );
            } catch (err: any) {
              Alert.alert(
                "Failed",
                err?.response?.data?.message || "Could not complete job."
              );
            }
          },
        },
      ]
    );
  };

  if (!booking) {
    return (
      <View style={styles.container}>
        <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
            <ArrowLeft size={20} color="#0f172a" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Job unavailable</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Top Header */}
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.backButton}
          activeOpacity={0.7}
        >
          <ArrowLeft size={20} color="#0f172a" />
        </TouchableOpacity>
        <View style={styles.headerTitleBox}>
          <Text style={styles.headerTitle}>Active Service Dispatch</Text>
          <Text style={styles.headerSub}>Booking #{booking.id.slice(-6)}</Text>
        </View>
        <View style={styles.gpsPill}>
          <View style={styles.gpsDot} />
          <Text style={styles.gpsText}>GPS LIVE</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 24) + 30 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Status Highlight Banner */}
        <View
          style={[
            styles.statusBanner,
            booking.status === "IN_PROGRESS"
              ? styles.statusBannerProgress
              : styles.statusBannerEnRoute,
          ]}
        >
          <View style={styles.statusRow}>
            {booking.status === "IN_PROGRESS" ? (
              <Wrench size={20} color="#16a34a" />
            ) : (
              <Clock size={20} color="#ef4444" />
            )}
            <Text style={styles.statusTitle}>
              {booking.status === "IN_PROGRESS"
                ? "Job in Progress • Performing Repair"
                : "En-Route • Heading to Doorstep"}
            </Text>
          </View>
          <Text style={styles.statusSub}>
            {booking.status === "IN_PROGRESS"
              ? "Ensure thorough quality check before completing."
              : "Live telemetry is broadcasting to customer map."}
          </Text>
        </View>

        {/* Customer & Address Card */}
        <View style={styles.card}>
          <Text style={styles.cardSectionTitle}>CUSTOMER DETAILS</Text>
          <View style={styles.customerRow}>
            <View style={styles.avatarCircle}>
              <Text style={styles.avatarText}>{booking.customerName.charAt(0)}</Text>
            </View>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={styles.customerName}>{booking.customerName}</Text>
              <Text style={styles.serviceName}>{booking.serviceName}</Text>
            </View>
            <Text style={styles.amountText}>₹{booking.amount}</Text>
          </View>

          <View style={styles.addressBox}>
            <MapPin size={16} color="#ef4444" style={{ marginTop: 2, marginRight: 8 }} />
            <Text style={styles.addressText}>{booking.address}</Text>
          </View>

          {/* Action CTAs: Navigate, Call, Chat */}
          <View style={styles.actionButtonsRow}>
            <TouchableOpacity
              onPress={handleOpenNavigation}
              style={styles.navButton}
              activeOpacity={0.85}
            >
              <Navigation size={16} color="#ffffff" style={{ marginRight: 6 }} />
              <Text style={styles.navButtonText}>Google Navigation</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => Linking.openURL(`tel:${booking.customerPhone}`)}
              style={styles.circleBtn}
              activeOpacity={0.8}
            >
              <Phone size={18} color="#0f172a" />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setChatVisible(true)}
              style={styles.circleBtn}
              activeOpacity={0.8}
            >
              <MessageSquare size={18} color="#0f172a" />
            </TouchableOpacity>
          </View>
        </View>

        {Number.isFinite(booking.latitude) && Number.isFinite(booking.longitude) && booking.latitude !== 0 ? (
          <View style={{ height: 210, marginBottom: 16 }}>
            <LiveTrackingMap
              customerCoords={{ latitude: booking.latitude, longitude: booking.longitude }}
              providerCoords={partnerLoc}
              routeCoordinates={routeCoordinates}
              directionsInfo={directionsInfo}
              hasAssignedPartner={true}
              statusText={`Doorstep Route • ${String(booking.status || "").replace(/_/g, " ")}`}
            />
          </View>
        ) : null}

        {/* Status Transition Steps before OTP */}
        {booking.status === "ACCEPTED" && (
          <TouchableOpacity
            onPress={() => handleTransitionStatus("EN_ROUTE", "Partner is on the way to customer doorstep.")}
            disabled={updatingStatus}
            style={[styles.completeJobButton, { backgroundColor: "#0f172a", marginBottom: 14, marginTop: 0 }]}
            activeOpacity={0.85}
          >
            {updatingStatus ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Text style={styles.completeJobText}>On the Way (Start Trip)</Text>
            )}
          </TouchableOpacity>
        )}

        {booking.status === "EN_ROUTE" && (
          <TouchableOpacity
            onPress={() => handleTransitionStatus("ARRIVED", "Partner arrived at customer doorstep.")}
            disabled={updatingStatus}
            style={[styles.completeJobButton, { backgroundColor: "#2563eb", marginBottom: 14, marginTop: 0 }]}
            activeOpacity={0.85}
          >
            {updatingStatus ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Text style={styles.completeJobText}>Mark Arrived at Doorstep</Text>
            )}
          </TouchableOpacity>
        )}

        {booking.repairLogistics?.mode === "PICKUP_SHOP_RETURN" && booking.repairShop?.name && (
          <View style={[styles.card, { backgroundColor: "#eef2ff", borderColor: "#c7d2fe", borderWidth: 1 }]}>
            <Text style={[styles.cardSectionTitle, { color: "#4338ca" }]}>LINKED PARTNER REPAIR SHOP</Text>
            <Text style={{ fontSize: 15, fontWeight: "900", color: "#1e1b4b", marginBottom: 4 }}>
              {booking.repairShop.name}
            </Text>
            {booking.repairShop.address ? (
              <Text style={{ fontSize: 12, color: "#475569", marginBottom: 8 }}>{booking.repairShop.address}</Text>
            ) : null}
            <View style={{ flexDirection: "row", gap: 8 }}>
              {booking.repairShop.latitude && booking.repairShop.longitude ? (
                <TouchableOpacity
                  onPress={() => {
                    const lat = Number(booking.repairShop.latitude);
                    const lng = Number(booking.repairShop.longitude);
                    const url =
                      Platform.select({
                        android: `google.navigation:q=${lat},${lng}`,
                        ios: `maps:0,0?q=${lat},${lng}`,
                      }) || `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
                    Linking.openURL(url).catch(() =>
                      Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`)
                    );
                  }}
                  style={[styles.navButton, { flex: 1, backgroundColor: "#4338ca" }]}
                >
                  <Navigation size={15} color="#ffffff" style={{ marginRight: 6 }} />
                  <Text style={styles.navButtonText}>Navigate to Shop</Text>
                </TouchableOpacity>
              ) : null}
              {booking.repairShop.phone ? (
                <TouchableOpacity
                  onPress={() => Linking.openURL(`tel:${booking.repairShop.phone}`)}
                  style={styles.circleBtn}
                >
                  <Phone size={18} color="#4338ca" />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        )}

        {/* Doorstep Start OTP Section / Active Progress / Work Done */}
        {booking.status === "COMPLETED" ? (
          <View
            style={[
              styles.workProgressCard,
              { backgroundColor: "#f0fdf4", borderColor: "#86efac", borderWidth: 1.5 },
            ]}
          >
            <View style={styles.verifiedRow}>
              <CheckCircle2 size={24} color="#16a34a" />
              <Text style={[styles.verifiedText, { color: "#15803d" }]}>
                Work Done • Service Completed ✅
              </Text>
            </View>
            <Text style={styles.workSub}>
              Customer and Admin have been notified. Your earnings have been credited to your Partner Wallet.
            </Text>
            <TouchableOpacity
              onPress={() => router.replace("/(provider)/(tabs)/dashboard")}
              style={[styles.completeJobButton, { backgroundColor: "#0f172a" }]}
              activeOpacity={0.85}
            >
              <Text style={styles.completeJobText}>Back to Partner Dashboard</Text>
            </TouchableOpacity>
          </View>
        ) : booking.status !== "IN_PROGRESS" ? (
          <View style={styles.otpSectionCard}>
            <View style={styles.otpHeaderRow}>
              <Key size={20} color="#ef4444" />
              <Text style={styles.otpSectionTitle}>
                {booking.repairLogistics?.mode === "PICKUP_SHOP_RETURN"
                  ? "Verify Pickup OTP & Collect Phone"
                  : "Enter Customer Start OTP"}
              </Text>
            </View>
            <Text style={styles.otpInstructions}>
              {booking.repairLogistics?.mode === "PICKUP_SHOP_RETURN"
                ? "Ask customer for their 4-digit Pickup OTP before collecting the mobile phone to take to the repair shop."
                : "Ask customer for the 4-digit code displayed on their screen to unlock and begin service."}
            </Text>

            <View style={styles.otpInputRow}>
              <TextInput
                placeholder="4-digit OTP"
                placeholderTextColor="#94a3b8"
                keyboardType="number-pad"
                maxLength={4}
                value={otp}
                onChangeText={(text) => {
                  setOtp(text.replace(/\D/g, ""));
                  if (error) setError("");
                }}
                style={styles.otpInput}
              />
              <TouchableOpacity
                onPress={handleVerifyStartOtp}
                disabled={verifyingOtp || otp.length < 4}
                style={[
                  styles.verifyBtn,
                  otp.length < 4 ? styles.verifyBtnDisabled : null,
                ]}
                activeOpacity={0.85}
              >
                {verifyingOtp ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <Text style={styles.verifyBtnText}>Verify & Start</Text>
                )}
              </TouchableOpacity>
            </View>

            {error ? <Text style={styles.errorText}>{error}</Text> : null}
          </View>
        ) : (
          <View style={styles.workProgressCard}>
            <View style={styles.verifiedRow}>
              <ShieldCheck size={24} color="#16a34a" />
              <Text style={styles.verifiedText}>Doorstep OTP Verified • Service Live</Text>
            </View>
            <Text style={styles.workSub}>
              Customer identity verified. Complete the requested repair service.
            </Text>

            {/* Provider UPI Collection Info Card */}
            <View style={styles.providerPaymentBox}>
              <View style={styles.providerPaymentRow}>
                <CreditCard size={18} color="#0f172a" />
                <Text style={styles.providerPaymentTitle}>Payment Details</Text>
              </View>
              <View style={styles.utrConfirmedBadge}>
                <CheckCircle2 size={14} color="#16a34a" />
                <Text style={styles.utrConfirmedText}>
                  Payment method: {booking.paymentMethod || "Not specified"} • Status: {booking.paymentStatus || "Not specified"}
                </Text>
              </View>
            </View>

            {booking.repairLogistics?.mode === "PICKUP_SHOP_RETURN" ? (
              <View style={{ gap: 10, marginTop: 6 }}>
                <Text style={{ fontSize: 12, fontWeight: "800", color: "#4338ca" }}>
                  Current Stage: {String(booking.repairLogistics?.stage || "PICKED_UP_FROM_CUSTOMER").replace(/_/g, " ")}
                </Text>

                {(!booking.repairLogistics?.stage ||
                  booking.repairLogistics?.stage === "AWAITING_PICKUP" ||
                  booking.repairLogistics?.stage === "PICKED_UP_FROM_CUSTOMER") && (
                  <TouchableOpacity
                    onPress={() => void handleAdvanceRepairStage("AT_REPAIR_SHOP")}
                    disabled={updatingStatus}
                    style={[styles.completeJobButton, { backgroundColor: "#4338ca" }]}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.completeJobText}>Dropped Phone at Repair Shop</Text>
                  </TouchableOpacity>
                )}

                {booking.repairLogistics?.stage === "AT_REPAIR_SHOP" && (
                  <View style={{ gap: 8 }}>
                    <View style={{ backgroundColor: "#eef2ff", padding: 10, borderRadius: 10 }}>
                      <Text style={{ fontSize: 12, fontWeight: "700", color: "#3730a3" }}>
                        Device is at Partner Repair Shop. Wait for shop repair or confirm return pickup below once repaired.
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() =>
                        void handleAdvanceRepairStage(
                          "OUT_FOR_RETURN",
                          "Confirm repaired phone is collected from shop and you are starting return delivery?"
                        )
                      }
                      disabled={updatingStatus}
                      style={[styles.completeJobButton, { backgroundColor: "#2563eb" }]}
                      activeOpacity={0.85}
                    >
                      <Text style={styles.completeJobText}>Repair Done • Start Return to Customer</Text>
                    </TouchableOpacity>
                  </View>
                )}

                {booking.repairLogistics?.stage === "REPAIRED_READY" && (
                  <TouchableOpacity
                    onPress={() => void handleAdvanceRepairStage("OUT_FOR_RETURN")}
                    disabled={updatingStatus}
                    style={[styles.completeJobButton, { backgroundColor: "#2563eb" }]}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.completeJobText}>Picked Up Repaired Phone • Out for Return</Text>
                  </TouchableOpacity>
                )}

                {booking.repairLogistics?.stage === "OUT_FOR_RETURN" && (
                  <TouchableOpacity
                    onPress={() =>
                      void handleAdvanceRepairStage(
                        "DELIVERED",
                        booking.paymentMethod === "CASH_AFTER_SERVICE" || booking.paymentMethod === "COD"
                          ? `Confirm repaired phone handed back to customer and ₹${booking.amount} cash collected?`
                          : "Confirm repaired phone delivered back to customer?"
                      )
                    }
                    disabled={updatingStatus}
                    style={styles.completeJobButton}
                    activeOpacity={0.85}
                  >
                    <CheckCircle2 size={20} color="#ffffff" style={{ marginRight: 8 }} />
                    <Text style={styles.completeJobText}>Delivered Phone to Customer (₹{booking.amount})</Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : (
              <TouchableOpacity
                onPress={handleCompleteJob}
                style={styles.completeJobButton}
                activeOpacity={0.85}
              >
                <CheckCircle2 size={20} color="#ffffff" style={{ marginRight: 8 }} />
                <Text style={styles.completeJobText}>Mark Work Done & Complete (₹{booking.amount})</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </ScrollView>

      {/* In-App Chat Modal */}
      <ChatModal
        visible={chatVisible}
        onClose={() => setChatVisible(false)}
        bookingId={booking.id}
        currentRole="PROVIDER"
        recipientName={booking.customerName}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#ffffff",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
    backgroundColor: "#ffffff",
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "#f8fafc",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitleBox: {
    flex: 1,
    marginLeft: 12,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: "900",
    color: "#0f172a",
  },
  headerSub: {
    fontSize: 12,
    fontWeight: "600",
    color: "#64748b",
  },
  gpsPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#fef2f2",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#fecaca",
  },
  gpsDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: "#ef4444",
    marginRight: 6,
  },
  gpsText: {
    fontSize: 10,
    fontWeight: "900",
    color: "#ef4444",
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  statusBanner: {
    borderRadius: 20,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1.5,
  },
  statusBannerEnRoute: {
    backgroundColor: "#fef2f2",
    borderColor: "#fecaca",
  },
  statusBannerProgress: {
    backgroundColor: "#f0fdf4",
    borderColor: "#bbf7d0",
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  statusTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: "#0f172a",
    marginLeft: 8,
  },
  statusSub: {
    fontSize: 11,
    fontWeight: "500",
    color: "#64748b",
    marginTop: 4,
    lineHeight: 16,
  },
  card: {
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 24,
    padding: 20,
    marginBottom: 16,
    shadowColor: "#0f172a",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 3,
  },
  cardSectionTitle: {
    fontSize: 11,
    fontWeight: "800",
    color: "#64748b",
    letterSpacing: 0.8,
    marginBottom: 12,
  },
  customerRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 14,
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 16,
    backgroundColor: "#f1f5f9",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    fontSize: 18,
    fontWeight: "900",
    color: "#ef4444",
  },
  customerName: {
    fontSize: 16,
    fontWeight: "900",
    color: "#0f172a",
  },
  serviceName: {
    fontSize: 12,
    fontWeight: "600",
    color: "#64748b",
    marginTop: 2,
  },
  amountText: {
    fontSize: 18,
    fontWeight: "900",
    color: "#16a34a",
  },
  addressBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: "#f8fafc",
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    marginBottom: 16,
  },
  addressText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#334155",
    flex: 1,
    lineHeight: 17,
  },
  actionButtonsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  navButton: {
    flex: 1,
    backgroundColor: "#0f172a",
    height: 48,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  navButtonText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#ffffff",
  },
  circleBtn: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: "#f8fafc",
    borderWidth: 1.5,
    borderColor: "#cbd5e1",
    alignItems: "center",
    justifyContent: "center",
  },
  otpSectionCard: {
    backgroundColor: "#fef2f2",
    borderWidth: 1.5,
    borderColor: "#fecaca",
    borderRadius: 24,
    padding: 20,
    marginBottom: 16,
  },
  otpHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 6,
  },
  otpSectionTitle: {
    fontSize: 15,
    fontWeight: "900",
    color: "#0f172a",
    marginLeft: 8,
  },
  otpInstructions: {
    fontSize: 12,
    fontWeight: "500",
    color: "#64748b",
    lineHeight: 17,
    marginBottom: 14,
  },
  otpInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  otpInput: {
    flex: 1,
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#cbd5e1",
    borderRadius: 14,
    height: 50,
    paddingHorizontal: 14,
    fontSize: 16,
    fontWeight: "800",
    color: "#0f172a",
    letterSpacing: 2,
  },
  verifyBtn: {
    backgroundColor: "#ef4444",
    paddingHorizontal: 18,
    height: 50,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  verifyBtnDisabled: {
    opacity: 0.5,
  },
  verifyBtnText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#ffffff",
  },
  errorText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#ef4444",
    marginTop: 8,
  },
  workProgressCard: {
    backgroundColor: "#f0fdf4",
    borderWidth: 1.5,
    borderColor: "#bbf7d0",
    borderRadius: 24,
    padding: 20,
    marginBottom: 16,
  },
  verifiedRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 6,
  },
  verifiedText: {
    fontSize: 15,
    fontWeight: "900",
    color: "#16a34a",
    marginLeft: 8,
  },
  workSub: {
    fontSize: 12,
    fontWeight: "500",
    color: "#475569",
    lineHeight: 17,
    marginBottom: 16,
  },
  completeJobButton: {
    backgroundColor: "#16a34a",
    borderRadius: 16,
    height: 54,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#16a34a",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  completeJobText: {
    fontSize: 15,
    fontWeight: "800",
    color: "#ffffff",
  },
  providerPaymentBox: {
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#bbf7d0",
    borderRadius: 18,
    padding: 14,
    marginBottom: 16,
  },
  providerPaymentRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 4,
    gap: 6,
  },
  providerPaymentTitle: {
    fontSize: 13,
    fontWeight: "900",
    color: "#0f172a",
  },
  providerPaymentSub: {
    fontSize: 11,
    fontWeight: "500",
    color: "#64748b",
    lineHeight: 16,
    marginBottom: 10,
  },
  utrConfirmedBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f0fdf4",
    borderWidth: 1,
    borderColor: "#86efac",
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 12,
    gap: 6,
  },
  utrConfirmedText: {
    fontSize: 11,
    fontWeight: "800",
    color: "#166534",
  },
});

