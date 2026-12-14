import React, { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Switch,
  RefreshControl,
  ActivityIndicator,
  Alert,
  Modal,
  TextInput,
  StyleSheet,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { io } from "socket.io-client";
import {
  Store,
  TrendingUp,
  Clock,
  Package,
  CheckCircle2,
  XCircle,
  Bell,
  ChevronRight,
} from "lucide-react-native";
import { apiClient } from "../../../src/api/apiClient";
import { useAuthStore } from "../../../src/store/useAuthStore";
import {
  Platform,
  KeyboardAvoidingView,
} from "react-native";

interface ShopStats {
  todayOrdersCount: number;
  todaySales: number;
  pendingOrdersCount: number;
  totalProductsCount: number;
}

export default function ShopDashboardScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, token } = useAuthStore();
  const shopId = user?.shopId || "";

  const [shopMeta, setShopMeta] = useState<{
    name: string;
    vertical: string;
    category: string;
    isOpen: boolean;
  }>({
    name: user?.name || "My Shop",
    vertical: "FOOD",
    category: "RESTAURANT",
    isOpen: true,
  });
  const [stats, setStats] = useState<ShopStats>({
    todayOrdersCount: 0,
    todaySales: 0,
    pendingOrdersCount: 0,
    totalProductsCount: 0,
  });
  const [incomingOrders, setIncomingOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [togglingOpen, setTogglingOpen] = useState(false);

  const [rejectModalOrder, setRejectModalOrder] = useState<any | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [actionId, setActionId] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    if (!shopId) {
      setLoading(false);
      return;
    }
    try {
      const [statsRes, ordersRes] = await Promise.all([
        apiClient.get(`/shops/${shopId}/dashboard`),
        apiClient.get(`/orders/shop/${shopId}`),
      ]);
      if (statsRes.data?.success) {
        if (statsRes.data.shop) {
          setShopMeta({
            name: statsRes.data.shop.name || user?.name || "My Shop",
            vertical: statsRes.data.shop.vertical || "FOOD",
            category: statsRes.data.shop.category || "RESTAURANT",
            isOpen: Boolean(statsRes.data.shop.isOpen),
          });
        }
        if (statsRes.data.stats) setStats(statsRes.data.stats);
      }
      if (ordersRes.data?.success && Array.isArray(ordersRes.data.orders)) {
        const active = ordersRes.data.orders.filter((o: any) =>
          ["PLACED", "PENDING", "SHOP_ACCEPTED", "ACCEPTED", "PREPARING", "READY_FOR_PICKUP"].includes(
            String(o.status).toUpperCase()
          )
        );
        setIncomingOrders(active);
      }
    } catch (err) {
      console.warn("Shop dashboard fetch warning:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [shopId, user?.name]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    if (!token || !shopId) return;
    const socketUrl = process.env.EXPO_PUBLIC_SOCKET_URL || "https://multiserviceapp-4pdw.onrender.com";
    const socket = io(socketUrl, {
      auth: { token },
      transports: ["websocket", "polling"],
    });
    const refresh = () => loadDashboard();
    socket.on("order:new", refresh);
    socket.on("order:updated", refresh);
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [token, shopId, loadDashboard]);

  const handleToggleOpen = async (value: boolean) => {
    if (!shopId || togglingOpen) return;
    setTogglingOpen(true);
    setShopMeta((prev) => ({ ...prev, isOpen: value }));
    try {
      const res = await apiClient.put(`/shops/${shopId}/toggle-open`, { isOpen: value });
      if (!res.data?.success) {
        setShopMeta((prev) => ({ ...prev, isOpen: !value }));
      }
    } catch (err: any) {
      setShopMeta((prev) => ({ ...prev, isOpen: !value }));
      Alert.alert("Error", err?.response?.data?.message || "Could not update shop status");
    } finally {
      setTogglingOpen(false);
    }
  };

  const handleAcceptOrder = async (order: any) => {
    const id = order.orderNumber || order.orderId || order._id;
    setActionId(id);
    try {
      await apiClient.put(`/orders/${id}/shop-response`, { action: "ACCEPT" });
      await loadDashboard();
    } catch (err: any) {
      Alert.alert("Could not accept", err?.response?.data?.message || err.message);
    } finally {
      setActionId(null);
    }
  };

  const handleRejectConfirm = async () => {
    if (!rejectModalOrder) return;
    const id = rejectModalOrder.orderNumber || rejectModalOrder.orderId || rejectModalOrder._id;
    setActionId(id);
    try {
      await apiClient.put(`/orders/${id}/shop-response`, {
        action: "REJECT",
        reason: rejectReason.trim() || "Items unavailable",
      });
      setRejectModalOrder(null);
      setRejectReason("");
      await loadDashboard();
    } catch (err: any) {
      Alert.alert("Error", err?.response?.data?.message || err.message);
    } finally {
      setActionId(null);
    }
  };

  const handleAdvanceOrder = async (order: any, nextStatus: string) => {
    const id = order.orderNumber || order.orderId || order._id;
    setActionId(id);
    try {
      await apiClient.put(`/orders/${id}/status`, { status: nextStatus });
      await loadDashboard();
    } catch (err: any) {
      Alert.alert("Update failed", err?.response?.data?.message || err.message);
    } finally {
      setActionId(null);
    }
  };

  const isFood = shopMeta.vertical === "FOOD" || shopMeta.category === "RESTAURANT";

  return (
    <ScrollView
      style={[styles.container, { paddingTop: insets.top }]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadDashboard(); }} />}
      contentContainerStyle={{ paddingBottom: 32 }}
    >
      {/* Header */}
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <View style={styles.verticalPill}>
            <Text style={styles.verticalPillText}>INISHA {shopMeta.vertical}</Text>
          </View>
          <Text style={styles.shopTitle} numberOfLines={1}>{shopMeta.name}</Text>
          <Text style={styles.shopIdText}>Shop ID: {shopId || "N/A"}</Text>
        </View>
        <View style={styles.toggleBox}>
          <Text style={[styles.toggleLabel, { color: shopMeta.isOpen ? "#059669" : "#dc2626" }]}>
            {shopMeta.isOpen ? "OPEN" : "CLOSED"}
          </Text>
          <Switch
            value={shopMeta.isOpen}
            onValueChange={handleToggleOpen}
            disabled={togglingOpen}
            trackColor={{ false: "#cbd5e1", true: "#10b981" }}
            thumbColor="#ffffff"
          />
        </View>
      </View>

      {/* Stats Grid */}
      <View style={styles.statsGrid}>
        <View style={styles.statCard}>
          <TrendingUp size={20} color="#059669" />
          <Text style={styles.statValue}>₹{stats.todaySales.toLocaleString("en-IN")}</Text>
          <Text style={styles.statLabel}>Today's Sales</Text>
        </View>
        <View style={styles.statCard}>
          <Bell size={20} color="#ea580c" />
          <Text style={styles.statValue}>{stats.pendingOrdersCount}</Text>
          <Text style={styles.statLabel}>Pending Orders</Text>
        </View>
        <View style={styles.statCard}>
          <Clock size={20} color="#2563eb" />
          <Text style={styles.statValue}>{stats.todayOrdersCount}</Text>
          <Text style={styles.statLabel}>Today's Orders</Text>
        </View>
        <View style={styles.statCard}>
          <Package size={20} color="#7c3aed" />
          <Text style={styles.statValue}>{stats.totalProductsCount}</Text>
          <Text style={styles.statLabel}>Catalog Items</Text>
        </View>
      </View>

      {/* Incoming & Active Queue */}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Incoming & Kitchen Queue ({incomingOrders.length})</Text>
        <TouchableOpacity onPress={() => router.push("/(shop)/(tabs)/orders")} style={styles.viewAllBtn}>
          <Text style={styles.viewAllText}>All Orders</Text>
          <ChevronRight size={15} color="#059669" />
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator size="large" color="#059669" style={{ marginTop: 32 }} />
      ) : incomingOrders.length === 0 ? (
        <View style={styles.emptyBox}>
          <Store size={36} color="#94a3b8" />
          <Text style={styles.emptyTitle}>No Pending Orders Right Now</Text>
          <Text style={styles.emptySub}>New customer orders will appear here live as soon as they are placed.</Text>
        </View>
      ) : (
        incomingOrders.map((order) => {
          const orderKey = order.orderNumber || order.orderId || order._id;
          const st = String(order.status || "PLACED").toUpperCase();
          const busy = actionId === orderKey;
          return (
            <View key={orderKey} style={styles.orderCard}>
              <View style={styles.orderTopRow}>
                <View>
                  <Text style={styles.orderIdText}>{orderKey}</Text>
                  <Text style={styles.customerName}>{order.customerName} • {order.customerPhone}</Text>
                </View>
                <View style={styles.statusChip}>
                  <Text style={styles.statusChipText}>{st}</Text>
                </View>
              </View>

              <View style={styles.itemsBox}>
                {(order.items || []).map((it: any, idx: number) => (
                  <Text key={idx} style={styles.itemLine}>
                    • {it.quantity}× {it.name} (₹{it.price * it.quantity})
                  </Text>
                ))}
              </View>

              <View style={styles.orderFooter}>
                <Text style={styles.totalAmount}>
                  Total: ₹{order.pricing?.total || 0} ({order.paymentMethod || "COD"} • {order.paymentStatus})
                </Text>
              </View>

              {st === "PLACED" || st === "PENDING" ? (
                <View style={styles.actionRow}>
                  <TouchableOpacity
                    onPress={() => setRejectModalOrder(order)}
                    disabled={busy}
                    style={[styles.btn, styles.rejectBtn]}
                  >
                    <XCircle size={16} color="#dc2626" />
                    <Text style={styles.rejectBtnText}>Reject</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => handleAcceptOrder(order)}
                    disabled={busy}
                    style={[styles.btn, styles.acceptBtn]}
                  >
                    {busy ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <>
                        <CheckCircle2 size={16} color="#fff" />
                        <Text style={styles.acceptBtnText}>Accept Order</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              ) : st === "SHOP_ACCEPTED" || st === "ACCEPTED" ? (
                <View style={styles.actionRow}>
                  {isFood ? (
                    <TouchableOpacity
                      onPress={() => handleAdvanceOrder(order, "PREPARING")}
                      disabled={busy}
                      style={[styles.btn, { backgroundColor: "#ea580c" }]}
                    >
                      <Text style={styles.acceptBtnText}>{busy ? "Updating..." : "Mark Preparing"}</Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity
                    onPress={() => handleAdvanceOrder(order, "READY_FOR_PICKUP")}
                    disabled={busy}
                    style={[styles.btn, styles.acceptBtn]}
                  >
                    <Text style={styles.acceptBtnText}>{busy ? "Updating..." : "Ready for Pickup"}</Text>
                  </TouchableOpacity>
                </View>
              ) : st === "PREPARING" ? (
                <TouchableOpacity
                  onPress={() => handleAdvanceOrder(order, "READY_FOR_PICKUP")}
                  disabled={busy}
                  style={[styles.btn, styles.acceptBtn]}
                >
                  <Text style={styles.acceptBtnText}>{busy ? "Updating..." : "Mark Ready for Pickup"}</Text>
                </TouchableOpacity>
              ) : (
                <Text style={styles.waitingRiderText}>Waiting for Admin approval / Rider pickup</Text>
              )}
            </View>
          );
        })
      )}

      {/* Reject Reason Modal */}
      <Modal visible={Boolean(rejectModalOrder)} transparent animationType="fade" onRequestClose={() => setRejectModalOrder(null)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalOverlay}
        >
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Reject Order?</Text>
            <Text style={styles.modalSub}>Order will be returned to Admin queue with an immediate alert.</Text>
            <TextInput
              placeholder="Reason (e.g. Item out of stock / Kitchen busy)"
              placeholderTextColor="#94a3b8"
              value={rejectReason}
              onChangeText={setRejectReason}
              style={styles.modalInput}
            />
            <View style={styles.actionRow}>
              <TouchableOpacity onPress={() => setRejectModalOrder(null)} style={[styles.btn, { backgroundColor: "#f1f5f9" }]}>
                <Text style={{ color: "#334155", fontWeight: "700" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleRejectConfirm} style={[styles.btn, { backgroundColor: "#dc2626" }]}>
                <Text style={styles.acceptBtnText}>Confirm Reject</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f8fafc" },
  header: {
    backgroundColor: "#ffffff",
    padding: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
  },
  verticalPill: {
    alignSelf: "flex-start",
    backgroundColor: "#ecfdf5",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginBottom: 4,
  },
  verticalPillText: { fontSize: 10, fontWeight: "900", color: "#059669" },
  shopTitle: { fontSize: 20, fontWeight: "900", color: "#0f172a" },
  shopIdText: { fontSize: 12, color: "#64748b", fontWeight: "600" },
  toggleBox: { alignItems: "center", backgroundColor: "#f8fafc", padding: 8, borderRadius: 14, borderWidth: 1, borderColor: "#e2e8f0" },
  toggleLabel: { fontSize: 10, fontWeight: "900", marginBottom: 2 },
  statsGrid: { flexDirection: "row", flexWrap: "wrap", padding: 14, gap: 10 },
  statCard: {
    width: "48%",
    backgroundColor: "#ffffff",
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  statValue: { fontSize: 22, fontWeight: "900", color: "#0f172a", marginTop: 8 },
  statLabel: { fontSize: 12, color: "#64748b", fontWeight: "700", marginTop: 2 },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 16, marginTop: 6, marginBottom: 10 },
  sectionTitle: { fontSize: 16, fontWeight: "900", color: "#0f172a" },
  viewAllBtn: { flexDirection: "row", alignItems: "center" },
  viewAllText: { color: "#059669", fontWeight: "800", fontSize: 13 },
  emptyBox: { margin: 16, padding: 32, backgroundColor: "#ffffff", borderRadius: 20, alignItems: "center", borderWidth: 1, borderColor: "#e2e8f0" },
  emptyTitle: { fontSize: 16, fontWeight: "800", color: "#1e293b", marginTop: 12 },
  emptySub: { fontSize: 12, color: "#64748b", textAlign: "center", marginTop: 4 },
  orderCard: {
    marginHorizontal: 16,
    marginBottom: 12,
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  orderTopRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  orderIdText: { fontSize: 15, fontWeight: "900", color: "#0f172a" },
  customerName: { fontSize: 12, color: "#475569", marginTop: 2, fontWeight: "600" },
  statusChip: { backgroundColor: "#fef3c7", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },
  statusChipText: { fontSize: 10, fontWeight: "900", color: "#b45309" },
  itemsBox: { backgroundColor: "#f8fafc", borderRadius: 12, padding: 10, marginTop: 10, gap: 4 },
  itemLine: { fontSize: 13, color: "#1e293b", fontWeight: "600" },
  orderFooter: { marginTop: 10, marginBottom: 10 },
  totalAmount: { fontSize: 13, fontWeight: "800", color: "#0f172a" },
  actionRow: { flexDirection: "row", gap: 10, marginTop: 4 },
  btn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  acceptBtn: { backgroundColor: "#059669" },
  acceptBtnText: { color: "#ffffff", fontWeight: "800", fontSize: 13 },
  rejectBtn: { backgroundColor: "#fef2f2", borderWidth: 1, borderColor: "#fecaca" },
  rejectBtnText: { color: "#dc2626", fontWeight: "800", fontSize: 13 },
  waitingRiderText: { fontSize: 12, color: "#2563eb", fontWeight: "700", marginTop: 4 },
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "center", padding: 20 },
  modalCard: { backgroundColor: "#ffffff", borderRadius: 20, padding: 20 },
  modalTitle: { fontSize: 18, fontWeight: "900", color: "#0f172a" },
  modalSub: { fontSize: 12, color: "#64748b", marginTop: 4, marginBottom: 12 },
  modalInput: { borderWidth: 1, borderColor: "#cbd5e1", borderRadius: 12, padding: 12, fontSize: 14, color: "#0f172a", marginBottom: 14 },
});
