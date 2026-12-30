import React, { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator, Linking, StyleSheet, Alert, Share } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBookingStore } from "../../../src/store/useBookingStore";
import { useAuthStore } from "../../../src/store/useAuthStore";
import LiveTrackingMap from "../../../src/components/booking/LiveTrackingMap";
import { decodeGooglePolyline, MapCoordinate } from "../../../src/utils/googlePolyline";
import { isValidMapCoordinate } from "../../../src/components/location/DraggableLocationMap";
import ChatModal from "../../../src/components/chat/ChatModal";
import { io, Socket } from "socket.io-client";
import { Booking, BookingStatus, GeoLocation } from "../../../src/types";
import { ArrowLeft, Phone, MessageSquare, ShieldCheck, Star, CheckCircle2, Bike, CreditCard, Sparkles, QrCode, Clock, XCircle, Download, MessageCircle, Navigation, RotateCcw } from "lucide-react-native";
import { LocationService } from "../../../src/services/location.service";
import PaymentModal from "../../../src/components/payment/PaymentModal";
import { apiClient } from "../../../src/api/apiClient";
import { downloadInvoicePdf } from "../../../src/utils/invoiceDownload";
import CancelConfirmModal from "../../../src/components/common/CancelConfirmModal";
import {
  sendProviderAssignedNotification,
  sendProviderArrivedNotification,
  sendServiceCompletedNotification,
  triggerLocalNotification,
} from "../../../src/utils/notifications";

