import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  Image,
  TouchableOpacity,
  TextInput,
  Switch,
  StyleSheet,
  Dimensions,
  Alert,
  Platform,
  Modal,
  KeyboardAvoidingView,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ShoppingBag,
  Trash2,
  Plus,
  Minus,
  Gift,
  Tag,
  MapPin,
  ChevronRight,
  ShieldCheck,
  CheckCircle2,
  CreditCard,
  Banknote,
  Sparkles,
  ArrowLeft,
  X,
  Clock,
  Check,
} from "lucide-react-native";
import { useRouter, useFocusEffect } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCartStore } from "../../../src/store/useCartStore";
import { useAuthStore } from "../../../src/store/useAuthStore";
import { LocationService } from "../../../src/services/location.service";
import { Coupon } from "../../../src/types";
import InishaHeader from "../../../src/components/common/InishaHeader";
import SafeImage from "../../../src/components/common/SafeImage";
import LocationPickerModal from "../../../src/components/location/LocationPickerModal";
import DraggableLocationMap, { isValidMapCoordinate } from "../../../src/components/location/DraggableLocationMap";
import UnserviceableBanner from "../../../src/components/location/UnserviceableBanner";
import { apiClient } from "../../../src/api/apiClient";
import { useAddressStore } from "../../../src/store/useAddressStore";

const { width } = Dimensions.get("window");

