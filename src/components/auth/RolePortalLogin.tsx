import React, { useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
  Dimensions,
  StatusBar,
  Modal,
} from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Truck,
  Store,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  User as UserIcon,
  KeyRound,
} from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import { useAuthStore } from "../../store/useAuthStore";
import { fetchWithTimeout } from "../../api/fetchWithTimeout";
import BrandLogo from "../common/BrandLogo";
import { User, ProviderProfile } from "../../types";

export type PortalLoginMode = "PARTNER" | "RIDER" | "SHOP";

const { width } = Dimensions.get("window");
const API_URL = process.env.EXPO_PUBLIC_API_URL || "https://multiserviceapp-4pdw.onrender.com/api";

const MODE_META: Record<
  PortalLoginMode,
  {
    topTitle: string;
    badge: string;
    heading: string;
    subtitle: string;
    idLabel: string;
    idPlaceholder: string;
    ctaLabel: string;
    endpoint: string;
    accentColor: string;
  }
> = {
  PARTNER: {
    topTitle: "Technician Portal",
    badge: "SERVICE PARTNER ACCESS",
    heading: "Partner / Technician Login",
    subtitle: "Enter your Admin-issued Partner ID or Mobile Number and password",
    idLabel: "PARTNER ID / PHONE NUMBER",
    idPlaceholder: "Enter Admin-issued Partner ID or 10-digit phone",
    ctaLabel: "Login to Partner Dashboard",
    endpoint: "/auth/provider/login",
    accentColor: "#ea580c",
  },
  RIDER: {
    topTitle: "Delivery Rider Portal",
    badge: "FLEET RIDER ACCESS",
    heading: "Delivery Rider Login",
    subtitle: "Enter your Admin-issued Rider ID or Mobile Number and password",
    idLabel: "RIDER ID / PHONE NUMBER",
    idPlaceholder: "Enter Admin-issued Rider ID or 10-digit phone",
    ctaLabel: "Login to Rider Dashboard",
    endpoint: "/auth/delivery/login",
    accentColor: "#2563eb",
  },
  SHOP: {
    topTitle: "Shop & Restaurant Portal",
    badge: "VENDOR / SHOP OWNER ACCESS",
    heading: "Shop / Restaurant Login",
    subtitle: "Enter your Admin-issued Shop Login ID or Phone Number and password",
    idLabel: "SHOP LOGIN ID / PHONE",
    idPlaceholder: "Enter Admin-issued Shop Login ID or 10-digit phone",
    ctaLabel: "Login to Shop Dashboard",
    endpoint: "/auth/merchant/login",
    accentColor: "#059669",
  },
};

