import React, { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
  Modal,
  StyleSheet,
  Dimensions,
  Share,
  Platform,
  RefreshControl,
  Linking,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Package,
  Wrench,
  Clock,
  CheckCircle2,
  Phone,
  MessageSquare,
  Gift,
  Download,
  FileText,
  MapPin,
  ChevronRight,
  ShieldCheck,
  X,
  XCircle,
  Share2,
  Sparkles,
  Truck,
  RotateCcw,
} from "lucide-react-native";
import { useRouter, useFocusEffect, useLocalSearchParams } from "expo-router";
import { io } from "socket.io-client";
import { useCartStore } from "../../../src/store/useCartStore";
import { useBookingStore } from "../../../src/store/useBookingStore";
import { useAuthStore } from "../../../src/store/useAuthStore";
import { apiClient } from "../../../src/api/apiClient";
import { StoreOrder } from "../../../src/types";
import InishaHeader from "../../../src/components/common/InishaHeader";
import SafeImage from "../../../src/components/common/SafeImage";

const { width } = Dimensions.get("window");

export default function OrdersScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [activeSegment, setActiveSegment] = useState<"STORE" | "SERVICES">(
    params?.tab === "SERVICES" ? "SERVICES" : "STORE"
  );
  const { user } = useAuthStore();
  const { orders, setOrders } = useCartStore();
  const { bookingHistory, activeBooking } = useBookingStore();
  const [selectedInvoiceOrder, setSelectedInvoiceOrder] = useState<StoreOrder | null>(null);
  const [loadingOrders, setLoadingOrders] = useState(false);

  const fetchMyData = useCallback(async (silent = false) => {
    if (!user) {
      setOrders([]);
      useBookingStore.getState().setBookingHistory([]);
      setLoadingOrders(false);
      return;
    }

    if (!silent) setLoadingOrders(true);
    try {
      // 1. Fetch personal store orders strictly for authenticated customer
      const res = await apiClient.get("/orders/my-orders");
      if (res.data?.success && Array.isArray(res.data.orders)) {
        const mappedOrders: StoreOrder[] = res.data.orders.map((o: any) => {
          const partnerSrc = o.assignedPartner?.name
            ? o.assignedPartner
            : o.deliveryInfo?.partnerName
            ? {
                id: o.deliveryInfo.partnerId,
                name: o.deliveryInfo.partnerName,
                phone: o.deliveryInfo.partnerPhone || "",
                vehicleNumber: o.deliveryInfo.partnerVehicle || "Verified Vehicle",
                photoUrl: "",
                rating: 4.9,
              }
            : null;

          return {
            id: o.orderId || o._id,
            orderNumber: o.orderNumber || `IN-${o.orderId?.slice(-6) || "ORD"}`,
            items: (o.items || []).map((it: any) => ({
              product: {
                id: it.productId,
                name: it.name,
                price: it.price,
                originalPrice: it.originalPrice || it.price,
                imageUrl: it.imageUrl || "",
                category: "GENERAL",
                categoryName: "Store",
                unit: it.variant || "1 Unit",
              },
              quantity: it.quantity || 1,
            })),
            itemTotal: o.pricing?.subtotal || 0,
            deliveryFee: o.pricing?.deliveryFee || 0,
            discountAmount: o.pricing?.discount || 0,
            giftWrapFee: o.pricing?.packagingFee || 0,
            totalAmount: o.pricing?.total || 0,
            status: o.status || "AWAITING_APPROVAL",
            otp: o.deliveryInfo?.deliveryOtp || "",
            isGift: false,
            deliveryAddress:
              typeof o.deliveryAddress === "string"
                ? o.deliveryAddress
                : `${o.deliveryAddress?.street || ""}, ${o.deliveryAddress?.city || ""}`,
            paymentMethod: o.paymentMethod || "COD",
            paymentStatus: o.paymentStatus || "PENDING",
            deliveryPartner: partnerSrc
              ? {
                  id: partnerSrc.id || partnerSrc.partnerId,
                  name: partnerSrc.name,
                  phone: partnerSrc.phone || "",
                  vehicleNumber: partnerSrc.vehicleNumber || "Verified Vehicle",
                  photoUrl:
                    partnerSrc.photoUrl ||
                    partnerSrc.photo ||
                    "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&q=80",
                  rating: Number(partnerSrc.rating) || 4.9,
                }
              : null,
            placedAt: o.createdAt ? new Date(o.createdAt).toLocaleDateString() : "Recent",
            estimatedDeliveryTime: o.estimatedDeliveryTime || "Waiting for confirmation",
          };
        });
        setOrders(mappedOrders);
      } else {
        setOrders([]);
      }

      // 2. Fetch personal service bookings strictly for authenticated customer
      const bRes = await apiClient.get("/bookings/my-bookings").catch(() => null);
      if (bRes?.data?.success && Array.isArray(bRes.data.bookings)) {
        useBookingStore.getState().setBookingHistory(bRes.data.bookings);
      }
    } catch (err) {
      console.warn("Failed to fetch customer orders:", err);
    } finally {
      if (!silent) setLoadingOrders(false);
    }
  }, [user]);

  useFocusEffect(
    useCallback(() => {
      fetchMyData(false);

      // 5-second real-time auto-refresh while viewing Orders
      const poll = setInterval(() => {
        fetchMyData(true);
      }, 5000);

      // Socket.io listener for instant status / partner push from Admin Portal
      let socketClient: any = null;
      try {
        const socketUrl =
          process.env.EXPO_PUBLIC_SOCKET_URL || "https://multiserviceapp-4pdw.onrender.com";
        socketClient = io(socketUrl, { transports: ["websocket", "polling"], autoConnect: true });
        socketClient.on("order:status_update", () => fetchMyData(true));
        socketClient.on("order:status-changed", () => fetchMyData(true));
        socketClient.on("booking:status_update", () => fetchMyData(true));
        socketClient.on("booking:status-changed", () => fetchMyData(true));
      } catch {}

      return () => {
        clearInterval(poll);
        socketClient?.disconnect();
      };
    }, [fetchMyData])
  );

  const handleCancelOrder = (orderId: string, orderNumber: string) => {
    Alert.alert(
      "Cancel Order?",
      `Are you sure you want to cancel order #${orderNumber}?`,
      [
        { text: "Keep Order", style: "cancel" },
        {
          text: "Yes, Cancel",
          style: "destructive",
          onPress: async () => {
            try {
              const res = await apiClient.put(`/orders/${orderId}/cancel`, {
                reason: "Cancelled by customer from app",
              });
              if (res.data?.success) {
                useCartStore.getState().updateOrderStatus(orderId, "CANCELLED");
                fetchMyData(true);
                Alert.alert("Order Cancelled", `Order #${orderNumber} has been cancelled.`);
              }
            } catch (err: any) {
              Alert.alert("Notice", err?.response?.data?.message || "Failed to cancel order.");
            }
          },
        },
      ]
    );
  };

  const handleCancelBooking = (bookingId: string) => {
    Alert.alert(
      "Cancel Booking?",
      "Are you sure you want to cancel this doorstep service booking?",
      [
        { text: "Keep Booking", style: "cancel" },
        {
          text: "Yes, Cancel",
          style: "destructive",
          onPress: async () => {
            try {
              const res = await apiClient.put(`/bookings/${bookingId}/cancel`, {
                reason: "Cancelled by customer from app",
              });
              if (res.data?.success) {
                fetchMyData(true);
                Alert.alert("Booking Cancelled", "Your service booking has been cancelled.");
              }
            } catch (err: any) {
              Alert.alert("Notice", err?.response?.data?.message || "Failed to cancel booking.");
            }
          },
        },
      ]
    );
  };

  const handleShareInvoice = async (order: StoreOrder) => {
    try {
      await Share.share({
        message: `Inisha Quick Delivery Invoice #${order.orderNumber}\nTotal Paid: ₹${order.totalAmount}\nDelivery OTP: ${order.otp}\nItems: ${order.items.length} items.\nThank you for choosing Inisha!`,
      });
    } catch {}
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={["top"]}>
      <InishaHeader />

      {/* Segmented Control: Store Orders vs Service Bookings */}
      <View style={styles.segmentContainer}>
        <TouchableOpacity
          style={[
            styles.segmentBtn,
            activeSegment === "STORE" && styles.segmentBtnActive,
          ]}
          onPress={() => setActiveSegment("STORE")}
        >
          <Package
            size={16}
            color={activeSegment === "STORE" ? "#ffffff" : "#64748b"}
          />
          <Text
            style={[
              styles.segmentBtnText,
              activeSegment === "STORE" && styles.segmentBtnTextActive,
            ]}
          >
            Store Orders ({orders.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.segmentBtn,
            activeSegment === "SERVICES" && styles.segmentBtnActive,
          ]}
          onPress={() => setActiveSegment("SERVICES")}
        >
          <Wrench
            size={16}
            color={activeSegment === "SERVICES" ? "#ffffff" : "#64748b"}
          />
          <Text
            style={[
              styles.segmentBtnText,
              activeSegment === "SERVICES" && styles.segmentBtnTextActive,
            ]}
          >
            Service Bookings
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={loadingOrders}
            onRefresh={fetchMyData}
            colors={["#ef4444"]}
            tintColor="#ef4444"
          />
        }
      >
        {activeSegment === "STORE" ? (
          /* ================= STORE ORDERS LIST ================= */
          !user ? (
            <View style={styles.emptyWrap}>
              <Package size={50} color="#94a3b8" />
              <Text style={styles.emptyTitle}>Sign In to View Orders</Text>
              <Text style={styles.emptySub}>
                Please sign in with your phone or email to view your personal orders and live tracking.
              </Text>
              <TouchableOpacity
                style={styles.actionBtn}
                onPress={() => router.push("/(customer)/(tabs)/profile")}
              >
                <Text style={styles.actionBtnText}>Sign In / Register</Text>
              </TouchableOpacity>
            </View>
          ) : orders.length === 0 ? (
            <View style={styles.emptyWrap}>
              <Package size={50} color="#94a3b8" />
              <Text style={styles.emptyTitle}>No Orders Yet</Text>
              <Text style={styles.emptySub}>
                Order groceries, mobile accessories, or parlour kits with 10-min delivery!
              </Text>
              <TouchableOpacity
                style={styles.actionBtn}
                onPress={() => router.push("/(customer)/(tabs)/explore")}
              >
                <Text style={styles.actionBtnText}>Start Shopping</Text>
              </TouchableOpacity>
            </View>
          ) : (
            orders.map((order) => {
              const st = String(order.status || "").toUpperCase();
              const isAwaiting = ["AWAITING_APPROVAL", "PENDING_ADMIN_APPROVAL", "PENDING", "PLACED"].includes(st);
              const isApprovedOnly = st === "APPROVED" || st === "ACCEPTED";
              const isAssignedOrPacked = ["ASSIGNED", "PACKED", "PREPARING", "READY_FOR_PICKUP"].includes(st);
              const isOut = st === "OUT_FOR_DELIVERY";
              const isDelivered = st === "DELIVERED";
              const isCancelled = st === "CANCELLED";
              const canCancel = isAwaiting || st === "APPROVED";
              const showOtpBanner =
                !isCancelled &&
                !isDelivered &&
                !isAwaiting &&
                Boolean(order.deliveryPartner) &&
                Boolean(order.otp) &&
                order.otp !== "---";

              const getFriendlyStatus = () => {
                if (isAwaiting) return "Waiting for Admin Approval";
                if (st === "APPROVED") return "Approved by Admin";
                if (st === "ASSIGNED") return "Partner Assigned";
                if (st === "PACKED" || st === "PREPARING" || st === "READY_FOR_PICKUP") return "Packed & Ready";
                if (isOut) return "Out for Delivery";
                if (isDelivered) return "Delivered";
                if (isCancelled) return "Cancelled";
                return st.replace(/_/g, " ");
              };

              return (
                <View key={order.id} style={styles.orderCard}>
                  {/* Order Header */}
                  <View style={styles.orderCardHeader}>
                    <View>
                      <Text style={styles.orderNumber}>{order.orderNumber}</Text>
                      <Text style={styles.orderTime}>{order.placedAt}</Text>
                    </View>
                    <View
                      style={[
                        styles.statusBadge,
                        isDelivered
                          ? styles.statusDelivered
                          : isCancelled
                          ? styles.statusCancelled
                          : styles.statusInProgress,
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusBadgeText,
                          isDelivered
                            ? styles.statusDeliveredText
                            : isCancelled
                            ? styles.statusCancelledText
                            : styles.statusInProgressText,
                        ]}
                      >
                        {getFriendlyStatus()}
                      </Text>
                    </View>
                  </View>

                  {/* 🔐 Delivery OTP Banner — ONLY shown once partner is assigned */}
                  {showOtpBanner && (
                    <View style={styles.otpBanner}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.otpLabel}>
                          Share this OTP with delivery agent:
                        </Text>
                        <Text style={styles.otpCode}>{order.otp}</Text>
                      </View>
                      <View style={styles.etaBox}>
                        <Clock size={14} color="#16a34a" />
                        <Text style={styles.etaText}>
                          {order.estimatedDeliveryTime && order.estimatedDeliveryTime !== "Waiting for confirmation"
                            ? order.estimatedDeliveryTime
                            : "25-30 mins"}
                        </Text>
                      </View>
                    </View>
                  )}

                  {/* 🎁 Gift Pack Details if sent as gift */}
                  {order.isGift && (
                    <View style={styles.giftOrderBanner}>
                      <View style={styles.giftIconWrap}>
                        <Gift size={18} color="#ffffff" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.giftRecipientTitle}>
                          🎁 Gift Pack for {order.giftRecipientName || "Loved One"}
                        </Text>
                        {order.giftMessage ? (
                          <Text style={styles.giftMessageText}>
                            "{order.giftMessage}"
                          </Text>
                        ) : null}
                      </View>
                    </View>
                  )}

                  {/* Order Timeline Stepper */}
                  {!isCancelled && (
                    <View style={styles.stepperWrap}>
                      <View style={styles.stepItem}>
                        <View style={[styles.stepDot, styles.stepDotActive]}>
                          <CheckCircle2 size={12} color="#ffffff" />
                        </View>
                        <Text style={styles.stepTextActive}>Placed</Text>
                      </View>
                      <View style={styles.stepLine} />

                      <View style={styles.stepItem}>
                        <View
                          style={[
                            styles.stepDot,
                            isApprovedOnly || isAssignedOrPacked || isOut || isDelivered
                              ? styles.stepDotActive
                              : styles.stepDotPending,
                          ]}
                        >
                          <CheckCircle2 size={12} color="#ffffff" />
                        </View>
                        <Text
                          style={
                            isApprovedOnly || isAssignedOrPacked || isOut || isDelivered
                              ? styles.stepTextActive
                              : styles.stepTextPending
                          }
                        >
                          Packed
                        </Text>
                      </View>
                      <View style={styles.stepLine} />

                      <View style={styles.stepItem}>
                        <View
                          style={[
                            styles.stepDot,
                            isOut || isDelivered ? styles.stepDotActive : styles.stepDotPending,
                          ]}
                        >
                          <Truck size={11} color="#ffffff" />
                        </View>
                        <Text
                          style={
                            isOut || isDelivered ? styles.stepTextActive : styles.stepTextPending
                          }
                        >
                          On the way
                        </Text>
                      </View>
                      <View style={styles.stepLine} />

                      <View style={styles.stepItem}>
                        <View
                          style={[
                            styles.stepDot,
                            isDelivered ? styles.stepDotActive : styles.stepDotPending,
                          ]}
                        >
                          <CheckCircle2 size={12} color="#ffffff" />
                        </View>
                        <Text
                          style={
                            isDelivered ? styles.stepTextActive : styles.stepTextPending
                          }
                        >
                          Delivered
                        </Text>
                      </View>
                    </View>
                  )}

                  {/* Items in this Order */}
                  <View style={styles.orderItemsList}>
                    {order.items.map((it, idx) => (
                      <View key={idx} style={styles.orderItemRow}>
                        <SafeImage uri={it?.product?.imageUrl} style={styles.orderItemThumb} resizeMode="cover" />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.orderItemName} numberOfLines={1}>
                            {it.product.name}
                          </Text>
                          <Text style={styles.orderItemQty}>
                            Qty: {it.quantity} • {it.product.unit}
                          </Text>
                        </View>
                        <Text style={styles.orderItemPrice}>
                          ₹{it.product.price * it.quantity}
                        </Text>
                      </View>
                    ))}
                  </View>

                  {/* Assigned Delivery Partner Info — strictly shown once Admin assigns real partner */}
                  {order.deliveryPartner && !isCancelled && (
                    <View style={styles.partnerCard}>
                      <SafeImage uri={order.deliveryPartner.photoUrl} style={styles.partnerPhoto} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.partnerName}>
                          {order.deliveryPartner.name}
                        </Text>
                        <Text style={styles.partnerVehicle}>
                          {order.deliveryPartner.vehicleNumber} • ⭐ {order.deliveryPartner.rating} • ETA: {order.estimatedDeliveryTime || "25-30 mins"}
                        </Text>
                      </View>
                      {order.deliveryPartner.phone ? (
                        <TouchableOpacity
                          style={styles.partnerCallBtn}
                          onPress={() => Linking.openURL(`tel:${order.deliveryPartner!.phone}`)}
                        >
                          <Phone size={16} color="#ffffff" />
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  )}

                  {/* Card Bottom Actions: Total, Track, Cancel, Invoice */}
                  <View style={styles.orderCardFooter}>
                    <View>
                      <Text style={styles.totalPaidLabel}>Total Amount</Text>
                      <Text style={styles.totalPaidValue}>₹{order.totalAmount}</Text>
                    </View>

                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      {canCancel && (
                        <TouchableOpacity
                          style={styles.cancelOrderBtn}
                          onPress={() => handleCancelOrder(order.id, order.orderNumber)}
                        >
                          <XCircle size={13} color="#dc2626" />
                          <Text style={styles.cancelOrderBtnText}>Cancel Order</Text>
                        </TouchableOpacity>
                      )}

                      {!isCancelled && !isDelivered && (
                        <TouchableOpacity
                          style={styles.trackMiniBtn}
                          onPress={() => router.push(`/(customer)/track-order/${order.id}` as any)}
                        >
                          <MapPin size={13} color="#ffffff" />
                          <Text style={styles.trackMiniBtnText}>Track</Text>
                        </TouchableOpacity>
                      )}

                      <TouchableOpacity
                        style={styles.invoiceBtn}
                        onPress={() => setSelectedInvoiceOrder(order)}
                      >
                        <FileText size={14} color="#0f172a" />
                        <Text style={styles.invoiceBtnText}>Invoice</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              );
            })
          )
        ) : (
          /* ================= SERVICE BOOKINGS LIST ================= */
          bookingHistory.length === 0 && !activeBooking ? (
            <View style={styles.emptyWrap}>
              <Wrench size={50} color="#94a3b8" />
              <Text style={styles.emptyTitle}>No Service Bookings</Text>
              <Text style={styles.emptySub}>
                Book certified electricians, AC technicians, plumbers, or mobile doorstep repairs!
              </Text>
              <TouchableOpacity
                style={styles.actionBtn}
                onPress={() => router.push("/(customer)/(tabs)")}
              >
                <Text style={styles.actionBtnText}>Book a Service</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={{ gap: 12 }}>
              {bookingHistory.map((b: any) => {
                const st = String(b.status || "").toUpperCase();
                const bId = b.bookingId || b._id || b.id;
                const isAwaiting = ["AWAITING_APPROVAL", "PENDING_ADMIN_APPROVAL", "PENDING", "PLACED"].includes(st);
                const isCancelled = st === "CANCELLED" || st === "REJECTED";
                const isDone = st === "COMPLETED" || st === "SUCCESS";
                const canCancel = isAwaiting || st === "APPROVED";
                const partnerName = b.assignedPartner?.name || b.providerName || null;
                const partnerPhone = b.assignedPartner?.phone || b.providerPhone || "";
                const otpVal = b.startServiceOtp || b.otp || "";

                return (
                  <View key={bId} style={styles.orderCard}>
                    <View style={styles.orderCardHeader}>
                      <View style={{ flex: 1, marginRight: 8 }}>
                        <Text style={styles.orderNumber} numberOfLines={1}>
                          {b.serviceName || b.serviceTitle || b.subcategoryId || "Doorstep Service"}
                        </Text>
                        <Text style={styles.orderTime}>
                          {b.scheduledDate || "Today"} • {b.scheduledTime || "Flexible Slot"}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.statusBadge,
                          isDone
                            ? styles.statusDelivered
                            : isCancelled
                            ? styles.statusCancelled
                            : styles.statusInProgress,
                        ]}
                      >
                        <Text
                          style={[
                            styles.statusBadgeText,
                            isDone
                              ? styles.statusDeliveredText
                              : isCancelled
                              ? styles.statusCancelledText
                              : styles.statusInProgressText,
                          ]}
                        >
                          {isAwaiting
                            ? "Waiting for Admin Approval"
                            : st === "APPROVED"
                            ? "Approved"
                            : st.replace(/_/g, " ")}
                        </Text>
                      </View>
                    </View>

                    {!isCancelled && !isDone && partnerName && otpVal ? (
                      <View style={styles.otpBanner}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.otpLabel}>Share OTP with service partner:</Text>
                          <Text style={styles.otpCode}>{otpVal}</Text>
                        </View>
                        <View style={styles.etaBox}>
                          <Clock size={14} color="#16a34a" />
                          <Text style={styles.etaText}>25-30 mins</Text>
                        </View>
                      </View>
                    ) : null}

                    {partnerName && !isCancelled && (
                      <View style={styles.partnerCard}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.partnerName}>{partnerName}</Text>
                          <Text style={styles.partnerVehicle}>
                            {b.assignedPartner?.vehicleNumber || b.providerVehicle || "Verified Specialist"}
                          </Text>
                        </View>
                        {partnerPhone ? (
                          <TouchableOpacity
                            style={styles.partnerCallBtn}
                            onPress={() => Linking.openURL(`tel:${partnerPhone}`)}
                          >
                            <Phone size={16} color="#ffffff" />
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    )}

                    <View style={styles.orderCardFooter}>
                      <Text style={styles.totalPaidValue}>
                        ₹{b.pricing?.finalAmount || b.pricing?.basePrice || 499}
                      </Text>

                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                        {canCancel && (
                          <TouchableOpacity
                            style={styles.cancelOrderBtn}
                            onPress={() => handleCancelBooking(bId)}
                          >
                            <XCircle size={13} color="#dc2626" />
                            <Text style={styles.cancelOrderBtnText}>Cancel</Text>
                          </TouchableOpacity>
                        )}

                        {!isCancelled && !isDone && (
                          <TouchableOpacity
                            style={styles.trackMiniBtn}
                            onPress={() => router.push(`/(customer)/track-booking/${bId}` as any)}
                          >
                            <MapPin size={13} color="#ffffff" />
                            <Text style={styles.trackMiniBtnText}>Track Live</Text>
                          </TouchableOpacity>
                        )}

                        {isDone && (
                          <TouchableOpacity
                            style={styles.invoiceBtn}
                            onPress={() => router.push("/(customer)/(tabs)")}
                          >
                            <RotateCcw size={14} color="#0f172a" />
                            <Text style={styles.invoiceBtnText}>Book Again</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          )
        )}

        <View style={{ height: 60 }} />
      </ScrollView>

      {/* 📄 GST Tax Invoice Modal */}
      {selectedInvoiceOrder && (
        <Modal
          visible={true}
          transparent={true}
          animationType="slide"
          onRequestClose={() => setSelectedInvoiceOrder(null)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.invoiceModalContent}>
              <View style={styles.invoiceModalHeader}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <FileText size={20} color="#ef4444" />
                  <Text style={styles.invoiceModalTitle}>Tax Invoice</Text>
                </View>
                <TouchableOpacity
                  onPress={() => setSelectedInvoiceOrder(null)}
                  style={styles.closeBtn}
                >
                  <X size={20} color="#64748b" />
                </TouchableOpacity>
              </View>

              <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 420 }}>
                {/* Company & Customer Details */}
                <View style={styles.invoiceMetaBox}>
                  <Text style={styles.invoiceCompanyName}>
                    INISHA MULTI-SERVICE PVT LTD
                  </Text>
                  <Text style={styles.invoiceCompanySub}>
                    GSTIN: 10AABCI9823P1Z4 • CIN: U74999BR2026PTC049128
                  </Text>
                  <Text style={styles.invoiceCompanySub}>
                    Hub: Sultanganj, Bhagalpur, Bihar - 813213
                  </Text>
                  <View style={{ marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: "#e2e8f0" }}>
                    <Text style={[styles.invoiceCompanySub, { fontWeight: "800", color: "#0f172a" }]}>
                      BILLED TO: {user?.name || `Customer ${user?.phoneNumber?.slice(-4) || ""}`} ({user?.phoneNumber || ""})
                    </Text>
                    <Text style={styles.invoiceCompanySub}>
                      Delivery: {selectedInvoiceOrder.deliveryAddress}
                    </Text>
                  </View>
                </View>

                <View style={styles.invoiceDetailsGrid}>
                  <View style={styles.invoiceCol}>
                    <Text style={styles.invLabel}>Invoice No:</Text>
                    <Text style={styles.invVal}>{selectedInvoiceOrder.orderNumber}</Text>
                  </View>
                  <View style={styles.invoiceCol}>
                    <Text style={styles.invLabel}>Date:</Text>
                    <Text style={styles.invVal}>{selectedInvoiceOrder.placedAt}</Text>
                  </View>
                  <View style={styles.invoiceCol}>
                    <Text style={styles.invLabel}>Payment:</Text>
                    <Text style={styles.invVal}>{selectedInvoiceOrder.paymentMethod}</Text>
                  </View>
                  <View style={styles.invoiceCol}>
                    <Text style={styles.invLabel}>Status:</Text>
                    <Text style={[styles.invVal, { color: "#16a34a" }]}>PAID</Text>
                  </View>
                </View>

                {/* Items Table */}
                <View style={styles.invTable}>
                  <View style={styles.invTableHeader}>
                    <Text style={[styles.invTh, { flex: 2 }]}>Item</Text>
                    <Text style={[styles.invTh, { flex: 0.8, textAlign: "center" }]}>Qty</Text>
                    <Text style={[styles.invTh, { flex: 1, textAlign: "right" }]}>Amount</Text>
                  </View>

                  {selectedInvoiceOrder.items.map((it, idx) => (
                    <View key={idx} style={styles.invTableRow}>
                      <Text style={[styles.invTd, { flex: 2 }]} numberOfLines={1}>
                        {it.product.name}
                      </Text>
                      <Text style={[styles.invTd, { flex: 0.8, textAlign: "center" }]}>
                        {it.quantity}
                      </Text>
                      <Text style={[styles.invTd, { flex: 1, textAlign: "right" }]}>
                        ₹{it.product.price * it.quantity}
                      </Text>
                    </View>
                  ))}
                </View>

                {/* Tax Breakdown */}
                <View style={styles.invSummaryWrap}>
                  <View style={styles.invSumRow}>
                    <Text style={styles.invSumLabel}>Subtotal</Text>
                    <Text style={styles.invSumVal}>₹{selectedInvoiceOrder.itemTotal}</Text>
                  </View>
                  {selectedInvoiceOrder.isGift && (
                    <View style={styles.invSumRow}>
                      <Text style={styles.invSumLabel}>Gift Pack & Greeting Box</Text>
                      <Text style={styles.invSumVal}>₹{selectedInvoiceOrder.giftWrapFee}</Text>
                    </View>
                  )}
                  {selectedInvoiceOrder.discountAmount > 0 && (
                    <View style={styles.invSumRow}>
                      <Text style={[styles.invSumLabel, { color: "#16a34a" }]}>Coupon Discount</Text>
                      <Text style={[styles.invSumVal, { color: "#16a34a" }]}>-₹{selectedInvoiceOrder.discountAmount}</Text>
                    </View>
                  )}
                  <View style={styles.invSumRow}>
                    <Text style={styles.invSumLabel}>CGST (9%)</Text>
                    <Text style={styles.invSumVal}>
                      ₹{Math.round(selectedInvoiceOrder.totalAmount * 0.09)}
                    </Text>
                  </View>
                  <View style={styles.invSumRow}>
                    <Text style={styles.invSumLabel}>SGST (9%)</Text>
                    <Text style={styles.invSumVal}>
                      ₹{Math.round(selectedInvoiceOrder.totalAmount * 0.09)}
                    </Text>
                  </View>
                  <View style={[styles.invSumRow, styles.invTotalBorder]}>
                    <Text style={styles.invGrandLabel}>Grand Total (Incl. GST)</Text>
                    <Text style={styles.invGrandVal}>₹{selectedInvoiceOrder.totalAmount}</Text>
                  </View>
                </View>
              </ScrollView>

              <View style={styles.invActionButtonsRow}>
                <TouchableOpacity
                  style={styles.invShareBtn}
                  onPress={() => handleShareInvoice(selectedInvoiceOrder)}
                >
                  <Share2 size={16} color="#0f172a" />
                  <Text style={styles.invShareBtnText}>Share Invoice</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.invDownloadBtn}
                  onPress={() => {
                    handleShareInvoice(selectedInvoiceOrder);
                    setSelectedInvoiceOrder(null);
                  }}
                >
                  <Download size={16} color="#ffffff" />
                  <Text style={styles.invDownloadBtnText}>Save PDF</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#f8fafc",
  },
  segmentContainer: {
    flexDirection: "row",
    backgroundColor: "#e2e8f0",
    borderRadius: 12,
    padding: 4,
    marginHorizontal: 16,
    marginVertical: 10,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
    borderRadius: 8,
    gap: 6,
  },
  segmentBtnActive: {
    backgroundColor: "#ef4444",
  },
  segmentBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#64748b",
  },
  segmentBtnTextActive: {
    color: "#ffffff",
  },
  scrollContent: {
    padding: 16,
    gap: 14,
  },
  orderCard: {
    backgroundColor: "#ffffff",
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    elevation: 2,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
  },
  orderCardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 12,
  },
  orderNumber: {
    fontSize: 14,
    fontWeight: "900",
    color: "#0f172a",
  },
  orderTime: {
    fontSize: 11,
    color: "#64748b",
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: "800",
  },
  statusInProgress: {
    backgroundColor: "#fef3c7",
  },
  statusInProgressText: {
    color: "#b45309",
    fontSize: 11,
    fontWeight: "800",
  },
  statusDelivered: {
    backgroundColor: "#dcfce7",
  },
  statusDeliveredText: {
    color: "#166534",
    fontSize: 11,
    fontWeight: "800",
  },
  statusCancelled: {
    backgroundColor: "#fee2e2",
  },
  statusCancelledText: {
    color: "#b91c1c",
    fontSize: 11,
    fontWeight: "800",
  },
  cancelOrderBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#fef2f2",
    borderWidth: 1,
    borderColor: "#fecaca",
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    gap: 4,
  },
  cancelOrderBtnText: {
    fontSize: 11,
    fontWeight: "800",
    color: "#dc2626",
  },
  trackMiniBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#ef4444",
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    gap: 4,
  },
  trackMiniBtnText: {
    fontSize: 11,
    fontWeight: "800",
    color: "#ffffff",
  },
  otpBanner: {
    backgroundColor: "#f0fdf4",
    borderWidth: 1.5,
    borderColor: "#bbf7d0",
    borderRadius: 12,
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  otpLabel: {
    fontSize: 11,
    color: "#166534",
    fontWeight: "600",
  },
  otpCode: {
    fontSize: 20,
    fontWeight: "900",
    color: "#15803d",
    letterSpacing: 2,
  },
  etaBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#ffffff",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    gap: 4,
  },
  etaText: {
    fontSize: 11,
    fontWeight: "800",
    color: "#16a34a",
  },
  giftOrderBanner: {
    backgroundColor: "#fff1f2",
    borderRadius: 12,
    padding: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderColor: "#fecdd3",
    marginBottom: 12,
  },
  giftIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: "#ef4444",
    alignItems: "center",
    justifyContent: "center",
  },
  giftRecipientTitle: {
    fontSize: 12,
    fontWeight: "800",
    color: "#9f1239",
  },
  giftMessageText: {
    fontSize: 11,
    color: "#be123c",
    fontStyle: "italic",
    marginTop: 2,
  },
  stepperWrap: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: "#f1f5f9",
    marginBottom: 12,
  },
  stepItem: {
    alignItems: "center",
    gap: 4,
  },
  stepDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  stepDotActive: {
    backgroundColor: "#16a34a",
  },
  stepDotPending: {
    backgroundColor: "#cbd5e1",
  },
  stepTextActive: {
    fontSize: 10,
    fontWeight: "800",
    color: "#16a34a",
  },
  stepTextPending: {
    fontSize: 10,
    color: "#94a3b8",
  },
  stepLine: {
    flex: 1,
    height: 2,
    backgroundColor: "#e2e8f0",
    marginBottom: 14,
  },
  orderItemsList: {
    gap: 8,
    marginBottom: 12,
  },
  orderItemRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  orderItemThumb: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: "#f8fafc",
  },
  orderItemName: {
    fontSize: 12,
    fontWeight: "700",
    color: "#0f172a",
  },
  orderItemQty: {
    fontSize: 10,
    color: "#64748b",
  },
  orderItemPrice: {
    fontSize: 12,
    fontWeight: "800",
    color: "#0f172a",
  },
  partnerCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f8fafc",
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    gap: 10,
    marginBottom: 12,
  },
  partnerPhoto: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#cbd5e1",
  },
  partnerName: {
    fontSize: 12,
    fontWeight: "800",
    color: "#0f172a",
  },
  partnerVehicle: {
    fontSize: 10,
    color: "#64748b",
  },
  partnerCallBtn: {
    backgroundColor: "#16a34a",
    padding: 8,
    borderRadius: 8,
  },
  orderCardFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#f1f5f9",
  },
  totalPaidLabel: {
    fontSize: 10,
    color: "#64748b",
  },
  totalPaidValue: {
    fontSize: 15,
    fontWeight: "900",
    color: "#0f172a",
  },
  invoiceBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f1f5f9",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    gap: 6,
  },
  invoiceBtnText: {
    fontSize: 11,
    fontWeight: "800",
    color: "#0f172a",
  },
  liveTrackBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ef4444",
    paddingVertical: 10,
    borderRadius: 10,
    gap: 6,
    marginTop: 8,
  },
  liveTrackBtnText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "800",
  },
  emptyWrap: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 60,
    paddingHorizontal: 30,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#0f172a",
    marginTop: 12,
    marginBottom: 6,
  },
  emptySub: {
    fontSize: 12,
    color: "#64748b",
    textAlign: "center",
    lineHeight: 18,
    marginBottom: 16,
  },
  actionBtn: {
    backgroundColor: "#ef4444",
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
  },
  actionBtnText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "800",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    justifyContent: "flex-end",
  },
  invoiceModalContent: {
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: "85%",
  },
  invoiceModalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
  },
  invoiceModalTitle: {
    fontSize: 16,
    fontWeight: "900",
    color: "#0f172a",
  },
  closeBtn: {
    padding: 6,
    backgroundColor: "#f1f5f9",
    borderRadius: 20,
  },
  invoiceMetaBox: {
    backgroundColor: "#f8fafc",
    padding: 12,
    borderRadius: 10,
    marginBottom: 12,
  },
  invoiceCompanyName: {
    fontSize: 13,
    fontWeight: "900",
    color: "#0f172a",
  },
  invoiceCompanySub: {
    fontSize: 10,
    color: "#64748b",
    marginTop: 2,
  },
  invoiceDetailsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
    marginBottom: 14,
  },
  invoiceCol: {
    width: "45%",
  },
  invLabel: {
    fontSize: 10,
    color: "#64748b",
  },
  invVal: {
    fontSize: 11,
    fontWeight: "800",
    color: "#0f172a",
  },
  invTable: {
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 10,
    overflow: "hidden",
    marginBottom: 14,
  },
  invTableHeader: {
    flexDirection: "row",
    backgroundColor: "#f1f5f9",
    padding: 8,
  },
  invTh: {
    fontSize: 11,
    fontWeight: "800",
    color: "#475569",
  },
  invTableRow: {
    flexDirection: "row",
    padding: 8,
    borderTopWidth: 1,
    borderTopColor: "#f1f5f9",
  },
  invTd: {
    fontSize: 11,
    color: "#0f172a",
  },
  invSummaryWrap: {
    gap: 4,
    marginBottom: 16,
  },
  invSumRow: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  invSumLabel: {
    fontSize: 11,
    color: "#64748b",
  },
  invSumVal: {
    fontSize: 11,
    fontWeight: "700",
    color: "#0f172a",
  },
  invTotalBorder: {
    borderTopWidth: 1,
    borderTopColor: "#e2e8f0",
    paddingTop: 8,
    marginTop: 4,
  },
  invGrandLabel: {
    fontSize: 13,
    fontWeight: "900",
    color: "#0f172a",
  },
  invGrandVal: {
    fontSize: 15,
    fontWeight: "900",
    color: "#ef4444",
  },
  invActionButtonsRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 10,
  },
  invShareBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#f1f5f9",
    paddingVertical: 12,
    borderRadius: 12,
    gap: 6,
  },
  invShareBtnText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#0f172a",
  },
  invDownloadBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ef4444",
    paddingVertical: 12,
    borderRadius: 12,
    gap: 6,
  },
  invDownloadBtnText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#ffffff",
  },
});