export default function CartScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const user = useAuthStore((s) => s.user);
  const {
    items,
    updateQuantity,
    removeItem,
    clearCart,
    isGift,
    giftRecipientName,
    giftMessage,
    setGiftOptions,
    appliedCoupon,
    applyCoupon,
    removeCoupon,
    placeOrder,
    getSubtotal,
    getDiscount,
    getGiftWrapFee,
    getDeliveryFee,
    getTax,
    getFinalTotal,
  } = useCartStore();

  const [couponInput, setCouponInput] = useState("");
  const [couponError, setCouponError] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryCoords, setDeliveryCoords] = useState<[number, number] | null>(null);
  const [liveCoupons, setLiveCoupons] = useState<any[]>([]);
  const [resolvingAddress, setResolvingAddress] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const idempotencyKeyRef = useRef<string | null>(null);
  const reverseGeocodeRequestId = useRef(0);
  const [isAddressModalOpen, setIsAddressModalOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"UPI" | "COD" | "WALLET">("UPI");
  const [isPlacingOrder, setIsPlacingOrder] = useState(false);
  const [serverQuote, setServerQuote] = useState<{
    subtotal: number;
    deliveryFee: number;
    packagingFee: number;
    tax: number;
    discount: number;
    total: number;
  } | null>(null);
  const serviceability = useAddressStore((s) => s.serviceability);
  const verifyServiceability = useAddressStore((s) => s.verifyServiceability);
  const activeSavedAddress = useAddressStore((s) =>
    s.savedAddresses.find((a) => a.id === s.activeAddressId) ||
    s.savedAddresses.find((a) => a.isDefault) ||
    s.savedAddresses[0] ||
    null
  );
  const isUnserviceable = serviceability.checked && !serviceability.serviceable;

  // Reset idempotency key whenever cart contents change
  useEffect(() => {
    idempotencyKeyRef.current = null;
    setCheckoutError("");
  }, [items.length, paymentMethod]);

  // Load & re-sync saved address + coordinates whenever profile or tab focus changes
  const syncSavedCartAddress = useCallback(async () => {
    try {
      const [storedAddr, storedCoordsRaw] = await Promise.all([
        AsyncStorage.getItem("@user_delivery_address"),
        AsyncStorage.getItem("@user_delivery_coords"),
      ]);
      await useAddressStore.getState().initAddresses(user);
      const savedAddress = useAddressStore.getState().getActiveAddress();

      const addrStr = storedAddr?.trim() || savedAddress?.formattedAddress?.trim() || user?.address?.trim() || "";
      let resolvedCoords: [number, number] | null = null;

      if (storedCoordsRaw) {
        try {
          const parsed = JSON.parse(storedCoordsRaw);
          if (
            Array.isArray(parsed) &&
            parsed.length === 2 &&
            isValidMapCoordinate(Number(parsed[1]), Number(parsed[0]))
          ) {
            resolvedCoords = [Number(parsed[0]), Number(parsed[1])];
          }
        } catch {}
      }

      if (
        !resolvedCoords &&
        savedAddress &&
        typeof savedAddress.latitude === "number" &&
        typeof savedAddress.longitude === "number" &&
        isValidMapCoordinate(savedAddress.latitude, savedAddress.longitude)
      ) {
        resolvedCoords = [savedAddress.longitude, savedAddress.latitude];
      }

      if (addrStr) setDeliveryAddress(addrStr);

      if (resolvedCoords) {
        setDeliveryCoords(resolvedCoords);
        void verifyServiceability({
          lat: resolvedCoords[1],
          lng: resolvedCoords[0],
          pincode: savedAddress?.pincode,
          state: savedAddress?.state,
          district: savedAddress?.district,
          block: savedAddress?.block,
          city: savedAddress?.city,
          wardNumber: savedAddress?.wardNumber,
        });
      } else if (addrStr) {
        try {
          const geocoded = await LocationService.geocodeAddress(addrStr);
          if (isValidMapCoordinate(geocoded.latitude, geocoded.longitude)) {
            const nextCoords: [number, number] = [geocoded.longitude, geocoded.latitude];
            setDeliveryCoords(nextCoords);
            void AsyncStorage.setItem("@user_delivery_coords", JSON.stringify(nextCoords)).catch(() => {});
            void verifyServiceability({
              lat: geocoded.latitude,
              lng: geocoded.longitude,
              pincode: savedAddress?.pincode || geocoded.postalCode,
            });
          }
        } catch {}
      }
    } catch (error) {
      console.warn("Failed to load saved delivery address:", error);
    }
  }, [user?.address, user?.id]);

  const loadLiveCoupons = useCallback(async () => {
    try {
      const res = await apiClient.get("/ecommerce/coupons");
      if (res.data?.success && Array.isArray(res.data.coupons)) {
        setLiveCoupons(res.data.coupons);
      }
    } catch {}
  }, []);

  useEffect(() => {
    void syncSavedCartAddress();
    void loadLiveCoupons();
  }, [syncSavedCartAddress, loadLiveCoupons]);

  useFocusEffect(
    useCallback(() => {
      void syncSavedCartAddress();
      void loadLiveCoupons();
    }, [syncSavedCartAddress, loadLiveCoupons])
  );

  const localSubtotal = getSubtotal();
  const localDiscount = getDiscount();
  const localGiftWrapFee = getGiftWrapFee();
  const localDeliveryFee = getDeliveryFee();
  const localTax = getTax();
  const localTotal = getFinalTotal();

  useEffect(() => {
    if (items.length === 0) {
      setServerQuote(null);
      setCheckoutError("");
      return;
    }
    let cancelled = false;
    const shopId = useCartStore.getState().currentShopId || (items[0]?.product as any)?.shopId;
    if (!shopId) {
      setServerQuote(null);
      setCheckoutError("Store information missing for items in cart. Please clear cart and re-add from a store.");
      return;
    }
    apiClient
      .post("/orders/quote", {
        shopId,
        items: items.map((i) => ({
          productId: i.product.id,
          quantity: i.quantity,
          variant: i.selectedVariant || (i.product as any)?.selectedVariant || undefined,
        })),
        couponCode: appliedCoupon?.code || "",
        isGift,
      })
      .then((res) => {
        if (!cancelled && res.data?.success && res.data.pricing) {
          setServerQuote(res.data.pricing);
          setCheckoutError("");
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setServerQuote(null);
          setCheckoutError(err?.response?.data?.message || "Unable to fetch live pricing from server. Please retry.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [items, appliedCoupon?.code, isGift]);

  const subtotal = serverQuote ? serverQuote.subtotal : localSubtotal;
  const discount = serverQuote ? serverQuote.discount : localDiscount;
  const packagingAndGiftFee = serverQuote ? serverQuote.packagingFee : localGiftWrapFee;
  const deliveryFee = serverQuote ? serverQuote.deliveryFee : localDeliveryFee;
  const taxAmount = serverQuote ? serverQuote.tax : localTax;
  const finalTotal = serverQuote ? serverQuote.total : localTotal;

  const handleApplyCoupon = async (codeToApply?: string) => {
    const code = (codeToApply || couponInput).trim().toUpperCase();
    setCouponError("");
    if (!code) {
      setCouponError("Please enter a coupon code.");
      return;
    }

    try {
      const res = await apiClient.post("/ecommerce/coupons/apply", {
        code,
        orderAmount: subtotal,
      });
      const data = res.data;
      if (data?.valid) {
        applyCoupon({
          code: data.code || code,
          discountType: "FLAT",
          discountValue: Number(data.discountAmount || 0),
          minOrderValue: 0,
          description: data.description || `Saved ₹${data.discountAmount}`,
          expiresAt: data.expiresAt || new Date(Date.now() + 86400_000).toISOString(),
        });
        setCouponInput("");
      } else {
        setCouponError(data?.error || data?.message || "Invalid coupon code.");
      }
    } catch (err: any) {
      setCouponError(err?.response?.data?.error || err?.response?.data?.message || "Invalid or expired coupon code.");
    }
  };

  const handlePlaceOrder = () => {
    if (!user) {
      Alert.alert(
        "Login Required 🔐",
        "Please login with your mobile number to place your order and view your personal order history.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Login / Register",
            onPress: () => router.push("/(auth)/login"),
          },
        ]
      );
      return;
    }

    if (items.length === 0) {
      Alert.alert("Cart is empty", "Please add items to cart before checkout.");
      return;
    }

    if (isGift && !giftRecipientName.trim()) {
      Alert.alert(
        "Gift Recipient Missing",
        "Please provide recipient name for the gift pack."
      );
      return;
    }

    if (resolvingAddress) {
      Alert.alert("Address Lookup", "Wait for the map pin address to finish updating.");
      return;
    }
    if (!deliveryAddress.trim()) {
      Alert.alert("Address Required", "Please set your delivery address before placing your order.");
      setIsAddressModalOpen(true);
      return;
    }
    if (
      !deliveryCoords ||
      !isValidMapCoordinate(deliveryCoords[1], deliveryCoords[0])
    ) {
      Alert.alert("Location Required", "Use GPS or choose a saved address with valid coordinates before placing an order.");
      setIsAddressModalOpen(true);
      return;
    }
    if (isUnserviceable) {
      Alert.alert(
        "Unserviceable Area",
        serviceability.message || "We are currently not delivering to your selected location."
      );
      setIsAddressModalOpen(true);
      return;
    }

    const targetShopId = useCartStore.getState().currentShopId || (items[0]?.product as any)?.shopId;
    if (!targetShopId) {
      Alert.alert("Store Missing", "Could not verify the store for items in your cart. Please re-add your items from a verified store.");
      return;
    }

    setCheckoutError("");
    setIsPlacingOrder(true);
    const paymentLabel =
      paymentMethod === "UPI"
        ? "UPI Online"
        : paymentMethod === "WALLET"
        ? "Inisha Wallet"
        : "Cash on Delivery (COD)";

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = `idem_${user.id || "u"}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    }
    const idempotencyKey = idempotencyKeyRef.current;

    (async () => {
      let lastErr: any = null;
      const maxAttempts = 3; // initial + 2 retries on network/cold-start
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          const res = await apiClient.post(
            "/orders/checkout",
            {
              shopId: targetShopId,
              idempotencyKey,
              items: items.map((i) => ({
                productId: i.product.id,
                name: i.product.name,
                price: i.product.price,
                quantity: i.quantity,
                variant: i.selectedVariant || (i.product as any)?.selectedVariant || undefined,
                imageUrl: i.product.imageUrl,
                foodType:
                  i.product.foodAttributes?.isVeg !== undefined
                    ? i.product.foodAttributes.isVeg
                      ? "VEG"
                      : "NON_VEG"
                    : undefined,
              })),
              deliveryAddress: {
                ...(activeSavedAddress
                  ? {
                      state: activeSavedAddress.state || "",
                      district: activeSavedAddress.district || "",
                      block: activeSavedAddress.block || "",
                      city: activeSavedAddress.city || user.city || "",
                      ...(activeSavedAddress.wardNumber ? { wardNumber: activeSavedAddress.wardNumber } : {}),
                      mohalla: activeSavedAddress.mohalla || "",
                      road: activeSavedAddress.road || "",
                      houseNo: activeSavedAddress.houseNo || "",
                      landmark: activeSavedAddress.landmark || "",
                      pincode: activeSavedAddress.pincode || "",
                      contactName: activeSavedAddress.contactName || user.name || "",
                    }
                  : { city: user.city || "" }),
                street: deliveryAddress.trim(),
                ...(deliveryCoords ? { coordinates: deliveryCoords } : {}),
                phone: activeSavedAddress?.receiverPhone || user.phoneNumber,
              },
              paymentMethod: paymentMethod === "COD" ? "COD" : paymentMethod === "WALLET" ? "WALLET" : "UPI",
              couponCode: appliedCoupon?.code || "",
              isGift,
              giftRecipientName: isGift ? giftRecipientName : "",
              giftMessage: isGift ? giftMessage : "",
            },
            { timeout: 20000, headers: { "X-Idempotency-Key": idempotencyKey } }
          );

          const backendOrder = res.data?.order;
          if (!res.data?.success || !backendOrder?.orderId) {
            throw new Error(res.data?.message || "Order could not be confirmed by server.");
          }

          const order = placeOrder(deliveryAddress.trim(), paymentLabel, backendOrder);
          idempotencyKeyRef.current = null;
          setIsPlacingOrder(false);
          router.push(`/(customer)/track-order/${order.id}` as any);
          return;
        } catch (err: any) {
          lastErr = err;
          const status = err?.response?.status;
          const isRetryable = !err?.response || status >= 500 || err?.code === "ECONNABORTED";
          if (!isRetryable || attempt === maxAttempts) {
            break;
          }
          await new Promise((r) => setTimeout(r, attempt * 1500));
        }
      }

      setIsPlacingOrder(false);
      const errMsg =
        lastErr?.response?.data?.message ||
        lastErr?.message ||
        "Could not connect to server to place order. Your cart items are saved.";
      setCheckoutError(errMsg);
      Alert.alert("Order Not Placed", errMsg, [
        { text: "Cancel", style: "cancel" },
        { text: "Retry", onPress: handlePlaceOrder },
      ]);
    })();
  };

  if (items.length === 0) {
    return (
      <SafeAreaView style={styles.safeArea} edges={["top"]}>
        <InishaHeader />
        <View style={styles.emptyContainer}>
          <View style={styles.emptyIconBox}>
            <ShoppingBag size={54} color="#94a3b8" />
          </View>
          <Text style={styles.emptyTitle}>Your Cart is Empty</Text>
          <Text style={styles.emptySubtitle}>
            Explore thousands of 10-min groceries, mobiles, parlour kits & accessories!
          </Text>
          <TouchableOpacity
            style={styles.exploreBtn}
            onPress={() => router.push("/(customer)/(tabs)/explore")}
          >
            <Text style={styles.exploreBtnText}>Explore Products & Services</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={["top"]}>
      <InishaHeader />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {/* Cart Title & Clear All */}
        <View style={styles.headerBar}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <ShoppingBag size={20} color="#ef4444" />
            <View>
              <Text style={styles.cartHeading}>
                My Cart ({items.reduce((s, i) => s + i.quantity, 0)} items)
              </Text>
              {useCartStore.getState().currentShopName && (
                <Text style={{ fontSize: 11, color: "#ea580c", fontWeight: "700" }}>
                  Store: {useCartStore.getState().currentShopName}
                </Text>
              )}
            </View>
          </View>
          <TouchableOpacity onPress={clearCart}>
            <Text style={styles.clearText}>Clear All</Text>
          </TouchableOpacity>
        </View>

        {/* 10-Min Fast Delivery Guarantee Banner */}
        <View style={styles.fastBanner}>
          <Clock size={16} color="#16a34a" />
          <Text style={styles.fastBannerText}>
            ⚡ Delivering in <Text style={{ fontWeight: "900" }}>10-15 mins</Text> to your doorstep
          </Text>
        </View>

        {/* Cart Items List */}
        <View style={styles.cardSection}>
          <Text style={styles.sectionHeading}>Items in Cart</Text>
          {items.map((item, index) => (
            <View
              key={`${item.product.id}::${item.selectedVariant || ""}`}
              style={[
                styles.itemRow,
                index < items.length - 1 && styles.itemRowBorder,
              ]}
            >
              <SafeImage uri={item?.product?.imageUrl} style={styles.itemImg} resizeMode="cover" />

              <View style={styles.itemInfo}>
                <Text style={styles.itemUnit}>
                  {item.selectedVariant ? `${item.product.unit} • ${item.selectedVariant}` : item.product.unit}
                </Text>
                <Text style={styles.itemName} numberOfLines={2}>
                  {item.product.name}
                </Text>
                <View style={styles.itemPriceRow}>
                  <Text style={styles.itemPrice}>₹{item.product.price}</Text>
                  {item.product.originalPrice > item.product.price && (
                    <Text style={styles.itemMrp}>₹{item.product.originalPrice}</Text>
                  )}
                </View>
              </View>

              {/* Quantity Stepper */}
              <View style={styles.stepperContainer}>
                <TouchableOpacity
                  style={styles.stepperBtn}
                  onPress={() => updateQuantity(item.product.id, item.quantity - 1)}
                >
                  {item.quantity === 1 ? (
                    <Trash2 size={13} color="#ef4444" />
                  ) : (
                    <Minus size={13} color="#16a34a" strokeWidth={3} />
                  )}
                </TouchableOpacity>
                <Text style={styles.stepperQty}>{item.quantity}</Text>
                <TouchableOpacity
                  style={styles.stepperBtn}
                  onPress={() => updateQuantity(item.product.id, item.quantity + 1)}
                >
                  <Plus size={13} color="#16a34a" strokeWidth={3} />
                </TouchableOpacity>
              </View>
            </View>
          ))}
        </View>

        {/* 🎁 Send As A Gift Card Section */}
        <View style={styles.giftCardSection}>
          <View style={styles.giftHeader}>
            <View style={styles.giftTitleRow}>
              <View style={styles.giftIconWrap}>
                <Gift size={20} color="#ffffff" />
              </View>
              <View>
                <Text style={styles.giftTitle}>🎁 Send as a Gift / Gift Pack</Text>
                <Text style={styles.giftSubtitle}>
                  Includes premium gift wrap & customized greeting card (+₹30)
                </Text>
              </View>
            </View>
            <Switch
              value={isGift}
              onValueChange={(val) => setGiftOptions(val)}
              trackColor={{ false: "#cbd5e1", true: "#fca5a5" }}
              thumbColor={isGift ? "#ef4444" : "#f1f5f9"}
            />
          </View>

          {isGift && (
            <View style={styles.giftInputsWrap}>
              <Text style={styles.giftInputLabel}>Recipient Name *</Text>
              <TextInput
                placeholder="e.g. Priya Sharma / Birthday Boy"
                placeholderTextColor="#94a3b8"
                style={styles.giftInput}
                value={giftRecipientName}
                onChangeText={(val) => setGiftOptions(true, val, giftMessage)}
              />

              <Text style={[styles.giftInputLabel, { marginTop: 10 }]}>
                Personalized Greeting Message
              </Text>
              <TextInput
                placeholder="e.g. Wishing you a very Happy Birthday! With love from Rahul."
                placeholderTextColor="#94a3b8"
                style={[styles.giftInput, { height: 60, textAlignVertical: "top" }]}
                multiline
                numberOfLines={2}
                value={giftMessage}
                onChangeText={(val) => setGiftOptions(true, giftRecipientName, val)}
              />

              <View style={styles.giftBadgeRibbon}>
                <Sparkles size={14} color="#b91c1c" />
                <Text style={styles.giftBadgeRibbonText}>
                  Your order will be packed in a glossy gift box with ribbon!
                </Text>
              </View>
            </View>
          )}
        </View>

        {/* 🏷️ Coupons & Offers */}
        <View style={styles.cardSection}>
          <View style={styles.couponHeader}>
            <Tag size={18} color="#2563eb" />
            <Text style={styles.sectionHeading}>Apply Coupon</Text>
          </View>

          {appliedCoupon ? (
            <View style={styles.appliedCouponCard}>
              <View style={{ flex: 1 }}>
                <View style={styles.appliedCodeRow}>
                  <CheckCircle2 size={16} color="#16a34a" />
                  <Text style={styles.appliedCodeText}>{appliedCoupon.code} Applied</Text>
                </View>
                <Text style={styles.appliedDiscountText}>
                  You saved ₹{discount} with this coupon!
                </Text>
              </View>
              <TouchableOpacity style={styles.removeCouponBtn} onPress={removeCoupon}>
                <Text style={styles.removeCouponText}>Remove</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <View style={styles.couponInputRow}>
                <TextInput
                  placeholder="Enter Coupon Code"
                  placeholderTextColor="#94a3b8"
                  style={styles.couponTextInput}
                  value={couponInput}
                  onChangeText={setCouponInput}
                  autoCapitalize="characters"
                />
                <TouchableOpacity
                  style={styles.applyBtn}
                  onPress={() => handleApplyCoupon()}
                >
                  <Text style={styles.applyBtnText}>APPLY</Text>
                </TouchableOpacity>
              </View>

              {couponError ? (
                <Text style={styles.couponErrorText}>{couponError}</Text>
              ) : null}

              {liveCoupons.length > 0 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ marginTop: 10 }}
                  contentContainerStyle={{ gap: 8 }}
                >
                  {liveCoupons.map((cp: any) => (
                    <TouchableOpacity
                      key={cp.id || cp.code}
                      onPress={() => handleApplyCoupon(cp.code)}
                      style={{
                        borderWidth: 1,
                        borderStyle: "dashed",
                        borderColor: "#bfdbfe",
                        backgroundColor: "#eff6ff",
                        borderRadius: 10,
                        paddingHorizontal: 10,
                        paddingVertical: 7,
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: "900", color: "#1d4ed8" }}>
                        {cp.code}
                      </Text>
                      <Text style={{ fontSize: 10, color: "#475569", marginTop: 1 }}>
                        {cp.discountType === "PERCENTAGE"
                          ? `${cp.discountValue}% OFF`
                          : `₹${cp.discountValue} OFF`}
                        {cp.minOrderValue > 0 ? ` • Min ₹${cp.minOrderValue}` : ""}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}
            </>
          )}
        </View>

        {/* 📍 Delivery Address */}
        <View style={styles.cardSection}>
          <View style={styles.addressHeader}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <MapPin size={18} color="#ef4444" />
              <Text style={styles.sectionHeading}>Delivery Address</Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                setIsAddressModalOpen(true);
              }}
              style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
            >
              <Text style={styles.changeAddressText}>Change</Text>
              <ChevronRight size={14} color="#ef4444" />
            </TouchableOpacity>
          </View>
          <Text style={styles.addressText}>
            {resolvingAddress
              ? "Looking up the address for this pin..."
              : deliveryAddress || "No delivery address selected yet"}
          </Text>
          {activeSavedAddress?.wardNumber ? (
            <Text style={{ fontSize: 11, color: "#0f766e", fontWeight: "700", marginTop: 4 }}>
              {activeSavedAddress.tag} • Ward {activeSavedAddress.wardNumber}
              {activeSavedAddress.mohalla ? ` • ${activeSavedAddress.mohalla}` : ""}
              {activeSavedAddress.pincode ? ` • PIN ${activeSavedAddress.pincode}` : ""}
            </Text>
          ) : null}
          {isUnserviceable && (
            <UnserviceableBanner
              compact
              message={serviceability.message}
              cityLabel={deliveryAddress}
              onChangeLocation={() => setIsAddressModalOpen(true)}
            />
          )}
          {deliveryCoords && isValidMapCoordinate(deliveryCoords[1], deliveryCoords[0]) && (
            <>
              <Text style={{ color: "#64748b", fontSize: 12, marginTop: 10, marginBottom: 6 }}>
                Drag the pin to your exact doorstep
              </Text>
              <DraggableLocationMap
                latitude={deliveryCoords[1]}
                longitude={deliveryCoords[0]}
                onCoordinateChange={(latitude, longitude) => {
                  setDeliveryCoords([longitude, latitude]);
                  void verifyServiceability({ lat: latitude, lng: longitude });
                  setDeliveryAddress("");
                  setResolvingAddress(true);
                  const requestId = ++reverseGeocodeRequestId.current;
                  void LocationService.reverseGeocodeCoordinates(latitude, longitude)
                    .then((location) => {
                      if (requestId !== reverseGeocodeRequestId.current) return;
                      setDeliveryAddress(location.formattedAddress);
                      setResolvingAddress(false);
                      void AsyncStorage.setItem("@user_delivery_address", location.formattedAddress)
                        .catch((error) => console.warn("Failed to cache delivery address:", error));
                    })
                    .catch((error) => {
                      if (requestId !== reverseGeocodeRequestId.current) return;
                      setResolvingAddress(false);
                      Alert.alert(
                        "Address Lookup Failed",
                        error instanceof Error ? error.message : "Edit the address manually."
                      );
                    });
                }}
                style={{ height: 180, borderRadius: 12 }}
              />
            </>
          )}
        </View>

        {/* 💳 Payment Method Selection */}
        <View style={styles.cardSection}>
          <Text style={styles.sectionHeading}>Payment Options</Text>
          <View style={styles.paymentOptionsList}>
            <TouchableOpacity
              style={[
                styles.paymentOptionItem,
                paymentMethod === "UPI" && styles.paymentOptionItemActive,
              ]}
              onPress={() => setPaymentMethod("UPI")}
            >
              <View style={styles.paymentOptionLeft}>
                <CreditCard size={18} color={paymentMethod === "UPI" ? "#ef4444" : "#64748b"} />
                <View>
                  <Text style={styles.paymentOptionTitle}>Instant UPI / QR Code</Text>
                  <Text style={styles.paymentOptionSub}>GPay, PhonePe, Paytm, BHIM</Text>
                </View>
              </View>
              <View
                style={[
                  styles.radioOuter,
                  paymentMethod === "UPI" && styles.radioOuterActive,
                ]}
              >
                {paymentMethod === "UPI" && <View style={styles.radioInner} />}
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.paymentOptionItem,
                paymentMethod === "COD" && styles.paymentOptionItemActive,
              ]}
              onPress={() => setPaymentMethod("COD")}
            >
              <View style={styles.paymentOptionLeft}>
                <Banknote size={18} color={paymentMethod === "COD" ? "#ef4444" : "#64748b"} />
                <View>
                  <Text style={styles.paymentOptionTitle}>Cash on Delivery (COD)</Text>
                  <Text style={styles.paymentOptionSub}>Pay cash or scan QR at doorstep</Text>
                </View>
              </View>
              <View
                style={[
                  styles.radioOuter,
                  paymentMethod === "COD" && styles.radioOuterActive,
                ]}
              >
                {paymentMethod === "COD" && <View style={styles.radioInner} />}
              </View>
            </TouchableOpacity>
          </View>
        </View>

        {/* 🧾 Bill Details Breakdown */}
        <View style={styles.cardSection}>
          <Text style={styles.sectionHeading}>Bill Breakdown</Text>
          <View style={styles.billRow}>
            <Text style={styles.billLabel}>Item Total</Text>
            <Text style={styles.billValue}>₹{subtotal}</Text>
          </View>

          <View style={styles.billRow}>
            <Text style={styles.billLabel}>Delivery Fee</Text>
            <Text style={[styles.billValue, deliveryFee === 0 && { color: "#16a34a" }]}>
              {deliveryFee === 0 ? "FREE" : `₹${deliveryFee}`}
            </Text>
          </View>

          {packagingAndGiftFee > 0 && (
            <View style={styles.billRow}>
              <Text style={styles.billLabel}>{isGift ? "🎁 Gift & Packaging Fee" : "Packaging Fee"}</Text>
              <Text style={styles.billValue}>₹{packagingAndGiftFee}</Text>
            </View>
          )}

          {discount > 0 && (
            <View style={styles.billRow}>
              <Text style={[styles.billLabel, { color: "#16a34a" }]}>Coupon Discount</Text>
              <Text style={[styles.billValue, { color: "#16a34a" }]}>-₹{discount}</Text>
            </View>
          )}

          <View style={styles.billRow}>
            <Text style={styles.billLabel}>GST (5%)</Text>
            <Text style={styles.billValue}>₹{taxAmount}</Text>
          </View>

          <View style={styles.billDivider} />

          <View style={styles.billTotalRow}>
            <Text style={styles.billTotalLabel}>Grand Total</Text>
            <Text style={styles.billTotalValue}>₹{finalTotal}</Text>
          </View>

          <View style={styles.safetyGuaranteeRow}>
            <ShieldCheck size={14} color="#16a34a" />
            <Text style={styles.safetyGuaranteeText}>
              100% Genuine Items • Safe Contactless Delivery
            </Text>
          </View>
        </View>

        {checkoutError ? (
          <View style={{ backgroundColor: "#fef2f2", borderWidth: 1, borderColor: "#fecaca", borderRadius: 16, padding: 14, marginHorizontal: 16, marginTop: 10 }}>
            <Text style={{ color: "#b91c1c", fontWeight: "800", fontSize: 13 }}>Checkout Error</Text>
            <Text style={{ color: "#7f1d1d", fontSize: 12, marginTop: 3 }}>{checkoutError}</Text>
            <TouchableOpacity
              onPress={handlePlaceOrder}
              disabled={isPlacingOrder}
              style={{ marginTop: 10, alignSelf: "flex-start", backgroundColor: "#dc2626", paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 }}
            >
              <Text style={{ color: "#ffffff", fontWeight: "800", fontSize: 12 }}>Retry Order</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Extra Bottom Spacing */}
        <View style={{ height: (Platform.OS === "android" ? Math.max(insets.bottom, 48) : Math.max(insets.bottom, 16)) + 90 }} />
      </ScrollView>

      {/* Fixed Bottom Checkout Bar (Sitting safely above Android 3-button navigation) */}
      <View
        style={[
          styles.bottomCheckoutBar,
          {
            paddingBottom:
              Platform.OS === "android"
                ? Math.max(insets.bottom, 48) + 16
                : Math.max(insets.bottom, 16) + 8,
          },
        ]}
      >
        <View>
          <Text style={styles.checkoutTotalLabel}>To Pay</Text>
          <Text style={styles.checkoutTotalAmount}>₹{finalTotal}</Text>
        </View>

        <TouchableOpacity
          style={[styles.placeOrderBtn, (isPlacingOrder || isUnserviceable) && { opacity: 0.55 }]}
          onPress={handlePlaceOrder}
          disabled={isPlacingOrder || isUnserviceable}
          activeOpacity={0.85}
        >
          <Text style={styles.placeOrderBtnText}>
            {isUnserviceable ? "Area Unserviceable" : isPlacingOrder ? "Processing..." : "Place Order & Pay"}
          </Text>
          <ChevronRight size={18} color="#ffffff" />
        </TouchableOpacity>
      </View>

      {/* 📍 Blinkit-Style Saved Addresses & GPS Location Bottom Sheet */}
      <LocationPickerModal
        visible={isAddressModalOpen}
        onClose={() => setIsAddressModalOpen(false)}
        currentLocation={
          deliveryCoords && isValidMapCoordinate(deliveryCoords[1], deliveryCoords[0])
            ? {
                formattedAddress: deliveryAddress,
                city: user?.city || "",
                latitude: deliveryCoords[1],
                longitude: deliveryCoords[0],
              }
            : null
        }
        onSelectLocation={(loc) => {
          if (loc.formattedAddress && isValidMapCoordinate(loc.latitude, loc.longitude)) {
            reverseGeocodeRequestId.current += 1;
            setResolvingAddress(false);
            setDeliveryAddress(loc.formattedAddress);
            setDeliveryCoords([loc.longitude, loc.latitude]);
            void AsyncStorage.setItem("@user_delivery_address", loc.formattedAddress)
              .catch((error) => console.warn("Failed to cache delivery address:", error));
            void AsyncStorage.setItem(
              "@user_delivery_coords",
              JSON.stringify([Number(loc.longitude), Number(loc.latitude)])
            ).catch(() => {});
            if (loc.city) {
              void AsyncStorage.setItem("@user_selected_city", loc.city)
                .catch((error) => console.warn("Failed to cache selected city:", error));
            }
            useAuthStore.getState().updateUser({
              address: loc.formattedAddress,
              city: loc.city || user?.city || "",
            });
          }
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#f8fafc",
  },
  scrollContent: {
    padding: 16,
    gap: 12,
  },
  headerBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  cartHeading: {
    fontSize: 18,
    fontWeight: "900",
    color: "#0f172a",
  },
  clearText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#ef4444",
  },
  fastBanner: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#dcfce7",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    gap: 8,
  },
  fastBannerText: {
    fontSize: 12,
    color: "#166534",
    fontWeight: "600",
  },
  cardSection: {
    backgroundColor: "#ffffff",
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    elevation: 1,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
  },
  sectionHeading: {
    fontSize: 14,
    fontWeight: "800",
    color: "#0f172a",
    marginBottom: 10,
  },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    gap: 12,
  },
  itemRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
  },
  itemImg: {
    width: 60,
    height: 60,
    borderRadius: 12,
    backgroundColor: "#f8fafc",
  },
  itemInfo: {
    flex: 1,
  },
  itemUnit: {
    fontSize: 10,
    color: "#94a3b8",
    fontWeight: "600",
  },
  itemName: {
    fontSize: 13,
    fontWeight: "700",
    color: "#0f172a",
    lineHeight: 18,
  },
  itemPriceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 2,
  },
  itemPrice: {
    fontSize: 14,
    fontWeight: "900",
    color: "#0f172a",
  },
  itemMrp: {
    fontSize: 11,
    color: "#94a3b8",
    textDecorationLine: "line-through",
  },
  stepperContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f0fdf4",
    borderWidth: 1.5,
    borderColor: "#16a34a",
    borderRadius: 8,
    paddingHorizontal: 4,
    paddingVertical: 2,
    gap: 6,
  },
  stepperBtn: {
    padding: 4,
  },
  stepperQty: {
    fontSize: 12,
    fontWeight: "900",
    color: "#16a34a",
    minWidth: 16,
    textAlign: "center",
  },
  giftCardSection: {
    backgroundColor: "#fff1f2",
    borderRadius: 16,
    padding: 16,
    borderWidth: 1.5,
    borderColor: "#fecdd3",
  },
  giftHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  giftTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
  },
  giftIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: "#ef4444",
    alignItems: "center",
    justifyContent: "center",
  },
  giftTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: "#9f1239",
  },
  giftSubtitle: {
    fontSize: 11,
    color: "#be123c",
    fontWeight: "500",
    marginTop: 1,
  },
  giftInputsWrap: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#fecdd3",
  },
  giftInputLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: "#881337",
    marginBottom: 4,
  },
  giftInput: {
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#fda4af",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 12,
    color: "#0f172a",
  },
  giftBadgeRibbon: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#ffe4e6",
    padding: 8,
    borderRadius: 8,
    marginTop: 10,
    gap: 6,
  },
  giftBadgeRibbonText: {
    fontSize: 11,
    color: "#9f1239",
    fontWeight: "700",
    flex: 1,
  },
  couponHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 10,
  },
  couponInputRow: {
    flexDirection: "row",
    gap: 8,
  },
  couponTextInput: {
    flex: 1,
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 13,
    fontWeight: "700",
    color: "#0f172a",
  },
  applyBtn: {
    backgroundColor: "#0f172a",
    paddingHorizontal: 16,
    borderRadius: 10,
    justifyContent: "center",
  },
  applyBtnText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "900",
  },
  couponErrorText: {
    fontSize: 11,
    color: "#ef4444",
    fontWeight: "600",
    marginTop: 4,
  },
  appliedCouponCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f0fdf4",
    borderWidth: 1,
    borderColor: "#bbf7d0",
    borderRadius: 10,
    padding: 12,
  },
  appliedCodeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  appliedCodeText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#166534",
  },
  appliedDiscountText: {
    fontSize: 11,
    color: "#15803d",
    marginTop: 2,
  },
  removeCouponBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  removeCouponText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#ef4444",
  },
  quickCouponsScroll: {
    gap: 8,
    paddingVertical: 10,
  },
  quickCouponCard: {
    width: 140,
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 10,
    padding: 10,
  },
  quickCouponBadge: {
    backgroundColor: "#dbeafe",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    alignSelf: "flex-start",
    marginBottom: 4,
  },
  quickCouponCode: {
    fontSize: 10,
    fontWeight: "900",
    color: "#1d4ed8",
  },
  quickCouponDesc: {
    fontSize: 10,
    color: "#64748b",
  },
  addressHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  changeAddressText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#ef4444",
  },
  addressText: {
    fontSize: 12,
    color: "#475569",
    lineHeight: 18,
  },
  paymentOptionsList: {
    gap: 8,
  },
  paymentOptionItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    backgroundColor: "#f8fafc",
  },
  paymentOptionItemActive: {
    borderColor: "#ef4444",
    backgroundColor: "#fef2f2",
  },
  paymentOptionLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  paymentOptionTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0f172a",
  },
  paymentOptionSub: {
    fontSize: 10,
    color: "#64748b",
  },
  radioOuter: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: "#cbd5e1",
    alignItems: "center",
    justifyContent: "center",
  },
  radioOuterActive: {
    borderColor: "#ef4444",
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#ef4444",
  },
  billRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  billLabel: {
    fontSize: 12,
    color: "#64748b",
  },
  billValue: {
    fontSize: 12,
    fontWeight: "700",
    color: "#0f172a",
  },
  billDivider: {
    height: 1,
    backgroundColor: "#f1f5f9",
    marginVertical: 8,
  },
  billTotalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  billTotalLabel: {
    fontSize: 14,
    fontWeight: "900",
    color: "#0f172a",
  },
  billTotalValue: {
    fontSize: 16,
    fontWeight: "900",
    color: "#ef4444",
  },
  safetyGuaranteeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#f0fdf4",
    padding: 8,
    borderRadius: 8,
  },
  safetyGuaranteeText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#166534",
  },
  emptyContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  emptyIconBox: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: "900",
    color: "#0f172a",
    marginBottom: 6,
  },
  emptySubtitle: {
    fontSize: 13,
    color: "#64748b",
    textAlign: "center",
    lineHeight: 18,
    marginBottom: 20,
  },
  exploreBtn: {
    backgroundColor: "#ef4444",
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12,
  },
  exploreBtnText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "800",
  },
  bottomCheckoutBar: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "#ffffff",
    borderTopWidth: 1,
    borderTopColor: "#e2e8f0",
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    elevation: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
  },
  checkoutTotalLabel: {
    fontSize: 10,
    color: "#64748b",
    fontWeight: "700",
  },
  checkoutTotalAmount: {
    fontSize: 18,
    fontWeight: "900",
    color: "#0f172a",
  },
  placeOrderBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#16a34a",
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12,
    gap: 6,
  },
  placeOrderBtnText: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "900",
  },
  /* Delivery Address Modal */
  addressModalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.6)",
    justifyContent: "flex-end",
  },
  addressModalCard: {
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    padding: 20,
    maxHeight: "85%",
  },
  addressModalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
  },
  addressModalIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#fef2f2",
    alignItems: "center",
    justifyContent: "center",
  },
  addressModalTitle: {
    fontSize: 18,
    fontWeight: "900",
    color: "#0f172a",
  },
  addressModalSub: {
    fontSize: 12,
    color: "#64748b",
    fontWeight: "500",
  },
  addressModalCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
  },
  gpsDetectBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#fff1f2",
    borderWidth: 1,
    borderColor: "#fecdd3",
    borderRadius: 16,
    padding: 12,
    marginBottom: 16,
  },
  gpsDetectTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: "#ef4444",
  },
  gpsDetectSub: {
    fontSize: 11,
    color: "#9f1239",
    fontWeight: "500",
    marginTop: 1,
  },
  quickAreaHeading: {
    fontSize: 11,
    fontWeight: "800",
    color: "#64748b",
    letterSpacing: 0.6,
    marginBottom: 8,
  },
  quickAreaContainer: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 16,
  },
  quickAreaChip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  quickAreaChipText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#334155",
  },
  addressInputLabel: {
    fontSize: 11,
    fontWeight: "800",
    color: "#475569",
    letterSpacing: 0.8,
    marginBottom: 6,
  },
  addressInputBox: {
    backgroundColor: "#f8fafc",
    borderWidth: 1.5,
    borderColor: "#cbd5e1",
    borderRadius: 16,
    padding: 12,
    minHeight: 90,
    marginBottom: 16,
  },
  addressTextInput: {
    fontSize: 14,
    fontWeight: "600",
    color: "#0f172a",
    textAlignVertical: "top",
    minHeight: 65,
    padding: 0,
  },
  saveAddressBtn: {
    backgroundColor: "#ef4444",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 15,
    borderRadius: 16,
    shadowColor: "#ef4444",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  saveAddressBtnText: {
    fontSize: 15,
    fontWeight: "900",
    color: "#ffffff",
  },
});
