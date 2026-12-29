import React, { useEffect, useState, useMemo, useRef } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Linking,
  StyleSheet,
  Image,
  Alert,
  Share,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCartStore } from "../../../src/store/useCartStore";
import { useAuthStore } from "../../../src/store/useAuthStore";
import LiveTrackingMap from "../../../src/components/booking/LiveTrackingMap";
import { decodeGooglePolyline, MapCoordinate } from "../../../src/utils/googlePolyline";
import { GeoLocation, StoreOrder, StoreOrderStatus } from "../../../src/types";
import {
  ArrowLeft,
  Phone,
  ShieldCheck,
  Star,
  CheckCircle2,
  Bike,
  Package,
  ShoppingBag,
  Clock,
  MapPin,
  Check,
  Gift,
  Download,
  RotateCcw,
  MessageCircle,
  Navigation,
  XCircle,
} from "lucide-react-native";
import { LocationService } from "../../../src/services/location.service";
import SafeImage from "../../../src/components/common/SafeImage";
import { isValidMapCoordinate } from "../../../src/components/location/DraggableLocationMap";
import { apiClient } from "../../../src/api/apiClient";
import { downloadInvoicePdf } from "../../../src/utils/invoiceDownload";
import CancelConfirmModal from "../../../src/components/common/CancelConfirmModal";
import { io, Socket } from "socket.io-client";
import {
  sendOrderAcceptedNotification,
  sendOrderOutForDeliveryNotification,
  sendOrderDeliveredNotification,
  triggerLocalNotification,
} from "../../../src/utils/notifications";