export default function TrackBookingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { activeBooking, setActiveBooking, updateActiveBookingStatus } = useBookingStore();
  const [providerLoc, setProviderLoc] = useState<GeoLocation | null>(null);
  const [routeCoordinates, setRouteCoordinates] = useState<MapCoordinate[] | null>(null);
  const [directionsInfo, setDirectionsInfo] = useState<{
    distanceKm?: number | null;
    durationMinutes?: number | null;
    routeSource?: string;
    legs?: Array<{ label: string; distanceText: string; durationText: string }>;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [chatVisible, setChatVisible] = useState(false);
  const [paymentModalVisible, setPaymentModalVisible] = useState(false);
  const [mapExpanded, setMapExpanded] = useState(false);
  const [cancelModalVisible, setCancelModalVisible] = useState(false);

  // Restore & poll booking from MongoDB backend (5-second real-time sync)
  useEffect(() => {
    const fetchBookingFromApi = async () => {
      if (!id) return;
      try {
        const res = await apiClient.get(`/bookings/${id}`);
        if (res.data?.success && res.data.booking) {
          const b = res.data.booking;
          const pName = b.assignedPartner?.name || b.providerName || null;
          const pPhone = b.assignedPartner?.phone || b.providerPhone || "";
          const pVehicle = b.assignedPartner?.vehicleNumber || b.providerVehicle || "";
          const otpVal = b.startServiceOtp || b.otp || "";

          if (
            b.providerCoords?.latitude &&
            b.providerCoords?.longitude &&
            b.providerCoords?.updatedAt &&
            Date.now() - new Date(b.providerCoords.updatedAt).getTime() <= 15 * 60 * 1000
          ) {
            setProviderLoc({
              latitude: Number(b.providerCoords.latitude),
              longitude: Number(b.providerCoords.longitude),
              heading: Number(b.providerCoords.heading || 0),
              timestamp: new Date(b.providerCoords.updatedAt).getTime(),
            });
          } else {
            setProviderLoc(null);
          }

          setActiveBooking({
            ...b,
            id: b.bookingId || b._id || id,
            bookingId: b.bookingId || b._id || id,
            providerId: b.assignedPartner?.id || b.providerId || null,
            providerName: pName,
            providerPhone: pPhone,
            providerVehicle: pVehicle,
            assignedPartner: b.assignedPartner || null,
            serviceTitle: b.serviceTitle || b.serviceName || "",
            serviceName: b.serviceName || b.serviceTitle || "",
            status: b.status as BookingStatus,
            otp: otpVal,
          } as Booking);
        } else {
          setActiveBooking(null);
        }
      } catch (err) {
        console.warn("Booking fetch notice:", err);
        setActiveBooking(null);
      } finally {
        setLoading(false);
      }
    };

    fetchBookingFromApi();
    const pollInterval = setInterval(fetchBookingFromApi, 15000);
    return () => clearInterval(pollInterval);
  }, [id]);

  const partnerName = activeBooking?.assignedPartner?.name || activeBooking?.providerName || null;
  const partnerPhone = activeBooking?.assignedPartner?.phone || activeBooking?.providerPhone || "";
  const vehicleNo = activeBooking?.assignedPartner?.vehicleNumber || activeBooking?.providerVehicle || "";
  const partnerRatingVal = Number(activeBooking?.assignedPartner?.rating || (activeBooking as any)?.providerRating || 0);
  const partnerRating = partnerRatingVal > 0 ? `${partnerRatingVal.toFixed(1)} ★` : "";
  const hasAssignedPartner = Boolean(activeBooking?.assignedPartner?.partnerId || activeBooking?.assignedPartner?.id || activeBooking?.providerId);

  useEffect(() => {
    let active = true;
    const bookingRef = activeBooking?.bookingId || activeBooking?.id || id;
    if (!hasAssignedPartner || !providerLoc || !bookingRef) {
      setRouteCoordinates(null);
      setDirectionsInfo(null);
      return;
    }
    apiClient
      .get(`/location/directions?kind=BOOKING&referenceId=${encodeURIComponent(String(bookingRef))}`)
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
  }, [hasAssignedPartner, providerLoc?.latitude, providerLoc?.longitude, activeBooking?.bookingId, id]);

  useEffect(() => {
    if (!activeBooking) {
      setLoading(false);
      return;
    }

    setLoading(false);

    let socketClient: Socket | null = null;
    try {
      const socketUrl = process.env.EXPO_PUBLIC_SOCKET_URL || "https://multiserviceapp-4pdw.onrender.com";
      const token = useAuthStore.getState().token;
      socketClient = io(socketUrl, {
        auth: token ? { token } : undefined,
        transports: ["websocket", "polling"],
        reconnection: true,
        autoConnect: true,
      });

      socketClient.on("connect", () => {
        socketClient?.emit("booking:join-room", { bookingId: id });
      });

      socketClient.on("provider:location-changed", (data: { providerId: string; location: GeoLocation }) => {
        setProviderLoc(data.location);
      });

      const handleStatusUpdate = (data: any) => {
        if (!data?.status) return;
        const status = data.status as BookingStatus;
        updateActiveBookingStatus(status, data.timeline || []);
        const prev = useBookingStore.getState().activeBooking;
        if (prev) {
          setActiveBooking({
            ...prev,
            status,
            providerName: data.assignedPartner?.name || data.providerName || prev.providerName,
            providerPhone: data.assignedPartner?.phone || data.providerPhone || prev.providerPhone,
            providerVehicle: data.assignedPartner?.vehicleNumber || data.providerVehicle || prev.providerVehicle,
            assignedPartner: data.assignedPartner || prev.assignedPartner,
            otp: data.startServiceOtp || data.otp || prev.otp,
          });
        }
        if (status === "ASSIGNED" || status === "ACCEPTED") {
          sendProviderAssignedNotification(id, data.providerName || partnerName || "Service Specialist");
        } else if (status === "EN_ROUTE") {
          triggerLocalNotification(
            "Technician En-Route 🛵",
            "Your service professional is moving towards your doorstep location!"
          );
        } else if (status === "ARRIVED") {
          sendProviderArrivedNotification(id);
        } else if (status === "COMPLETED") {
          sendServiceCompletedNotification(id, activeBooking?.pricing?.finalAmount || 0);
        }
      };

      socketClient.on("booking:status-changed", handleStatusUpdate);
      socketClient.on("booking:status_update", handleStatusUpdate);
      socketClient.on("booking:status", handleStatusUpdate);
      socketClient.on(`booking:${id}:status`, handleStatusUpdate);
      socketClient.on("connect", () => {
        if (id) socketClient?.emit("booking:join-room", { bookingId: id });
      });
    } catch {
      // Offline fallback
    }

    return () => {
      socketClient?.disconnect();
    };
  }, [id, partnerName]);

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#ef4444" />
      </View>
    );
  }

  if (!activeBooking) {
    return (
      <View style={styles.centerContainer}>
        <Text style={styles.noBookingText}>No Active Booking Found</Text>
        <TouchableOpacity
          onPress={() => router.replace("/(customer)/(tabs)")}
          style={styles.backHomeBtn}
        >
          <Text style={styles.backHomeText}>Back to Home</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const isRepairPickupFlow =
    activeBooking.repairLogistics?.mode === "PICKUP_SHOP_RETURN" ||
    activeBooking.categoryId === "cat_mobile";

  const getRepairStageLabel = (stage?: string) => {
    switch (String(stage || "").toUpperCase()) {
      case "PICKED_UP_FROM_CUSTOMER":
        return "Phone picked up by Delivery Boy • Heading to Partner Repair Shop";
      case "AT_REPAIR_SHOP":
        return `Phone at ${activeBooking.repairShop?.name || "Partner Repair Shop"} • Repair in progress`;
      case "REPAIRED_READY":
        return "Repair finished • Delivery Partner collecting phone for return";
      case "OUT_FOR_RETURN":
        return `${partnerName || "Delivery Partner"} is on the way back with your repaired phone`;
      case "DELIVERED":
        return "Repaired phone delivered safely to you";
      default:
        return `${partnerName || "Delivery Partner"} will pick up your phone at doorstep`;
    }
  };

  const getStatusDescription = () => {
    if (isRepairPickupFlow && activeBooking.status === "IN_PROGRESS") {
      return getRepairStageLabel(activeBooking.repairLogistics?.stage);
    }
    switch (activeBooking.status) {
      case "AWAITING_APPROVAL":
      case "PENDING_ADMIN_APPROVAL":
      case "PENDING_PROVIDER":
        return "Booking Received • Confirming Slot";
      case "APPROVED":
        return isRepairPickupFlow
          ? "Confirmed • Assigning Pickup Delivery Partner"
          : "Confirmed • Assigning Verified Specialist";
      case "ASSIGNED":
      case "ACCEPTED":
        return isRepairPickupFlow ? "Pickup Partner assigned • En route soon" : "Partner assigned • En route soon";
      case "EN_ROUTE":
        return isRepairPickupFlow ? "Delivery Partner coming for phone pickup" : "Partner is moving towards your location";
      case "ARRIVED":
        return isRepairPickupFlow ? "Delivery Partner arrived • Share Pickup OTP" : "Partner has arrived at your doorstep";
      case "IN_PROGRESS":
        return "Doorstep service in progress";
      case "COMPLETED":
        return isRepairPickupFlow ? "Repaired & delivered safely" : "Service completed successfully";
      case "CANCELLED":
        return "Booking cancelled";
      default:
        return "Awaiting confirmation";
    }
  };

  const steps: { label: string; status: string }[] = isRepairPickupFlow
    ? [
        { label: "Order Placed", status: "AWAITING_APPROVAL" },
        { label: "Delivery Partner Assigned", status: "ASSIGNED" },
        { label: "Phone Picked Up (OTP Verified)", status: "PICKED_UP_FROM_CUSTOMER" },
        { label: "At Partner Repair Shop", status: "AT_REPAIR_SHOP" },
        { label: "Repair Completed", status: "REPAIRED_READY" },
        { label: "Out for Return Delivery", status: "OUT_FOR_RETURN" },
        { label: "Delivered to Customer", status: "COMPLETED" },
      ]
    : [
        { label: "Booking Placed", status: "AWAITING_APPROVAL" },
        { label: "Confirmed", status: "APPROVED" },
        { label: "Partner Assigned", status: "ASSIGNED" },
        { label: "In Progress", status: "IN_PROGRESS" },
        { label: "Completed", status: "COMPLETED" },
      ];

  const getStepIndex = (status: string) => {
    if (isRepairPickupFlow) {
      if (status === "COMPLETED" || String(activeBooking.repairLogistics?.stage || "").toUpperCase() === "DELIVERED") return 6;
      const stg = String(activeBooking.repairLogistics?.stage || "").toUpperCase();
      if (status === "IN_PROGRESS") {
        if (stg === "OUT_FOR_RETURN") return 5;
        if (stg === "REPAIRED_READY") return 4;
        if (stg === "AT_REPAIR_SHOP") return 3;
        return 2;
      }
      if (["ASSIGNED", "ACCEPTED", "EN_ROUTE", "ARRIVED"].includes(status)) return 1;
      return 0;
    }
    switch (status) {
      case "AWAITING_APPROVAL":
      case "PENDING_ADMIN_APPROVAL":
      case "PENDING_PROVIDER":
      case "DRAFT":
        return 0;
      case "APPROVED":
        return 1;
      case "ASSIGNED":
      case "ACCEPTED":
      case "EN_ROUTE":
      case "ARRIVED":
        return 2;
      case "IN_PROGRESS":
        return 3;
      case "COMPLETED":
        return 4;
      default:
        return 0;
    }
  };
  const currentStepIdx = getStepIndex(activeBooking.status);
  const isCompleted =
    activeBooking.status === "COMPLETED" || (activeBooking.status as any) === "SUCCESS";
  const isCancelled = activeBooking.status === "CANCELLED" || (activeBooking.status as any) === "REJECTED";
  const isAwaitingOrApproved = ["AWAITING_APPROVAL", "PENDING_ADMIN_APPROVAL", "PENDING", "PLACED", "PENDING_PROVIDER", "APPROVED"].includes(activeBooking.status);
  const canCancel = [
    "AWAITING_APPROVAL",
    "PENDING_ADMIN_APPROVAL",
    "PENDING",
    "PLACED",
    "PENDING_PROVIDER",
    "APPROVED",
    "ASSIGNED",
    "ACCEPTED",
    "EN_ROUTE",
    "ARRIVED",
  ].includes(String(activeBooking.status || "").toUpperCase());

  const handleCancelBooking = () => {
    setCancelModalVisible(true);
  };

  const handleConfirmCancelBooking = async (reason: string) => {
    try {
      const targetId = String((activeBooking as any).bookingId || activeBooking.id || "");
      const res = await apiClient.put(`/bookings/${encodeURIComponent(targetId)}/cancel`, {
        reason,
      });
      if (res.data?.success) {
        updateActiveBookingStatus("CANCELLED", [
          ...(activeBooking.timeline || []),
          { status: "CANCELLED", timestamp: new Date().toISOString(), note: reason },
        ]);
        setCancelModalVisible(false);
        Alert.alert("Booking Cancelled", "Your service booking has been cancelled.");
        return;
      }
      throw new Error(res.data?.message || "Failed to cancel booking.");
    } catch (err: any) {
      Alert.alert("Cannot Cancel", err?.response?.data?.message || err?.message || "Failed to cancel booking.");
    }
  };

  const handleCallProvider = () => {
    if (partnerPhone) {
      Linking.openURL(`tel:${partnerPhone}`);
    }
  };

  return (
    <View style={styles.container}>
      {/* Top Floating Header */}
      <View style={[styles.topHeader, { top: insets.top + 10 }]}>
        <TouchableOpacity
          onPress={() => {
            if (router.canGoBack()) router.back();
            else router.replace("/(customer)/(tabs)/orders");
          }}
          style={styles.backButtonCircle}
          activeOpacity={0.7}
        >
          <ArrowLeft size={20} color="#0f172a" />
        </TouchableOpacity>
        <View style={styles.orderBadge}>
          <Text style={styles.orderBadgeText}>#{String(activeBooking.id).slice(-6)}</Text>
        </View>
        <View style={{ width: 44 }} />
      </View>

      {/* Clean status header before technician assignment; live GPS map once assigned */}
      {isCancelled ? (
        <View style={{ paddingTop: insets.top + 64 }} />
      ) : !hasAssignedPartner && !isCompleted ? (
        <View
          style={{
            paddingTop: insets.top + 70,
            paddingHorizontal: 18,
            paddingBottom: 18,
            backgroundColor: "#0b532f",
            borderBottomLeftRadius: 24,
            borderBottomRightRadius: 24,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 22,
                backgroundColor: "rgba(134, 239, 172, 0.2)",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <CheckCircle2 size={24} color="#86efac" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: "900", color: "#ffffff" }}>
                {activeBooking.status === "APPROVED"
                  ? "Booking Confirmed • Finding Specialist"
                  : "Booking Placed Successfully"}
              </Text>
              <Text style={{ fontSize: 12, color: "#dcfce7", marginTop: 2 }} numberOfLines={2}>
                {activeBooking.serviceName || activeBooking.serviceTitle || "Doorstep Service"}
                {activeBooking.scheduledDate ? ` • ${activeBooking.scheduledDate}` : ""}
              </Text>
            </View>
          </View>
        </View>
      ) : (
        <View style={[styles.mapContainer, mapExpanded && { height: "54%" }]}>
          <LiveTrackingMap
            customerCoords={
              isValidMapCoordinate(
                Number(activeBooking.selectedAddress?.latitude),
                Number(activeBooking.selectedAddress?.longitude)
              )
                ? {
                    latitude: Number(activeBooking.selectedAddress?.latitude),
                    longitude: Number(activeBooking.selectedAddress?.longitude),
                  }
                : null
            }
            providerCoords={hasAssignedPartner && !isCompleted ? providerLoc : null}
            routeCoordinates={isCompleted || isCancelled ? null : routeCoordinates}
            directionsInfo={isCompleted || isCancelled ? null : directionsInfo}
            hasAssignedPartner={hasAssignedPartner}
            statusText={getStatusDescription()}
            vehicleNumber={vehicleNo}
          />
        </View>
      )}

      {/* Driver/Technician Bottom Sheet Card */}
      <View style={[styles.bottomSheet, { paddingBottom: Math.max(insets.bottom, 20) }]}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
          {/* Status Header Card */}
          <View
            style={[
              styles.ucConfirmedCard,
              (activeBooking.status === "COMPLETED" || (activeBooking.status as any) === "SUCCESS") && {
                backgroundColor: "#f0fdf4",
                borderColor: "#86efac",
              },
            ]}
          >
            <View style={styles.ucConfirmedHeader}>
              <View
                style={[
                  styles.ucCheckCircle,
                  isAwaitingOrApproved && { backgroundColor: "#d97706" },
                  (activeBooking.status === "COMPLETED" || (activeBooking.status as any) === "SUCCESS") && {
                    backgroundColor: "#16a34a",
                  },
                ]}
              >
                {isAwaitingOrApproved ? (
                  <Clock size={16} color="#ffffff" />
                ) : (
                  <CheckCircle2 size={16} color="#ffffff" />
                )}
              </View>
              <View style={{ flex: 1, marginLeft: 10 }}>
                <Text
                  style={[
                    styles.ucConfirmedBadge,
                    isAwaitingOrApproved && { color: "#b45309" },
                    (activeBooking.status === "COMPLETED" || (activeBooking.status as any) === "SUCCESS") && {
                      color: "#15803d",
                    },
                  ]}
                >
                  {activeBooking.status === "CANCELLED"
                    ? "BOOKING CANCELLED"
                    : activeBooking.status === "COMPLETED" || (activeBooking.status as any) === "SUCCESS"
                    ? "WORK DONE • SERVICE COMPLETED"
                    : activeBooking.status === "IN_PROGRESS"
                    ? "WORK IN PROGRESS"
                    : activeBooking.status === "ARRIVED"
                    ? "ARRIVED AT DOORSTEP"
                    : activeBooking.status === "EN_ROUTE"
                    ? "TECHNICIAN ON THE WAY"
                    : activeBooking.status === "ACCEPTED"
                    ? "TECHNICIAN CONFIRMED"
                    : activeBooking.status === "APPROVED"
                    ? "CONFIRMED • ASSIGNING SPECIALIST"
                    : isAwaitingOrApproved
                    ? "BOOKING RECEIVED • CONFIRMING"
                    : "SPECIALIST ASSIGNED"}
                </Text>
                <Text
                  style={[
                    styles.ucConfirmedSubtitle,
                    isAwaitingOrApproved && { color: "#92400e" },
                    (activeBooking.status === "COMPLETED" || (activeBooking.status as any) === "SUCCESS") && {
                      color: "#166534",
                    },
                  ]}
                >
                  {activeBooking.status === "CANCELLED"
                    ? "This service request has been cancelled"
                    : activeBooking.status === "COMPLETED" || (activeBooking.status as any) === "SUCCESS"
                    ? `Completed by ${partnerName || "Verified Partner"} • ${
                        ["SUCCESS", "PAID", "COMPLETED"].includes(String(activeBooking.paymentStatus || "").toUpperCase())
                          ? "Payment Paid"
                          : "Cash Collected"
                      }`
                    : activeBooking.status === "IN_PROGRESS"
                    ? isRepairPickupFlow
                      ? getRepairStageLabel(activeBooking.repairLogistics?.stage)
                      : `${partnerName || "Verified Technician"} has started work at your location`
                    : activeBooking.status === "ARRIVED"
                    ? isRepairPickupFlow
                      ? `Share your 4-digit Pickup OTP with ${partnerName || "Rider"} before handing over phone`
                      : `Share your 4-digit Start OTP with ${partnerName || "Technician"}`
                    : activeBooking.status === "EN_ROUTE"
                    ? `${partnerName || "Verified Partner"} is on the way`
                    : activeBooking.status === "ACCEPTED"
                    ? `${partnerName || "Verified Partner"} accepted & preparing to depart`
                    : isAwaitingOrApproved
                    ? isRepairPickupFlow
                      ? "Confirming repair order & assigning nearest pickup rider."
                      : "Confirming your slot and assigning a verified specialist nearby."
                    : `${partnerName || "Verified Partner"} assigned • Preparing for visit`}
                </Text>
              </View>
              {hasAssignedPartner &&
                !isAwaitingOrApproved &&
                activeBooking.status !== "CANCELLED" &&
                activeBooking.status !== "COMPLETED" &&
                (activeBooking.status as any) !== "SUCCESS" && (
                <View style={styles.ucEtaPill}>
                  <Sparkles size={11} color="#dc2626" />
                  <Text style={styles.ucEtaText}>
                    {providerLoc && activeBooking.selectedAddress?.latitude
                      ? `${directionsInfo?.durationMinutes ?? LocationService.calculateEtaMinutes(
                          LocationService.calculateDistanceKm(
                            activeBooking.selectedAddress.latitude,
                            activeBooking.selectedAddress.longitude,
                            providerLoc.latitude,
                            providerLoc.longitude
                          )
                        )} min`
                      : "GPS pending"}
                  </Text>
                </View>
              )}
            </View>
            <View style={styles.ucDivider} />
            <View style={styles.ucServiceRow}>
              <Text style={styles.ucServiceName} numberOfLines={1}>
                {(activeBooking as any).serviceTitle || (activeBooking as any).serviceName || "Doorstep Complete Service"}
              </Text>
              <Text style={styles.ucSlotText}>
                📅 {activeBooking.scheduledDate || "Today"} • {activeBooking.scheduledTime || "Immediate Visit"}
              </Text>
            </View>
            {canCancel && (
              <TouchableOpacity
                onPress={handleCancelBooking}
                style={{
                  marginTop: 10,
                  flexDirection: "row",
                  alignItems: "center",
                  alignSelf: "flex-start",
                  backgroundColor: "#ffffff",
                  borderWidth: 1,
                  borderColor: "#fca5a5",
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  borderRadius: 10,
                  gap: 5,
                }}
              >
                <XCircle size={13} color="#dc2626" />
                <Text style={{ color: "#dc2626", fontWeight: "800", fontSize: 12 }}>Cancel Booking</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* OTP Verification Box - ONLY when real partner assigned */}
          {partnerName && activeBooking.status !== "COMPLETED" && activeBooking.status !== "CANCELLED" && activeBooking.otp && (
            <View style={styles.otpCard}>
              <View style={styles.otpLeft}>
                <ShieldCheck size={22} color="#16a34a" />
                <View style={styles.otpTexts}>
                  <Text style={styles.otpTitle}>
                    {isRepairPickupFlow ? "Phone Pickup Verification OTP" : "Start-Service Verification OTP"}
                  </Text>
                  <Text style={styles.otpSubtitle}>
                    {isRepairPickupFlow
                      ? "Share with delivery partner when handing over phone"
                      : "Share with partner upon doorstep arrival"}
                  </Text>
                </View>
              </View>
              <Text style={[styles.otpCode, { color: "#15803d" }]}>{activeBooking.otp}</Text>
            </View>
          )}

          {/* Connected Partner Repair Shop Card */}
          {isRepairPickupFlow && activeBooking.repairShop?.name && (
            <View style={{ backgroundColor: "#eef2ff", borderRadius: 16, padding: 14, marginBottom: 14, borderWidth: 1, borderColor: "#c7d2fe" }}>
              <Text style={{ fontSize: 11, fontWeight: "800", color: "#4338ca", textTransform: "uppercase" }}>
                Partner Mobile Repair Shop
              </Text>
              <Text style={{ fontSize: 15, fontWeight: "900", color: "#1e1b4b", marginTop: 2 }}>
                {activeBooking.repairShop.name}
              </Text>
              {activeBooking.repairShop.address ? (
                <Text style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>
                  {activeBooking.repairShop.address}
                </Text>
              ) : null}
              {activeBooking.repairShop.phone ? (
                <Text style={{ fontSize: 12, fontWeight: "700", color: "#4338ca", marginTop: 4 }}>
                  Shop Contact: {activeBooking.repairShop.phone}
                </Text>
              ) : null}
            </View>
          )}

          {/* Real Driver/Technician Card - strictly hidden until Admin assigns */}
          {partnerName && activeBooking.status !== "CANCELLED" && (
            <View style={styles.driverProfileCard}>
              <View style={styles.driverInfoRow}>
                <View style={styles.driverAvatar}>
                  <Bike size={22} color="#ef4444" />
                </View>
                <View style={{ marginLeft: 12, flex: 1 }}>
                  <View style={{ flexDirection: "row", alignItems: "center" }}>
                    <Text style={styles.driverName}>{partnerName}</Text>
                    {partnerRating ? (
                      <View style={styles.ratingBadge}>
                        <Star size={11} color="#f59e0b" fill="#f59e0b" />
                        <Text style={styles.ratingText}>{partnerRating}</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.vehicleNoText}>
                    {vehicleNo ? `${vehicleNo} • ` : ""}Verified Partner
                  </Text>
                  {partnerPhone ? <Text style={styles.phoneSubtext}>{partnerPhone}</Text> : null}
                </View>
              </View>

              {/* Contact Action Buttons */}
              <View style={styles.contactButtonsRow}>
                {partnerPhone ? (
                  <TouchableOpacity
                    onPress={handleCallProvider}
                    style={styles.callPartnerBtn}
                    activeOpacity={0.85}
                  >
                    <Phone size={18} color="#ffffff" style={{ marginRight: 6 }} />
                    <Text style={styles.callPartnerText}>Call Partner</Text>
                  </TouchableOpacity>
                ) : null}

                <TouchableOpacity
                  onPress={() => setMapExpanded((v) => !v)}
                  style={{
                    backgroundColor: "#eff6ff",
                    borderWidth: 1,
                    borderColor: "#bfdbfe",
                    borderRadius: 12,
                    paddingHorizontal: 12,
                    justifyContent: "center",
                    alignItems: "center",
                    flexDirection: "row",
                    gap: 4,
                  }}
                  activeOpacity={0.85}
                >
                  <Navigation size={15} color="#1d4ed8" />
                  <Text style={{ fontSize: 12, fontWeight: "800", color: "#1d4ed8" }}>
                    {mapExpanded ? "Shrink" : "Track Map"}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setChatVisible(true)}
                  style={styles.chatPartnerBtn}
                  activeOpacity={0.85}
                >
                  <MessageSquare size={18} color="#ef4444" />
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Doorstep Direct UPI Payment Card */}
          <View style={styles.paymentTriggerCard}>
            <View style={styles.paymentCardHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.paymentCardTitle}>Payment & Bill Settlement</Text>
                <Text style={styles.paymentCardSub}>
                  {activeBooking.paymentStatus === "SUCCESS"
                    ? "Paid & Verified via UPI"
                    : activeBooking.paymentStatus === "UNDER_REVIEW"
                    ? `UTR Submitted: ${activeBooking.utrNumber || "Verification in progress"}`
                    : "Pay directly to Company UPI (Punjab National Bank)"}
                </Text>
              </View>
              <Text style={styles.paymentCardAmount}>
                ₹{activeBooking.pricing?.finalAmount ?? 0}
              </Text>
            </View>

            {activeBooking.paymentStatus === "SUCCESS" ? (
              <View style={styles.paymentSuccessPill}>
                <CheckCircle2 size={16} color="#16a34a" />
                <Text style={styles.paymentSuccessText}>Payment Verified • Bill Settled</Text>
              </View>
            ) : activeBooking.paymentStatus === "UNDER_REVIEW" ? (
              <View style={styles.paymentReviewPill}>
                <ShieldCheck size={16} color="#0284c7" />
                <Text style={styles.paymentReviewText}>
                  UTR Submitted • Payment Verification in Progress
                </Text>
              </View>
            ) : (
              <TouchableOpacity
                onPress={() => setPaymentModalVisible(true)}
                style={styles.payNowBtn}
                activeOpacity={0.85}
              >
                <QrCode size={18} color="#ffffff" style={{ marginRight: 8 }} />
                <Text style={styles.payNowText}>
                  Pay via UPI / QR Code (₹{activeBooking.pricing?.finalAmount ?? 0})
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Timeline */}
          <Text style={styles.timelineHeading}>Live Service Progression</Text>
          <View style={styles.timelineList}>
            {steps.map((step, index) => {
              const isPast = index <= currentStepIdx;
              const isCurrent = index === currentStepIdx && !isCompleted;

              return (
                <View key={step.status} style={styles.timelineItem}>
                  <View style={styles.dotColumn}>
                    <View
                      style={[
                        styles.dotCircle,
                        isCurrent
                          ? styles.dotCurrent
                          : isPast
                          ? styles.dotPast
                          : styles.dotFuture,
                      ]}
                    >
                      {isPast ? (
                        <CheckCircle2 size={12} color="#ffffff" />
                      ) : (
                        <View style={styles.dotInnerSmall} />
                      )}
                    </View>
                    {index < steps.length - 1 && (
                      <View
                        style={[
                          styles.timelineLine,
                          isPast ? styles.linePast : styles.lineFuture,
                        ]}
                      />
                    )}
                  </View>
                  <View style={styles.timelineContent}>
                    <Text
                      style={[
                        styles.stepLabel,
                        isCurrent
                          ? styles.stepLabelCurrent
                          : isPast
                          ? styles.stepLabelPast
                          : styles.stepLabelFuture,
                      ]}
                    >
                      {step.label}
                    </Text>
                    {isCurrent && (
                      <Text style={styles.stepNote}>
                        {activeBooking.timeline[activeBooking.timeline.length - 1]?.note ||
                          "In progress..."}
                      </Text>
                    )}
                  </View>
                </View>
              );
            })}
          </View>

          {/* Detailed Persisted Audit Log (stored timeline entries with actor & timestamp) */}
          {Array.isArray(activeBooking.timeline) && activeBooking.timeline.length > 0 && (
            <View style={{ marginTop: 14, backgroundColor: "#f8fafc", borderWidth: 1, borderColor: "#e2e8f0", borderRadius: 14, padding: 12 }}>
              <Text style={{ fontSize: 12, fontWeight: "800", color: "#0f172a", marginBottom: 8 }}>
                Activity History
              </Text>
              {activeBooking.timeline.map((ev: any, i: number) => (
                <View key={i} style={{ paddingVertical: 6, borderTopWidth: i > 0 ? 1 : 0, borderTopColor: "#e2e8f0" }}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                    <Text style={{ fontSize: 11, fontWeight: "800", color: "#0f172a" }}>
                      {String(ev.status || "").replace(/_/g, " ")}
                    </Text>
                    {ev.timestamp && (
                      <Text style={{ fontSize: 10, color: "#64748b" }}>
                        {new Date(ev.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </Text>
                    )}
                  </View>
                  {ev.note ? <Text style={{ fontSize: 11, color: "#475569", marginTop: 2 }}>{ev.note}</Text> : null}
                  {ev.by ? (
                    <Text style={{ fontSize: 10, color: "#94a3b8", marginTop: 2 }}>
                      Updated by: {typeof ev.by === "string" ? ev.by : ev.by.name || ev.by.role || "System"}
                    </Text>
                  ) : null}
                </View>
              ))}
            </View>
          )}

          {/* Service Bill Summary & Support Actions */}
          <View style={{ gap: 10, marginTop: 18 }}>
            <TouchableOpacity
              onPress={async () => {
                const targetId = String((activeBooking as any).bookingId || activeBooking.id || "");
                const ok = await downloadInvoicePdf("BOOKING", targetId);
                if (!ok) {
                  const svc = (activeBooking as any).serviceTitle || (activeBooking as any).serviceName || "Doorstep Service";
                  const amt = activeBooking.pricing?.finalAmount ?? 0;
                  try {
                    await Share.share({
                      title: `GST Service Invoice - #${String(activeBooking.id).slice(-6)}`,
                      message: `INISHA CITY SERVICE — SERVICE TAX INVOICE\nBooking ID: #${activeBooking.id}\nService: ${svc}\nSlot: ${activeBooking.scheduledDate || "Today"} • ${activeBooking.scheduledTime || "Flexible"}\nStatus: ${activeBooking.status}\nAmount: ₹${amt}`,
                    });
                  } catch {}
                }
              }}
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                backgroundColor: "#f8fafc",
                borderWidth: 1,
                borderColor: "#cbd5e1",
                paddingVertical: 12,
                borderRadius: 14,
              }}
            >
              <Download size={16} color="#0f172a" />
              <Text style={{ fontSize: 13, fontWeight: "800", color: "#0f172a" }}>
                Download GST Invoice PDF
              </Text>
            </TouchableOpacity>

            {(activeBooking.status === "COMPLETED" || activeBooking.status === "CANCELLED") && (
              <TouchableOpacity
                onPress={() => router.push("/(customer)/(tabs)")}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  backgroundColor: "#ef4444",
                  paddingVertical: 12,
                  borderRadius: 14,
                }}
              >
                <RotateCcw size={16} color="#ffffff" />
                <Text style={{ fontSize: 13, fontWeight: "800", color: "#ffffff" }}>
                  Book Service Again
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              onPress={() => {
                const msg = encodeURIComponent(`Hello Inisha Support! Need help with Booking #${activeBooking.id}.`);
                Linking.openURL(`https://wa.me/919507860048?text=${msg}`).catch(() => {});
              }}
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                backgroundColor: "#f0fdf4",
                borderWidth: 1,
                borderColor: "#bbf7d0",
                paddingVertical: 12,
                borderRadius: 14,
              }}
            >
              <MessageCircle size={16} color="#16a34a" />
              <Text style={{ fontSize: 13, fontWeight: "800", color: "#15803d" }}>
                Need Help / WhatsApp Support
              </Text>
            </TouchableOpacity>

            {canCancel && (
              <TouchableOpacity
                onPress={handleCancelBooking}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  backgroundColor: "#fef2f2",
                  borderWidth: 1,
                  borderColor: "#fca5a5",
                  paddingVertical: 12,
                  borderRadius: 14,
                }}
              >
                <XCircle size={16} color="#dc2626" />
                <Text style={{ fontSize: 13, fontWeight: "800", color: "#dc2626" }}>
                  Cancel Booking
                </Text>
              </TouchableOpacity>
            )}
          </View>
        </ScrollView>
      </View>

      {/* Live Chat Modal */}
      <ChatModal
        visible={chatVisible}
        onClose={() => setChatVisible(false)}
        bookingId={activeBooking.id}
        currentRole="CUSTOMER"
        recipientName={activeBooking.providerName || "Service Partner"}
      />

      {/* Doorstep UPI Payment Modal */}
      <PaymentModal
        visible={paymentModalVisible}
        onClose={() => setPaymentModalVisible(false)}
        bookingId={activeBooking.id}
        pricing={
          activeBooking.pricing || {
            basePrice: 1599,
            tax: 288,
            commission: 240,
            couponDiscount: 0,
            addOnPrice: 0,
            providerEarnings: 1359,
            finalAmount: 1599,
          }
        }
        onPaymentSuccess={(method, utr) => {
          if (utr) {
            updateActiveBookingStatus("COMPLETED", [
              ...activeBooking.timeline,
              {
                status: "COMPLETED",
                timestamp: new Date().toISOString(),
                note: `UPI Payment submitted. 12-digit UTR: ${utr}`,
              },
            ]);
          }
        }}
      />

      <CancelConfirmModal
        visible={cancelModalVisible}
        kind="BOOKING"
        referenceLabel={String((activeBooking as any).bookingId || activeBooking.id || "").slice(-8)}
        onClose={() => setCancelModalVisible(false)}
        onConfirm={handleConfirmCancelBooking}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#ffffff",
  },
  centerContainer: {
    flex: 1,
    backgroundColor: "#ffffff",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  noBookingText: {
    fontSize: 20,
    fontWeight: "900",
    color: "#0f172a",
  },
  backHomeBtn: {
    marginTop: 20,
    backgroundColor: "#ef4444",
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 16,
  },
  backHomeText: {
    color: "#ffffff",
    fontWeight: "800",
    fontSize: 15,
  },
  topHeader: {
    position: "absolute",
    left: 20,
    right: 20,
    zIndex: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  backButtonCircle: {
    width: 44,
    height: 44,
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
  orderBadge: {
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
  orderBadgeText: {
    fontSize: 12,
    fontWeight: "900",
    color: "#0f172a",
    textTransform: "uppercase",
  },
  mapContainer: {
    flex: 0.52,
    minHeight: 280,
  },
  bottomSheet: {
    flex: 0.48,
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 36,
    borderTopRightRadius: 36,
    borderTopWidth: 1.5,
    borderTopColor: "#e2e8f0",
    paddingHorizontal: 20,
    paddingTop: 18,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.1,
    shadowRadius: 16,
    elevation: 10,
  },
  ucConfirmedCard: {
    backgroundColor: "#f0fdf4",
    borderWidth: 1.5,
    borderColor: "#bbf7d0",
    borderRadius: 20,
    padding: 14,
    marginBottom: 12,
  },
  ucConfirmedHeader: {
    flexDirection: "row",
    alignItems: "center",
  },
  ucCheckCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "#16a34a",
    alignItems: "center",
    justifyContent: "center",
  },
  ucConfirmedBadge: {
    fontSize: 12,
    fontWeight: "900",
    color: "#15803d",
    letterSpacing: 0.5,
  },
  ucConfirmedSubtitle: {
    fontSize: 12,
    fontWeight: "600",
    color: "#166534",
    marginTop: 2,
  },
  ucEtaPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#fee2e2",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 4,
  },
  ucEtaText: {
    fontSize: 11,
    fontWeight: "800",
    color: "#dc2626",
  },
  ucDivider: {
    height: 1,
    backgroundColor: "#dcfce7",
    marginVertical: 10,
  },
  ucServiceRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  ucServiceName: {
    flex: 1,
    fontSize: 13,
    fontWeight: "800",
    color: "#0f172a",
    marginRight: 8,
  },
  ucSlotText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#64748b",
  },
  otpCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#fef2f2",
    borderWidth: 1.5,
    borderColor: "#fecaca",
    borderRadius: 20,
    padding: 14,
    marginBottom: 14,
  },
  otpLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginRight: 10,
  },
  otpTexts: {
    marginLeft: 10,
    flex: 1,
  },
  otpTitle: {
    fontSize: 12,
    fontWeight: "800",
    color: "#0f172a",
  },
  otpSubtitle: {
    fontSize: 11,
    fontWeight: "600",
    color: "#64748b",
    marginTop: 2,
  },
  otpCode: {
    fontSize: 22,
    fontWeight: "900",
    color: "#ef4444",
    letterSpacing: 2,
  },
  driverProfileCard: {
    backgroundColor: "#f8fafc",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 22,
    padding: 16,
    marginBottom: 16,
  },
  driverInfoRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 12,
  },
  driverAvatar: {
    width: 44,
    height: 44,
    borderRadius: 16,
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    alignItems: "center",
    justifyContent: "center",
  },
  driverName: {
    fontSize: 16,
    fontWeight: "900",
    color: "#0f172a",
  },
  ratingBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#fffbeb",
    borderWidth: 1,
    borderColor: "#fef3c7",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    marginLeft: 8,
  },
  ratingText: {
    fontSize: 11,
    fontWeight: "900",
    color: "#b45309",
    marginLeft: 3,
  },
  vehicleNoText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#0f172a",
    marginTop: 3,
  },
  phoneSubtext: {
    fontSize: 11,
    fontWeight: "600",
    color: "#64748b",
    marginTop: 2,
  },
  contactButtonsRow: {
    flexDirection: "row",
    gap: 10,
  },
  callPartnerBtn: {
    flex: 1,
    backgroundColor: "#ef4444",
    paddingVertical: 12,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#ef4444",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  callPartnerText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#ffffff",
  },
  chatPartnerBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    alignItems: "center",
    justifyContent: "center",
  },
  timelineHeading: {
    fontSize: 14,
    fontWeight: "900",
    color: "#0f172a",
    marginBottom: 12,
  },
  timelineList: {
    gap: 12,
  },
  timelineItem: {
    flexDirection: "row",
    alignItems: "flex-start",
  },
  dotColumn: {
    alignItems: "center",
    marginRight: 12,
    marginTop: 2,
  },
  dotCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  dotCurrent: {
    backgroundColor: "#ef4444",
  },
  dotPast: {
    backgroundColor: "#16a34a",
  },
  dotFuture: {
    backgroundColor: "#e2e8f0",
  },
  dotInnerSmall: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#94a3b8",
  },
  timelineLine: {
    width: 2,
    height: 22,
    marginTop: 2,
  },
  linePast: {
    backgroundColor: "#16a34a",
  },
  lineFuture: {
    backgroundColor: "#e2e8f0",
  },
  timelineContent: {
    flex: 1,
  },
  stepLabel: {
    fontSize: 13,
    fontWeight: "800",
  },
  stepLabelCurrent: {
    color: "#ef4444",
    fontSize: 14,
    fontWeight: "900",
  },
  stepLabelPast: {
    color: "#0f172a",
  },
  stepLabelFuture: {
    color: "#94a3b8",
  },
  stepNote: {
    fontSize: 11,
    fontWeight: "500",
    color: "#64748b",
    marginTop: 2,
  },
  paymentTriggerCard: {
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 22,
    padding: 16,
    marginBottom: 16,
    shadowColor: "#0f172a",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 3,
  },
  paymentCardHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  paymentCardTitle: {
    fontSize: 14,
    fontWeight: "900",
    color: "#0f172a",
  },
  paymentCardSub: {
    fontSize: 11,
    fontWeight: "500",
    color: "#64748b",
    marginTop: 2,
    lineHeight: 16,
  },
  paymentCardAmount: {
    fontSize: 18,
    fontWeight: "900",
    color: "#0f172a",
    marginLeft: 12,
  },
  paymentSuccessPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f0fdf4",
    borderWidth: 1,
    borderColor: "#bbf7d0",
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 8,
  },
  paymentSuccessText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#16a34a",
  },
  paymentReviewPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f0f9ff",
    borderWidth: 1,
    borderColor: "#bae6fd",
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 8,
  },
  paymentReviewText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#0284c7",
  },
  payNowBtn: {
    backgroundColor: "#ef4444",
    borderRadius: 14,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#ef4444",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  payNowText: {
    fontSize: 13,
    fontWeight: "900",
    color: "#ffffff",
  },
});

