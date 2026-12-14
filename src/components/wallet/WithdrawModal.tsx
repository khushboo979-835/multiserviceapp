import React, { useState } from "react";
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  TextInput,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { X, Building2, ShieldCheck, ArrowUpRight, CheckCircle2 } from "lucide-react-native";
import { useAuthStore } from "../../store/useAuthStore";
import { apiClient } from "../../api/apiClient";
import AsyncStorage from "@react-native-async-storage/async-storage";

interface WithdrawModalProps {
  visible: boolean;
  onClose: () => void;
  onSuccess: (amount: number) => void;
  currentBalance?: number;
}

export default function WithdrawModal({ visible, onClose, onSuccess, currentBalance }: WithdrawModalProps) {
  const { providerProfile, setProviderProfile } = useAuthStore();
  const [amount, setAmount] = useState("");
  const [bankAccount, setBankAccount] = useState("");
  const [ifsc, setIfsc] = useState("");
  const [upiId, setUpiId] = useState("");
  const [loading, setLoading] = useState(false);

  const availableBalance = currentBalance ?? providerProfile?.walletBalance ?? 0;

  const handleRequestWithdraw = async () => {
    const amt = parseFloat(amount);
    if (!amt || amt < 100) {
      Alert.alert("Invalid Amount", "Minimum withdrawal amount is ₹100.");
      return;
    }
    if (amt > availableBalance) {
      Alert.alert("Insufficient Balance", `Your withdrawable balance is ₹${availableBalance.toFixed(2)}.`);
      return;
    }
    if (!upiId.trim() && (!bankAccount.trim() || !ifsc.trim())) {
      Alert.alert("Missing Details", "Please enter your UPI ID or Bank Account Number and IFSC code.");
      return;
    }

    setLoading(true);

    try {
      const res = await apiClient.post("/partner/payouts", {
        amount: amt,
        accountNumber: bankAccount.trim(),
        ifscCode: ifsc.trim().toUpperCase(),
        upiId: upiId.trim(),
      });

      if (!res.data?.success) {
        throw new Error(res.data?.message || "Could not submit payout request");
      }

      const newBal = Math.max(0, availableBalance - amt);
      if (providerProfile) {
        const updatedProfile = { ...providerProfile, walletBalance: newBal };
        setProviderProfile(updatedProfile);
        await AsyncStorage.setItem("@provider_profile", JSON.stringify(updatedProfile)).catch(() => {});
      }

      setAmount("");
      onSuccess(amt);
      Alert.alert(
        "Payout Requested",
        `₹${amt.toFixed(2)} payout request (${res.data?.payout?.requestId || ""}) has been sent to Admin for settlement.`
      );
      onClose();
    } catch (err: any) {
      Alert.alert("Payout Failed", err?.response?.data?.message || err?.message || "Failed to request payout.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.modalOverlay}
      >
        <View style={styles.modalContent}>
          <View style={styles.modalHeader}>
            <View>
              <Text style={styles.modalTitle}>Request Bank Transfer</Text>
              <Text style={styles.modalSubtitle}>Withdrawable: ₹{availableBalance.toFixed(2)}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <X size={20} color="#0f172a" />
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={styles.inputSection}>
              <Text style={styles.inputLabel}>WITHDRAWAL AMOUNT (₹)</Text>
              <TextInput
                style={styles.input}
                value={amount}
                onChangeText={setAmount}
                keyboardType="number-pad"
                placeholder="Enter amount"
                placeholderTextColor="#94a3b8"
              />
            </View>

            <View style={styles.inputSection}>
              <Text style={styles.inputLabel}>UPI ID / VPA (FASTEST)</Text>
              <TextInput
                style={styles.input}
                value={upiId}
                onChangeText={setUpiId}
                autoCapitalize="none"
                placeholder="e.g. name@okaxis or yourupi@bank"
                placeholderTextColor="#94a3b8"
              />
            </View>

            <View style={styles.inputSection}>
              <Text style={styles.inputLabel}>OR BENEFICIARY ACCOUNT NUMBER</Text>
              <TextInput
                style={styles.input}
                value={bankAccount}
                onChangeText={setBankAccount}
                keyboardType="number-pad"
                placeholder="Account Number"
                placeholderTextColor="#94a3b8"
              />
            </View>

            <View style={styles.inputSection}>
              <Text style={styles.inputLabel}>BANK IFSC CODE</Text>
              <TextInput
                style={styles.input}
                value={ifsc}
                onChangeText={(t) => setIfsc(t.toUpperCase())}
                autoCapitalize="characters"
                placeholder="IFSC Code"
                placeholderTextColor="#94a3b8"
              />
            </View>

            <View style={styles.securityBox}>
              <ShieldCheck size={18} color="#16a34a" />
              <Text style={styles.securityText}>Direct IMPS/NEFT Instant Settlement to verified bank account</Text>
            </View>

            <TouchableOpacity onPress={handleRequestWithdraw} disabled={loading} style={styles.submitBtn}>
              {loading ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Text style={styles.submitBtnText}>Transfer ₹{amount || "0"} to Bank</Text>
              )}
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.6)",
    justifyContent: "flex-end",
  },
  modalContent: {
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    padding: 24,
    paddingBottom: 36,
    maxHeight: "85%",
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 20,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: "900",
    color: "#0f172a",
  },
  modalSubtitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#16a34a",
    marginTop: 2,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
  },
  inputSection: {
    marginBottom: 16,
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: "800",
    color: "#475569",
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  input: {
    backgroundColor: "#f8fafc",
    borderWidth: 1.5,
    borderColor: "#cbd5e1",
    borderRadius: 16,
    paddingHorizontal: 16,
    height: 52,
    fontSize: 16,
    fontWeight: "700",
    color: "#0f172a",
  },
  securityBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f0fdf4",
    borderWidth: 1,
    borderColor: "#bbf7d0",
    borderRadius: 14,
    padding: 12,
    marginBottom: 20,
    gap: 8,
  },
  securityText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#15803d",
    flex: 1,
  },
  submitBtn: {
    backgroundColor: "#ef4444",
    paddingVertical: 16,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#ef4444",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  submitBtnText: {
    fontSize: 16,
    fontWeight: "900",
    color: "#ffffff",
  },
});
