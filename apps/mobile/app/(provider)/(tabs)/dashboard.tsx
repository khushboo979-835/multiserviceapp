import React, { useState, useEffect, useCallback } from "react";
import * as Location from "expo-location";
import {
  View,
  Text,
  Switch,
  TouchableOpacity,
  ScrollView,
  Modal,
  TextInput,
  ActivityIndicator,
  StyleSheet,
  Vibration,
  Alert,
  Linking,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useAuthStore } from "../../../src/store/useAuthStore";
import { useBookingStore } from "../../../src/store/useBookingStore";
import { apiClient } from "../../../src/api/apiClient";
import { Booking } from "../../../src/types";
import {
  Wallet,
  Briefcase,
  Star,
  MapPin,
  Wrench,
  X,
  Check,
  Clock,
  Zap,
  Navigation,
  BellRing,
  Building2,
  CalendarCheck2,
  TrendingUp,
  FileBarChart,
  ShieldCheck,
  Timer,
  Phone,
  Truck,
} from "lucide-react-native";
import { useRouter, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import BrandLogo from "../../../src/components/common/BrandLogo";
import { sendNewJobDispatchNotification } from "../../../src/utils/notifications";
import AttendanceModal from "../../../src/components/provider/AttendanceModal";
import BankAccountModal from "../../../src/components/provider/BankAccountModal";
import PerformanceReportsModal from "../../../src/components/provider/PerformanceReportsModal";

export default function ProviderDashboardScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, token, providerProfile, setAvailability, updateProviderProfile, updateUser } = useAuthStore();
  const { activeBooking, setActiveBooking, addBookingToHistory, bookingHistory } = useBookingStore();

  const [incomingBooking, setIncomingBooking] = useState<Partial<Booking> | null>(null);
  const [incomingDelivery, setIncomingDelivery] = useState<any | null>(null);
  const [offeredJobsList, setOfferedJobsList] = useState<any[]>([]);
  const [activeJobsList, setActiveJobsList] = useState<any[]>([]);
  const [rejectReasonInput, setRejectReasonInput] = useState("");
  const [liveStats, setLiveStats] = useState<{
    walletBalance: number;
    todayEarnings: number;
    totalTrips: number;
    rating: number;
    reviewCount: number;
    activeJobCount: number;
    maxActiveJobs: number;
    isRider: boolean;
  }>({
    walletBalance: providerProfile?.walletBalance ?? 0,
    todayEarnings: 0,
    totalTrips: 0,
    rating: providerProfile?.averageRating ?? 0,
    reviewCount: providerProfile?.reviewCount ?? 0,
    activeJobCount: 0,
    maxActiveJobs: 1,
    isRider: user?.role === "INISHA_DELIVERY" || user?.role === "SHOP_DELIVERY",
  });
  const [countdown, setCountdown] = useState(90);
  const [showIncoming, setShowIncoming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [availabilityUpdating, setAvailabilityUpdating] = useState(false);
  const [serverAvailability, setServerAvailability] = useState(false);
  const [syncError, setSyncError] = useState("");

  const [attendanceVisible, setAttendanceVisible] = useState(false);
  const [bankVisible, setBankVisible] = useState(false);
  const [reportsVisible, setReportsVisible] = useState(false);

  const isAvailable = serverAvailability;

  const syncPartnerOverview = async () => {
    try {
      const [meRes, jobsRes] = await Promise.all([
        apiClient.get("/partner/me"),
        apiClient.get("/partner/jobs?status=all"),
      ]);
      if (!meRes.data?.success || !jobsRes.data?.success) {
        throw new Error("The server did not return the current partner overview.");
      }
      const data = meRes.data;

      const p = data.partner || {};
      setLiveStats({
        walletBalance: Number(p.walletBalance ?? 0),
        todayEarnings: Number(p.todayEarnings ?? 0),
        totalTrips: Number(p.totalTrips ?? 0),
        rating: Number(p.rating ?? 0),
        reviewCount: Number(p.reviewCount ?? 0),
        activeJobCount: Number(p.activeJobCount ?? 0),
        maxActiveJobs: Number(p.maxActiveJobs ?? (data.isRider ? 3 : 1)),
        isRider: Boolean(data.isRider ?? p.type === "DELIVERY_RIDER"),
      });
      setServerAvailability(Boolean(p.isOnline));
      setAvailability(Boolean(p.isOnline));
      if (p.name || p.phone || p.partnerId) {
        updateUser({
          ...(p.name ? { name: p.name } : {}),
          ...(p.phone ? { phoneNumber: p.phone } : {}),
          ...(p.partnerId ? { assignedPartnerId: p.partnerId } : {}),
          isOnline: Boolean(p.isOnline),
          walletBalance: Number(p.walletBalance ?? 0),
        });
      }
      updateProviderProfile({
        name: p.name || providerProfile?.name,
        phone: p.phone || providerProfile?.phone,
        partnerId: p.partnerId || providerProfile?.partnerId,
        walletBalance: Number(p.walletBalance ?? 0),
        averageRating: Number(p.rating ?? 0),
        reviewCount: Number(p.reviewCount ?? 0),
        isAvailable: Boolean(p.isOnline),
        kycStatus: p.kycStatus || providerProfile?.kycStatus,
      });

      const srvOffers = Array.isArray(jobsRes.data.offeredJobs) ? jobsRes.data.offeredJobs : [];
      const srvActive = Array.isArray(jobsRes.data.activeJobs) ? jobsRes.data.activeJobs : [];
      setOfferedJobsList(srvOffers);
      setActiveJobsList(srvActive);
      setSyncError("");

      const firstOffer = srvOffers[0];
      if (firstOffer) {
        const rem = Number(firstOffer.remainingOfferSeconds ?? 0);
        setCountdown(Math.max(0, rem));
        if (firstOffer.kind === "ORDER") {
          setIncomingDelivery(firstOffer);
          setIncomingBooking(null);
        } else {
          setIncomingBooking({ ...firstOffer, id: firstOffer.bookingId || firstOffer._id });
          setIncomingDelivery(null);
        }
        setShowIncoming(true);
      } else {
        setIncomingBooking(null);
        setIncomingDelivery(null);
        setShowIncoming(false);
        const srvBooking = data.activeBooking || null;
        if (srvBooking && !["ASSIGNED", "COMPLETED", "CANCELLED"].includes(String(srvBooking.status).toUpperCase())) {
          setActiveBooking({ ...srvBooking, id: srvBooking.bookingId || srvBooking._id });
        } else {
          setActiveBooking(null);
        }
      }
    } catch (error: any) {
      setSyncError(error?.response?.data?.message || error?.message || "Unable to refresh partner jobs.");
      console.error("Partner overview refresh failed:", error);
    }
  };

  useEffect(() => {
    if (!token) return;
    setActiveBooking(null);
    syncPartnerOverview();
    const timer = setInterval(syncPartnerOverview, 12000);
    return () => clearInterval(timer);
  }, [token]);

  useFocusEffect(
    useCallback(() => {
      if (token) {
        void syncPartnerOverview();
      }
    }, [token])
  );

  // Stream partner GPS heartbeat to backend every 20s while ONLINE so Admin Live Radar always sees location
  useEffect(() => {
    if (!token || !serverAvailability) return;
    let cancelled = false;
    const sendGpsHeartbeat = async () => {
      if (cancelled) return;
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (perm.status !== "granted") return;
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        const { latitude, longitude } = pos.coords;
        if (Number.isFinite(latitude) && Number.isFinite(longitude) && (latitude !== 0 || longitude !== 0)) {
          await apiClient.post("/partner/location", { latitude, longitude }).catch(() => {});
        }
      } catch {}
    };
    void sendGpsHeartbeat();
    const gpsTimer = setInterval(sendGpsHeartbeat, 20000);
    return () => {
      cancelled = true;
      clearInterval(gpsTimer);
    };
  }, [token, serverAvailability]);

  const handleToggleOnline = async (nextOnline: boolean) => {
    setAvailabilityUpdating(true);
    const updateAvailability = async (online: boolean, confirmActiveOffline = false) => {
      let coordinates = {};
      if (online) {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (permission.status !== "granted") {
          throw new Error("Location permission is required before going online.");
        }
        const position = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        const { latitude, longitude } = position.coords;
        if (
          !Number.isFinite(latitude) ||
          !Number.isFinite(longitude) ||
          Math.abs(latitude) > 90 ||
          Math.abs(longitude) > 180 ||
          (latitude === 0 && longitude === 0)
        ) {
          throw new Error("Your device did not return valid GPS coordinates.");
        }
        coordinates = { latitude, longitude };
      }

      const response = await apiClient.put("/partner/availability", {
        isOnline: online,
        confirmActiveOffline,
        ...coordinates,
      });
      if (!response.data?.success || typeof response.data?.isOnline !== "boolean") {
        throw new Error(response.data?.message || "The server did not confirm your duty status.");
      }
      setAvailability(response.data.isOnline);
      setServerAvailability(response.data.isOnline);
      updateProviderProfile({ isAvailable: response.data.isOnline });
    };

    try {
      await updateAvailability(nextOnline);
    } catch (err: any) {
      if (err?.response?.status === 409 && err?.response?.data?.code === "ACTIVE_JOBS_EXIST") {
        Alert.alert(
          "Active Jobs Running",
          err.response.data.message || "Complete active jobs before going offline.",
          [
            { text: "Stay Online", style: "cancel" },
            {
              text: "Go Offline Anyway",
              style: "destructive",
              onPress: async () => {
                setAvailabilityUpdating(true);
                try {
                  await updateAvailability(false, true);
                } catch (offlineError: any) {
                  Alert.alert(
                    "Sync Error",
                    offlineError?.response?.data?.message || offlineError?.message || "Could not update duty status."
                  );
                } finally {
                  setAvailabilityUpdating(false);
                }
              },
            },
          ]
        );
        return;
      }
      Alert.alert(
        "Sync Error",
        err?.response?.data?.message || err?.message || "Could not update Online/Offline duty status."
      );
    } finally {
      setAvailabilityUpdating(false);
    }
  };

  const checkPendingDispatches = async () => {
    await syncPartnerOverview();
    try {
      const res = await apiClient.get("/partner/jobs?status=offered");
      if (!res.data?.success || !Array.isArray(res.data?.offeredJobs)) {
        throw new Error(res.data?.message || "The server did not return pending offers.");
      }
      const offers = res.data.offeredJobs;
      if (offers.length > 0) {
        const first = offers[0];
        setCountdown(Math.max(0, Number(first.remainingOfferSeconds ?? 0)));
        if (first.kind === "ORDER") {
          setIncomingDelivery(first);
          setIncomingBooking(null);
        } else {
          setIncomingBooking({ ...first, id: first.bookingId || first._id });
          setIncomingDelivery(null);
        }
        setShowIncoming(true);
        return;
      }
      Alert.alert("Dispatches Up To Date", "No new job or delivery offers pending acceptance right now.");
    } catch (error: any) {
      Alert.alert(
        "Sync Notice",
        error?.response?.data?.message || error?.message || "Could not fetch dispatches right now."
      );
    }
  };

  // 1. Authenticated Socket.io Listeners for Partner & Rider Dispatch (exclusive partner:<id> room)
  useEffect(() => {
    let socketClient: any = null;

    try {
      const socketUrl = process.env.EXPO_PUBLIC_SOCKET_URL || "https://multiserviceapp-4pdw.onrender.com";
      const io = require("socket.io-client").io;
      socketClient = io(socketUrl, {
        auth: token ? { token } : undefined,
        transports: ["websocket", "polling"],
        reconnection: true,
        autoConnect: true,
      });

      const handleDispatchEvent = (jobData: any) => {
        if (!jobData) return;
        try {
          Vibration.vibrate([0, 400, 200, 400, 200, 600]);
        } catch {}

        if (jobData.kind === "ORDER" || jobData.orderNumber || jobData.orderId) {
          const riderEarn = Number(jobData.riderEarning ?? jobData.partnerEarning ?? jobData.pricing?.deliveryFee ?? 35);
          const orderAmt = Number(jobData.pricing?.total ?? jobData.amountToCollect ?? 0);
          sendNewJobDispatchNotification(
            jobData.orderNumber || jobData.orderId || "ORDER",
            `Delivery: ${jobData.shopName || "Order"}`,
            riderEarn,
            jobData.customerName,
            orderAmt
          ).catch(() => {});
          setIncomingDelivery(jobData);
          setIncomingBooking(null);
        } else {
          const partnerEarn = Number(jobData?.pricing?.providerEarnings ?? jobData?.earnings ?? jobData?.partnerEarning ?? 0);
          const bookingAmt = Number(jobData?.pricing?.finalAmount ?? jobData?.amount ?? 0);
          sendNewJobDispatchNotification(
            jobData?.bookingId || jobData?.id || "DISPATCH",
            jobData?.serviceTitle || jobData?.serviceName || "New Doorstep Service",
            partnerEarn,
            jobData?.customerName,
            bookingAmt
          ).catch(() => {});
          setIncomingBooking({
            ...jobData,
            id: jobData.bookingId || jobData._id || jobData.id,
          });
          setIncomingDelivery(null);
        }
        setCountdown(Number(jobData.timeoutSeconds || 90));
        setShowIncoming(true);
        syncPartnerOverview();
      };

      socketClient.on("connect", () => {
        socketClient.emit("partner:join-room");
        syncPartnerOverview();
      });
      socketClient.on("partner:job-assigned", handleDispatchEvent);
      socketClient.on("job:dispatch", handleDispatchEvent);
      socketClient.on("partner:booking:assigned", handleDispatchEvent);
      socketClient.on("order:assigned", (orderData: any) => handleDispatchEvent({ ...orderData, kind: "ORDER" }));
      socketClient.on("partner:notification", (notif: any) => {
        if (notif && (notif.type === "ORDER_ASSIGNED" || notif.type === "BOOKING_ASSIGNED")) {
          handleDispatchEvent({
            kind: notif.kind,
            orderNumber: notif.referenceId,
            orderId: notif.entityId,
            bookingId: notif.referenceId,
            serviceTitle: notif.title,
            customerName: notif.customerName,
            partnerEarning: notif.amount,
            amount: notif.amount,
          });
        }
      });

      socketClient.on("partner:job-withdrawn", (wData: any) => {
        setShowIncoming(false);
        setIncomingBooking(null);
        setIncomingDelivery(null);
        syncPartnerOverview();
        Alert.alert(
          "Job Withdrawn",
          wData?.reason ? `Job #${wData.referenceId || ""} was withdrawn: ${wData.reason}` : "Job offer was withdrawn."
        );
      });
    } catch {}

    return () => {
      try {
        socketClient?.disconnect();
      } catch {}
    };
  }, [token]);

  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (showIncoming && countdown > 0) {
      interval = setInterval(() => {
        setCountdown((prev) => prev - 1);
      }, 1000);
    } else if (countdown === 0 && showIncoming) {
      setShowIncoming(false);
      setIncomingBooking(null);
    }
    return () => clearInterval(interval);
  }, [showIncoming, countdown]);

  const handleAccept = async () => {
    if (incomingDelivery) {
      const orderId = incomingDelivery.orderNumber || incomingDelivery.orderId || incomingDelivery._id;
      if (!orderId) return;
      setLoading(true);
      try {
        await apiClient.put(`/orders/${encodeURIComponent(String(orderId))}/rider-response`, { action: "ACCEPT" });
        setShowIncoming(false);
        setIncomingDelivery(null);
        router.push("/(provider)/(tabs)/orders");
      } catch (error: any) {
        Alert.alert("Could Not Accept", error?.response?.data?.message || error?.message || "Failed to accept delivery.");
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!incomingBooking) return;

    const targetId = (incomingBooking as any).bookingId || incomingBooking.id;
    if (!targetId) return;

    setLoading(true);
    try {
      const res = await apiClient.post(
        `/bookings/${encodeURIComponent(String(targetId))}/partner-response`,
        { action: "ACCEPT" }
      );

      const serverBooking = res.data?.booking;
      if (!serverBooking) throw new Error("Server did not return the accepted booking.");
      const acceptedBooking = serverBooking as Booking;

      setActiveBooking(acceptedBooking);
      addBookingToHistory(acceptedBooking);
      setShowIncoming(false);
      setIncomingBooking(null);

      router.push("/(provider)/(tabs)/orders");
    } catch (error: any) {
      Alert.alert(
        "Could Not Accept",
        error?.response?.data?.message || error?.message || "Failed to accept assignment."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleReject = async () => {
    const rejectReason = rejectReasonInput.trim() || "Declined by partner";
    if (incomingDelivery) {
      const orderId = incomingDelivery.orderNumber || incomingDelivery.orderId || incomingDelivery._id;
      if (!orderId) return;
      try {
        await apiClient.put(`/orders/${encodeURIComponent(String(orderId))}/rider-response`, {
            action: "REJECT",
            reason: rejectReason,
          });
      } catch (error: any) {
        Alert.alert("Could Not Reject", error?.response?.data?.message || error?.message || "Failed to reject delivery.");
        return;
      }
      setShowIncoming(false);
      setIncomingDelivery(null);
      setRejectReasonInput("");
      await syncPartnerOverview();
      return;
    }

    const targetId = (incomingBooking as any)?.bookingId || incomingBooking?.id;
    if (!targetId) return;
    try {
      await apiClient.post(`/bookings/${encodeURIComponent(String(targetId))}/partner-response`, {
          action: "REJECT",
          reason: rejectReason,
        });
    } catch (error: any) {
      Alert.alert("Could Not Reject", error?.response?.data?.message || error?.message || "Failed to reject booking.");
      return;
    }
    setShowIncoming(false);
    setIncomingBooking(null);
    setRejectReasonInput("");
    await syncPartnerOverview();
  };

  return (
    <View style={styles.container}>
      <ScrollView
        style={[styles.scroll, { paddingTop: insets.top + 10 }]}
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 24) + 60 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Header containing brand logo and status toggle */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <BrandLogo size="sm" showText={false} />
            <View style={{ marginLeft: 12 }}>
              <Text style={styles.headerTitle}>{liveStats.isRider ? "Rider Hub" : "Partner Panel"}</Text>
              <Text style={styles.headerSubtitle}>
                {user?.name || "Partner"} • {user?.assignedPartnerId || user?.role}
              </Text>
            </View>
          </View>

          {/* Availability Status Toggle */}
          <View style={styles.toggleBox}>
            <Text style={[styles.toggleText, isAvailable ? styles.onlineText : styles.offlineText]}>
              {isAvailable ? "ONLINE" : "OFFLINE"}
            </Text>
            <Switch
              value={isAvailable}
              onValueChange={handleToggleOnline}
              disabled={availabilityUpdating}
              trackColor={{ false: "#e2e8f0", true: "#ef4444" }}
              thumbColor={isAvailable ? "#ffffff" : "#94a3b8"}
            />
          </View>
        </View>

        {syncError ? (
          <View style={{ marginHorizontal: 16, marginTop: 10, padding: 10, borderRadius: 10, backgroundColor: "#fef2f2" }}>
            <Text style={{ color: "#b91c1c", fontSize: 12 }}>{syncError}</Text>
          </View>
        ) : null}

        {/* Live Incoming Order Status Banner */}
        {isAvailable && activeJobsList.length === 0 && (
          <View style={styles.incomingRequestBanner}>
            <View style={styles.radarIconBox}>
              <BellRing size={20} color="#ffffff" />
            </View>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={styles.radarTitle}>Live Dispatch Radar Active</Text>
              <Text style={styles.radarSubtitle}>Listening for doorstep customer service requests in your area</Text>
            </View>
            <Zap size={18} color="#22c55e" />
          </View>
        )}

        {/* Dashboard Stat Cards Grid */}
        <View style={styles.statsGrid}>
          {/* Today's Earnings Card */}
          <View style={styles.statCard}>
            <View style={styles.statIconBox}>
              <Wallet size={22} color="#ef4444" />
            </View>
            <Text style={styles.statLabel}>TODAY'S EARNINGS</Text>
            <Text style={styles.statValue}>₹{liveStats.todayEarnings}</Text>
            <Text style={{ fontSize: 11, color: "#64748b", fontWeight: "700", marginTop: 2 }}>
              Wallet: ₹{liveStats.walletBalance}
            </Text>
          </View>

          {/* Jobs Card */}
          <View style={styles.statCard}>
            <View style={styles.statIconBox}>
              <Briefcase size={22} color="#ef4444" />
            </View>
            <Text style={styles.statLabel}>TOTAL TRIPS</Text>
            <Text style={styles.statValue}>
              {liveStats.totalTrips} {liveStats.isRider ? "Deliveries" : "Jobs"}
            </Text>
          </View>
        </View>

        {/* Rating Card */}
        <View style={styles.ratingCard}>
          <View style={styles.ratingLeft}>
            <View style={styles.starBox}>
              <Star size={22} color="#f59e0b" fill="#f59e0b" />
            </View>
            <View>
              <Text style={styles.statLabel}>RATING & REVIEWS</Text>
              <Text style={styles.ratingValue}>
                {liveStats.rating > 0 && liveStats.reviewCount > 0
                  ? `${liveStats.rating.toFixed(2)} ★ (${liveStats.reviewCount} Reviews)`
                  : "No ratings yet"}
              </Text>
            </View>
          </View>
        </View>

        {/* New Offers & Active Jobs Queue Summary */}
        {offeredJobsList.length > 0 && (
          <View style={{ marginBottom: 14 }}>
            <Text style={styles.sectionHeaderTitle}>New Dispatched Offers ({offeredJobsList.length})</Text>
            {offeredJobsList.map((offer: any, idx: number) => (
              <View
                key={offer.id || idx}
                style={{
                  backgroundColor: "#fffbeb",
                  borderWidth: 1.5,
                  borderColor: "#f59e0b",
                  borderRadius: 16,
                  padding: 14,
                  marginBottom: 8,
                }}
              >
                <Text style={{ fontWeight: "900", color: "#92400e", fontSize: 13 }}>
                  {offer.kind === "ORDER"
                    ? `Delivery #${offer.orderNumber} (${offer.shopName || "Inisha Store"})`
                    : `${offer.readableTitle || offer.serviceTitle || "Service Job"} (#${offer.bookingId})`}
                </Text>
                <Text style={{ fontSize: 11, color: "#78350f", marginTop: 3 }}>
                  {offer.customerName || "Customer"} • Earning: ₹{offer.riderEarning ?? offer.partnerEarning ?? offer.pricing?.providerEarnings ?? 35}
                </Text>
                <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
                  <TouchableOpacity
                    onPress={() => {
                      setCountdown(Math.max(30, offer.remainingOfferSeconds ?? 600));
                      if (offer.kind === "ORDER") {
                        setIncomingDelivery(offer);
                        setIncomingBooking(null);
                      } else {
                        setIncomingBooking({ ...offer, id: offer.bookingId || offer._id });
                        setIncomingDelivery(null);
                      }
                      setShowIncoming(true);
                    }}
                    style={{ flex: 1, backgroundColor: "#16a34a", borderRadius: 10, paddingVertical: 8, alignItems: "center" }}
                  >
                    <Text style={{ color: "#ffffff", fontWeight: "800", fontSize: 12 }}>Review & Accept</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        )}

        {activeJobsList.length > 0 && (
          <View style={{ marginBottom: 14 }}>
            <Text style={styles.sectionHeaderTitle}>
              Active Jobs ({activeJobsList.length}/{liveStats.maxActiveJobs})
            </Text>
            {activeJobsList.map((job: any, idx: number) => (
              <TouchableOpacity
                key={job.id || idx}
                onPress={() => router.push("/(provider)/(tabs)/orders")}
                style={{
                  backgroundColor: idx === 0 ? "#f0fdf4" : "#f8fafc",
                  borderWidth: 1.5,
                  borderColor: idx === 0 ? "#86efac" : "#e2e8f0",
                  borderRadius: 16,
                  padding: 14,
                  marginBottom: 8,
                }}
              >
                <Text style={{ fontWeight: "900", color: "#0f172a", fontSize: 13 }}>
                  {idx === 0 ? "▶ CURRENT: " : `#${idx + 1} QUEUED: `}
                  {job.kind === "ORDER" ? `Order #${job.orderNumber} (${job.shopName})` : `${job.readableTitle || job.serviceTitle} (#${job.bookingId})`}
                </Text>
                <Text style={{ fontSize: 11, color: "#475569", marginTop: 3 }}>
                  {job.customerName} • Status: {String(job.status || "").replace(/_/g, " ")}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* Quick Operational Management Grid */}
        <Text style={styles.sectionHeaderTitle}>Operational Tools & Services</Text>
        <View style={styles.toolsGrid}>
          {/* Daily Attendance & Shift Punch */}
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => setAttendanceVisible(true)}
            style={styles.toolCard}
          >
            <View style={[styles.toolIconBox, { backgroundColor: "#f0fdf4" }]}>
              <CalendarCheck2 size={22} color="#16a34a" />
            </View>
            <Text style={styles.toolTitle}>Attendance & Shifts</Text>
            <Text style={styles.toolSub}>Daily punch-in, duty hours & logs</Text>
          </TouchableOpacity>

          {/* Daily / Weekly Reports & Telemetry */}
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => setReportsVisible(true)}
            style={styles.toolCard}
          >
            <View style={[styles.toolIconBox, { backgroundColor: "#eff6ff" }]}>
              <FileBarChart size={22} color="#3b82f6" />
            </View>
            <Text style={styles.toolTitle}>Performance Reports</Text>
            <Text style={styles.toolSub}>Weekly earnings & ratings analytics</Text>
          </TouchableOpacity>

          {/* Bank Account Management */}
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => setBankVisible(true)}
            style={styles.toolCard}
          >
            <View style={[styles.toolIconBox, { backgroundColor: "#fef2f2" }]}>
              <Building2 size={22} color="#ef4444" />
            </View>
            <Text style={styles.toolTitle}>Bank Account</Text>
            <Text style={styles.toolSub}>IMPS settlement details & UPI</Text>
          </TouchableOpacity>

          {/* Sync Live Dispatches */}
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={checkPendingDispatches}
            style={styles.toolCard}
          >
            <View style={[styles.toolIconBox, { backgroundColor: "#fffbeb" }]}>
              <Zap size={22} color="#f59e0b" />
            </View>
            <Text style={styles.toolTitle}>Check Dispatches</Text>
            <Text style={styles.toolSub}>Sync assigned customer jobs live</Text>
          </TouchableOpacity>
        </View>

        {/* Guidelines Card */}
        <View style={styles.guidelinesCard}>
          <Text style={styles.guidelinesTitle}>Partner Availability Guidelines</Text>
          <Text style={styles.guidelinesText}>
            Keep your status <Text style={{ color: "#ef4444", fontWeight: "800" }}>ONLINE</Text> to receive incoming job requests across your city.
            When a job or delivery is assigned to you, review pickup/drop details and tap Accept promptly.
          </Text>
        </View>
      </ScrollView>

      {/* 1. Daily Attendance & Shift Modal */}
      <AttendanceModal
        visible={attendanceVisible}
        onClose={() => setAttendanceVisible(false)}
      />

      {/* 2. Bank Account Setup Modal */}
      <BankAccountModal
        visible={bankVisible}
        onClose={() => setBankVisible(false)}
      />

      {/* 3. Performance Analytics & Weekly Reports Modal */}
      <PerformanceReportsModal
        visible={reportsVisible}
        onClose={() => setReportsVisible(false)}
      />

      {/* Ola/Uber Style Incoming Request Fullscreen Drawer */}
      <Modal visible={showIncoming} transparent={true} animationType="slide">
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalOverlay}
        >
          <View style={[styles.modalSheet, { maxHeight: "90%" }]}>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {/* Countdown Badge */}
            <View style={styles.modalHeaderRow}>
              <View style={styles.countdownBadge}>
                <Clock size={15} color="#ef4444" />
                <Text style={styles.countdownText}>{countdown}s to respond</Text>
              </View>
              <TouchableOpacity onPress={handleReject} style={styles.closeBtn}>
                <X size={16} color="#64748b" />
              </TouchableOpacity>
            </View>

            <Text style={styles.incomingSub}>
              {incomingDelivery ? "⚡ NEW DELIVERY DISPATCH" : "⚡ NEW LIVE SERVICE REQUEST"}
            </Text>
            <Text style={styles.incomingTitle}>
              {incomingDelivery
                ? `Pickup: ${incomingDelivery.shopName} (${(incomingDelivery.items || []).length} items)`
                : (incomingBooking as any)?.serviceTitle ||
                  (incomingBooking as any)?.serviceName ||
                  incomingBooking?.formValues?.service_type ||
                  "Doorstep Service Request"}
            </Text>

            {/* Address, Shop/Items, Navigate & Call metadata */}
            <View style={styles.requestDetailsBox}>
              {incomingDelivery?.pickupShop && (
                <View style={[styles.detailRow, { marginBottom: 10, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: "#e2e8f0" }]}>
                  <Truck size={18} color="#2563eb" />
                  <View style={{ marginLeft: 10, flex: 1 }}>
                    <Text style={styles.detailLabel}>PICKUP SHOP</Text>
                    <Text style={styles.detailValue}>{incomingDelivery.pickupShop.name || incomingDelivery.shopName}</Text>
                    {incomingDelivery.pickupShop.address ? (
                      <Text style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>{incomingDelivery.pickupShop.address}</Text>
                    ) : null}
                    {Array.isArray(incomingDelivery.items) && incomingDelivery.items.length > 0 ? (
                      <Text style={{ fontSize: 11, color: "#334155", marginTop: 3 }}>
                        Items: {incomingDelivery.items.map((it: any) => `${it.quantity || 1}x ${it.name}`).join(", ")}
                      </Text>
                    ) : null}
                  </View>
                  {incomingDelivery.pickupShop.phone ? (
                    <TouchableOpacity
                      onPress={() => Linking.openURL(`tel:${incomingDelivery.pickupShop.phone}`)}
                      style={{ padding: 8, backgroundColor: "#eff6ff", borderRadius: 10 }}
                    >
                      <Phone size={15} color="#2563eb" />
                    </TouchableOpacity>
                  ) : null}
                </View>
              )}

              <View style={styles.detailRow}>
                <MapPin size={18} color="#ef4444" />
                <View style={{ marginLeft: 10, flex: 1 }}>
                  <Text style={styles.detailLabel}>{incomingDelivery ? "DROP LOCATION" : "CUSTOMER LOCATION"}</Text>
                  <Text style={styles.detailValue}>
                    {incomingDelivery
                      ? incomingDelivery.dropLocation?.address ||
                        `${incomingDelivery.deliveryAddress?.street || ""}, ${incomingDelivery.deliveryAddress?.city || ""}`
                      : incomingBooking?.selectedAddress?.formattedAddress || "Customer Address"}
                  </Text>
                  {(incomingDelivery?.liveDistanceKm ?? (incomingBooking as any)?.liveDistanceKm) != null ? (
                    <Text style={{ fontSize: 11, fontWeight: "800", color: "#16a34a", marginTop: 2 }}>
                      📍 {incomingDelivery ? incomingDelivery.liveDistanceKm : (incomingBooking as any).liveDistanceKm} km
                      {(incomingDelivery?.etaMinutes ?? (incomingBooking as any)?.etaMinutes) != null
                        ? ` • ${incomingDelivery ? incomingDelivery.etaMinutes : (incomingBooking as any).etaMinutes} min ETA`
                        : ""}
                    </Text>
                  ) : (
                    <Text style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>
                      Partner location not available yet
                    </Text>
                  )}
                </View>
                <TouchableOpacity
                  onPress={() => {
                    const lat = incomingDelivery
                      ? Number(incomingDelivery.dropLocation?.latitude ?? incomingDelivery.deliveryAddress?.coordinates?.[1])
                      : Number(incomingBooking?.selectedAddress?.latitude);
                    const lng = incomingDelivery
                      ? Number(incomingDelivery.dropLocation?.longitude ?? incomingDelivery.deliveryAddress?.coordinates?.[0])
                      : Number(incomingBooking?.selectedAddress?.longitude);
                    if (Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)) {
                      Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`);
                    }
                  }}
                  style={{ padding: 8, backgroundColor: "#0f172a", borderRadius: 10 }}
                >
                  <Navigation size={15} color="#ffffff" />
                </TouchableOpacity>
              </View>

              <View style={[styles.detailRow, { borderTopWidth: 1, borderTopColor: "#e2e8f0", paddingTop: 10, marginTop: 10 }]}>
                <Wrench size={18} color="#ef4444" />
                <View style={{ marginLeft: 10, flex: 1 }}>
                  <Text style={styles.detailLabel}>CUSTOMER, SLOT & PAYMENT</Text>
                  <Text style={styles.detailValue}>
                    {incomingDelivery
                      ? `${incomingDelivery.customerName} • ${incomingDelivery.paymentMethod || "COD"} (Collect ₹${
                          incomingDelivery.amountToCollect ??
                          (incomingDelivery.paymentMethod === "COD" ? incomingDelivery.pricing?.total || 0 : 0)
                        })`
                      : `${incomingBooking?.customerName || "Customer"} • ${(incomingBooking as any)?.timeSlot || `${incomingBooking?.scheduledDate || ""} ${incomingBooking?.scheduledTime || ""}`}`}
                  </Text>
                  {!incomingDelivery && (
                    <Text style={{ fontSize: 11, color: "#475569", marginTop: 2 }}>
                      {incomingBooking?.paymentMethod || "CASH"} • Total ₹
                      {Number(incomingBooking?.pricing?.finalAmount ?? (incomingBooking as any)?.amount ?? 0)} • Collect ₹
                      {(incomingBooking as any)?.amountToCollect ??
                        (incomingBooking?.paymentStatus === "SUCCESS"
                          ? 0
                          : Number(incomingBooking?.pricing?.finalAmount ?? (incomingBooking as any)?.amount ?? 0))}
                    </Text>
                  )}
                </View>
                {(incomingDelivery?.dropLocation?.customerPhone || incomingDelivery?.customerPhone || incomingBooking?.customerPhone) ? (
                  <TouchableOpacity
                    onPress={() =>
                      Linking.openURL(
                        `tel:${incomingDelivery?.dropLocation?.customerPhone || incomingDelivery?.customerPhone || incomingBooking?.customerPhone}`
                      )
                    }
                    style={{ padding: 8, backgroundColor: "#f0fdf4", borderRadius: 10 }}
                  >
                    <Phone size={15} color="#16a34a" />
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>

            {/* Payout Details */}
            <View style={styles.payoutCard}>
              <View>
                <Text style={styles.payoutLabel}>YOUR EARNING</Text>
                <Text style={styles.payoutSub}>Credited on completion</Text>
              </View>
              <Text style={styles.payoutAmount}>
                ₹
                {incomingDelivery
                  ? Number(
                      incomingDelivery.riderEarning ??
                        incomingDelivery.partnerEarning ??
                        incomingDelivery.pricing?.deliveryFee ??
                        35
                    )
                  : Number(
                      incomingBooking?.pricing?.providerEarnings ??
                        (incomingBooking as any)?.earnings ??
                        (incomingBooking as any)?.partnerEarning ??
                        0
                    )}
              </Text>
            </View>

            {/* Optional Reject Reason */}
            <TextInput
              value={rejectReasonInput}
              onChangeText={setRejectReasonInput}
              placeholder="Optional reason if declining (e.g. Too far / Vehicle issue)"
              placeholderTextColor="#94a3b8"
              style={{
                borderWidth: 1,
                borderColor: "#cbd5e1",
                borderRadius: 12,
                paddingHorizontal: 12,
                paddingVertical: 9,
                fontSize: 12,
                color: "#0f172a",
                marginBottom: 12,
              }}
            />

            {/* Accept / Decline Action Buttons */}
            <View style={styles.modalActions}>
              <TouchableOpacity onPress={handleReject} disabled={loading} style={styles.declineBtn}>
                <Text style={styles.declineText}>Decline</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleAccept} disabled={loading} style={styles.acceptBtn}>
                {loading ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Check size={20} color="#fff" style={{ marginRight: 6 }} />
                    <Text style={styles.acceptText}>Accept Order</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#ffffff",
  },
  scroll: {
    flex: 1,
    paddingHorizontal: 20,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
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
  toggleBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f8fafc",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
  },
  toggleText: {
    fontSize: 11,
    fontWeight: "900",
    marginRight: 6,
  },
  onlineText: {
    color: "#16a34a",
  },
  offlineText: {
    color: "#94a3b8",
  },
  incomingRequestBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#0f172a",
    borderRadius: 20,
    padding: 16,
    marginBottom: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 4,
  },
  radarIconBox: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#ef4444",
    alignItems: "center",
    justifyContent: "center",
  },
  radarTitle: {
    fontSize: 14,
    fontWeight: "900",
    color: "#ffffff",
  },
  radarSubtitle: {
    fontSize: 11,
    fontWeight: "500",
    color: "#94a3b8",
    marginTop: 2,
  },
  statsGrid: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  statCard: {
    width: "48%",
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 24,
    padding: 18,
    shadowColor: "#0f172a",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 3,
  },
  statIconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: "#fef2f2",
    borderWidth: 1,
    borderColor: "#fecaca",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  statLabel: {
    fontSize: 11,
    fontWeight: "800",
    color: "#64748b",
    letterSpacing: 0.5,
  },
  statValue: {
    fontSize: 22,
    fontWeight: "900",
    color: "#0f172a",
    marginTop: 4,
  },
  ratingCard: {
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 24,
    padding: 18,
    marginBottom: 16,
    shadowColor: "#0f172a",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 3,
  },
  ratingLeft: {
    flexDirection: "row",
    alignItems: "center",
  },
  starBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: "#fffbeb",
    borderWidth: 1,
    borderColor: "#fef3c7",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 14,
  },
  ratingValue: {
    fontSize: 16,
    fontWeight: "900",
    color: "#0f172a",
    marginTop: 2,
  },
  guidelinesCard: {
    backgroundColor: "#f8fafc",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 24,
    padding: 18,
    marginBottom: 16,
  },
  guidelinesTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: "#0f172a",
    marginBottom: 6,
  },
  guidelinesText: {
    fontSize: 12,
    fontWeight: "500",
    color: "#64748b",
    lineHeight: 18,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.65)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 36,
    borderTopRightRadius: 36,
    padding: 24,
    paddingBottom: 36,
  },
  modalHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 14,
  },
  countdownBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#fef2f2",
    borderWidth: 1,
    borderColor: "#fecaca",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
  },
  countdownText: {
    fontSize: 12,
    fontWeight: "900",
    color: "#ef4444",
    marginLeft: 6,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
  },
  incomingSub: {
    fontSize: 11,
    fontWeight: "900",
    color: "#ef4444",
    letterSpacing: 1,
  },
  incomingTitle: {
    fontSize: 22,
    fontWeight: "900",
    color: "#0f172a",
    marginTop: 4,
    marginBottom: 16,
  },
  requestDetailsBox: {
    backgroundColor: "#f8fafc",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 20,
    padding: 16,
    marginBottom: 16,
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "flex-start",
  },
  detailLabel: {
    fontSize: 10,
    fontWeight: "800",
    color: "#64748b",
    letterSpacing: 0.5,
  },
  detailValue: {
    fontSize: 13,
    fontWeight: "700",
    color: "#0f172a",
    marginTop: 2,
  },
  payoutCard: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#fef2f2",
    borderWidth: 1.5,
    borderColor: "#fecaca",
    borderRadius: 20,
    padding: 18,
    marginBottom: 20,
  },
  payoutLabel: {
    fontSize: 11,
    fontWeight: "900",
    color: "#b91c1c",
    letterSpacing: 0.5,
  },
  payoutSub: {
    fontSize: 11,
    fontWeight: "600",
    color: "#64748b",
    marginTop: 2,
  },
  payoutAmount: {
    fontSize: 28,
    fontWeight: "900",
    color: "#0f172a",
  },
  modalActions: {
    flexDirection: "row",
    gap: 12,
  },
  declineBtn: {
    flex: 1,
    backgroundColor: "#f1f5f9",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    paddingVertical: 16,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  declineText: {
    fontSize: 15,
    fontWeight: "800",
    color: "#475569",
  },
  acceptBtn: {
    flex: 1,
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
  acceptText: {
    fontSize: 15,
    fontWeight: "800",
    color: "#ffffff",
  },
  sectionHeaderTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#0f172a",
    marginTop: 18,
    marginBottom: 12,
  },
  toolsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 16,
  },
  toolCard: {
    width: "48%",
    backgroundColor: "#f8fafc",
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  toolIconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  toolTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0f172a",
  },
  toolSub: {
    fontSize: 11,
    color: "#64748b",
    marginTop: 2,
    lineHeight: 14,
  },
});