export default function TrackOrderScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { updateOrderStatus, addItem } = useCartStore();
  const [mapExpanded, setMapExpanded] = useState(false);
  const [cancelModalVisible, setCancelModalVisible] = useState(false);

  const [activeOrder, setActiveOrder] = useState<StoreOrder | null>(null);
  const [loadingOrder, setLoadingOrder] = useState(true);
  const [driverLoc, setDriverLoc] = useState<GeoLocation | null>(null);
  const [customerCoords, setCustomerCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [shopCoords, setShopCoords] = useState<{ latitude: number; longitude: number; name?: string } | null>(null);
  const [routeCoordinates, setRouteCoordinates] = useState<MapCoordinate[] | null>(null);
  const [directionsInfo, setDirectionsInfo] = useState<{
    distanceKm?: number | null;
    durationMinutes?: number | null;
    routeSource?: string;
    legs?: Array<{ label: string; distanceText: string; durationText: string }>;
  } | null>(null);

  useEffect(() => {
    setLoadingOrder(true);
    setActiveOrder(null);
    setCustomerCoords(null);
    setDriverLoc(null);

    const fetchOrder = async () => {
      // Sync live state strictly from MongoDB backend API
      if (id) {
        try {
          const res = await apiClient.get(`/orders/${id}`);
          if (res.data?.success && res.data.order) {
            const o = res.data.order;
            const coords = o.deliveryAddress?.coordinates;
            if (
              Array.isArray(coords) &&
              coords.length === 2 &&
              isValidMapCoordinate(Number(coords[1]), Number(coords[0]))
            ) {
              setCustomerCoords({ latitude: Number(coords[1]), longitude: Number(coords[0]) });
            } else {
              setCustomerCoords(null);
            }
            if (
              isValidMapCoordinate(Number(o.driverCoords?.latitude), Number(o.driverCoords?.longitude)) &&
              o.driverCoords?.updatedAt &&
              Date.now() - new Date(o.driverCoords.updatedAt).getTime() <= 15 * 60 * 1000
            ) {
              setDriverLoc({
                latitude: Number(o.driverCoords.latitude),
                longitude: Number(o.driverCoords.longitude),
                heading: Number.isFinite(Number(o.driverCoords.heading))
                  ? Number(o.driverCoords.heading)
                  : undefined,
                timestamp: new Date(o.driverCoords.updatedAt).getTime(),
              });
            } else {
              setDriverLoc(null);
            }
            if (
              o.pickupShopLocation &&
              isValidMapCoordinate(Number(o.pickupShopLocation.latitude), Number(o.pickupShopLocation.longitude))
            ) {
              setShopCoords({
                latitude: Number(o.pickupShopLocation.latitude),
                longitude: Number(o.pickupShopLocation.longitude),
                name: o.pickupShopLocation.name || o.shopName,
              });
            } else {
              setShopCoords(null);
            }
            const partnerSrc = o.assignedPartner?.name
              ? o.assignedPartner
              : o.deliveryInfo?.partnerName
              ? {
                  id: o.deliveryInfo.partnerId,
                  partnerId: o.deliveryInfo.partnerId,
                  name: o.deliveryInfo.partnerName,
                  phone: o.deliveryInfo.partnerPhone || "",
                  vehicleNumber: o.deliveryInfo.partnerVehicle || "",
                  photoUrl: "",
                  rating: 0,
                }
              : null;

            const mappedPartner = partnerSrc
              ? {
                  id: partnerSrc.id || partnerSrc.partnerId,
                  name: partnerSrc.name,
                  phone: partnerSrc.phone || o.deliveryInfo?.partnerPhone || "",
                  vehicleNumber: partnerSrc.vehicleNumber || o.deliveryInfo?.partnerVehicle || "",
                  photoUrl: partnerSrc.photo || partnerSrc.photoUrl || "",
                  rating: Number(partnerSrc.rating) || 0,
                }
              : null;

            const mappedOrder: StoreOrder = {
              id: o.orderId || o._id || id,
              orderNumber: o.orderNumber || id,
              shopId: o.shopId || "",
              shopName: o.shopName || "",
              items: (o.items || []).map((it: any) => ({
                product: {
                  id: it.productId || it.id || "",
                  name: it.name || "",
                  price: it.price || 0,
                  originalPrice: it.originalPrice || it.price || 0,
                  discountPercentage: 0,
                  category: "GROCERY",
                  categoryName: o.shopName || "Store",
                  description: "",
                  imageUrl: it.imageUrl || "",
                  unit: it.variant || "1 Unit",
                  inStock: true,
                  rating: 0,
                  ratingsCount: 0,
                  deliveryTimeMins: 15,
                },
                quantity: it.quantity || 1,
              })),
              itemTotal: o.pricing?.subtotal || 0,
              deliveryFee: o.pricing?.deliveryFee || 0,
              discountAmount: o.pricing?.discount || 0,
              giftWrapFee: o.pricing?.packagingFee || 0,
              taxAmount: o.pricing?.tax || 0,
              totalAmount: o.pricing?.total || 0,
              status: (o.status as StoreOrderStatus) || "PLACED",
              otp: o.deliveryInfo?.deliveryOtp || "",
              isGift: false,
              deliveryAddress: o.deliveryAddress?.street
                ? [o.deliveryAddress.street, o.deliveryAddress.city].filter(Boolean).join(", ")
                : "",
              paymentMethod: o.paymentMethod || "COD",
              paymentStatus: o.paymentStatus || "PENDING",
              deliveryPartner: mappedPartner,
              placedAt: o.createdAt ? new Date(o.createdAt).toLocaleString() : "",
              estimatedDeliveryTime: o.promisedDeliveryTime || o.estimatedDeliveryTime || "",
            };
            setActiveOrder(mappedOrder);
            setLoadingOrder(false);
            return;
          }
        } catch (fetchErr) {
          console.warn("Failed to fetch order from API:", fetchErr);
        } finally {
          setLoadingOrder(false);
        }
      } else {
        setLoadingOrder(false);
      }

      // 3. If not found in memory, try searching customer's personal orders list
      try {
        const myOrdersRes = await apiClient.get("/orders/my-orders");
        if (myOrdersRes.data?.success && Array.isArray(myOrdersRes.data.orders)) {
          const match = myOrdersRes.data.orders.find(
            (o: any) => o.orderId === id || o.orderNumber === id || o._id === id
          );
          if (match) {
            const matchPartnerSrc = match.assignedPartner?.name
              ? match.assignedPartner
              : match.deliveryInfo?.partnerName
              ? {
                  id: match.deliveryInfo.partnerId,
                  name: match.deliveryInfo.partnerName,
                  phone: match.deliveryInfo.partnerPhone || "",
                  vehicleNumber: match.deliveryInfo.partnerVehicle || "",
                  photoUrl: "",
                  rating: 0,
                }
              : null;
            const mappedPartner = matchPartnerSrc
              ? {
                  id: matchPartnerSrc.id || matchPartnerSrc.partnerId,
                  name: matchPartnerSrc.name,
                  phone: matchPartnerSrc.phone || match.deliveryInfo?.partnerPhone || "",
                  vehicleNumber: matchPartnerSrc.vehicleNumber || match.deliveryInfo?.partnerVehicle || "",
                  photoUrl: matchPartnerSrc.photo || matchPartnerSrc.photoUrl || "",
                  rating: Number(matchPartnerSrc.rating) || 0,
                }
              : null;

            const mappedOrder: StoreOrder = {
              id: match.orderId || match._id || id,
              orderNumber: match.orderNumber || "",
              shopId: match.shopId || "",
              shopName: match.shopName || "",
              items: (match.items || []).map((it: any) => ({
                product: {
                  id: it.productId || it.id || "",
                  name: it.name || "",
                  price: it.price || 0,
                  originalPrice: it.originalPrice || it.price || 0,
                  discountPercentage: 0,
                  category: "GROCERY",
                  categoryName: "Store Item",
                  description: "",
                  imageUrl: it.imageUrl || "",
                  unit: it.variant || "1 Unit",
                  inStock: true,
                  rating: 0,
                  ratingsCount: 0,
                  deliveryTimeMins: 15,
                },
                quantity: it.quantity || 1,
              })),
              itemTotal: match.pricing?.subtotal || 0,
              deliveryFee: match.pricing?.deliveryFee || 0,
              discountAmount: match.pricing?.discount || 0,
              giftWrapFee: match.pricing?.packagingFee || 0,
              taxAmount: match.pricing?.tax || 0,
              totalAmount: match.pricing?.total || 0,
              status: (match.status as StoreOrderStatus) || "PENDING_ADMIN_APPROVAL",
              otp: match.deliveryInfo?.deliveryOtp || "---",
              isGift: false,
              deliveryAddress:
                typeof match.deliveryAddress === "string"
                  ? match.deliveryAddress
                  : [match.deliveryAddress?.street, match.deliveryAddress?.city]
                      .filter(Boolean)
                      .join(", "),
              paymentMethod: match.paymentMethod || "COD",
              paymentStatus: match.paymentStatus || "PENDING_COD",
              deliveryPartner: mappedPartner,
              placedAt: match.createdAt ? new Date(match.createdAt).toLocaleDateString() : "",
              estimatedDeliveryTime: match.estimatedDeliveryTime || "",
            };
            setActiveOrder(mappedOrder);
            return;
          }
        }
      } catch (error) {
        console.warn("Order list fallback fetch failed:", error);
      }
    };

    fetchOrder();

    // 15-second fallback polling interval (primary sync via authenticated Socket.io)
    const pollInterval = setInterval(() => {
      fetchOrder();
    }, 15000);

    return () => clearInterval(pollInterval);
  }, [id]);

  // Live Socket.io status updates & push alerts
  useEffect(() => {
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

      const handleOrderUpdate = (newStatus: StoreOrderStatus, assignedPartnerData?: any, deliveryOtp?: string, deliveryInfoData?: any) => {
        setActiveOrder((prev) => {
          if (!prev) return prev;
          const pData = assignedPartnerData?.name
            ? assignedPartnerData
            : deliveryInfoData?.partnerName
            ? {
                id: deliveryInfoData.partnerId,
                name: deliveryInfoData.partnerName,
                phone: deliveryInfoData.partnerPhone || "",
                vehicleNumber: deliveryInfoData.partnerVehicle || "",
              }
            : null;
          const updatedPartner = pData?.name
            ? {
                id: pData.id || pData.partnerId,
                name: pData.name,
                phone: pData.phone || deliveryInfoData?.partnerPhone || "",
                vehicleNumber: pData.vehicleNumber || deliveryInfoData?.partnerVehicle || "",
                photoUrl: pData.photo || pData.photoUrl || "",
                rating: Number(pData.rating) || 0,
              }
            : prev.deliveryPartner;

          return {
            ...prev,
            status: newStatus,
            deliveryPartner: updatedPartner,
            otp: deliveryOtp || prev.otp,
          };
        });

        if (id) updateOrderStatus(id, newStatus);

        if (newStatus === "ACCEPTED" || newStatus === "APPROVED") {
          sendOrderAcceptedNotification(activeOrder?.orderNumber || "Order", activeOrder?.shopName || "Inisha Store");
        } else if (newStatus === "OUT_FOR_DELIVERY") {
          sendOrderOutForDeliveryNotification(activeOrder?.orderNumber || "Order", activeOrder?.deliveryPartner?.name || "Delivery Partner");
        } else if (newStatus === "DELIVERED") {
          sendOrderDeliveredNotification(activeOrder?.orderNumber || "Order");
        }
      };

      socketClient.on("connect", () => {
        if (id) socketClient?.emit("order:join-room", { orderId: id });
      });

      socketClient.on("order:status_update", (data: any) => {
        if (data.status) handleOrderUpdate(data.status, data.assignedPartner, data.deliveryOtp, data.deliveryInfo);
      });

      socketClient.on("order:status-changed", (data: any) => {
        if (data.status) handleOrderUpdate(data.status, data.assignedPartner, data.deliveryOtp, data.deliveryInfo);
      });

      socketClient.on(`order:${id}:status`, (data: any) => {
        if (data.status) handleOrderUpdate(data.status, data.assignedPartner, data.deliveryOtp, data.deliveryInfo);
      });

      socketClient.on("order:location-changed", (data: any) => {
        if (data?.location?.latitude && data?.location?.longitude) {
          setDriverLoc({
            latitude: Number(data.location.latitude),
            longitude: Number(data.location.longitude),
            heading: Number(data.location.heading || 45),
            timestamp: Number(data.location.timestamp || Date.now()),
          });
        }
      });

      socketClient.on("provider:location-changed", (data: any) => {
        if (data?.location?.latitude && data?.location?.longitude) {
          setDriverLoc({
            latitude: Number(data.location.latitude),
            longitude: Number(data.location.longitude),
            heading: Number(data.location.heading || 45),
            timestamp: Number(data.location.timestamp || Date.now()),
          });
        }
      });
    } catch {}

    return () => {
      socketClient?.disconnect();
    };
  }, [id, activeOrder?.orderNumber]);

  const hasAssignedRider = Boolean(activeOrder?.deliveryPartner?.name || activeOrder?.deliveryPartner?.id);

  useEffect(() => {
    let active = true;
    const orderRef = activeOrder?.orderNumber || activeOrder?.id || id;
    if (!hasAssignedRider || !driverLoc || !orderRef) {
      setRouteCoordinates(null);
      setDirectionsInfo(null);
      return;
    }
    apiClient
      .get(`/location/directions?kind=ORDER&referenceId=${encodeURIComponent(String(orderRef))}`)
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
  }, [hasAssignedRider, driverLoc?.latitude, driverLoc?.longitude, activeOrder?.orderNumber, activeOrder?.status, id]);

  const order = activeOrder;

  if (loadingOrder && !order) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#ef4444" />
        <Text style={[styles.noOrderSubtitle, { marginTop: 12 }]}>Loading live order status...</Text>
      </View>
    );
  }

  if (!order) {
    return (
      <View style={styles.centerContainer}>
        <ShoppingBag size={48} color="#94a3b8" />
        <Text style={styles.noOrderTitle}>Order Not Found</Text>
        <Text style={styles.noOrderSubtitle}>
          We couldn't locate this order in your history.
        </Text>
        <TouchableOpacity
          style={styles.backHomeBtn}
          onPress={() => router.replace("/(customer)/(tabs)")}
        >
          <Text style={styles.backHomeText}>Return to Home</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const steps: { label: string; status: string; note: string }[] = [
    {
      label: "Order Placed",
      status: "PENDING_ADMIN_APPROVAL",
      note: "We have received your order.",
    },
    {
      label: "Order Confirmed",
      status: "APPROVED",
      note: "Your order is confirmed & preparing for dispatch.",
    },
    {
      label: "Partner Assigned",
      status: "ASSIGNED",
      note: "Delivery partner assigned for pickup.",
    },
    {
      label: "Out for Delivery",
      status: "OUT_FOR_DELIVERY",
      note: "Partner is on the way to your doorstep.",
    },
    {
      label: "Delivered",
      status: "DELIVERED",
      note: "Order delivered safely to your doorstep.",
    },
  ];

  const getStepIndex = (status: string) => {
    switch (String(status || "").toUpperCase()) {
      case "AWAITING_APPROVAL":
      case "PENDING_ADMIN_APPROVAL":
      case "PLACED":
      case "PENDING":
        return 0;
      case "ADMIN_APPROVED":
      case "APPROVED":
      case "SHOP_ACCEPTED":
      case "ACCEPTED":
        return 1;
      case "RIDER_ASSIGNED":
      case "ASSIGNED":
      case "RIDER_ACCEPTED":
      case "PACKED":
      case "PREPARING":
      case "READY_FOR_PICKUP":
      case "REACHED_SHOP":
        return 2;
      case "PICKED_UP":
      case "OUT_FOR_DELIVERY":
        return 3;
      case "DELIVERED":
        return 4;
      default:
        return 0;
    }
  };

  const normalizedOrderStatus = String(order.status || "").toUpperCase();
  const isWaitingAdminApproval = [
    "AWAITING_APPROVAL",
    "PENDING_ADMIN_APPROVAL",
    "PENDING",
    "PLACED",
  ].includes(normalizedOrderStatus);
  const isApprovedAwaitingPartner = [
    "ADMIN_APPROVED",
    "APPROVED",
    "SHOP_ACCEPTED",
    "ACCEPTED",
    "PREPARING",
    "PACKED",
    "READY_FOR_PICKUP",
  ].includes(normalizedOrderStatus);
  const isOutForDeliveryPhase = ["PICKED_UP", "OUT_FOR_DELIVERY"].includes(normalizedOrderStatus);
  const isDeliveredPhase = normalizedOrderStatus === "DELIVERED";
  const isCancelledPhase = normalizedOrderStatus === "CANCELLED";
  const currentStepIdx = getStepIndex(order.status);
  const canCancel = [
    "AWAITING_APPROVAL",
    "PENDING_ADMIN_APPROVAL",
    "PENDING",
    "PLACED",
    "ADMIN_APPROVED",
    "APPROVED",
    "SHOP_ACCEPTED",
    "ACCEPTED",
    "PREPARING",
    "PACKED",
    "READY_FOR_PICKUP",
    "RIDER_ASSIGNED",
    "ASSIGNED",
    "RIDER_ACCEPTED",
  ].includes(normalizedOrderStatus);

  const handleCancelOrder = () => {
    setCancelModalVisible(true);
  };

  const handleConfirmCancelOrder = async (reason: string) => {
    try {
      const res = await apiClient.put(`/orders/${encodeURIComponent(order.id)}/cancel`, {
        reason,
      });
      if (res.data?.success) {
        setActiveOrder((prev) => (prev ? { ...prev, status: "CANCELLED" } : prev));
        updateOrderStatus(order.id, "CANCELLED");
        setCancelModalVisible(false);
        Alert.alert("Order Cancelled", `Order #${order.orderNumber} has been cancelled.`);
        return;
      }
      throw new Error(res.data?.message || "Could not cancel order.");
    } catch (err: any) {
      Alert.alert(
        "Cannot Cancel",
        err?.response?.data?.message || err?.message || "Could not cancel order."
      );
    }
  };

  const handleCallDriver = () => {
    if (order.deliveryPartner?.phone) {
      Linking.openURL(`tel:${order.deliveryPartner.phone}`);
    }
  };

  const handleDownloadInvoice = async () => {
    const ok = await downloadInvoicePdf("ORDER", order.id);
    if (!ok) {
      try {
        const itemsText = order.items
          .map((it) => `- ${it.product.name} x${it.quantity}: ₹${it.product.price * it.quantity}`)
          .join("\n");
        const gst = order.taxAmount ?? Math.round(order.itemTotal * 0.05);
        await Share.share({
          title: `GST Invoice - ${order.orderNumber}`,
          message: `INISHA CITY SERVICE — GST TAX INVOICE\nOrder No: ${order.orderNumber}\nDate: ${order.placedAt}\nPayment Mode: ${order.paymentMethod}\nDelivery Address: ${order.deliveryAddress}\n\nItems:\n${itemsText}\n\nItem Total: ₹${order.itemTotal}\nDelivery Fee: ₹${order.deliveryFee}\nPackaging/Gift Fee: ₹${order.giftWrapFee}\nGST (5%): ₹${gst}\nDiscount: -₹${order.discountAmount}\nTotal Payable: ₹${order.totalAmount}`,
        });
      } catch {}
    }
  };

  const handleReorder = () => {
    order.items.forEach((it) => {
      for (let i = 0; i < (it.quantity || 1); i++) {
        addItem(it.product);
      }
    });
    Alert.alert("Added to Cart 🛒", `${order.items.length} item(s) added back to your cart.`, [
      { text: "View Cart", onPress: () => router.push("/(customer)/(tabs)/cart") },
      { text: "Continue" },
    ]);
  };

  const handleWhatsAppHelp = () => {
    const msg = encodeURIComponent(`Hello Inisha Support! I need assistance with Order #${order.orderNumber}.`);
    Linking.openURL(`https://wa.me/919507860048?text=${msg}`).catch(() => {
      Alert.alert("Support", "Contact Inisha Support on WhatsApp at +91 95078 60048.");
    });
  };

  return (
    <View style={styles.container}>
      {/* Top Floating Back & Order Status Bar */}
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
          <Text style={styles.orderBadgeText} numberOfLines={1} ellipsizeMode="middle">
            {order.orderNumber}
          </Text>
        </View>

        <View
          style={[
            styles.fastPill,
            isCancelledPhase && { backgroundColor: "#fef2f2", borderColor: "#fecaca" },
          ]}
        >
          {isCancelledPhase ? (
            <XCircle size={12} color="#dc2626" />
          ) : (
            <Clock size={12} color="#16a34a" />
          )}
          <Text
            style={[
              styles.fastPillText,
              isCancelledPhase && { color: "#dc2626" },
            ]}
            numberOfLines={1}
          >
            {["AWAITING_APPROVAL", "PENDING_ADMIN_APPROVAL", "PENDING", "PLACED"].includes(order.status)
              ? "Order Placed"
              : order.status === "APPROVED" || order.status === "ADMIN_APPROVED"
              ? "Confirmed"
              : order.status === "CANCELLED"
              ? "Cancelled"
              : order.status === "DELIVERED"
              ? "Delivered"
              : order.estimatedDeliveryTime || "On the way"}
          </Text>
        </View>
      </View>

      {/* Show clean confirmation header before partner is assigned; live GPS map once assigned */}
      {isCancelledPhase ? (
        <View style={{ paddingTop: insets.top + 64 }} />
      ) : !hasAssignedRider && !isDeliveredPhase ? (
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
                {isApprovedAwaitingPartner
                  ? "Order Confirmed • Preparing Dispatch"
                  : "Order Placed Successfully"}
              </Text>
              <Text style={{ fontSize: 12, color: "#dcfce7", marginTop: 2 }} numberOfLines={2}>
                {order.shopName ? `${order.shopName} • ` : ""}
                {order.deliveryAddress || "Live map will appear once your partner picks up the order."}
              </Text>
            </View>
          </View>
        </View>
      ) : (
        <View style={[styles.mapContainer, mapExpanded && { height: "54%" }]}>
          <LiveTrackingMap
            customerCoords={customerCoords}
            providerCoords={hasAssignedRider && !isDeliveredPhase ? driverLoc : null}
            shopCoords={shopCoords}
            routeCoordinates={isDeliveredPhase || isCancelledPhase ? null : routeCoordinates}
            directionsInfo={isDeliveredPhase || isCancelledPhase ? null : directionsInfo}
            hasAssignedPartner={hasAssignedRider}
            statusText={
              isDeliveredPhase
                ? "Order Delivered"
                : isWaitingAdminApproval
                ? "Confirming Your Order"
                : isApprovedAwaitingPartner && !hasAssignedRider
                ? "Confirmed — Assigning Delivery Partner"
                : normalizedOrderStatus === "RIDER_ASSIGNED"
                ? "Delivery Partner Assigned"
                : normalizedOrderStatus === "RIDER_ACCEPTED" || normalizedOrderStatus === "REACHED_SHOP"
                ? "Rider At Store Pickup"
                : isOutForDeliveryPhase
                ? "Driver is on the way"
                : "Order in progress"
            }
            vehicleNumber={order.deliveryPartner?.vehicleNumber || ""}
          />
        </View>
      )}

      {/* Order Progress & Details Bottom Sheet */}
      <View
        style={[
          styles.bottomSheet,
          { paddingBottom: Math.max(insets.bottom, 20) },
        ]}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 28 }}
        >
          {/* Status Banner when awaiting admin approval or unassigned */}
          {isCancelledPhase ? (
            <View style={[styles.pendingCard, { backgroundColor: "#fef2f2", borderColor: "#fecaca" }]}>
              <View style={styles.pendingHeader}>
                <Clock size={20} color="#dc2626" />
                <Text style={[styles.pendingTitle, { color: "#b91c1c" }]}>Order Cancelled</Text>
              </View>
              <Text style={[styles.pendingSubtitle, { color: "#991b1b" }]}>
                This order has been cancelled. You can place a new order anytime from the store.
              </Text>
            </View>
          ) : isDeliveredPhase ? (
            <View style={[styles.pendingCard, { backgroundColor: "#f0fdf4", borderColor: "#86efac" }]}>
              <View style={styles.pendingHeader}>
                <CheckCircle2 size={20} color="#16a34a" />
                <Text style={[styles.pendingTitle, { color: "#15803d" }]}>Order Delivered</Text>
              </View>
              <Text style={[styles.pendingSubtitle, { color: "#166534" }]}>
                {order.deliveryPartner?.name
                  ? `Delivered safely by ${order.deliveryPartner.name}.`
                  : "Order marked delivered safely at your doorstep."}
              </Text>
            </View>
          ) : (isWaitingAdminApproval || (isApprovedAwaitingPartner && !order.deliveryPartner)) && (
            <View style={styles.pendingCard}>
              <View style={styles.pendingHeader}>
                <CheckCircle2 size={20} color="#0b532f" />
                <Text style={styles.pendingTitle}>
                  {isApprovedAwaitingPartner
                    ? "Order Confirmed • Assigning Partner"
                    : "Order Received • Confirming Store Stock"}
                </Text>
              </View>
              <Text style={styles.pendingSubtitle}>
                {isApprovedAwaitingPartner
                  ? "Your order is confirmed and a delivery partner will be assigned shortly."
                  : "We have received your order and are confirming availability with the store."}
              </Text>
              {canCancel && (
                <TouchableOpacity
                  onPress={handleCancelOrder}
                  style={{
                    marginTop: 12,
                    alignSelf: "flex-start",
                    backgroundColor: "#ffffff",
                    borderWidth: 1,
                    borderColor: "#fca5a5",
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    borderRadius: 10,
                  }}
                >
                  <Text style={{ color: "#dc2626", fontWeight: "800", fontSize: 12 }}>
                    Cancel Order
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* Delivery OTP Card - only when assigned or out for delivery */}
          {order.deliveryPartner && order.status !== "DELIVERED" && order.otp && order.otp !== "---" && (
            <View style={styles.otpCard}>
              <View style={styles.otpLeft}>
                <ShieldCheck size={24} color="#16a34a" />
                <View style={styles.otpTexts}>
                  <Text style={styles.otpTitle}>Delivery Verification OTP</Text>
                  <Text style={styles.otpSubtitle}>
                    Share this 4-digit code with driver upon delivery
                  </Text>
                </View>
              </View>
              <Text style={styles.otpCode}>{order.otp}</Text>
            </View>
          )}

          {/* Real Delivery Partner Info Box - strictly when partner exists */}
          {order.deliveryPartner && (
            <View style={styles.driverProfileCard}>
              <View style={styles.driverInfoRow}>
                {order.deliveryPartner.photoUrl ? (
                  <Image
                    source={{ uri: order.deliveryPartner.photoUrl }}
                    style={styles.driverAvatarImg}
                  />
                ) : (
                  <View
                    style={[
                      styles.driverAvatarImg,
                      { backgroundColor: "#fef2f2", justifyContent: "center", alignItems: "center" },
                    ]}
                  >
                    <Bike size={22} color="#ef4444" />
                  </View>
                )}
                <View style={{ marginLeft: 12, flex: 1 }}>
                  <View style={{ flexDirection: "row", alignItems: "center" }}>
                    <Text style={styles.driverName}>
                      {order.deliveryPartner.name}
                    </Text>
                    <View style={styles.ratingBadge}>
                      <Star size={11} color="#f59e0b" fill="#f59e0b" />
                      <Text style={styles.ratingText}>
                        {order.deliveryPartner.rating > 0 ? order.deliveryPartner.rating.toFixed(1) : "New"}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.vehicleNoText}>
                    {order.deliveryPartner.vehicleNumber
                      ? `Vehicle: ${order.deliveryPartner.vehicleNumber}`
                      : "Verified Delivery Partner"}
                  </Text>
                  {order.deliveryPartner.phone ? (
                    <Text style={[styles.phoneSubtext, { color: "#0f172a", fontWeight: "700", fontSize: 12 }]}>
                      📞 {order.deliveryPartner.phone}
                    </Text>
                  ) : null}
                </View>
              </View>

              <View style={{ flexDirection: "row", gap: 8 }}>
                {order.deliveryPartner.phone ? (
                  <TouchableOpacity
                    onPress={handleCallDriver}
                    style={[styles.callPartnerBtn, { flex: 1 }]}
                    activeOpacity={0.85}
                  >
                    <Phone size={16} color="#ffffff" style={{ marginRight: 6 }} />
                    <Text style={styles.callPartnerText}>Call Partner</Text>
                  </TouchableOpacity>
                ) : null}

                <TouchableOpacity
                  onPress={() => setMapExpanded((v) => !v)}
                  style={{
                    flex: 1,
                    backgroundColor: "#eff6ff",
                    borderWidth: 1,
                    borderColor: "#bfdbfe",
                    borderRadius: 12,
                    paddingVertical: 11,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                  }}
                  activeOpacity={0.85}
                >
                  <Navigation size={15} color="#1d4ed8" />
                  <Text style={{ fontSize: 13, fontWeight: "800", color: "#1d4ed8" }}>
                    {mapExpanded ? "Shrink Map" : "Track Live on Map"}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* 5-Step Order Progress Stepper */}
          <Text style={styles.sectionHeading}>Order Status Progress</Text>
          <View style={styles.timelineList}>
            {steps.map((step, index) => {
              const isPast = index <= currentStepIdx;
              const isCurrent = index === currentStepIdx && !isDeliveredPhase;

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
                        <Check size={12} color="#ffffff" strokeWidth={3} />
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
                    <Text style={styles.stepNote}>{step.note}</Text>
                  </View>
                </View>
              );
            })}
          </View>

          {/* Ordered Items Breakdown */}
          <Text style={[styles.sectionHeading, { marginTop: 20 }]}>
            Items Ordered ({order.items.length})
          </Text>
          <View style={styles.itemsCard}>
            {order.items.map((item, idx) => (
              <View
                key={idx}
                style={[
                  styles.itemRow,
                  idx < order.items.length - 1 && styles.itemRowBorder,
                ]}
              >
                <SafeImage
                  uri={item.product.imageUrl}
                  style={styles.itemImg}
                  resizeMode="cover"
                />
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={styles.itemName} numberOfLines={1}>
                    {item.product.name}
                  </Text>
                  <Text style={styles.itemQty}>
                    {item.quantity} x ₹{item.product.price} ({item.product.unit})
                  </Text>
                </View>
                <Text style={styles.itemTotal}>
                  ₹{item.quantity * item.product.price}
                </Text>
              </View>
            ))}
          </View>

          {/* Delivery Address & Payment Summary */}
          <View style={styles.summaryCard}>
            <View style={styles.addressRow}>
              <MapPin size={16} color="#ef4444" />
              <View style={{ flex: 1, marginLeft: 8 }}>
                <Text style={styles.addressTitle}>Delivery Destination</Text>
                <Text style={styles.addressSub}>{order.deliveryAddress}</Text>
              </View>
            </View>

            <View style={styles.summaryDivider} />

            <View style={styles.billRow}>
              <Text style={styles.billLabel}>Item Total</Text>
              <Text style={styles.billValue}>₹{order.itemTotal}</Text>
            </View>

            {order.discountAmount > 0 && (
              <View style={styles.billRow}>
                <Text style={[styles.billLabel, { color: "#16a34a" }]}>
                  Coupon Discount
                </Text>
                <Text style={[styles.billValue, { color: "#16a34a" }]}>
                  -₹{order.discountAmount}
                </Text>
              </View>
            )}

            {(order.giftWrapFee > 0 || order.isGift) && (
              <View style={styles.billRow}>
                <Text style={styles.billLabel}>Packaging / Gift Fee</Text>
                <Text style={styles.billValue}>₹{order.giftWrapFee}</Text>
              </View>
            )}

            <View style={styles.billRow}>
              <Text style={styles.billLabel}>Delivery Fee</Text>
              <Text
                style={[
                  styles.billValue,
                  order.deliveryFee === 0 && { color: "#16a34a" },
                ]}
              >
                {order.deliveryFee === 0 ? "FREE" : `₹${order.deliveryFee}`}
              </Text>
            </View>

            <View style={styles.billRow}>
              <Text style={styles.billLabel}>GST (5%)</Text>
              <Text style={styles.billValue}>₹{order.taxAmount ?? Math.round(order.itemTotal * 0.05)}</Text>
            </View>

            <View style={styles.summaryDivider} />

            <View style={styles.totalRow}>
              <View>
                <Text style={styles.totalLabel}>Total Paid</Text>
                <Text style={styles.paymentMethodLabel}>
                  Payment: {order.paymentMethod}
                </Text>
              </View>
              <Text style={styles.totalAmount}>₹{order.totalAmount}</Text>
            </View>
          </View>

          {/* Order Actions Row: Download GST Invoice, Reorder, Cancel Order, Need Help */}
          <View style={{ gap: 10, marginTop: 14 }}>
            <TouchableOpacity
              onPress={handleDownloadInvoice}
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                backgroundColor: "#f8fafc",
                borderWidth: 1,
                borderColor: "#cbd5e1",
                paddingVertical: 13,
                borderRadius: 14,
              }}
            >
              <Download size={16} color="#0f172a" />
              <Text style={{ fontSize: 13, fontWeight: "800", color: "#0f172a" }}>
                Download GST Invoice
              </Text>
            </TouchableOpacity>

            {(order.status === "DELIVERED" || order.status === "CANCELLED") && (
              <TouchableOpacity
                onPress={handleReorder}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  backgroundColor: "#ef4444",
                  paddingVertical: 13,
                  borderRadius: 14,
                }}
              >
                <RotateCcw size={16} color="#ffffff" />
                <Text style={{ fontSize: 13, fontWeight: "800", color: "#ffffff" }}>
                  Reorder These Items
                </Text>
              </TouchableOpacity>
            )}

            {canCancel && (
              <TouchableOpacity
                onPress={handleCancelOrder}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  backgroundColor: "#fef2f2",
                  borderWidth: 1,
                  borderColor: "#fca5a5",
                  paddingVertical: 13,
                  borderRadius: 14,
                }}
              >
                <XCircle size={16} color="#dc2626" />
                <Text style={{ fontSize: 13, fontWeight: "800", color: "#dc2626" }}>
                  Cancel Order
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              onPress={handleWhatsAppHelp}
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                backgroundColor: "#f0fdf4",
                borderWidth: 1,
                borderColor: "#bbf7d0",
                paddingVertical: 13,
                borderRadius: 14,
              }}
            >
              <MessageCircle size={16} color="#16a34a" />
              <Text style={{ fontSize: 13, fontWeight: "800", color: "#15803d" }}>
                Need Help / WhatsApp Support
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>

      <CancelConfirmModal
        visible={cancelModalVisible}
        kind="ORDER"
        referenceLabel={order.orderNumber || order.id}
        onClose={() => setCancelModalVisible(false)}
        onConfirm={handleConfirmCancelOrder}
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
  noOrderTitle: {
    fontSize: 20,
    fontWeight: "900",
    color: "#0f172a",
    marginTop: 12,
  },
  noOrderSubtitle: {
    fontSize: 13,
    color: "#64748b",
    textAlign: "center",
    marginTop: 4,
    marginBottom: 20,
  },
  backHomeBtn: {
    backgroundColor: "#ef4444",
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 12,
  },
  backHomeText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "800",
  },
  topHeader: {
    position: "absolute",
    left: 16,
    right: 16,
    zIndex: 25,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  backButtonCircle: {
    width: 40,
    height: 40,
    flexShrink: 0,
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
  orderBadge: {
    flex: 1,
    minWidth: 0,
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 18,
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
  orderBadgeText: {
    fontSize: 11,
    fontWeight: "900",
    color: "#0f172a",
  },
  fastPill: {
    flexShrink: 0,
    maxWidth: 120,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#dcfce7",
    borderWidth: 1,
    borderColor: "#bbf7d0",
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 16,
    gap: 4,
  },
  fastPillText: {
    fontSize: 11,
    fontWeight: "900",
    color: "#166534",
  },
  mapContainer: {
    flex: 0.5,
    minHeight: 280,
  },
  bottomSheet: {
    flex: 0.5,
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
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
  pendingCard: {
    backgroundColor: "#fffbeb",
    borderWidth: 1.5,
    borderColor: "#fde68a",
    borderRadius: 18,
    padding: 16,
    marginBottom: 16,
  },
  pendingHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 6,
  },
  pendingTitle: {
    fontSize: 13,
    fontWeight: "900",
    color: "#b45309",
    flex: 1,
  },
  pendingSubtitle: {
    fontSize: 11,
    color: "#92400e",
    lineHeight: 16,
    fontWeight: "500",
  },
  otpCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#f0fdf4",
    borderWidth: 1.5,
    borderColor: "#bbf7d0",
    borderRadius: 18,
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
    color: "#166534",
  },
  otpSubtitle: {
    fontSize: 10,
    color: "#15803d",
    marginTop: 2,
  },
  otpCode: {
    fontSize: 22,
    fontWeight: "900",
    color: "#166534",
    letterSpacing: 2,
  },
  driverProfileCard: {
    backgroundColor: "#f8fafc",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 18,
    padding: 14,
    marginBottom: 16,
  },
  driverInfoRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
  },
  driverAvatarImg: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
  },
  driverName: {
    fontSize: 14,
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
    fontSize: 11,
    fontWeight: "700",
    color: "#0f172a",
    marginTop: 2,
  },
  phoneSubtext: {
    fontSize: 10,
    color: "#64748b",
    marginTop: 1,
  },
  callPartnerBtn: {
    backgroundColor: "#16a34a",
    paddingVertical: 10,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  callPartnerText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#ffffff",
  },
  sectionHeading: {
    fontSize: 14,
    fontWeight: "900",
    color: "#0f172a",
    marginBottom: 12,
  },
  timelineList: {
    gap: 10,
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
    width: 20,
    height: 20,
    borderRadius: 10,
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
    height: 24,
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
    fontSize: 12,
    fontWeight: "800",
  },
  stepLabelCurrent: {
    color: "#ef4444",
    fontSize: 13,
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
    color: "#64748b",
    marginTop: 1,
  },
  itemsCard: {
    backgroundColor: "#f8fafc",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    padding: 12,
    marginBottom: 16,
  },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
  },
  itemRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
  },
  itemImg: {
    width: 44,
    height: 44,
    borderRadius: 8,
    backgroundColor: "#ffffff",
  },
  itemName: {
    fontSize: 12,
    fontWeight: "800",
    color: "#0f172a",
  },
  itemQty: {
    fontSize: 10,
    color: "#64748b",
    marginTop: 2,
  },
  itemTotal: {
    fontSize: 12,
    fontWeight: "900",
    color: "#0f172a",
  },
  summaryCard: {
    backgroundColor: "#ffffff",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    padding: 14,
  },
  addressRow: {
    flexDirection: "row",
    alignItems: "flex-start",
  },
  addressTitle: {
    fontSize: 12,
    fontWeight: "800",
    color: "#0f172a",
  },
  addressSub: {
    fontSize: 11,
    color: "#64748b",
    marginTop: 2,
    lineHeight: 15,
  },
  summaryDivider: {
    height: 1,
    backgroundColor: "#f1f5f9",
    marginVertical: 10,
  },
  billRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  billLabel: {
    fontSize: 11,
    color: "#64748b",
  },
  billValue: {
    fontSize: 11,
    fontWeight: "700",
    color: "#0f172a",
  },
  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  totalLabel: {
    fontSize: 13,
    fontWeight: "900",
    color: "#0f172a",
  },
  paymentMethodLabel: {
    fontSize: 10,
    color: "#16a34a",
    fontWeight: "700",
  },
  totalAmount: {
    fontSize: 16,
    fontWeight: "900",
    color: "#ef4444",
  },
});
