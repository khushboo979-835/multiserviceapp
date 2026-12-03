import React, { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Alert,
  StyleSheet,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { apiClient } from "../../../src/api/apiClient";
import { useAuthStore } from "../../../src/store/useAuthStore";

const TABS = [
  { key: "ALL", label: "All" },
  { key: "NEW", label: "New" },
  { key: "ACTIVE", label: "Preparing / Ready" },
  { key: "DONE", label: "Completed" },
] as const;

export default function ShopOrdersScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuthStore();
  const shopId = user?.shopId || "";

  const [orders, setOrders] = useState<any[]>([]);
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("ALL");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadOrders = useCallback(async () => {
    if (!shopId) {
      setLoading(false);
      return;
    }
    try {
      const res = await apiClient.get(`/orders/shop/${shopId}`);
      if (res.data?.success && Array.isArray(res.data.orders)) {
        setOrders(res.data.orders);
      }
    } catch (err) {
      console.warn("Shop orders fetch failed:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [shopId]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const handleAction = async (order: any, kind: "ACCEPT" | "PREPARING" | "READY_FOR_PICKUP") => {
    const id = order.orderNumber || order.orderId || order._id;
    try {
      if (kind === "ACCEPT") {
        await apiClient.put(`/orders/${id}/shop-response`, { action: "ACCEPT" });
      } else {
        await apiClient.put(`/orders/${id}/status`, { status: kind });
      }
      await loadOrders();
    } catch (err: any) {
      Alert.alert("Order update failed", err?.response?.data?.message || err.message);
    }
  };

  const filtered = orders.filter((o) => {
    const st = String(o.status || "PLACED").toUpperCase();
    if (tab === "NEW") return st === "PLACED" || st === "PENDING";
    if (tab === "ACTIVE") return ["SHOP_ACCEPTED", "ACCEPTED", "PREPARING", "READY_FOR_PICKUP", "ADMIN_APPROVED", "RIDER_ASSIGNED", "RIDER_ACCEPTED", "PICKED_UP", "OUT_FOR_DELIVERY"].includes(st);
    if (tab === "DONE") return st === "DELIVERED" || st === "CANCELLED";
    return true;
  });

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Text style={styles.title}>Shop Orders</Text>
      </View>

      <View style={styles.tabsRow}>
        {TABS.map((t) => (
          <TouchableOpacity
            key={t.key}
            onPress={() => setTab(t.key)}
            style={[styles.tabPill, tab === t.key ? styles.tabPillActive : null]}
          >
            <Text style={[styles.tabText, tab === t.key ? styles.tabTextActive : null]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <ActivityIndicator size="large" color="#059669" style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.orderNumber || item.orderId || item._id}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadOrders(); }} />}
          contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>No orders in this filter.</Text>
            </View>
          }
          renderItem={({ item }) => {
            const st = String(item.status || "PLACED").toUpperCase();
            return (
              <View style={styles.card}>
                <View style={styles.topRow}>
                  <View>
                    <Text style={styles.orderId}>{item.orderNumber || item.orderId}</Text>
                    <Text style={styles.metaText}>{item.customerName} • {item.customerPhone}</Text>
                  </View>
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{st}</Text>
                  </View>
                </View>

                <Text style={styles.addressText} numberOfLines={2}>
                  Drop: {item.deliveryAddress?.street}, {item.deliveryAddress?.city}
                </Text>

                <View style={styles.itemsBox}>
                  {(item.items || []).map((it: any, idx: number) => (
                    <Text key={idx} style={styles.itemLine}>• {it.quantity}× {it.name} — ₹{it.price * it.quantity}</Text>
                  ))}
                </View>

                <View style={styles.bottomRow}>
                  <Text style={styles.totalText}>₹{item.pricing?.total || 0} ({item.paymentMethod || "COD"} • {item.paymentStatus})</Text>
                  {item.assignedPartner?.name ? (
                    <Text style={styles.riderText}>Rider: {item.assignedPartner.name}</Text>
                  ) : null}
                </View>

                {(st === "PLACED" || st === "PENDING") && (
                  <TouchableOpacity onPress={() => handleAction(item, "ACCEPT")} style={styles.actionBtn}>
                    <Text style={styles.actionBtnText}>Accept Order</Text>
                  </TouchableOpacity>
                )}
                {(st === "SHOP_ACCEPTED" || st === "ACCEPTED") && (
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <TouchableOpacity onPress={() => handleAction(item, "PREPARING")} style={[styles.actionBtn, { flex: 1, backgroundColor: "#ea580c" }]}>
                      <Text style={styles.actionBtnText}>Preparing</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => handleAction(item, "READY_FOR_PICKUP")} style={[styles.actionBtn, { flex: 1 }]}>
                      <Text style={styles.actionBtnText}>Ready for Pickup</Text>
                    </TouchableOpacity>
                  </View>
                )}
                {st === "PREPARING" && (
                  <TouchableOpacity onPress={() => handleAction(item, "READY_FOR_PICKUP")} style={styles.actionBtn}>
                    <Text style={styles.actionBtnText}>Ready for Pickup</Text>
                  </TouchableOpacity>
                )}
              </View>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f8fafc" },
  header: { backgroundColor: "#fff", paddingHorizontal: 18, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#e2e8f0" },
  title: { fontSize: 20, fontWeight: "900", color: "#0f172a" },
  tabsRow: { flexDirection: "row", paddingHorizontal: 14, paddingVertical: 10, gap: 8, backgroundColor: "#fff" },
  tabPill: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20, backgroundColor: "#f1f5f9" },
  tabPillActive: { backgroundColor: "#059669" },
  tabText: { fontSize: 12, fontWeight: "800", color: "#475569" },
  tabTextActive: { color: "#ffffff" },
  emptyBox: { padding: 40, alignItems: "center" },
  emptyText: { color: "#64748b", fontWeight: "700" },
  card: { backgroundColor: "#fff", borderRadius: 18, padding: 15, marginBottom: 12, borderWidth: 1, borderColor: "#e2e8f0" },
  topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  orderId: { fontSize: 15, fontWeight: "900", color: "#0f172a" },
  metaText: { fontSize: 12, color: "#64748b", marginTop: 2 },
  badge: { backgroundColor: "#e0e7ff", paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8 },
  badgeText: { fontSize: 10, fontWeight: "900", color: "#3730a3" },
  addressText: { fontSize: 12, color: "#334155", marginTop: 8 },
  itemsBox: { backgroundColor: "#f8fafc", padding: 10, borderRadius: 10, marginTop: 8, gap: 3 },
  itemLine: { fontSize: 13, color: "#0f172a", fontWeight: "600" },
  bottomRow: { flexDirection: "row", justifyContent: "space-between", marginTop: 10 },
  totalText: { fontSize: 13, fontWeight: "900", color: "#0f172a" },
  riderText: { fontSize: 12, fontWeight: "700", color: "#059669" },
  actionBtn: { marginTop: 10, backgroundColor: "#059669", borderRadius: 12, paddingVertical: 11, alignItems: "center" },
  actionBtnText: { color: "#fff", fontWeight: "800", fontSize: 13 },
});
