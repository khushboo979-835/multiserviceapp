import React, { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  Modal,
  TextInput,
  ActivityIndicator,
  Alert,
  StyleSheet,
  Linking,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useBookingStore } from "../../../src/store/useBookingStore";
import { useAuthStore } from "../../../src/store/useAuthStore";
import { Booking, BookingStatus } from "../../../src/types";
import { Clock, MapPin, ShieldAlert, ArrowRight, MessageSquare, CheckCircle2, User, Phone, Navigation, Truck } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Location from "expo-location";
import ChatModal from "../../../src/components/chat/ChatModal";
import BrandLogo from "../../../src/components/common/BrandLogo";
import LiveTrackingMap from "../../../src/components/booking/LiveTrackingMap";
import { decodeGooglePolyline, MapCoordinate } from "../../../src/utils/googlePolyline";
import { apiClient } from "../../../src/api/apiClient";
import { GeoLocation } from "../../../src/types";
import { io, Socket } from "socket.io-client";

export default function ProviderOrdersScreen() {
  const insets = useSafeAreaInsets();
  const { activeBooking, setActiveBooking, bookingHistory, setBookingHistory } = useBookingStore();
  const { providerProfile, updateProviderProfile, user, token } = useAuthStore();

  const [activeTab, setActiveTab] = useState<"ACTIVE" | "HISTORY">("ACTIVE");
  const [otpModalVisible, setOtpModalVisible] = useState(false);
  const [deliveryOtpVisible, setDeliveryOtpVisible] = useState(false);
  const [chatVisible, setChatVisible] = useState(false);
  const [enteredOtp, setEnteredOtp] = useState("");
  const [otpError, setOtpError] = useState("");
  const [loading, setLoading] = useState(false);
  const [activeDelivery, setActiveDelivery] = useState<any | null>(null);
  const [allActiveDeliveries, setAllActiveDeliveries] = useState<any[]>([]);
  const [allActiveBookings, setAllActiveBookings] = useState<any[]>([]);
  const [unifiedHistory, setUnifiedHistory] = useState<any[]>([]);
  const [partnerLiveGps, setPartnerLiveGps] = useState<GeoLocation | null>(null);
  const [routeCoordinates, setRouteCoordinates] = useState<MapCoordinate[] | null>(null);
  const [directionsInfo, setDirectionsInfo] = useState<{
    distanceKm?: number | null;
    durationMinutes?: number | null;
    routeSource?: string;
    legs?: Array<{ label: string; distanceText: string; durationText: string }>;
  } | null>(null);

  const syncPartnerOrders = useCallback(async () => {
    try {
      const [meRes, jobsRes] = await Promise.all([
        apiClient.get("/partner/me").catch(() => null),
        apiClient.get("/partner/jobs?status=all").catch(() => null),
      ]);
      const data = jobsRes?.data?.success ? jobsRes.data : meRes?.data?.success ? meRes.data : null;
      if (!data) return;

      const jobs = Array.isArray(data.activeJobs) ? data.activeJobs : [];
      const offers = Array.isArray(data.offeredJobs) ? data.offeredJobs : [];
      const combinedOrders = [...jobs, ...offers].filter((j) => j.kind === "ORDER");
      const combinedBookings = [...jobs, ...offers].filter((j) => j.kind === "BOOKING");

      setAllActiveDeliveries(combinedOrders);
      setAllActiveBookings(combinedBookings);
      setActiveDelivery(combinedOrders[0] || meRes?.data?.activeDelivery || null);

      if (combinedBookings[0]) {
        const b = combinedBookings[0];
        setActiveBooking({ ...b, id: b.bookingId || b._id });
      } else if (meRes?.data?.activeBooking) {
        const b = meRes.data.activeBooking;
        setActiveBooking({ ...b, id: b.bookingId || b._id });
      } else {
        setActiveBooking(null);
      }

      if (Array.isArray(meRes?.data?.history)) {
        setUnifiedHistory(meRes.data.history);
      }
    } catch {}
  }, [setActiveBooking]);

  useEffect(() => {
    syncPartnerOrders();
  }, [syncPartnerOrders]);

  // Background/foreground GPS telemetry streamer (every 6s while on active delivery or job)
  useEffect(() => {
    const deliveryId = activeDelivery?.orderNumber || activeDelivery?.orderId || activeDelivery?._id;
    const deliveryStatus = String(activeDelivery?.status || "").toUpperCase();
    const shouldStreamDelivery = Boolean(
      deliveryId && ["RIDER_ACCEPTED", "REACHED_SHOP", "PICKED_UP", "OUT_FOR_DELIVERY"].includes(deliveryStatus)
    );

    const bookingId = (activeBooking as any)?.bookingId || activeBooking?.id;
    const bookingStatus = String(activeBooking?.status || "").toUpperCase();
    const shouldStreamBooking = Boolean(
      bookingId && ["ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"].includes(bookingStatus)
    );

    if (!shouldStreamDelivery && !shouldStreamBooking) return;

    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    const pushTelemetry = async () => {
      if (cancelled) return;
      try {
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        setPartnerLiveGps({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          heading: pos.coords.heading || 0,
          timestamp: Date.now(),
        });
        const payload = {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          heading: pos.coords.heading || 0,
        };
        if (shouldStreamDelivery && deliveryId) {
          await apiClient.post(`/orders/${encodeURIComponent(String(deliveryId))}/telemetry`, payload).catch(() => {});
        }
        if (shouldStreamBooking && bookingId) {
          await apiClient.post(`/bookings/${encodeURIComponent(String(bookingId))}/telemetry`, payload).catch(() => {});
        }
      } catch {}
    };

    (async () => {
      const fg = await Location.requestForegroundPermissionsAsync().catch(() => null);
      if (fg?.status !== "granted" || cancelled) return;
      await Location.requestBackgroundPermissionsAsync().catch(() => {});
      await pushTelemetry();
      if (!cancelled) {
        timer = setInterval(pushTelemetry, 6000);
      }
    })();

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [activeDelivery?.orderId, activeDelivery?.status, activeBooking?.id, activeBooking?.status]);

  // 1. Authenticated Socket.io + Firestore sync + 15s fallback polling
  useEffect(() => {
    if (!activeBooking?.id) return;
    let socketClient: Socket | null = null;
    try {
      const socketUrl = process.env.EXPO_PUBLIC_SOCKET_URL || "https://multiserviceapp-4pdw.onrender.com";
      socketClient = io(socketUrl, {
        auth: token ? { token } : undefined,
        transports: ["websocket", "polling"],
        reconnection: true,
      });
      socketClient.on("connect", () => {
        socketClient?.emit("booking:join-room", { bookingId: activeBooking.id });
      });
      socketClient.on("booking:status", (data: any) => {
        if (data?.status && data.status !== activeBooking.status) {
          setActiveBooking({
            ...activeBooking,
            status: data.status as BookingStatus,
            timeline: data.timeline || activeBooking.timeline,
          });
        }
      });
    } catch {}

    const syncBooking = async () => {
      try {
        const res = await apiClient.get(`/bookings/${encodeURIComponent(activeBooking.id)}`);
        if (res.data?.success && res.data.booking) {
          const b = res.data.booking;
          setActiveBooking({
            ...activeBooking,
            ...b,
            id: b.bookingId || b._id || activeBooking.id,
            status: b.status as BookingStatus,
            timeline: Array.isArray(b.timeline) ? b.timeline : activeBooking.timeline,
          });
        }
      } catch {}
    };
    const poll = setInterval(syncBooking, 15000);

    return () => {
      clearInterval(poll);
      socketClient?.disconnect();
    };
  }, [activeBooking?.id, token]);

  const executeStatusUpdate = async (
    nextStatus: BookingStatus,
    note: string,
    cashCollected?: boolean
  ) => {
    if (!activeBooking) return;

    setLoading(true);
    try {
      const targetId = (activeBooking as any).bookingId || activeBooking.id;
      const res = await apiClient.put(`/bookings/${encodeURIComponent(targetId)}/status`, {
        status: nextStatus,
        note,
        cashCollected,
      });

      const serverBooking = res.data?.booking;
      const updatedBooking: Booking = {
        ...activeBooking,
        ...(serverBooking || {}),
        id: serverBooking?.bookingId || serverBooking?._id || activeBooking.id,
        status: (serverBooking?.status || nextStatus) as BookingStatus,
        paymentStatus: serverBooking?.paymentStatus || activeBooking.paymentStatus,
        timeline: Array.isArray(serverBooking?.timeline)
          ? serverBooking.timeline
          : [
              ...(activeBooking.timeline || []),
              { status: nextStatus, timestamp: new Date().toISOString(), note },
            ],
      };

      setActiveBooking(updatedBooking);

      if (nextStatus === "COMPLETED") {
        const earnings = updatedBooking.pricing?.providerEarnings || 0;
        if (providerProfile) {
          const newBal = (providerProfile.walletBalance || 0) + earnings;
          updateProviderProfile({
            walletBalance: newBal,
          });
        }

        setBookingHistory([updatedBooking, ...bookingHistory]);
        setActiveBooking(null);
        await syncPartnerOrders();
        Alert.alert(
          "Job Completed!",
          cashCollected
            ? `Cash payment verified. ₹${earnings} credited to your Partner Wallet.`
            : `Service completed! ₹${earnings} credited to your Partner Wallet.`
        );
      }
    } catch (error: any) {
      Alert.alert(
        "Update Failed",
        error?.response?.data?.message || error?.message || "Could not update job status."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateStatus = async (nextStatus: BookingStatus, note: string) => {
    if (!activeBooking) return;
    const payMethod = String(activeBooking.paymentMethod || "").toUpperCase();
    if (
      nextStatus === "COMPLETED" &&
      (payMethod === "CASH_AFTER_SERVICE" || payMethod === "COD" || payMethod === "CASH") &&
      activeBooking.paymentStatus !== "SUCCESS"
    ) {
      const due = activeBooking.pricing?.finalAmount ?? 0;
      Alert.alert(
        "Confirm Cash Collected",
        `Did you collect ₹${due} in cash from ${activeBooking.customerName || "the customer"}?`,
        [
          { text: "Not Yet", style: "cancel" },
          {
            text: "Yes, Cash Collected",
            onPress: () => executeStatusUpdate("COMPLETED", note, true),
          },
        ]
      );
      return;
    }

    await executeStatusUpdate(nextStatus, note);
  };

  const handleVerifyOtp = async () => {
    if (!activeBooking) return;
    if (enteredOtp.trim().length !== 4) {
      setOtpError("Enter the complete 4-digit code provided by the customer.");
      return;
    }

    setLoading(true);
    setOtpError("");
    try {
      const targetId = (activeBooking as any).bookingId || activeBooking.id;
      const res = await apiClient.post(
        `/bookings/${encodeURIComponent(targetId)}/verify-start-otp`,
        { otp: enteredOtp.trim() }
      );
      if (!res.data?.success) {
        setOtpError(res.data?.message || "Incorrect verification code. Ask the customer for the current code.");
        return;
      }

      const b = res.data.booking;
      setOtpModalVisible(false);
      setEnteredOtp("");
      if (b) {
        setActiveBooking({
          ...activeBooking,
          ...b,
          id: b.bookingId || b._id || activeBooking.id,
          status: (b.status || "IN_PROGRESS") as BookingStatus,
          timeline: Array.isArray(b.timeline) ? b.timeline : activeBooking.timeline,
        });
      }
      Alert.alert("OTP Verified", "Service work has officially started.");
    } catch (error: any) {
      setOtpError(
        error?.response?.data?.message ||
          "Could not verify the code. Check the connection and retry."
      );
    } finally {
      setLoading(false);
    }
  };

  // Fetch server-proxied Google Directions road route for partner's active job
  useEffect(() => {
    let active = true;
    const refKind = activeBooking?.id ? "BOOKING" : activeDelivery ? "ORDER" : null;
    const refId = activeBooking?.id
      ? (activeBooking as any).bookingId || activeBooking.id
      : activeDelivery?.orderNumber || activeDelivery?.orderId || activeDelivery?._id;
    if (!refKind || !refId || !partnerLiveGps) {
      setRouteCoordinates(null);
      setDirectionsInfo(null);
      return;
    }
    apiClient
      .get(`/location/directions?kind=${refKind}&referenceId=${encodeURIComponent(String(refId))}`)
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
          legs: d.legs,
        });
        if (typeof d.encodedPolyline === "string" && d.encodedPolyline.length > 0) {
          try {
            setRouteCoordinates(decodeGooglePolyline(d.encodedPolyline));
          } catch {
            setRouteCoordinates(null);
          }
        } else {
          setRouteCoordinates(null);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [activeBooking?.id, activeDelivery?.orderId, activeDelivery?.status, partnerLiveGps?.latitude, partnerLiveGps?.longitude]);

  const handleDeliveryAction = async (
    kind: "ACCEPT" | "REJECT" | "REACHED_SHOP" | "PICKED_UP" | "OUT_FOR_DELIVERY"
  ) => {
    if (!activeDelivery) return;
    const id = activeDelivery.orderNumber || activeDelivery.orderId || activeDelivery._id;
    setLoading(true);
    try {
      if (kind === "ACCEPT" || kind === "REJECT") {
        await apiClient.put(`/orders/${encodeURIComponent(id)}/rider-response`, {
          action: kind,
          reason: kind === "REJECT" ? "Declined by rider" : undefined,
        });
      } else {
        await apiClient.put(`/orders/${encodeURIComponent(id)}/status`, {
          status: kind,
        });
      }
      await syncPartnerOrders();
    } catch (err: any) {
      Alert.alert("Update Failed", err?.response?.data?.message || err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyDeliveryOtp = async () => {
    if (!activeDelivery) return;
    if (enteredOtp.trim().length < 4) {
      setOtpError("Enter the 4-digit delivery OTP from the customer.");
      return;
    }

    const submitVerify = async (cashCollected?: boolean) => {
      const id = activeDelivery.orderNumber || activeDelivery.orderId || activeDelivery._id;
      setLoading(true);
      setOtpError("");
      try {
        const res = await apiClient.post(`/orders/${encodeURIComponent(id)}/verify-otp`, {
          otp: enteredOtp.trim(),
          cashCollected,
        });
        if (!res.data?.success) {
          setOtpError(res.data?.message || "Invalid delivery OTP.");
          return;
        }
        setDeliveryOtpVisible(false);
        setEnteredOtp("");
        await syncPartnerOrders();
        Alert.alert("Delivery Completed!", "₹35 delivery payout credited to your wallet.");
      } catch (err: any) {
        setOtpError(err?.response?.data?.message || "Verification failed.");
      } finally {
        setLoading(false);
      }
    };

    const isCod =
      activeDelivery.paymentMethod === "COD" &&
      activeDelivery.paymentStatus !== "COMPLETED" &&
      activeDelivery.paymentStatus !== "SUCCESS";

    if (isCod) {
      const amt = activeDelivery.pricing?.total || 0;
      Alert.alert(
        "Confirm COD Cash Collected",
        `Have you collected ₹${amt} in cash from ${activeDelivery.customerName}?`,
        [
          { text: "Not Yet", style: "cancel" },
          { text: "Yes, Cash Collected", onPress: () => submitVerify(true) },
        ]
      );
    } else {
      await submitVerify(false);
    }
  };

  const renderActiveDelivery = () => {
    if (!activeDelivery) return null;
    const orderId = activeDelivery.orderNumber || activeDelivery.orderId || activeDelivery._id;
    const st = String(activeDelivery.status || "RIDER_ASSIGNED").toUpperCase();
    const dropStreet = activeDelivery.deliveryAddress?.street || "";
    const dropCity = activeDelivery.deliveryAddress?.city || "";
    const phone = activeDelivery.customerPhone || "";
    const isCod = activeDelivery.paymentMethod === "COD" && activeDelivery.paymentStatus !== "COMPLETED";

    return (
      <View style={[styles.activeOrderCard, { marginBottom: 14 }]}>
        <View style={styles.cardHeader}>
          <View>
            <Text style={styles.orderType}>Delivery Dispatch ({orderId})</Text>
            <Text style={styles.orderId}>{activeDelivery.shopName}</Text>
          </View>
          <View style={styles.statusBadge}>
            <Text style={styles.statusText}>{st.replace(/_/g, " ")}</Text>
          </View>
        </View>

        <View style={styles.addressBox}>
          <Truck size={18} color="#2563eb" />
          <View style={{ marginLeft: 10, flex: 1 }}>
            <Text style={styles.addressLabel}>PICKUP SHOP</Text>
            <Text style={styles.addressValue}>{activeDelivery.pickupShop?.name || activeDelivery.shopName}</Text>
            {activeDelivery.pickupShop?.address ? (
              <Text style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>{activeDelivery.pickupShop.address}</Text>
            ) : null}
          </View>
          {activeDelivery.pickupShop?.phone ? (
            <TouchableOpacity
              onPress={() => Linking.openURL(`tel:${activeDelivery.pickupShop.phone}`)}
              style={{ paddingHorizontal: 8, paddingVertical: 6, backgroundColor: "#eff6ff", borderRadius: 8 }}
            >
              <Phone size={14} color="#2563eb" />
            </TouchableOpacity>
          ) : null}
        </View>

        {Array.isArray(activeDelivery.items) && activeDelivery.items.length > 0 && (
          <View style={{ backgroundColor: "#f8fafc", borderRadius: 12, padding: 10, marginBottom: 10, borderWidth: 1, borderColor: "#e2e8f0" }}>
            <Text style={[styles.addressLabel, { marginBottom: 4 }]}>ORDER ITEMS ({activeDelivery.items.length})</Text>
            {activeDelivery.items.map((it: any, idx: number) => (
              <Text key={idx} style={{ fontSize: 12, fontWeight: "700", color: "#334155", marginBottom: 2 }}>
                • {it.quantity || 1}x {it.name} {it.variant ? `(${it.variant})` : ""}
              </Text>
            ))}
          </View>
        )}

        <View style={styles.addressBox}>
          <MapPin size={18} color="#ef4444" />
          <View style={{ marginLeft: 10, flex: 1 }}>
            <Text style={styles.addressLabel}>DROP LOCATION • {activeDelivery.customerName}</Text>
            <Text style={styles.addressValue}>
              {activeDelivery.dropLocation?.address || `${dropStreet}${dropCity ? `, ${dropCity}` : ""}`}
            </Text>
            {activeDelivery.orderNotes ? (
              <Text style={{ fontSize: 11, color: "#b45309", marginTop: 2 }}>Note: {activeDelivery.orderNotes}</Text>
            ) : null}
          </View>
        </View>

        <View style={{ flexDirection: "row", gap: 8, marginBottom: 12 }}>
          {phone ? (
            <TouchableOpacity
              onPress={() => Linking.openURL(`tel:${phone}`)}
              style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: "#f1f5f9", paddingVertical: 10, borderRadius: 12 }}
            >
              <Phone size={15} color="#0f172a" />
              <Text style={{ fontWeight: "800", fontSize: 12, color: "#0f172a" }}>Call Customer</Text>
            </TouchableOpacity>
          ) : null}
          {activeDelivery.pickupShop?.latitude && activeDelivery.pickupShop?.longitude ? (
            <TouchableOpacity
              onPress={() =>
                Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${activeDelivery.pickupShop.latitude},${activeDelivery.pickupShop.longitude}`)
              }
              style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: "#f0fdf4", paddingVertical: 10, borderRadius: 12 }}
            >
              <Navigation size={15} color="#16a34a" />
              <Text style={{ fontWeight: "800", fontSize: 12, color: "#16a34a" }}>Pickup Map</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            onPress={() => {
              const dLat = activeDelivery.dropLocation?.latitude;
              const dLng = activeDelivery.dropLocation?.longitude;
              const url =
                dLat && dLng
                  ? `https://www.google.com/maps/dir/?api=1&destination=${dLat},${dLng}`
                  : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${dropStreet} ${dropCity}`)}`;
              Linking.openURL(url);
            }}
            style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: "#eff6ff", paddingVertical: 10, borderRadius: 12 }}
          >
            <Navigation size={15} color="#2563eb" />
            <Text style={{ fontWeight: "800", fontSize: 12, color: "#2563eb" }}>Drop Map</Text>
          </TouchableOpacity>
        </View>

          {activeDelivery.pricing ? (
            <View style={{ backgroundColor: "#f8fafc", borderWidth: 1, borderColor: "#e2e8f0", borderRadius: 12, padding: 12, marginBottom: 10 }}>
              <Text style={{ fontSize: 10, fontWeight: "900", color: "#64748b", letterSpacing: 0.8, marginBottom: 6 }}>
                ORDER BILL SUMMARY (CUSTOMER RECEIPT)
              </Text>
              <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 2 }}>
                <Text style={{ fontSize: 12, color: "#475569", fontWeight: "600" }}>Items Subtotal</Text>
                <Text style={{ fontSize: 12, color: "#0f172a", fontWeight: "700" }}>₹{activeDelivery.pricing?.subtotal || 0}</Text>
              </View>
              <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 2 }}>
                <Text style={{ fontSize: 12, color: "#475569", fontWeight: "600" }}>Delivery + Packaging + GST</Text>
                <Text style={{ fontSize: 12, color: "#0f172a", fontWeight: "700" }}>
                  ₹{(activeDelivery.pricing?.deliveryFee || 0) + (activeDelivery.pricing?.packagingFee || 0) + (activeDelivery.pricing?.tax || 0)}
                </Text>
              </View>
              {Number((activeDelivery.pricing as any)?.discount || 0) > 0 ? (
                <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 2 }}>
                  <Text style={{ fontSize: 12, color: "#16a34a", fontWeight: "600" }}>Coupon Discount</Text>
                  <Text style={{ fontSize: 12, color: "#16a34a", fontWeight: "700" }}>-₹{(activeDelivery.pricing as any)?.discount || 0}</Text>
                </View>
              ) : null}
              <View style={{ flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: "#e2e8f0", paddingTop: 6, marginTop: 4 }}>
                <Text style={{ fontSize: 13, fontWeight: "900", color: "#0f172a" }}>Customer Total Bill</Text>
                <Text style={{ fontSize: 14, fontWeight: "900", color: "#dc2626" }}>₹{activeDelivery.pricing?.total || 0}</Text>
              </View>
            </View>
          ) : null}

        <View style={styles.payoutStrip}>
          <Text style={styles.timeTagText}>
            {isCod ? `Collect Cash: ₹${activeDelivery.pricing?.total || 0}` : "Prepaid UPI Order"}
          </Text>
          <Text style={styles.payoutValue}>
            Your Payout: +₹
            {Number(
              activeDelivery.riderEarning ??
                activeDelivery.partnerEarning ??
                activeDelivery.pricing?.deliveryFee ??
                35
            )}
          </Text>
        </View>

        {activeDelivery.dropLocation?.latitude && activeDelivery.dropLocation?.longitude ? (
          <View style={{ height: 190, marginBottom: 12 }}>
            <LiveTrackingMap
              customerCoords={{
                latitude: Number(activeDelivery.dropLocation.latitude),
                longitude: Number(activeDelivery.dropLocation.longitude),
              }}
              shopCoords={
                activeDelivery.pickupShop?.latitude && activeDelivery.pickupShop?.longitude
                  ? {
                      latitude: Number(activeDelivery.pickupShop.latitude),
                      longitude: Number(activeDelivery.pickupShop.longitude),
                      name: activeDelivery.pickupShop.name,
                    }
                  : null
              }
              providerCoords={partnerLiveGps}
              routeCoordinates={routeCoordinates}
              directionsInfo={directionsInfo}
              hasAssignedPartner={true}
              statusText={`Delivery route • ${st.replace(/_/g, " ")}`}
            />
          </View>
        ) : null}

        {st === "RIDER_ASSIGNED" && (
          <View style={{ flexDirection: "row", gap: 10 }}>
            <TouchableOpacity
              onPress={() => handleDeliveryAction("REJECT")}
              disabled={loading}
              style={[styles.primaryActionBtn, { flex: 1, backgroundColor: "#f1f5f9" }]}
            >
              <Text style={{ color: "#334155", fontWeight: "800" }}>Decline</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => handleDeliveryAction("ACCEPT")}
              disabled={loading}
              style={[styles.primaryActionBtn, { flex: 1 }]}
            >
              <Text style={styles.primaryActionText}>Accept Delivery</Text>
            </TouchableOpacity>
          </View>
        )}

        {st === "RIDER_ACCEPTED" && (
          <TouchableOpacity
            onPress={() => handleDeliveryAction("REACHED_SHOP")}
            disabled={loading}
            style={[styles.primaryActionBtn, { backgroundColor: "#f59e0b" }]}
          >
            <Text style={styles.primaryActionText}>Mark Reached Shop</Text>
          </TouchableOpacity>
        )}

        {st === "REACHED_SHOP" && (
          <TouchableOpacity
            onPress={() => handleDeliveryAction("PICKED_UP")}
            disabled={loading}
            style={styles.primaryActionBtn}
          >
            <Text style={styles.primaryActionText}>Confirm Picked Up from Shop</Text>
          </TouchableOpacity>
        )}

        {st === "PICKED_UP" && (
          <TouchableOpacity
            onPress={() => handleDeliveryAction("OUT_FOR_DELIVERY")}
            disabled={loading}
            style={[styles.primaryActionBtn, { backgroundColor: "#2563eb" }]}
          >
            <Text style={styles.primaryActionText}>Start Out For Delivery</Text>
          </TouchableOpacity>
        )}

        {st === "OUT_FOR_DELIVERY" && (
          <TouchableOpacity
            onPress={() => {
              setOtpError("");
              setEnteredOtp("");
              setDeliveryOtpVisible(true);
            }}
            style={[styles.primaryActionBtn, { backgroundColor: "#16a34a" }]}
          >
            <Text style={styles.primaryActionText}>Enter Delivery OTP & Complete</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  const renderActiveBooking = () => {
    if (!activeBooking && !activeDelivery) {
      return (
        <View style={styles.emptyContainer}>
          <View style={styles.emptyIconCircle}>
            <Clock size={32} color="#94a3b8" />
          </View>
          <Text style={styles.emptyTitle}>No Ongoing Job</Text>
          <Text style={styles.emptySubtitle}>
            Toggle your availability to ONLINE on the Dashboard to receive customer requests or deliveries.
          </Text>
        </View>
      );
    }

    if (!activeBooking && activeDelivery) {
      return <ScrollView showsVerticalScrollIndicator={false}>{renderActiveDelivery()}</ScrollView>;
    }

    const { status, selectedAddress, id, pricing, scheduledTime, customerName, customerPhone } = activeBooking!;

    return (
      <View style={styles.activeOrderCard}>
        {/* Header */}
        <View style={styles.cardHeader}>
          <View>
            <Text style={styles.orderType}>{(activeBooking as any).readableTitle || (activeBooking as any).serviceTitle || "Doorstep Service Order"}</Text>
            <Text style={styles.orderId}>Booking ID: {(activeBooking as any).bookingId || `#${id.slice(-6)}`}</Text>
          </View>
          <View style={styles.statusBadge}>
            <Text style={styles.statusText}>{status.replace(/_/g, " ")}</Text>
          </View>
        </View>

        {/* Customer Information */}
        <View style={styles.customerBox}>
          <View style={styles.customerLeft}>
            <View style={styles.customerAvatar}>
              <User size={20} color="#ef4444" />
            </View>
            <View>
              <Text style={styles.custName}>{customerName || "Customer"}</Text>
              {customerPhone ? (
                <TouchableOpacity onPress={() => Linking.openURL(`tel:${customerPhone}`)}>
                  <Text style={[styles.custPhone, { color: "#2563eb", textDecorationLine: "underline" }]}>
                    📞 {customerPhone} (Tap to call)
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <TouchableOpacity
              onPress={() => {
                const lat = Number(selectedAddress?.latitude);
                const lng = Number(selectedAddress?.longitude);
                const url =
                  lat && lng
                    ? `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`
                    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(selectedAddress?.formattedAddress || "")}`;
                Linking.openURL(url);
              }}
              style={[styles.chatBtn, { backgroundColor: "#2563eb" }]}
            >
              <Navigation size={16} color="#ffffff" />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setChatVisible(true)} style={styles.chatBtn}>
              <MessageSquare size={16} color="#ffffff" />
            </TouchableOpacity>
          </View>
        </View>

        {/* Address & Live Distance */}
        <View style={styles.addressBox}>
          <MapPin size={18} color="#ef4444" />
          <View style={{ marginLeft: 10, flex: 1 }}>
            <Text style={styles.addressLabel}>CUSTOMER LOCATION</Text>
            <Text style={styles.addressValue}>{selectedAddress.formattedAddress}</Text>
            {selectedAddress.landmark ? (
              <Text style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>Landmark: {selectedAddress.landmark}</Text>
            ) : null}
            {(activeBooking as any).liveDistanceKm != null ? (
              <Text style={{ fontSize: 11, fontWeight: "800", color: "#16a34a", marginTop: 2 }}>
                📍 {(activeBooking as any).liveDistanceKm} km away from your GPS
              </Text>
            ) : null}
          </View>
        </View>

        {/* Service Bill Breakdown */}
        <View style={{ backgroundColor: "#f8fafc", borderWidth: 1, borderColor: "#e2e8f0", borderRadius: 12, padding: 12, marginBottom: 10 }}>
          <Text style={{ fontSize: 10, fontWeight: "900", color: "#64748b", letterSpacing: 0.8, marginBottom: 6 }}>
            SERVICE BILL BREAKDOWN
          </Text>
          <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 2 }}>
            <Text style={{ fontSize: 12, color: "#475569", fontWeight: "600" }}>Base Service + Add-ons</Text>
            <Text style={{ fontSize: 12, color: "#0f172a", fontWeight: "700" }}>
              ₹{Number(pricing.basePrice || 0) + Number(pricing.addOnPrice || 0)}
            </Text>
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 2 }}>
            <Text style={{ fontSize: 12, color: "#475569", fontWeight: "600" }}>GST (18%)</Text>
            <Text style={{ fontSize: 12, color: "#0f172a", fontWeight: "700" }}>₹{Number(pricing.tax || 0)}</Text>
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: "#e2e8f0", paddingTop: 6, marginTop: 4 }}>
            <Text style={{ fontSize: 13, fontWeight: "900", color: "#0f172a" }}>Customer Total Bill</Text>
            <Text style={{ fontSize: 14, fontWeight: "900", color: "#dc2626" }}>₹{Number(pricing.finalAmount || 0)}</Text>
          </View>
        </View>

        {/* Timing, Payment Mode and Payout */}
        <View style={styles.payoutStrip}>
          <View style={styles.timeTag}>
            <Clock size={16} color="#ef4444" />
            <Text style={styles.timeTagText}>
              {(activeBooking as any).scheduledDate || "Today"} • {scheduledTime}
            </Text>
          </View>
          <Text style={styles.payoutValue}>
            Your Payout: ₹{pricing.providerEarnings} •{" "}
            {activeBooking?.paymentMethod === "UPI" && activeBooking?.paymentStatus === "SUCCESS"
              ? "UPI Paid"
              : `Collect ₹${pricing.finalAmount}`}
          </Text>
        </View>

        {/* Embedded Road Route Map for Technician */}
        {selectedAddress?.latitude && selectedAddress?.longitude ? (
          <View style={{ height: 190, marginBottom: 12 }}>
            <LiveTrackingMap
              customerCoords={{
                latitude: Number(selectedAddress.latitude),
                longitude: Number(selectedAddress.longitude),
              }}
              providerCoords={partnerLiveGps}
              routeCoordinates={routeCoordinates}
              directionsInfo={directionsInfo}
              hasAssignedPartner={true}
              statusText={`Service route • ${status.replace(/_/g, " ")}`}
            />
          </View>
        ) : null}

        {/* Action Button Workflow */}
        <View style={{ marginTop: 6 }}>
          {status === "ACCEPTED" && (
            <TouchableOpacity
              onPress={() => handleUpdateStatus("EN_ROUTE", "Partner is en-route to location.")}
              disabled={loading}
              style={styles.primaryActionBtn}
            >
              {loading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Text style={styles.primaryActionText}>Start Trip to Location</Text>
                  <ArrowRight size={18} color="#fff" style={{ marginLeft: 8 }} />
                </>
              )}
            </TouchableOpacity>
          )}

          {status === "EN_ROUTE" && (
            <TouchableOpacity
              onPress={() => handleUpdateStatus("ARRIVED", "Partner has arrived at customer doorstep.")}
              disabled={loading}
              style={styles.primaryActionBtn}
            >
              {loading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Text style={styles.primaryActionText}>Mark as Arrived</Text>
                  <CheckCircle2 size={18} color="#fff" style={{ marginLeft: 8 }} />
                </>
              )}
            </TouchableOpacity>
          )}

          {status === "ARRIVED" && (
            <TouchableOpacity
              onPress={() => setOtpModalVisible(true)}
              style={styles.primaryActionBtn}
            >
              <Text style={styles.primaryActionText}>Enter 4-Digit OTP to Start</Text>
            </TouchableOpacity>
          )}

          {status === "IN_PROGRESS" && (
            <TouchableOpacity
              onPress={() => handleUpdateStatus("COMPLETED", "Service completed by professional.")}
              disabled={loading}
              style={[styles.primaryActionBtn, { backgroundColor: "#16a34a" }]}
            >
              {loading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Text style={styles.primaryActionText}>Mark Work Done & Complete</Text>
                  <CheckCircle2 size={18} color="#fff" style={{ marginLeft: 8 }} />
                </>
              )}
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  const renderHistoryItem = ({ item }: { item: any }) => (
    <View style={styles.historyCard}>
      <View style={styles.historyHeader}>
        <Text style={styles.historyOrderTitle}>
          {item.title || `Job #${String(item.id || "").slice(-6)}`}
        </Text>
        <Text style={styles.historyEarnText}>+₹{item.earning ?? item.pricing?.providerEarnings ?? 0}</Text>
      </View>
      <View style={styles.historyFooter}>
        <Text style={styles.historyDate}>
          {item.id} • {item.date ? new Date(item.date).toLocaleDateString() : item.scheduledDate || "Recent"} • {item.paymentMethod || "COD"} ({item.paymentStatus || "COMPLETED"})
        </Text>
        <Text style={styles.historyTotal}>₹{item.amount ?? item.pricing?.finalAmount ?? 0}</Text>
      </View>
    </View>
  );

  return (
    <View
      style={[
        styles.container,
        {
          paddingTop: insets.top + 10,
          paddingBottom: Math.max(insets.bottom, 24) + 60,
        },
      ]}
    >
      <View style={styles.header}>
        <BrandLogo size="sm" showText={false} />
        <View style={{ marginLeft: 12 }}>
          <Text style={styles.headerTitle}>Orders Hub</Text>
          <Text style={styles.headerSubtitle}>Active assignments & job history</Text>
        </View>
      </View>

      {/* Segment Tabs */}
      <View style={styles.tabsRow}>
        <TouchableOpacity
          onPress={() => setActiveTab("ACTIVE")}
          style={[styles.tabBtn, activeTab === "ACTIVE" ? styles.tabBtnActive : null]}
        >
          <Text style={[styles.tabText, activeTab === "ACTIVE" ? styles.tabTextActive : null]}>Active Order</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setActiveTab("HISTORY")}
          style={[styles.tabBtn, activeTab === "HISTORY" ? styles.tabBtnActive : null]}
        >
          <Text style={[styles.tabText, activeTab === "HISTORY" ? styles.tabTextActive : null]}>History</Text>
        </TouchableOpacity>
      </View>

      {/* Tab Content */}
      {activeTab === "ACTIVE" ? (
        <ScrollView showsVerticalScrollIndicator={false}>
          {(allActiveDeliveries.length > 1 || allActiveBookings.length > 1) && (
            <View style={{ marginBottom: 12 }}>
              <Text style={{ fontSize: 11, fontWeight: "800", color: "#475569", marginBottom: 6 }}>
                ACTIVE QUEUE ({allActiveDeliveries.length + allActiveBookings.length} JOBS)
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {allActiveDeliveries.map((del, idx) => {
                  const sel = (activeDelivery?.orderNumber || activeDelivery?._id) === (del.orderNumber || del._id);
                  return (
                    <TouchableOpacity
                      key={del.orderNumber || idx}
                      onPress={() => setActiveDelivery(del)}
                      style={{
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                        borderRadius: 12,
                        marginRight: 8,
                        backgroundColor: sel ? "#0f172a" : "#f1f5f9",
                      }}
                    >
                      <Text style={{ color: sel ? "#fff" : "#334155", fontWeight: "800", fontSize: 11 }}>
                        {idx === 0 ? "▶ " : ""}{del.orderNumber} ({del.status})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
                {allActiveBookings.map((bk, idx) => {
                  const sel = activeBooking?.id === (bk.bookingId || bk._id);
                  return (
                    <TouchableOpacity
                      key={bk.bookingId || idx}
                      onPress={() => setActiveBooking({ ...bk, id: bk.bookingId || bk._id })}
                      style={{
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                        borderRadius: 12,
                        marginRight: 8,
                        backgroundColor: sel ? "#ef4444" : "#f1f5f9",
                      }}
                    >
                      <Text style={{ color: sel ? "#fff" : "#334155", fontWeight: "800", fontSize: 11 }}>
                        {idx === 0 ? "▶ " : ""}{bk.bookingId} ({bk.status})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          )}
          {renderActiveDelivery()}
          {activeBooking ? renderActiveBooking() : !activeDelivery ? renderActiveBooking() : null}
        </ScrollView>
      ) : (
        <FlatList
          data={
            unifiedHistory.length > 0
              ? unifiedHistory
              : bookingHistory.filter((b) => b.status === "COMPLETED")
          }
          keyExtractor={(item) => item.id}
          renderItem={renderHistoryItem}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <View style={{ paddingVertical: 40, alignItems: "center" }}>
              <Text style={{ color: "#94a3b8", fontWeight: "700" }}>No completed jobs or deliveries yet.</Text>
            </View>
          }
        />
      )}

      {/* OTP Modal */}
      <Modal visible={otpModalVisible} transparent={true} animationType="fade">
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalOverlay}
        >
          <View style={styles.otpModalCard}>
            <View style={styles.otpIconBox}>
              <ShieldAlert size={28} color="#ef4444" />
            </View>
            <Text style={styles.otpModalTitle}>Customer OTP Verification</Text>
            <Text style={styles.otpModalSub}>Ask the customer for the verification OTP displayed on their screen.</Text>

            <TextInput
              placeholder="Enter 4-digit code"
              placeholderTextColor="#94a3b8"
              keyboardType="number-pad"
              maxLength={6}
              value={enteredOtp}
              onChangeText={(text) => {
                setEnteredOtp(text.replace(/[^0-9]/g, ""));
                if (otpError) setOtpError("");
              }}
              style={styles.otpInput}
              autoFocus
            />

            {otpError ? <Text style={styles.otpError}>{otpError}</Text> : null}

            <View style={styles.modalButtonsRow}>
              <TouchableOpacity
                onPress={() => {
                  setOtpModalVisible(false);
                  setEnteredOtp("");
                }}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleVerifyOtp} style={styles.confirmVerifyBtn}>
                <Text style={styles.confirmVerifyText}>Verify & Start</Text>
                <ArrowRight size={16} color="#fff" style={{ marginLeft: 6 }} />
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Delivery OTP Verification Modal */}
      <Modal visible={deliveryOtpVisible} transparent={true} animationType="fade">
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalOverlay}
        >
          <View style={styles.otpModalCard}>
            <View style={styles.otpIconBox}>
              <ShieldAlert size={28} color="#16a34a" />
            </View>
            <Text style={styles.otpModalTitle}>Delivery Completion OTP</Text>
            <Text style={styles.otpModalSub}>Ask the customer for the 4-digit delivery OTP shown in their app.</Text>
            <TextInput
              placeholder="Enter 4-digit code"
              placeholderTextColor="#94a3b8"
              keyboardType="number-pad"
              maxLength={6}
              value={enteredOtp}
              onChangeText={(text) => {
                setEnteredOtp(text.replace(/[^0-9]/g, ""));
                if (otpError) setOtpError("");
              }}
              style={styles.otpInput}
              autoFocus
            />
            {otpError ? <Text style={styles.otpError}>{otpError}</Text> : null}
            <View style={styles.modalButtonsRow}>
              <TouchableOpacity
                onPress={() => {
                  setDeliveryOtpVisible(false);
                  setEnteredOtp("");
                }}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleVerifyDeliveryOtp} style={[styles.confirmVerifyBtn, { backgroundColor: "#16a34a" }]}>
                <Text style={styles.confirmVerifyText}>Verify & Deliver</Text>
                <ArrowRight size={16} color="#fff" style={{ marginLeft: 6 }} />
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Live Chat Modal */}
      {activeBooking && (
        <ChatModal
          visible={chatVisible}
          onClose={() => setChatVisible(false)}
          bookingId={activeBooking.id}
          currentRole="PROVIDER"
          recipientName={activeBooking.customerName || "Customer"}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#ffffff",
    paddingHorizontal: 20,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 16,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: "900",
    color: "#0f172a",
    letterSpacing: -0.5,
  },
  headerSubtitle: {
    fontSize: 12,
    fontWeight: "600",
    color: "#64748b",
    marginTop: 2,
  },
  tabsRow: {
    flexDirection: "row",
    backgroundColor: "#f1f5f9",
    borderRadius: 18,
    padding: 4,
    marginBottom: 16,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: "center",
  },
  tabBtnActive: {
    backgroundColor: "#ef4444",
    shadowColor: "#ef4444",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 2,
  },
  tabText: {
    fontSize: 14,
    fontWeight: "800",
    color: "#64748b",
  },
  tabTextActive: {
    color: "#ffffff",
  },
  emptyContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingVertical: 60,
  },
  emptyIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "#f8fafc",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: "900",
    color: "#0f172a",
  },
  emptySubtitle: {
    fontSize: 13,
    fontWeight: "500",
    color: "#64748b",
    textAlign: "center",
    paddingHorizontal: 24,
    marginTop: 6,
    lineHeight: 18,
  },
  activeOrderCard: {
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 24,
    padding: 20,
    shadowColor: "#0f172a",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 3,
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 14,
  },
  orderType: {
    fontSize: 17,
    fontWeight: "900",
    color: "#0f172a",
  },
  orderId: {
    fontSize: 12,
    fontWeight: "700",
    color: "#64748b",
    marginTop: 2,
  },
  statusBadge: {
    backgroundColor: "#fef2f2",
    borderWidth: 1,
    borderColor: "#fecaca",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  statusText: {
    fontSize: 11,
    fontWeight: "900",
    color: "#ef4444",
    textTransform: "uppercase",
  },
  customerBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    padding: 12,
    borderRadius: 16,
    marginBottom: 12,
  },
  customerLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  customerAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  custName: {
    fontSize: 14,
    fontWeight: "800",
    color: "#0f172a",
  },
  custPhone: {
    fontSize: 11,
    fontWeight: "600",
    color: "#64748b",
  },
  chatBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#ef4444",
    alignItems: "center",
    justifyContent: "center",
  },
  addressBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    padding: 12,
    borderRadius: 16,
    marginBottom: 12,
  },
  addressLabel: {
    fontSize: 10,
    fontWeight: "800",
    color: "#64748b",
    letterSpacing: 0.5,
  },
  addressValue: {
    fontSize: 12,
    fontWeight: "700",
    color: "#0f172a",
    marginTop: 2,
    lineHeight: 16,
  },
  payoutStrip: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#fef2f2",
    borderWidth: 1,
    borderColor: "#fecaca",
    padding: 12,
    borderRadius: 16,
    marginBottom: 16,
  },
  timeTag: {
    flexDirection: "row",
    alignItems: "center",
  },
  timeTagText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#0f172a",
    marginLeft: 6,
  },
  payoutValue: {
    fontSize: 14,
    fontWeight: "900",
    color: "#ef4444",
  },
  primaryActionBtn: {
    backgroundColor: "#ef4444",
    paddingVertical: 16,
    borderRadius: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#ef4444",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  primaryActionText: {
    fontSize: 15,
    fontWeight: "900",
    color: "#ffffff",
  },
  historyCard: {
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 20,
    padding: 16,
    marginBottom: 10,
  },
  historyHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  historyOrderTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: "#0f172a",
  },
  historyEarnText: {
    fontSize: 15,
    fontWeight: "900",
    color: "#16a34a",
  },
  historyFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderTopWidth: 1,
    borderTopColor: "#f1f5f9",
    paddingTop: 10,
    marginTop: 8,
  },
  historyDate: {
    fontSize: 12,
    fontWeight: "600",
    color: "#64748b",
  },
  historyTotal: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0f172a",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.6)",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  otpModalCard: {
    backgroundColor: "#ffffff",
    borderRadius: 28,
    padding: 24,
    alignItems: "center",
  },
  otpIconBox: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#fef2f2",
    borderWidth: 1.5,
    borderColor: "#fecaca",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  otpModalTitle: {
    fontSize: 20,
    fontWeight: "900",
    color: "#0f172a",
    textAlign: "center",
  },
  otpModalSub: {
    fontSize: 12,
    fontWeight: "500",
    color: "#64748b",
    textAlign: "center",
    marginTop: 6,
    marginBottom: 16,
    paddingHorizontal: 10,
    lineHeight: 18,
  },
  otpInput: {
    width: "100%",
    backgroundColor: "#f8fafc",
    borderWidth: 1.5,
    borderColor: "#cbd5e1",
    borderRadius: 18,
    paddingVertical: 14,
    fontSize: 24,
    fontWeight: "900",
    color: "#0f172a",
    textAlign: "center",
    letterSpacing: 6,
    marginBottom: 12,
  },
  otpError: {
    fontSize: 12,
    fontWeight: "700",
    color: "#ef4444",
    marginBottom: 12,
  },
  modalButtonsRow: {
    flexDirection: "row",
    gap: 10,
    width: "100%",
  },
  cancelBtn: {
    flex: 1,
    backgroundColor: "#f1f5f9",
    paddingVertical: 14,
    borderRadius: 16,
    alignItems: "center",
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: "800",
    color: "#64748b",
  },
  confirmVerifyBtn: {
    flex: 1,
    backgroundColor: "#ef4444",
    paddingVertical: 14,
    borderRadius: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  confirmVerifyText: {
    fontSize: 14,
    fontWeight: "800",
    color: "#ffffff",
  },
});
