import React, { useState, useCallback } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Alert,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuthStore } from "../../../src/store/useAuthStore";
import { apiClient } from "../../../src/api/apiClient";
import { LogOut, ChevronRight, FileText, Settings, Shield, HelpCircle, Phone, Award, KeyRound, Edit3 } from "lucide-react-native";
import { useRouter, useFocusEffect } from "expo-router";
import BrandLogo from "../../../src/components/common/BrandLogo";
import {
  EditProfileModal,
  NotificationsModal,
  PrivacySecurityModal,
  AppPreferencesModal,
  HelpSupportModal,
} from "../../../src/components/profile/ProfileModals";

export default function ProviderProfileScreen() {
  const insets = useSafeAreaInsets();
  const { user, providerProfile, updateUser, updateProviderProfile, logout } = useAuthStore();
  const router = useRouter();
  const [livePartner, setLivePartner] = useState<any | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      apiClient
        .get("/partner/me")
        .then((res) => {
          if (!active || !res.data?.success || !res.data?.partner) return;
          const p = res.data.partner;
          setLivePartner(p);
          updateUser({
            ...(p.name ? { name: p.name } : {}),
            ...(p.phone ? { phoneNumber: p.phone } : {}),
            ...(p.partnerId ? { assignedPartnerId: p.partnerId } : {}),
            isOnline: Boolean(p.isOnline),
            walletBalance: Number(p.walletBalance ?? 0),
          });
          updateProviderProfile({
            name: p.name || providerProfile?.name,
            phone: p.phone || providerProfile?.phone,
            partnerId: p.partnerId || providerProfile?.partnerId,
            kycStatus: p.kycStatus || providerProfile?.kycStatus,
            averageRating: Number(p.rating ?? 0),
            reviewCount: Number(p.reviewCount ?? 0),
            walletBalance: Number(p.walletBalance ?? 0),
            isAvailable: Boolean(p.isOnline),
          });
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }, [updateUser, updateProviderProfile])
  );

  const [editVisible, setEditVisible] = useState(false);
  const [notifVisible, setNotifVisible] = useState(false);
  const [privacyVisible, setPrivacyVisible] = useState(false);
  const [prefVisible, setPrefVisible] = useState(false);
  const [helpVisible, setHelpVisible] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [savingPw, setSavingPw] = useState(false);

  const handleLogout = () => {
    Alert.alert(
      "Confirm Sign Out",
      "Are you sure you want to sign out of Partner / Rider Mode?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Sign Out",
          style: "destructive",
          onPress: () => {
            logout();
            router.replace("/(auth)/login");
          },
        },
      ]
    );
  };

  const handleKycPress = () => {
    router.push("/(provider)/kyc-upload");
  };

  const handleUpdatePassword = async () => {
    if (newPassword.trim().length < 6) {
      Alert.alert("Invalid Password", "New password must be at least 6 characters.");
      return;
    }
    setSavingPw(true);
    try {
      const res = await apiClient.post("/auth/change-password", {
        currentPassword: currentPassword.trim(),
        newPassword: newPassword.trim(),
      });
      if (res.data?.success) {
        Alert.alert("Updated", "Password updated successfully.");
        setPwOpen(false);
        setCurrentPassword("");
        setNewPassword("");
      }
    } catch (err: any) {
      Alert.alert("Failed", err?.response?.data?.message || err.message);
    } finally {
      setSavingPw(false);
    }
  };

  return (
    <ScrollView
      style={[styles.container, { paddingTop: insets.top + 10 }]}
      contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 24) + 60 }}
      showsVerticalScrollIndicator={false}
    >
      {/* Profile Card */}
      <View style={styles.profileCard}>
        <BrandLogo size="md" showText={false} />
        <View style={styles.nameRow}>
          <Text style={styles.partnerName}>{livePartner?.name || user?.name || "Verified Partner"}</Text>
          <TouchableOpacity onPress={() => setEditVisible(true)} style={styles.editIconBtn}>
            <Edit3 size={16} color="#ef4444" />
          </TouchableOpacity>
        </View>
        <View style={styles.phonePill}>
          <Phone size={13} color="#64748b" />
          <Text style={styles.partnerPhone}>{livePartner?.phone || user?.phoneNumber || "Registered Partner"}</Text>
        </View>
        <View style={styles.kycBadge}>
          <Award size={14} color="#dc2626" />
          <Text style={styles.kycBadgeText}>
            {livePartner?.partnerId || user?.assignedPartnerId || user?.role} •{" "}
            {livePartner?.type === "DELIVERY_RIDER" ? "DELIVERY RIDER" : "TECHNICIAN"} •{" "}
            {(livePartner?.kycStatus || providerProfile?.kycStatus) === "APPROVED" ? "VERIFIED" : "KYC UNDER REVIEW"}
          </Text>
        </View>
        {livePartner?.vehicleNumber || livePartner?.vehicleType ? (
          <Text style={{ fontSize: 12, fontWeight: "700", color: "#475569", marginTop: 6 }}>
            Vehicle: {[livePartner.vehicleType, livePartner.vehicleNumber].filter(Boolean).join(" • ")}
          </Text>
        ) : null}
      </View>

      {/* Change Password Card */}
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => setPwOpen(true)}
        style={styles.switchRoleCard}
      >
        <View style={styles.switchRoleLeft}>
          <View style={styles.switchRoleIconBox}>
            <KeyRound size={22} color="#ffffff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.switchRoleTitle}>Change Portal Password</Text>
            <Text style={styles.switchRoleSubtitle}>Update your Admin-issued password anytime</Text>
          </View>
        </View>
        <ChevronRight size={20} color="#ef4444" />
      </TouchableOpacity>

      {/* Menu Options */}
      <View style={styles.menuCard}>
        <TouchableOpacity activeOpacity={0.7} onPress={handleKycPress} style={styles.menuRow}>
          <View style={styles.menuRowLeft}>
            <View style={[styles.menuIconCircle, { backgroundColor: "#fef2f2" }]}>
              <FileText size={18} color="#ef4444" />
            </View>
            <View style={{ marginLeft: 12 }}>
              <Text style={styles.menuTitle}>KYC Documents</Text>
              <Text style={styles.kycStatusText}>
                Status: {providerProfile?.kycStatus || "APPROVED"}
              </Text>
            </View>
          </View>
          <ChevronRight size={18} color="#94a3b8" />
        </TouchableOpacity>

        <TouchableOpacity activeOpacity={0.7} onPress={() => setPrefVisible(true)} style={styles.menuRow}>
          <View style={styles.menuRowLeft}>
            <View style={[styles.menuIconCircle, { backgroundColor: "#f8fafc" }]}>
              <Settings size={18} color="#475569" />
            </View>
            <Text style={[styles.menuTitle, { marginLeft: 12 }]}>Service Parameters & Languages</Text>
          </View>
          <ChevronRight size={18} color="#94a3b8" />
        </TouchableOpacity>

        <TouchableOpacity activeOpacity={0.7} onPress={() => setPrivacyVisible(true)} style={styles.menuRow}>
          <View style={styles.menuRowLeft}>
            <View style={[styles.menuIconCircle, { backgroundColor: "#f8fafc" }]}>
              <Shield size={18} color="#475569" />
            </View>
            <Text style={[styles.menuTitle, { marginLeft: 12 }]}>Privacy & Security</Text>
          </View>
          <ChevronRight size={18} color="#94a3b8" />
        </TouchableOpacity>

        <TouchableOpacity activeOpacity={0.7} onPress={() => setHelpVisible(true)} style={[styles.menuRow, { borderBottomWidth: 0 }]}>
          <View style={styles.menuRowLeft}>
            <View style={[styles.menuIconCircle, { backgroundColor: "#f8fafc" }]}>
              <HelpCircle size={18} color="#475569" />
            </View>
            <Text style={[styles.menuTitle, { marginLeft: 12 }]}>Help & Partner Support</Text>
          </View>
          <ChevronRight size={18} color="#94a3b8" />
        </TouchableOpacity>
      </View>

      {/* Logout */}
      <TouchableOpacity activeOpacity={0.85} onPress={handleLogout} style={styles.signOutBtn}>
        <LogOut size={18} color="#ef4444" />
        <Text style={styles.signOutText}>Sign Out</Text>
      </TouchableOpacity>

      {/* Interactive Modals */}
      <EditProfileModal visible={editVisible} onClose={() => setEditVisible(false)} />
      <NotificationsModal visible={notifVisible} onClose={() => setNotifVisible(false)} />
      <PrivacySecurityModal visible={privacyVisible} onClose={() => setPrivacyVisible(false)} />
      <AppPreferencesModal visible={prefVisible} onClose={() => setPrefVisible(false)} />
      <HelpSupportModal visible={helpVisible} onClose={() => setHelpVisible(false)} />

      <Modal visible={pwOpen} transparent animationType="fade" onRequestClose={() => setPwOpen(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "center", padding: 20 }}
        >
          <View style={{ backgroundColor: "#fff", borderRadius: 20, padding: 20 }}>
            <Text style={{ fontSize: 18, fontWeight: "900", color: "#0f172a", marginBottom: 12 }}>Change Password</Text>
            <TextInput
              placeholder="Current Password"
              secureTextEntry
              value={currentPassword}
              onChangeText={setCurrentPassword}
              style={{ borderWidth: 1, borderColor: "#cbd5e1", borderRadius: 12, padding: 12, marginBottom: 10 }}
            />
            <TextInput
              placeholder="New Password (min 6 chars)"
              secureTextEntry
              value={newPassword}
              onChangeText={setNewPassword}
              style={{ borderWidth: 1, borderColor: "#cbd5e1", borderRadius: 12, padding: 12, marginBottom: 14 }}
            />
            <View style={{ flexDirection: "row", gap: 10 }}>
              <TouchableOpacity onPress={() => setPwOpen(false)} style={{ flex: 1, paddingVertical: 12, borderRadius: 12, alignItems: "center", backgroundColor: "#f1f5f9" }}>
                <Text style={{ fontWeight: "700", color: "#334155" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleUpdatePassword} disabled={savingPw} style={{ flex: 1, paddingVertical: 12, borderRadius: 12, alignItems: "center", backgroundColor: "#ef4444" }}>
                <Text style={{ fontWeight: "800", color: "#fff" }}>{savingPw ? "Saving..." : "Update"}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#ffffff",
    paddingHorizontal: 20,
  },
  profileCard: {
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 28,
    padding: 24,
    alignItems: "center",
    marginBottom: 16,
    shadowColor: "#0f172a",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 3,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 12,
  },
  partnerName: {
    fontSize: 22,
    fontWeight: "900",
    color: "#0f172a",
  },
  editIconBtn: {
    marginLeft: 8,
    padding: 6,
    backgroundColor: "#fef2f2",
    borderRadius: 12,
  },
  phonePill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f8fafc",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    marginTop: 6,
  },
  partnerPhone: {
    fontSize: 13,
    fontWeight: "600",
    color: "#64748b",
    marginLeft: 6,
  },
  kycBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#fee2e2",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 20,
    marginTop: 12,
  },
  kycBadgeText: {
    fontSize: 11,
    fontWeight: "800",
    color: "#b91c1c",
    marginLeft: 6,
    letterSpacing: 0.5,
  },
  switchRoleCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#fef2f2",
    borderWidth: 1.5,
    borderColor: "#fecaca",
    borderRadius: 22,
    padding: 16,
    marginBottom: 16,
  },
  switchRoleLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  switchRoleIconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: "#ef4444",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  switchRoleTitle: {
    fontSize: 15,
    fontWeight: "900",
    color: "#0f172a",
  },
  switchRoleSubtitle: {
    fontSize: 11,
    fontWeight: "600",
    color: "#64748b",
    marginTop: 2,
  },
  menuCard: {
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 24,
    paddingHorizontal: 16,
    paddingVertical: 6,
    marginBottom: 20,
    shadowColor: "#0f172a",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
  },
  menuRowLeft: {
    flexDirection: "row",
    alignItems: "center",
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
    fontSize: 15,
    fontWeight: "800",
    color: "#0f172a",
  },
  kycStatusText: {
    fontSize: 11,
    fontWeight: "800",
    color: "#ef4444",
    marginTop: 2,
  },
  signOutBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fef2f2",
    borderWidth: 1.5,
    borderColor: "#fecaca",
    borderRadius: 18,
    paddingVertical: 16,
    marginBottom: 20,
  },
  signOutText: {
    fontSize: 15,
    fontWeight: "900",
    color: "#ef4444",
    marginLeft: 8,
  },
});
