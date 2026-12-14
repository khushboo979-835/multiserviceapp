import React, { useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  Modal,
  Alert,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Store, KeyRound, LogOut, ShieldCheck } from "lucide-react-native";
import { apiClient } from "../../../src/api/apiClient";
import { useAuthStore } from "../../../src/store/useAuthStore";

export default function ShopProfileScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, logout } = useAuthStore();

  const [pwOpen, setPwOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [saving, setSaving] = useState(false);

  const handleChangePassword = async () => {
    if (newPassword.trim().length < 6) {
      Alert.alert("Weak Password", "New password must be at least 6 characters.");
      return;
    }
    setSaving(true);
    try {
      const res = await apiClient.post("/auth/change-password", {
        currentPassword: currentPassword.trim(),
        newPassword: newPassword.trim(),
      });
      if (res.data?.success) {
        Alert.alert("Updated", "Your shop password has been updated.");
        setPwOpen(false);
        setCurrentPassword("");
        setNewPassword("");
      }
    } catch (err: any) {
      Alert.alert("Failed", err?.response?.data?.message || err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = () => {
    logout();
    router.replace("/(auth)/login");
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top + 16 }]}>
      <View style={styles.card}>
        <View style={styles.avatar}>
          <Store size={32} color="#059669" />
        </View>
        <Text style={styles.name}>{user?.name || "Shop Owner"}</Text>
        <Text style={styles.meta}>Shop ID: {user?.shopId || "N/A"}</Text>
        <Text style={styles.meta}>Phone: {user?.phoneNumber || "N/A"}</Text>
        <View style={styles.verifiedRow}>
          <ShieldCheck size={15} color="#059669" />
          <Text style={styles.verifiedText}>Admin Verified Merchant</Text>
        </View>
      </View>

      <TouchableOpacity onPress={() => setPwOpen(true)} style={styles.menuBtn}>
        <KeyRound size={20} color="#0f172a" />
        <Text style={styles.menuBtnText}>Change Password</Text>
      </TouchableOpacity>

      <TouchableOpacity onPress={handleLogout} style={[styles.menuBtn, { borderColor: "#fecaca", backgroundColor: "#fef2f2" }]}>
        <LogOut size={20} color="#dc2626" />
        <Text style={[styles.menuBtnText, { color: "#dc2626" }]}>Logout from Shop Portal</Text>
      </TouchableOpacity>

      <Modal visible={pwOpen} transparent animationType="fade" onRequestClose={() => setPwOpen(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalOverlay}
        >
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Update Shop Password</Text>
            <TextInput
              placeholder="Current Password"
              secureTextEntry
              value={currentPassword}
              onChangeText={setCurrentPassword}
              style={styles.input}
            />
            <TextInput
              placeholder="New Password (min 6 chars)"
              secureTextEntry
              value={newPassword}
              onChangeText={setNewPassword}
              style={styles.input}
            />
            <View style={{ flexDirection: "row", gap: 10, marginTop: 12 }}>
              <TouchableOpacity onPress={() => setPwOpen(false)} style={[styles.actionBtn, { backgroundColor: "#f1f5f9" }]}>
                <Text style={{ fontWeight: "700", color: "#334155" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleChangePassword} disabled={saving} style={[styles.actionBtn, { backgroundColor: "#059669" }]}>
                <Text style={{ fontWeight: "800", color: "#fff" }}>{saving ? "Saving..." : "Update"}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f8fafc", paddingHorizontal: 18 },
  card: { backgroundColor: "#fff", borderRadius: 22, padding: 24, alignItems: "center", borderWidth: 1, borderColor: "#e2e8f0", marginBottom: 18 },
  avatar: { width: 64, height: 64, borderRadius: 20, backgroundColor: "#ecfdf5", alignItems: "center", justifyContent: "center", marginBottom: 12 },
  name: { fontSize: 20, fontWeight: "900", color: "#0f172a" },
  meta: { fontSize: 13, color: "#64748b", marginTop: 3, fontWeight: "600" },
  verifiedRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 10, backgroundColor: "#ecfdf5", paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12 },
  verifiedText: { color: "#059669", fontWeight: "800", fontSize: 12 },
  menuBtn: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#fff", padding: 16, borderRadius: 16, borderWidth: 1, borderColor: "#e2e8f0", marginBottom: 12 },
  menuBtnText: { fontSize: 15, fontWeight: "800", color: "#0f172a" },
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "center", padding: 20 },
  modalCard: { backgroundColor: "#fff", borderRadius: 20, padding: 20 },
  modalTitle: { fontSize: 18, fontWeight: "900", color: "#0f172a", marginBottom: 12 },
  input: { borderWidth: 1, borderColor: "#cbd5e1", borderRadius: 12, padding: 12, marginBottom: 10, fontSize: 14 },
  actionBtn: { flex: 1, paddingVertical: 12, borderRadius: 12, alignItems: "center" },
});
