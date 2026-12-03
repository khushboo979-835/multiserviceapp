import React, { useState, useEffect, useCallback } from "react";
import { View, Text, TouchableOpacity, ScrollView, StyleSheet, RefreshControl, ActivityIndicator } from "react-native";
import { useAuthStore } from "../../../src/store/useAuthStore";
import { apiClient } from "../../../src/api/apiClient";
import { Wallet, ArrowDownRight, ArrowUpRight, Building2, ShieldCheck } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import BrandLogo from "../../../src/components/common/BrandLogo";
import WithdrawModal from "../../../src/components/wallet/WithdrawModal";

export default function ProviderWalletScreen() {
  const insets = useSafeAreaInsets();
  const { providerProfile, updateProviderProfile } = useAuthStore();
  const [withdrawModalVisible, setWithdrawModalVisible] = useState(false);
  const [balance, setBalance] = useState<number>(providerProfile?.walletBalance ?? 0);
  const [todayEarnings, setTodayEarnings] = useState<number>(0);
  const [payouts, setPayouts] = useState<any[]>([]);
  const [earningsHistory, setEarningsHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadWallet = useCallback(async () => {
    try {
      const res = await apiClient.get("/partner/me");
      if (res.data?.success) {
        const liveBal = Number(res.data.partner?.walletBalance ?? 0);
        setBalance(liveBal);
        setTodayEarnings(Number(res.data.partner?.todayEarnings ?? 0));
        setPayouts(Array.isArray(res.data.payouts) ? res.data.payouts : []);
        setEarningsHistory(Array.isArray(res.data.history) ? res.data.history : []);
        updateProviderProfile({ walletBalance: liveBal });
      }
    } catch (err) {
      console.warn("Wallet sync warning:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [updateProviderProfile]);

  useEffect(() => {
    loadWallet();
  }, [loadWallet]);

  const handleWithdrawSuccess = () => {
    loadWallet();
  };

  return (
    <ScrollView
      style={[styles.container, { paddingTop: insets.top + 10 }]}
      contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 24) + 60 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadWallet(); }} />}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.header}>
        <BrandLogo size="sm" showText={false} />
        <View style={{ marginLeft: 12 }}>
          <Text style={styles.headerTitle}>Partner Earnings</Text>
          <Text style={styles.headerSubtitle}>Wallet balance & payout settlement</Text>
        </View>
      </View>

      {/* Provider Hero Earnings Card */}
      <View style={styles.heroCard}>
        <View style={styles.heroHeader}>
          <Text style={styles.heroLabel}>WITHDRAWABLE BALANCE</Text>
          <View style={styles.walletIconCircle}>
            <Wallet size={20} color="#ffffff" />
          </View>
        </View>
        <Text style={styles.heroValue}>₹{balance.toFixed(2)}</Text>
        <Text style={styles.todaySub}>Today's Earnings: ₹{todayEarnings.toFixed(2)}</Text>
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => setWithdrawModalVisible(true)}
          style={styles.withdrawBtn}
        >
          <Building2 size={18} color="#ef4444" style={{ marginRight: 6 }} />
          <Text style={styles.withdrawText}>Request Bank / UPI Payout</Text>
        </TouchableOpacity>
      </View>

      {/* Security Guarantee Pill */}
      <View style={styles.securityPill}>
        <ShieldCheck size={16} color="#16a34a" />
        <Text style={styles.securityPillText}>Direct NEFT/IMPS or UPI settlement verified by Inisha Admin</Text>
      </View>

      {/* Withdrawal Requests */}
      <Text style={styles.sectionTitle}>Payout Requests ({payouts.length})</Text>
      <View style={styles.txList}>
        {loading ? (
          <ActivityIndicator color="#ef4444" />
        ) : payouts.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyText}>No payout requests submitted yet.</Text>
          </View>
        ) : (
          payouts.map((item) => (
            <View key={item.requestId || item._id} style={styles.txCard}>
              <View style={styles.txLeft}>
                <View style={[styles.txIconBox, { backgroundColor: "#fef2f2" }]}>
                  <ArrowUpRight size={20} color="#ef4444" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.txTitle}>{item.requestId} • {item.status}</Text>
                  <Text style={styles.txSub}>
                    {item.bankDetails?.upiId || item.bankDetails?.accountNumber || "Bank Transfer"}
                    {item.utrNumber ? ` • UTR: ${item.utrNumber}` : ""}
                  </Text>
                </View>
              </View>
              <Text style={styles.txDebit}>₹{Number(item.amount || 0).toFixed(2)}</Text>
            </View>
          ))
        )}
      </View>

      {/* Job Earnings History */}
      <Text style={styles.sectionTitle}>Completed Earnings ({earningsHistory.length})</Text>
      <View style={styles.txList}>
        {earningsHistory.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyText}>Completed jobs & deliveries will appear here.</Text>
          </View>
        ) : (
          earningsHistory.map((item) => (
            <View key={item.id} style={styles.txCard}>
              <View style={styles.txLeft}>
                <View style={[styles.txIconBox, { backgroundColor: "#f0fdf4" }]}>
                  <ArrowDownRight size={20} color="#16a34a" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.txTitle}>{item.title}</Text>
                  <Text style={styles.txSub}>
                    {item.id} • {item.paymentMethod || "COD"} ({item.paymentStatus || "PENDING"})
                  </Text>
                </View>
              </View>
              <Text style={styles.txCredit}>+₹{Number(item.earning || 0).toFixed(2)}</Text>
            </View>
          ))
        )}
      </View>

      <WithdrawModal
        visible={withdrawModalVisible}
        onClose={() => setWithdrawModalVisible(false)}
        onSuccess={handleWithdrawSuccess}
        currentBalance={balance}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#ffffff", paddingHorizontal: 20 },
  header: { flexDirection: "row", alignItems: "center", marginBottom: 18 },
  headerTitle: { fontSize: 24, fontWeight: "900", color: "#0f172a", letterSpacing: -0.5 },
  headerSubtitle: { fontSize: 12, fontWeight: "600", color: "#64748b", marginTop: 2 },
  heroCard: {
    backgroundColor: "#ef4444",
    borderRadius: 28,
    padding: 24,
    shadowColor: "#ef4444",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 16,
    elevation: 6,
    marginBottom: 14,
  },
  heroHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  heroLabel: { color: "rgba(255, 255, 255, 0.85)", fontSize: 11, fontWeight: "800", letterSpacing: 1 },
  walletIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(255, 255, 255, 0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  heroValue: { color: "#ffffff", fontSize: 38, fontWeight: "900", letterSpacing: -1 },
  todaySub: { color: "rgba(255, 255, 255, 0.9)", fontSize: 12, fontWeight: "700", marginTop: 4, marginBottom: 18 },
  withdrawBtn: {
    backgroundColor: "#ffffff",
    paddingVertical: 14,
    borderRadius: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  withdrawText: { color: "#ef4444", fontSize: 14, fontWeight: "800" },
  securityPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#f0fdf4",
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#bbf7d0",
    marginBottom: 18,
  },
  securityPillText: { fontSize: 12, fontWeight: "700", color: "#15803d", flex: 1 },
  sectionTitle: { fontSize: 16, fontWeight: "900", color: "#0f172a", marginBottom: 10, marginTop: 6 },
  txList: { gap: 10, marginBottom: 16 },
  txCard: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#f8fafc",
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  txLeft: { flexDirection: "row", alignItems: "center", flex: 1, gap: 12 },
  txIconBox: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  txTitle: { fontSize: 14, fontWeight: "800", color: "#0f172a" },
  txSub: { fontSize: 11, color: "#64748b", marginTop: 2, fontWeight: "600" },
  txCredit: { fontSize: 15, fontWeight: "900", color: "#16a34a" },
  txDebit: { fontSize: 15, fontWeight: "900", color: "#ef4444" },
  emptyCard: { backgroundColor: "#f8fafc", padding: 18, borderRadius: 14, alignItems: "center", borderWidth: 1, borderColor: "#e2e8f0" },
  emptyText: { fontSize: 12, color: "#64748b", fontWeight: "700" },
});
