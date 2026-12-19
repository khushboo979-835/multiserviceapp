import React, { useState, useEffect, useCallback } from "react";
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  Switch,
  Modal,
  TextInput,
  Alert,
  ActivityIndicator,
  RefreshControl,
  StyleSheet,
  KeyboardAvoidingView,
  ScrollView,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { io } from "socket.io-client";
import { Plus, Edit2, Trash2, X } from "lucide-react-native";
import { apiClient } from "../../../src/api/apiClient";
import { useAuthStore } from "../../../src/store/useAuthStore";
import SafeImage from "../../../src/components/common/SafeImage";
import DeviceImagePickerField from "../../../src/components/common/DeviceImagePickerField";

const MENU_CATEGORY_CHIPS = [
  "Food & Main Course",
  "Biryani & Rice",
  "Fast Food & Snacks",
  "Sweets & Bakery",
  "Beverages",
  "Grocery & Dairy",
  "Mobile & Electronics",
  "General",
];

export default function ShopMenuScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, token } = useAuthStore();
  const shopId = user?.shopId || "";

  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [unit, setUnit] = useState("1 pc");
  const [category, setCategory] = useState("General");
  const [description, setDescription] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [isVeg, setIsVeg] = useState(true);

  const loadProducts = useCallback(async () => {
    if (!shopId) {
      setLoading(false);
      return;
    }
    try {
      const res = await apiClient.get(`/shops/${shopId}/products?includeOutOfStock=true`);
      if (res.data?.success && Array.isArray(res.data.products)) {
        setProducts(res.data.products);
      }
    } catch (err) {
      console.warn("Shop catalog error:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [shopId]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    if (!shopId) return;
    const socketUrl =
      process.env.EXPO_PUBLIC_SOCKET_URL || "https://multiserviceapp-4pdw.onrender.com";
    const socket = io(socketUrl, {
      ...(token ? { auth: { token } } : {}),
      transports: ["websocket", "polling"],
    });
    const refresh = () => loadProducts();
    socket.on("product:change", refresh);
    socket.on("product:updated", refresh);
    socket.on("catalog_updated", refresh);
    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [shopId, token, loadProducts]);

  const openAdd = () => {
    setEditingItem(null);
    setName("");
    setPrice("");
    setUnit("1 pc");
    setCategory("General");
    setDescription("");
    setImageUrl("");
    setIsVeg(true);
    setModalOpen(true);
  };

  const openEdit = (item: any) => {
    setEditingItem(item);
    setName(item.name || "");
    setPrice(String(item.price || ""));
    setUnit(item.unit || "1 pc");
    setCategory(item.categoryName || item.category || "General");
    setDescription(item.description || "");
    setImageUrl(item.imageUrl || item.image || item.images?.[0] || "");
    setIsVeg(item.foodAttributes?.isVeg !== false);
    setModalOpen(true);
  };

  const handleSave = async () => {
    const cleanName = name.trim();
    const numPrice = Number(price);
    if (!cleanName || !Number.isFinite(numPrice) || numPrice <= 0) {
      Alert.alert("Invalid input", "Enter a valid item name and price.");
      return;
    }

    setSaving(true);
    try {
      const resolvedImg =
        imageUrl.trim() || "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=600&q=80";
      const cleanCategory = category.trim() || "General";
      const payload = {
        name: cleanName,
        price: numPrice,
        originalPrice: numPrice,
        mrp: numPrice,
        unit: unit.trim() || "1 pc",
        category: cleanCategory,
        categoryName: cleanCategory,
        description: description.trim() || `${cleanName}`,
        imageUrl: resolvedImg,
        image: resolvedImg,
        images: [resolvedImg],
        isVeg,
      };
      if (editingItem) {
        const itemId = editingItem.id || editingItem._id;
        await apiClient.put(`/shops/${shopId}/items/${itemId}`, payload);
      } else {
        await apiClient.post(`/shops/${shopId}/items`, payload);
      }
      setModalOpen(false);
      await loadProducts();
    } catch (err: any) {
      const msg = err?.response?.data?.message || err.message || "Could not save item";
      if (err?.response?.status === 403) {
        Alert.alert(
          "Shop Session Required",
          msg,
          [
            { text: "Cancel", style: "cancel" },
            { text: "Shop Login", onPress: () => router.replace("/(auth)/shop-login") },
          ]
        );
      } else {
        Alert.alert("Save failed", msg);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStock = async (item: any, value: boolean) => {
    const itemId = item.id || item._id;
    setProducts((prev) => prev.map((p) => ((p.id || p._id) === itemId ? { ...p, inStock: value } : p)));
    try {
      await apiClient.put(`/shops/${shopId}/items/${itemId}`, { inStock: value });
    } catch {
      await loadProducts();
    }
  };

  const handleDelete = (item: any) => {
    const itemId = item.id || item._id;
    Alert.alert("Delete Item", `Remove "${item.name}" from your shop menu?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            await apiClient.delete(`/shops/${shopId}/items/${itemId}`);
            await loadProducts();
          } catch (err: any) {
            Alert.alert("Error", err?.response?.data?.message || err.message);
          }
        },
      },
    ]);
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Menu & Catalog</Text>
          <Text style={styles.sub}>{products.length} items listed</Text>
        </View>
        <TouchableOpacity onPress={openAdd} style={styles.addBtn}>
          <Plus size={18} color="#fff" />
          <Text style={styles.addBtnText}>Add Item</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <ActivityIndicator size="large" color="#059669" style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={products}
          keyExtractor={(item) => item.id || item._id}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadProducts(); }} />}
          contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>No items yet. Tap "+ Add Item" to build your menu.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={styles.card}>
              <SafeImage
                uri={item.imageUrl || item.image || item.images?.[0]}
                style={styles.cardThumb}
                resizeMode="cover"
              />
              <View style={{ flex: 1 }}>
                <View style={styles.rowStart}>
                  <View style={[styles.vegDot, { backgroundColor: item.foodAttributes?.isVeg === false ? "#dc2626" : "#16a34a" }]} />
                  <Text style={styles.itemName}>{item.name}</Text>
                </View>
                <Text style={styles.itemMeta}>
                  ₹{item.price} • {item.unit || "Standard"} • {item.categoryName || item.category || "General"}
                </Text>
                <Text style={[styles.stockLabel, { color: item.inStock !== false ? "#059669" : "#dc2626" }]}>
                  {item.inStock !== false ? "In Stock" : "Out of Stock"}
                </Text>
              </View>
              <View style={styles.controlsCol}>
                <Switch
                  value={item.inStock !== false}
                  onValueChange={(val) => handleToggleStock(item, val)}
                  trackColor={{ false: "#cbd5e1", true: "#10b981" }}
                />
                <View style={styles.iconActions}>
                  <TouchableOpacity onPress={() => openEdit(item)} style={styles.iconBtn}>
                    <Edit2 size={16} color="#2563eb" />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => handleDelete(item)} style={styles.iconBtn}>
                    <Trash2 size={16} color="#dc2626" />
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          )}
        />
      )}

      <Modal visible={modalOpen} transparent animationType="slide" onRequestClose={() => setModalOpen(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalOverlay}
        >
          <View style={[styles.modalCard, { maxHeight: "88%", paddingBottom: Math.max(insets.bottom, 20) }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{editingItem ? "Edit Menu Item" : "Add New Item"}</Text>
              <TouchableOpacity onPress={() => setModalOpen(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <X size={20} color="#64748b" />
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: 12 }}
            >
              <Text style={styles.label}>ITEM NAME *</Text>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="e.g. Chicken Biryani / Fresh Milk"
                placeholderTextColor="#94a3b8"
                style={styles.input}
              />

              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>PRICE (₹) *</Text>
                  <TextInput
                    value={price}
                    onChangeText={setPrice}
                    keyboardType="numeric"
                    placeholder="199"
                    placeholderTextColor="#94a3b8"
                    style={styles.input}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>UNIT / PACK</Text>
                  <TextInput
                    value={unit}
                    onChangeText={setUnit}
                    placeholder="Full / 1 Ltr"
                    placeholderTextColor="#94a3b8"
                    style={styles.input}
                  />
                </View>
              </View>

              <Text style={styles.label}>CATEGORY / MENU SECTION</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 6, marginBottom: 8 }}
              >
                {MENU_CATEGORY_CHIPS.map((chip) => {
                  const active = category.toLowerCase() === chip.toLowerCase();
                  return (
                    <TouchableOpacity
                      key={chip}
                      onPress={() => setCategory(chip)}
                      style={[
                        styles.catChip,
                        active && { backgroundColor: "#059669", borderColor: "#059669" },
                      ]}
                    >
                      <Text style={[styles.catChipText, active && { color: "#fff" }]}>{chip}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              <TextInput
                value={category}
                onChangeText={setCategory}
                placeholder="Or type category (e.g. Biryani, Sweets, Electronics)"
                placeholderTextColor="#94a3b8"
                style={styles.input}
              />

              <DeviceImagePickerField
                label="PRODUCT / DISH PHOTO"
                value={imageUrl}
                onChange={setImageUrl}
                helperText="Choose photo from Phone Gallery or File Manager"
              />

              <Text style={styles.label}>DESCRIPTION</Text>
              <TextInput
                value={description}
                onChangeText={setDescription}
                placeholder="Freshly prepared..."
                placeholderTextColor="#94a3b8"
                multiline
                style={[styles.input, { minHeight: 68, textAlignVertical: "top" }]}
              />

              <View style={styles.vegSwitchRow}>
                <Text style={{ fontWeight: "800", color: "#0f172a" }}>Vegetarian Item?</Text>
                <Switch value={isVeg} onValueChange={setIsVeg} trackColor={{ false: "#ef4444", true: "#16a34a" }} />
              </View>

              <TouchableOpacity onPress={handleSave} disabled={saving} style={styles.saveBtn}>
                <Text style={styles.saveBtnText}>{saving ? "Saving..." : editingItem ? "Save Changes" : "Add to Menu"}</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f8fafc" },
  header: { backgroundColor: "#fff", paddingHorizontal: 18, paddingVertical: 14, flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderBottomWidth: 1, borderBottomColor: "#e2e8f0" },
  title: { fontSize: 20, fontWeight: "900", color: "#0f172a" },
  sub: { fontSize: 12, color: "#64748b", fontWeight: "600" },
  addBtn: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "#059669", paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12 },
  addBtnText: { color: "#fff", fontWeight: "800", fontSize: 13 },
  emptyBox: { padding: 36, alignItems: "center" },
  emptyText: { color: "#64748b", fontWeight: "700", textAlign: "center" },
  card: { backgroundColor: "#fff", borderRadius: 16, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: "#e2e8f0", flexDirection: "row", alignItems: "center", gap: 12 },
  cardThumb: { width: 56, height: 56, borderRadius: 12, backgroundColor: "#f1f5f9" },
  rowStart: { flexDirection: "row", alignItems: "center", gap: 8 },
  vegDot: { width: 10, height: 10, borderRadius: 5 },
  itemName: { fontSize: 15, fontWeight: "800", color: "#0f172a" },
  itemMeta: { fontSize: 13, color: "#475569", marginTop: 3, fontWeight: "600" },
  stockLabel: { fontSize: 11, fontWeight: "800", marginTop: 3 },
  controlsCol: { alignItems: "flex-end", gap: 6 },
  iconActions: { flexDirection: "row", gap: 8 },
  iconBtn: { padding: 6, backgroundColor: "#f8fafc", borderRadius: 8, borderWidth: 1, borderColor: "#e2e8f0" },
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  modalCard: { backgroundColor: "#fff", borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20 },
  modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 },
  modalTitle: { fontSize: 18, fontWeight: "900", color: "#0f172a" },
  label: { fontSize: 11, fontWeight: "800", color: "#475569", marginBottom: 5, marginTop: 8 },
  catChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16, backgroundColor: "#f1f5f9", borderWidth: 1, borderColor: "#cbd5e1" },
  catChipText: { fontSize: 11, fontWeight: "700", color: "#334155" },
  input: { borderWidth: 1, borderColor: "#cbd5e1", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: "#0f172a", backgroundColor: "#f8fafc" },
  vegSwitchRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 14 },
  saveBtn: { marginTop: 18, backgroundColor: "#059669", borderRadius: 14, paddingVertical: 14, alignItems: "center" },
  saveBtnText: { color: "#fff", fontWeight: "900", fontSize: 15 },
});
