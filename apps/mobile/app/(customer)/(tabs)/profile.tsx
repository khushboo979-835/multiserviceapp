import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Alert,
  Share,
  Modal,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAuthStore } from "../../../src/store/useAuthStore";
import {
  LogOut,
  ChevronRight,
  Settings,
  Shield,
  Bell,
  HelpCircle,
  Briefcase,
  Sparkles,
  Phone,
  Edit3,
  Gift,
  Globe,
  ShieldAlert,
  Copy,
  Share2,
  X,
  Check,
  Store,
  Plus,
  Package,
  MapPin,
  Wallet,
  RefreshCw,
} from "lucide-react-native";
import * as Updates from "expo-updates";
import { useRouter, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import BrandLogo from "../../../src/components/common/BrandLogo";
import {
  EditProfileModal,
  NotificationsModal,
  PrivacySecurityModal,
  AppPreferencesModal,
  HelpSupportModal,
} from "../../../src/components/profile/ProfileModals";
import LanguageCitySelectorModal from "../../../src/components/common/LanguageCitySelectorModal";
import InAppAdminPortalModal from "../../../src/components/admin/InAppAdminPortalModal";
import MerchantHubModal from "../../../src/components/merchant/MerchantHubModal";
import ShopRegistrationModal from "../../../src/components/shop/ShopRegistrationModal";
import LocationPickerModal from "../../../src/components/location/LocationPickerModal";
import { isValidMapCoordinate } from "../../../src/components/location/DraggableLocationMap";
import { useCartStore } from "../../../src/store/useCartStore";
import { useBookingStore } from "../../../src/store/useBookingStore";
import { useAddressStore } from "../../../src/store/useAddressStore";
import { apiClient } from "../../../src/api/apiClient";

export default function ProfileScreen() {
  const { user, logout } = useAuthStore();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [editVisible, setEditVisible] = useState(false);
  const [notifVisible, setNotifVisible] = useState(false);
  const [privacyVisible, setPrivacyVisible] = useState(false);
  const [prefVisible, setPrefVisible] = useState(false);
  const [helpVisible, setHelpVisible] = useState(false);
  const [referVisible, setReferVisible] = useState(false);
  const [langCityVisible, setLangCityVisible] = useState(false);
  const [adminVisible, setAdminVisible] = useState(false);
  const [merchantVisible, setMerchantVisible] = useState(false);
  const [shopRegisterVisible, setShopRegisterVisible] = useState(false);
  const [addressModalVisible, setAddressModalVisible] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  const handleCheckLiveUpdate = async () => {
    if (__DEV__ || !Updates.isEnabled) {
      Alert.alert(
        "Update Info",
        `Channel: ${Updates.channel || "embedded"}\nRuntime: ${Updates.runtimeVersion || "1.0.0"}`
      );
      return;
    }
    setCheckingUpdate(true);
    try {
      const check = await Updates.checkForUpdateAsync();
      if (check.isAvailable) {
        await Updates.fetchUpdateAsync();
        await Updates.reloadAsync();
      } else {
        Alert.alert(
          "Latest Version Installed ✅",
          `You are on the latest update.\nChannel: ${Updates.channel || "default"}\nUpdate ID: ${
            Updates.updateId ? Updates.updateId.slice(0, 8) : "embedded"
          }`
        );
      }
    } catch (err: any) {
      Alert.alert("Update Check Notice", err?.message || "Please check internet connection and retry.");
    } finally {
      setCheckingUpdate(false);
    }
  };

  const [selectedCity, setSelectedCity] = useState("Bhagalpur");
  const [selectedLanguage, setSelectedLanguage] = useState<"en" | "hi" | "hinglish">("en");
  const [copied, setCopied] = useState(false);

  const { orders, setOrders } = useCartStore();
  const { bookingHistory, setBookingHistory } = useBookingStore();
  const { savedAddresses, initAddresses, getActiveAddress } = useAddressStore();
  const activeSavedAddr = getActiveAddress();

  useFocusEffect(
    React.useCallback(() => {
      initAddresses(user);
      if (!user) return;
      apiClient
        .get("/orders/my-orders")
        .then((res) => {
          if (res.data?.success && Array.isArray(res.data.orders)) {
            setOrders(
              res.data.orders.map((o: any) => ({
                id: o.orderId || o._id,
                orderNumber: o.orderNumber || `IN-${o.orderId?.slice(-6) || "ORD"}`,
                items: o.items || [],
                itemTotal: o.pricing?.subtotal || 0,
                deliveryFee: o.pricing?.deliveryFee || 0,
                discountAmount: o.pricing?.discount || 0,
                giftWrapFee: o.pricing?.packagingFee || 0,
                totalAmount: o.pricing?.total || 0,
                status: o.status || "AWAITING_APPROVAL",
                otp: o.deliveryInfo?.deliveryOtp || "",
                isGift: false,
                deliveryAddress: "",
                paymentMethod: o.paymentMethod || "COD",
                paymentStatus: o.paymentStatus || "PENDING",
                placedAt: o.createdAt ? new Date(o.createdAt).toLocaleDateString() : "Recent",
                estimatedDeliveryTime: o.estimatedDeliveryTime || "Waiting",
              }))
            );
          }
        })
        .catch(() => {});

      apiClient
        .get("/bookings/my-bookings")
        .then((res) => {
          if (res.data?.success && Array.isArray(res.data.bookings)) {
            setBookingHistory(res.data.bookings);
          }
        })
        .catch(() => {});
    }, [user?.id])
  );

  useEffect(() => {
    async function loadCityAndLang() {
      try {
        const storedCity = await AsyncStorage.getItem("@user_selected_city");
        if (storedCity && storedCity.trim()) {
          setSelectedCity(storedCity.trim());
        } else if (user?.city && user.city.trim()) {
          setSelectedCity(user.city.trim());
        } else {
          setSelectedCity("Bhagalpur");
        }

        const storedLang = await AsyncStorage.getItem("@user_selected_language");
        if (storedLang && (storedLang === "en" || storedLang === "hi" || storedLang === "hinglish")) {
          setSelectedLanguage(storedLang);
        }
      } catch {}
    }
    loadCityAndLang();
  }, [user?.city]);

  const handleSelectCity = async (cityName: string) => {
    setSelectedCity(cityName);
    try {
      await AsyncStorage.setItem("@user_selected_city", cityName);
      useAuthStore.getState().updateUser({ city: cityName });
      const API_URL =
        process.env.EXPO_PUBLIC_API_URL ||
        "https://multiserviceapp-4pdw.onrender.com/api";
      const token = useAuthStore.getState().token;
      fetch(`${API_URL}/auth/profile`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          userId: user?.id,
          phone: user?.phoneNumber,
          phoneNumber: user?.phoneNumber,
          city: cityName,
        }),
      }).catch(() => {});
    } catch {}
  };

  const handleSelectLanguage = async (lang: "en" | "hi" | "hinglish") => {
    setSelectedLanguage(lang);
    try {
      await AsyncStorage.setItem("@user_selected_language", lang);
    } catch {}
  };

  const referralCode = `INISHA-${user?.phoneNumber?.slice(-4) || "7857"}`;
  const displayName = user
    ? user.name || `Customer ${user.phoneNumber?.slice(-4) || ""}`
    : "Guest Customer";

  const handleCopyReferral = () => {
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    Alert.alert("Code Copied! 📋", `Referral Code ${referralCode} copied to clipboard.`);
  };

  const handleShareReferral = async () => {
    try {
      await Share.share({
        message: `Use my referral code ${referralCode} on Inisha City Service to get ₹100 instant wallet bonus for home repairs, AC service & grocery delivery! Download app now: https://expo.dev/artifacts/eas/7qz62D_XnV-VtH1P2K88lzYqBWek1RXFq97alZpe59Y.apk`,
      });
    } catch {}
  };

  const handleLogout = () => {
    Alert.alert(
      "Confirm Logout",
      "Are you sure you want to log out of Inisha City Service?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Logout",
          style: "destructive",
          onPress: () => {
            logout();
            router.replace("/(auth)/login");
          },
        },
      ]
    );
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[styles.contentContainer, { paddingTop: insets.top + 10 }]}
      showsVerticalScrollIndicator={false}
    >
      {/* Brand Header */}
      <View style={styles.brandHeader}>
        <BrandLogo size="md" showTagline={true} />
      </View>

      {/* User Card */}
      <View style={styles.userCard}>
        <View style={styles.avatarCircle}>
          <Text style={styles.avatarInitial}>
            {displayName.charAt(0).toUpperCase()}
          </Text>
        </View>

        <View style={styles.userInfoCol}>
          <View style={styles.nameRow}>
            <Text style={styles.userName}>{displayName}</Text>
            <TouchableOpacity
              onPress={() => (!user ? router.push("/(auth)/login") : setEditVisible(true))}
              style={styles.editIconBtn}
            >
              <Edit3 size={15} color="#ef4444" />
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            style={styles.phoneRow}
            onPress={() => (!user ? router.push("/(auth)/login") : setEditVisible(true))}
            activeOpacity={0.7}
          >
            <Phone size={13} color="#64748b" />
            <Text style={styles.userPhone}>
              {user?.phoneNumber || "Tap to Login / Register 🔐"}
            </Text>
          </TouchableOpacity>
        </View>
        <View style={styles.customerBadge}>
          <Sparkles size={13} color="#ef4444" />
          <Text style={styles.customerBadgeText}>
            {user?.role === "SHOP_OWNER"
              ? "STORE MERCHANT"
              : user?.role === "ADMIN"
              ? "SUPER ADMIN"
              : "VERIFIED CUSTOMER"}{" "}
            • {selectedCity.toUpperCase()}
          </Text>
        </View>
      </View>

      {/* Blinkit-Style Quick Hub Cards (My Orders & Bookings, Saved Addresses, Wallet) */}
      <View style={styles.blinkitHubGrid}>
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => router.push("/(customer)/(tabs)/orders")}
          style={styles.blinkitHubCard}
        >
          <View style={[styles.hubIconWrap, { backgroundColor: "#fee2e2" }]}>
            <Package size={18} color="#ef4444" />
          </View>
          <Text style={styles.hubCardTitle}>My Orders & Bookings</Text>
          <Text style={styles.hubCardSub} numberOfLines={1}>
            {orders.length} Orders • {bookingHistory.length} Bookings
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => setAddressModalVisible(true)}
          style={styles.blinkitHubCard}
        >
          <View style={[styles.hubIconWrap, { backgroundColor: "#dcfce7" }]}>
            <MapPin size={18} color="#16a34a" />
          </View>
          <Text style={styles.hubCardTitle}>Saved Addresses</Text>
          <Text style={styles.hubCardSub} numberOfLines={1}>
            {savedAddresses.length > 0
              ? `${savedAddresses.length} Saved (${activeSavedAddr?.tag || "Home"})`
              : "Add Home / Work"}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => router.push("/(customer)/(tabs)/wallet")}
          style={styles.blinkitHubCard}
        >
          <View style={[styles.hubIconWrap, { backgroundColor: "#fef3c7" }]}>
            <Wallet size={18} color="#d97706" />
          </View>
          <Text style={styles.hubCardTitle}>Wallet</Text>
          <Text style={styles.hubCardSub} numberOfLines={1}>
            ₹{user?.walletBalance ?? 250} Balance
          </Text>
        </TouchableOpacity>
      </View>

      {/* Refer & Earn Banner */}
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => setReferVisible(true)}
        style={styles.referralBanner}
      >
        <View style={styles.referralLeft}>
          <View style={styles.giftIconBox}>
            <Gift size={22} color="#ffffff" />
          </View>
          <View style={{ marginLeft: 12 }}>
            <Text style={styles.referralTitle}>Refer & Earn ₹100 Cashback 🎁</Text>
            <Text style={styles.referralSub}>Share your code with friends & family</Text>
          </View>
        </View>
        <ChevronRight size={18} color="#ef4444" />
      </TouchableOpacity>

      {/* Menu Settings Card */}
      <View style={styles.menuCard}>
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => router.push("/(customer)/(tabs)/orders")}
          style={styles.menuRow}
        >
          <View style={styles.menuRowLeft}>
            <View style={[styles.menuIconCircle, { backgroundColor: "#fff1f2" }]}>
              <Package size={18} color="#ef4444" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>My Orders & Bookings</Text>
              <Text style={styles.menuSub}>
                {orders.length} Store Orders • {bookingHistory.length} Service Bookings
              </Text>
            </View>
          </View>
          <ChevronRight size={18} color="#94a3b8" />
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => setAddressModalVisible(true)}
          style={styles.menuRow}
        >
          <View style={styles.menuRowLeft}>
            <View style={[styles.menuIconCircle, { backgroundColor: "#f0fdf4" }]}>
              <MapPin size={18} color="#16a34a" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>Saved Addresses</Text>
              <Text style={styles.menuSub} numberOfLines={1}>
                {activeSavedAddr?.formattedAddress || user?.address || "Manage Home, Work & GPS addresses"}
              </Text>
            </View>
          </View>
          <ChevronRight size={18} color="#94a3b8" />
        </TouchableOpacity>

        <TouchableOpacity activeOpacity={0.7} onPress={() => setLangCityVisible(true)} style={styles.menuRow}>
          <View style={styles.menuRowLeft}>
            <View style={[styles.menuIconCircle, { backgroundColor: "#fef2f2" }]}>
              <Globe size={18} color="#ef4444" />
            </View>
            <View>
              <Text style={styles.menuTitle}>Language & City Region</Text>
              <Text style={styles.menuSub}>{selectedCity} • {selectedLanguage.toUpperCase()}</Text>
            </View>
          </View>
          <ChevronRight size={18} color="#94a3b8" />
        </TouchableOpacity>

        <TouchableOpacity activeOpacity={0.7} onPress={() => setNotifVisible(true)} style={styles.menuRow}>
          <View style={styles.menuRowLeft}>
            <View style={[styles.menuIconCircle, { backgroundColor: "#f8fafc" }]}>
              <Bell size={18} color="#475569" />
            </View>
            <Text style={styles.menuTitle}>Notifications & Job Alerts</Text>
          </View>
          <ChevronRight size={18} color="#94a3b8" />
        </TouchableOpacity>

        <TouchableOpacity activeOpacity={0.7} onPress={() => setPrivacyVisible(true)} style={styles.menuRow}>
          <View style={styles.menuRowLeft}>
            <View style={[styles.menuIconCircle, { backgroundColor: "#f8fafc" }]}>
              <Shield size={18} color="#475569" />
            </View>
            <Text style={styles.menuTitle}>Privacy & Security</Text>
          </View>
          <ChevronRight size={18} color="#94a3b8" />
        </TouchableOpacity>

        <TouchableOpacity activeOpacity={0.7} onPress={() => setPrefVisible(true)} style={styles.menuRow}>
          <View style={styles.menuRowLeft}>
            <View style={[styles.menuIconCircle, { backgroundColor: "#f8fafc" }]}>
              <Settings size={18} color="#475569" />
            </View>
            <View>
              <Text style={styles.menuTitle}>App Settings & Preferences</Text>
              <Text style={styles.menuSub}>Sound, Dark mode & Language</Text>
            </View>
          </View>
          <ChevronRight size={18} color="#94a3b8" />
        </TouchableOpacity>

        <TouchableOpacity activeOpacity={0.7} onPress={() => setHelpVisible(true)} style={styles.menuRow}>
          <View style={styles.menuRowLeft}>
            <View style={[styles.menuIconCircle, { backgroundColor: "#f8fafc" }]}>
              <HelpCircle size={18} color="#475569" />
            </View>
            <Text style={styles.menuTitle}>Help Center & WhatsApp</Text>
          </View>
          <ChevronRight size={18} color="#94a3b8" />
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.7}
          onPress={handleCheckLiveUpdate}
          disabled={checkingUpdate}
          style={[styles.menuRow, user?.role !== "ADMIN" && { borderBottomWidth: 0 }]}
        >
          <View style={styles.menuRowLeft}>
            <View style={[styles.menuIconCircle, { backgroundColor: "#eff6ff" }]}>
              <RefreshCw size={18} color="#2563eb" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.menuTitle}>
                {checkingUpdate ? "Checking for Update..." : "Check for Live App Update (OTA)"}
              </Text>
              <Text style={styles.menuSub} numberOfLines={1}>
                Channel: {Updates.channel || "embedded"} • {Updates.updateId ? Updates.updateId.slice(0, 8) : "Built-in"}
              </Text>
            </View>
          </View>
          <ChevronRight size={18} color="#94a3b8" />
        </TouchableOpacity>

        {/* Admin Portal is strictly restricted to authenticated ADMIN users only */}
        {user?.role === "ADMIN" && (
          <TouchableOpacity activeOpacity={0.7} onPress={() => setAdminVisible(true)} style={[styles.menuRow, { borderBottomWidth: 0 }]}>
            <View style={styles.menuRowLeft}>
              <View style={[styles.menuIconCircle, { backgroundColor: "#fef2f2" }]}>
                <ShieldAlert size={18} color="#ef4444" />
              </View>
              <View>
                <Text style={[styles.menuTitle, { color: "#ef4444", fontWeight: "800" }]}>Admin Management Portal</Text>
                <Text style={styles.menuSub}>KYC, Payouts, Coupons & Analytics</Text>
              </View>
            </View>
            <ChevronRight size={18} color="#ef4444" />
          </TouchableOpacity>
        )}
      </View>

      {/* Sign Out Button */}
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={handleLogout}
        style={styles.signOutButton}
      >
        <LogOut size={18} color="#ef4444" />
        <Text style={styles.signOutText}>Sign Out</Text>
      </TouchableOpacity>

      {/* Refer & Earn Modal */}
      <Modal visible={referVisible} animationType="slide" transparent onRequestClose={() => setReferVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.referModalContainer}>
            <View style={styles.referModalHeader}>
              <Text style={styles.referModalTitle}>Refer Friends & Earn ₹100</Text>
              <TouchableOpacity onPress={() => setReferVisible(false)} style={styles.closeBtn}>
                <X size={18} color="#0f172a" />
              </TouchableOpacity>
            </View>

            <View style={styles.referCardCenter}>
              <Gift size={48} color="#ef4444" />
              <Text style={styles.referDesc}>
                Share your unique invite code. When your friend places their first repair or service, both of you get ₹100 wallet cashback!
              </Text>

              <View style={styles.codeBox}>
                <Text style={styles.codeText}>{referralCode}</Text>
                <TouchableOpacity onPress={handleCopyReferral} style={styles.copyBtn}>
                  {copied ? <Check size={16} color="#16a34a" /> : <Copy size={16} color="#ef4444" />}
                  <Text style={[styles.copyBtnText, copied && { color: "#16a34a" }]}>
                    {copied ? "Copied" : "Copy"}
                  </Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity onPress={handleShareReferral} style={styles.shareWhatsAppBtn} activeOpacity={0.85}>
                <Share2 size={18} color="#ffffff" />
                <Text style={styles.shareWhatsAppText}>Share on WhatsApp</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Interactive Modals */}
      <EditProfileModal visible={editVisible} onClose={() => setEditVisible(false)} />
      <NotificationsModal visible={notifVisible} onClose={() => setNotifVisible(false)} />
      <PrivacySecurityModal visible={privacyVisible} onClose={() => setPrivacyVisible(false)} />
      <AppPreferencesModal visible={prefVisible} onClose={() => setPrefVisible(false)} />
      <HelpSupportModal visible={helpVisible} onClose={() => setHelpVisible(false)} />

      <LanguageCitySelectorModal
        visible={langCityVisible}
        onClose={() => setLangCityVisible(false)}
        selectedCity={selectedCity}
        selectedLanguage={selectedLanguage}
        onSelectCity={handleSelectCity}
        onSelectLanguage={handleSelectLanguage}
      />

      <InAppAdminPortalModal
        visible={adminVisible}
        onClose={() => setAdminVisible(false)}
      />

      <LocationPickerModal
        visible={addressModalVisible}
        onClose={() => setAddressModalVisible(false)}
        currentLocation={
          activeSavedAddr &&
          typeof activeSavedAddr.latitude === "number" &&
          typeof activeSavedAddr.longitude === "number" &&
          isValidMapCoordinate(activeSavedAddr.latitude, activeSavedAddr.longitude)
            ? {
                formattedAddress: activeSavedAddr.formattedAddress,
                city: activeSavedAddr.city,
                latitude: activeSavedAddr.latitude,
                longitude: activeSavedAddr.longitude,
              }
            : null
        }
        onSelectLocation={(loc) => {
          if (!isValidMapCoordinate(loc.latitude, loc.longitude)) return;
          if (loc.city) {
            setSelectedCity(loc.city);
          }
          if (loc.formattedAddress) {
            AsyncStorage.setItem("@user_delivery_address", loc.formattedAddress).catch(() => {});
            useAuthStore.getState().updateUser({
              address: loc.formattedAddress,
              city: loc.city || selectedCity,
            });
          }
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#ffffff",
    paddingHorizontal: 20,
  },
  contentContainer: {
    paddingBottom: 40,
  },
  brandHeader: {
    alignItems: "center",
    marginBottom: 20,
  },
  blinkitHubGrid: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 14,
  },
  blinkitHubCard: {
    flex: 1,
    backgroundColor: "#ffffff",
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: "#f1f5f9",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 5,
    elevation: 2,
  },
  hubIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  hubCardTitle: {
    fontSize: 12,
    fontWeight: "800",
    color: "#0f172a",
  },
  hubCardSub: {
    fontSize: 10,
    fontWeight: "600",
    color: "#64748b",
    marginTop: 2,
  },
  userCard: {
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#f1f5f9",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
    position: "relative",
    overflow: "hidden",
  },
  avatarCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "#ef4444",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 14,
  },
  avatarInitial: {
    color: "#ffffff",
    fontSize: 22,
    fontWeight: "900",
  },
  userInfoCol: {
    flex: 1,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  userName: {
    fontSize: 16,
    fontWeight: "800",
    color: "#0f172a",
  },
  editIconBtn: {
    padding: 4,
  },
  phoneRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 2,
  },
  userPhone: {
    fontSize: 13,
    color: "#64748b",
    fontWeight: "500",
  },
  customerBadge: {
    position: "absolute",
    bottom: 0,
    right: 0,
    backgroundColor: "#fef2f2",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderTopLeftRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  customerBadgeText: {
    color: "#ef4444",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  referralBanner: {
    backgroundColor: "#fff1f2",
    borderRadius: 18,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#ffe4e6",
  },
  referralLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  giftIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: "#ef4444",
    alignItems: "center",
    justifyContent: "center",
  },
  referralTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: "#9f1239",
  },
  referralSub: {
    fontSize: 11,
    color: "#be123c",
    marginTop: 1,
  },
  menuCard: {
    backgroundColor: "#ffffff",
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 6,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: "#f1f5f9",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#f8fafc",
  },
  menuRowLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    flex: 1,
  },
  menuIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  menuTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#0f172a",
  },
  menuSub: {
    fontSize: 11,
    color: "#94a3b8",
    marginTop: 1,
  },
  signOutButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#fee2e2",
    borderRadius: 16,
    paddingVertical: 14,
    marginBottom: 24,
  },
  signOutText: {
    fontSize: 14,
    fontWeight: "800",
    color: "#ef4444",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.6)",
    justifyContent: "flex-end",
  },
  referModalContainer: {
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 24,
  },
  referModalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 20,
  },
  referModalTitle: {
    fontSize: 17,
    fontWeight: "900",
    color: "#0f172a",
  },
  closeBtn: {
    padding: 6,
    borderRadius: 20,
    backgroundColor: "#f1f5f9",
  },
  referCardCenter: {
    alignItems: "center",
    paddingVertical: 10,
  },
  referDesc: {
    fontSize: 13,
    color: "#64748b",
    textAlign: "center",
    lineHeight: 19,
    marginVertical: 14,
  },
  codeBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#fef2f2",
    borderWidth: 1.5,
    borderColor: "#fecaca",
    borderStyle: "dashed",
    borderRadius: 14,
    paddingHorizontal: 20,
    paddingVertical: 12,
    width: "100%",
    marginBottom: 20,
  },
  codeText: {
    fontSize: 16,
    fontWeight: "900",
    color: "#ef4444",
    letterSpacing: 1.5,
  },
  copyBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  copyBtnText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#ef4444",
  },
  shareWhatsAppBtn: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#16a34a",
    paddingVertical: 14,
    borderRadius: 16,
    gap: 8,
  },
  shareWhatsAppText: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "900",
  },
});