export default function RolePortalLogin({ initialMode = "PARTNER" }: { initialMode?: PortalLoginMode }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<PortalLoginMode>(initialMode);
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Forced first-login password change state
  const [pwModalVisible, setPwModalVisible] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwError, setPwError] = useState("");
  const [changingPw, setChangingPw] = useState(false);
  const [pendingSession, setPendingSession] = useState<{
    token: string;
    user: User;
    provider?: ProviderProfile | null;
    targetRoute: "/(provider)/(tabs)/dashboard" | "/(shop)/(tabs)/dashboard";
  } | null>(null);

  const { setAuth, setProviderProfile, updateUser } = useAuthStore();
  const meta = MODE_META[mode];

  const completeNavigation = (route: "/(provider)/(tabs)/dashboard" | "/(shop)/(tabs)/dashboard") => {
    router.replace(route);
  };

  const handlePortalLogin = async () => {
    const cleanId = loginId.trim();
    const cleanPass = password.trim();

    if (!cleanId) {
      setError(`Please enter your ${mode === "SHOP" ? "Shop Login ID or Phone" : mode === "RIDER" ? "Rider ID or Phone" : "Partner ID or Phone"}.`);
      return;
    }
    if (!cleanPass) {
      setError("Please enter your password issued by Admin.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      let expoPushToken = "";
      try {
        const perm = await Notifications.getPermissionsAsync();
        let finalStatus = perm.status;
        if (finalStatus !== "granted") {
          const reqPerm = await Notifications.requestPermissionsAsync();
          finalStatus = reqPerm.status;
        }
        if (finalStatus === "granted") {
          const tokRes = await Notifications.getExpoPushTokenAsync().catch(() => null);
          if (tokRes?.data) expoPushToken = tokRes.data;
        }
      } catch {}

      const payload =
        mode === "SHOP"
          ? { loginId: cleanId, shopId: cleanId, phone: cleanId, password: cleanPass, ...(expoPushToken ? { expoPushToken } : {}) }
          : { partnerId: cleanId, phone: cleanId, password: cleanPass, ...(expoPushToken ? { expoPushToken } : {}) };

      const response = await fetchWithTimeout(
        `${API_URL}${meta.endpoint}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
        45000
      );

      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success || !data?.token) {
        setError(data?.message || "Invalid credentials or account not approved. Contact Admin.");
        return;
      }

      const token: string = data.token;
      const resolvedRole = data.role || data.user?.role || (mode === "SHOP" ? "SHOP_OWNER" : mode === "RIDER" ? "INISHA_DELIVERY" : "PROVIDER");
      const nowIso = new Date().toISOString();

      const userObj: User = {
        id: String(data.user?.id || data.user?._id || data.provider?.id || data.partner?.id || data.shop?.shopId || cleanId),
        phoneNumber: data.user?.phoneNumber || data.provider?.phone || data.partner?.phone || data.shop?.phone || "",
        role: resolvedRole,
        name: data.user?.name || data.provider?.name || data.partner?.name || data.shop?.name || "Partner",
        email: data.user?.email || "",
        shopId: data.user?.shopId || data.shop?.shopId || undefined,
        assignedPartnerId:
          data.user?.assignedPartnerId ||
          data.provider?.partnerId ||
          data.partner?.partnerId ||
          undefined,
        mustChangePassword: Boolean(data.mustChangePassword || data.user?.mustChangePassword),
        walletBalance: Number(data.provider?.walletBalance ?? data.partner?.walletBalance ?? 0),
        isOnline: Boolean(data.provider?.isOnline ?? data.partner?.isAvailable ?? data.partner?.isOnline ?? false),
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      let providerObj: ProviderProfile | null = null;
      const rawProv = data.provider || data.partner;
      if (rawProv) {
        providerObj = {
          id: String(rawProv.id || rawProv._id || userObj.id),
          userId: userObj.id,
          partnerId: rawProv.partnerId || rawProv.assignedPartnerId,
          name: rawProv.name || userObj.name,
          phone: rawProv.phone || userObj.phoneNumber,
          servicesOffered: rawProv.skills || rawProv.servicesOffered || [],
          kycStatus: "APPROVED",
          documents: [],
          isAvailable: Boolean(rawProv.isOnline ?? rawProv.isAvailable ?? false),
          averageRating: Number(rawProv.rating ?? 5.0),
          reviewCount: Number(rawProv.reviewCount ?? 0),
          walletBalance: Number(rawProv.walletBalance ?? 0),
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      }

      if (data.shop) {
        await AsyncStorage.setItem("@shop_profile", JSON.stringify(data.shop)).catch(() => {});
      }
      if (providerObj) {
        await AsyncStorage.setItem("@provider_profile", JSON.stringify(providerObj)).catch(() => {});
      }

      setAuth(userObj, token);
      if (providerObj) setProviderProfile(providerObj);

      const targetRoute: "/(provider)/(tabs)/dashboard" | "/(shop)/(tabs)/dashboard" =
        resolvedRole === "SHOP_OWNER" ? "/(shop)/(tabs)/dashboard" : "/(provider)/(tabs)/dashboard";

      if (userObj.mustChangePassword) {
        setPendingSession({ token, user: userObj, provider: providerObj, targetRoute });
        setPwModalVisible(true);
      } else {
        completeNavigation(targetRoute);
      }
    } catch (err: any) {
      setError(err?.message || "Unable to connect to server. Please check internet and try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleForcedPasswordChange = async () => {
    const cleanNew = newPassword.trim();
    if (cleanNew.length < 6) {
      setPwError("New password must be at least 6 characters.");
      return;
    }
    if (cleanNew !== confirmPassword.trim()) {
      setPwError("Passwords do not match.");
      return;
    }
    if (!pendingSession) return;

    setChangingPw(true);
    setPwError("");
    try {
      const res = await fetchWithTimeout(
        `${API_URL}/auth/change-password`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${pendingSession.token}`,
          },
          body: JSON.stringify({ newPassword: cleanNew }),
        },
        30000
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setPwError(data?.message || "Could not update password. Please try again.");
        return;
      }

      updateUser({ mustChangePassword: false });
      setPwModalVisible(false);
      completeNavigation(pendingSession.targetRoute);
    } catch (err: any) {
      setPwError(err?.message || "Network error updating password.");
    } finally {
      setChangingPw(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.container}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />
      <View style={styles.topAmbient} />
      <View style={styles.bottomAmbient} />

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View
          style={[
            styles.innerContainer,
            { paddingTop: insets.top + 16, paddingBottom: Math.max(insets.bottom, 24) },
          ]}
        >
          {/* Top Bar */}
          <View style={styles.topBar}>
            <TouchableOpacity onPress={() => router.replace("/(auth)/login")} style={styles.backButton} activeOpacity={0.7}>
              <ArrowLeft size={18} color="#ffffff" />
            </TouchableOpacity>
            <Text style={styles.topBarTitle}>{meta.topTitle}</Text>
            <View style={{ width: 40 }} />
          </View>

          <View style={styles.header}>
            <BrandLogo size="md" showText={true} showTagline={true} textColor="#ffffff" taglineText="Partner, Rider & Shop Hub" />
          </View>

          {/* Role Tabs */}
          <View style={styles.roleTabRow}>
            {(
              [
                { key: "PARTNER", label: "Technician", Icon: Briefcase },
                { key: "RIDER", label: "Rider", Icon: Truck },
                { key: "SHOP", label: "Shop / Food", Icon: Store },
              ] as const
            ).map(({ key, label, Icon }) => {
              const active = mode === key;
              return (
                <TouchableOpacity
                  key={key}
                  onPress={() => {
                    setMode(key);
                    setError("");
                  }}
                  style={[styles.roleTabBtn, active ? styles.roleTabBtnActive : null]}
                >
                  <Icon size={15} color={active ? "#ffffff" : "#94a3b8"} />
                  <Text style={[styles.roleTabText, active ? styles.roleTabTextActive : null]}>{label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Form Card */}
          <View style={styles.card}>
            <View style={styles.badgeRow}>
              <Text style={[styles.badgeText, { color: meta.accentColor }]}>{meta.badge}</Text>
            </View>
            <Text style={styles.cardTitle}>{meta.heading}</Text>
            <Text style={styles.cardSubtitle}>{meta.subtitle}</Text>

            <View style={styles.inputSection}>
              <Text style={styles.inputLabel}>{meta.idLabel}</Text>
              <View style={[styles.inputContainer, error ? styles.inputContainerError : null]}>
                <UserIcon size={18} color="#64748b" style={{ marginRight: 10 }} />
                <TextInput
                  placeholder={meta.idPlaceholder}
                  placeholderTextColor="#94a3b8"
                  value={loginId}
                  onChangeText={(text) => {
                    setLoginId(text);
                    if (error) setError("");
                  }}
                  autoCapitalize="none"
                  style={styles.input}
                  editable={!loading}
                />
              </View>
            </View>

            <View style={styles.inputSection}>
              <Text style={styles.inputLabel}>PASSWORD</Text>
              <View style={[styles.inputContainer, error ? styles.inputContainerError : null]}>
                <Lock size={18} color="#64748b" style={{ marginRight: 10 }} />
                <TextInput
                  placeholder="Enter Admin-issued password"
                  placeholderTextColor="#94a3b8"
                  secureTextEntry={!showPassword}
                  value={password}
                  onChangeText={(text) => {
                    setPassword(text);
                    if (error) setError("");
                  }}
                  style={styles.input}
                  editable={!loading}
                />
                <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={{ padding: 6 }}>
                  {showPassword ? <EyeOff size={18} color="#64748b" /> : <Eye size={18} color="#64748b" />}
                </TouchableOpacity>
              </View>
              {error ? <Text style={styles.errorText}>{error}</Text> : null}
            </View>

            <TouchableOpacity
              onPress={handlePortalLogin}
              disabled={loading}
              activeOpacity={0.88}
              style={[styles.primaryButton, { backgroundColor: meta.accentColor }, loading ? styles.primaryButtonDisabled : null]}
            >
              {loading ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <>
                  <Text style={styles.primaryButtonText}>{meta.ctaLabel}</Text>
                  <ArrowRight size={18} color="#ffffff" style={{ marginLeft: 8 }} />
                </>
              )}
            </TouchableOpacity>

            <View style={styles.switchBox}>
              <TouchableOpacity onPress={() => router.replace("/(auth)/login")} activeOpacity={0.7}>
                <Text style={styles.switchText}>
                  Are you a customer? <Text style={styles.switchLink}>Customer OTP Login →</Text>
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.footer}>
            <View style={styles.securityRow}>
              <ShieldCheck size={14} color="#16a34a" />
              <Text style={styles.securityText}>Admin-Verified Partner, Rider & Merchant Access</Text>
            </View>
            <Text style={styles.footerText}>Credentials issued only by Inisha Super Admin</Text>
          </View>
        </View>
      </ScrollView>

      {/* Forced Password Change Modal on First Login */}
      <Modal visible={pwModalVisible} transparent animationType="fade" onRequestClose={() => {}}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalIconBox}>
              <KeyRound size={24} color="#ef4444" />
            </View>
            <Text style={styles.modalTitle}>Set Your New Password</Text>
            <Text style={styles.modalSub}>
              You logged in with a temporary password issued by Admin. Set a strong personal password before continuing.
            </Text>

            <Text style={styles.inputLabel}>NEW PASSWORD (MIN 6 CHARS)</Text>
            <View style={styles.inputContainer}>
              <TextInput
                placeholder="Enter new password"
                placeholderTextColor="#94a3b8"
                secureTextEntry
                value={newPassword}
                onChangeText={(t) => {
                  setNewPassword(t);
                  setPwError("");
                }}
                style={styles.input}
              />
            </View>

            <Text style={[styles.inputLabel, { marginTop: 12 }]}>CONFIRM NEW PASSWORD</Text>
            <View style={styles.inputContainer}>
              <TextInput
                placeholder="Re-enter new password"
                placeholderTextColor="#94a3b8"
                secureTextEntry
                value={confirmPassword}
                onChangeText={(t) => {
                  setConfirmPassword(t);
                  setPwError("");
                }}
                style={styles.input}
              />
            </View>

            {pwError ? <Text style={[styles.errorText, { marginTop: 8 }]}>{pwError}</Text> : null}

            <TouchableOpacity
              onPress={handleForcedPasswordChange}
              disabled={changingPw}
              style={[styles.primaryButton, { marginTop: 16, backgroundColor: "#0f172a" }]}
            >
              {changingPw ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Text style={styles.primaryButtonText}>Save Password & Continue</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#061329" },
  topAmbient: {
    position: "absolute",
    top: -100,
    left: -40,
    width: width * 1.3,
    height: width * 1.1,
    borderRadius: (width * 1.3) / 2,
    backgroundColor: "rgba(14, 43, 92, 0.5)",
  },
  bottomAmbient: {
    position: "absolute",
    bottom: -140,
    right: -60,
    width: width * 0.9,
    height: width * 0.9,
    borderRadius: (width * 0.9) / 2,
    backgroundColor: "rgba(234, 88, 12, 0.14)",
  },
  scrollContent: { flexGrow: 1 },
  innerContainer: { paddingHorizontal: 20, flex: 1 },
  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14 },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  topBarTitle: { color: "#ffffff", fontSize: 16, fontWeight: "800" },
  header: { alignItems: "center", marginBottom: 16 },
  roleTabRow: {
    flexDirection: "row",
    backgroundColor: "rgba(255,255,255,0.08)",
    borderRadius: 16,
    padding: 4,
    marginBottom: 14,
    gap: 4,
  },
  roleTabBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
  },
  roleTabBtnActive: {
    backgroundColor: "#ef4444",
  },
  roleTabText: { color: "#94a3b8", fontSize: 12, fontWeight: "800" },
  roleTabTextActive: { color: "#ffffff" },
  card: {
    backgroundColor: "#ffffff",
    borderRadius: 24,
    padding: 22,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 20,
    elevation: 6,
  },
  badgeRow: { flexDirection: "row", alignItems: "center", marginBottom: 6 },
  badgeText: { fontSize: 11, fontWeight: "900", letterSpacing: 0.8 },
  cardTitle: { fontSize: 22, fontWeight: "900", color: "#0f172a" },
  cardSubtitle: { fontSize: 13, color: "#64748b", marginTop: 4, marginBottom: 18 },
  inputSection: { marginBottom: 14 },
  inputLabel: { fontSize: 11, fontWeight: "800", color: "#475569", marginBottom: 6, letterSpacing: 0.5 },
  inputContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f8fafc",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 50,
  },
  inputContainerError: { borderColor: "#ef4444" },
  input: { flex: 1, fontSize: 14, color: "#0f172a", fontWeight: "600" },
  errorText: { color: "#dc2626", fontSize: 12, fontWeight: "700", marginTop: 6 },
  primaryButton: {
    height: 52,
    borderRadius: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 6,
  },
  primaryButtonDisabled: { opacity: 0.6 },
  primaryButtonText: { color: "#ffffff", fontSize: 15, fontWeight: "800" },
  switchBox: { marginTop: 18, alignItems: "center", borderTopWidth: 1, borderTopColor: "#f1f5f9", paddingTop: 14 },
  switchText: { fontSize: 13, color: "#64748b", fontWeight: "600" },
  switchLink: { color: "#ef4444", fontWeight: "900" },
  footer: { marginTop: 20, alignItems: "center", gap: 4 },
  securityRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  securityText: { color: "#cbd5e1", fontSize: 12, fontWeight: "700" },
  footerText: { color: "#94a3b8", fontSize: 11 },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(2, 6, 23, 0.78)",
    justifyContent: "center",
    padding: 20,
  },
  modalCard: {
    backgroundColor: "#ffffff",
    borderRadius: 24,
    padding: 22,
  },
  modalIconBox: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: "#fef2f2",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  modalTitle: { fontSize: 20, fontWeight: "900", color: "#0f172a" },
  modalSub: { fontSize: 13, color: "#64748b", marginTop: 4, marginBottom: 16, lineHeight: 19 },
});
