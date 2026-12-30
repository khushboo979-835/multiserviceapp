import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Dimensions,
  TextInput,
  ActivityIndicator,
  Alert,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import {
  X,
  Smartphone,
  ShieldCheck,
  Clock,
  Award,
  MapPin,
  Crosshair,
  Check,
  CheckSquare,
  Square,
  Wrench,
  Sparkles,
} from "lucide-react-native";
import SafeImage from "../common/SafeImage";
import { fetchCatalogMobileRepairs } from "../../api/catalog";
import { apiClient } from "../../api/apiClient";
import { useAuthStore } from "../../store/useAuthStore";
import { useBookingStore } from "../../store/useBookingStore";
import { useAddressStore } from "../../store/useAddressStore";
import { LocationService } from "../../services/location.service";
import { MobileBrand } from "../../types";

interface BrandRepairModalProps {
  visible: boolean;
  onClose: () => void;
  initialBrand?: string | null;
  onSelectBrandService?: (brand: string, mode: "Sell" | "Buy" | "Repair", model?: string) => void;
}

export default function BrandRepairModal({
  visible,
  onClose,
  initialBrand,
}: BrandRepairModalProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const serviceability = useAddressStore((s) => s.serviceability);
  const activeSavedAddress = useAddressStore((s) =>
    s.savedAddresses.find((a) => a.id === s.activeAddressId) ||
    s.savedAddresses.find((a) => a.isDefault) ||
    s.savedAddresses[0] ||
    null
  );

  const [brands, setBrands] = useState<MobileBrand[]>([]);
  const [brandsLoading, setBrandsLoading] = useState<boolean>(false);
  const [brandsError, setBrandsError] = useState<string>("");
  const [selectedBrandName, setSelectedBrandName] = useState<string>("Apple");
  const [selectedModel, setSelectedModel] = useState<string>("");
  const [isCustomModel, setIsCustomModel] = useState<boolean>(false);
  const [customModelInput, setCustomModelInput] = useState<string>("");
  const [selectedIssues, setSelectedIssues] = useState<string[]>([]);
  const [customProblem, setCustomProblem] = useState<string>("");
  const [customerAddress, setCustomerAddress] = useState<string>("");
  const [customerCoordinates, setCustomerCoordinates] = useState<{ latitude: number; longitude: number } | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<"CASH_AFTER_SERVICE" | "UPI">("CASH_AFTER_SERVICE");
  const [scheduledTime, setScheduledTime] = useState<string>("Within 60 Minutes");
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const loadMobileBrands = async () => {
    setBrandsLoading(true);
    setBrandsError("");
    try {
      const normalized = await fetchCatalogMobileRepairs();
      setBrands(normalized);
    } catch (err: any) {
      setBrands([]);
      setBrandsError(err?.response?.data?.message || err?.message || "Could not load repair brands. Please retry.");
    } finally {
      setBrandsLoading(false);
    }
  };

  // Fetch dynamic brand repairs strictly from backend (no MOCK_BRANDS fallback)
  useEffect(() => {
    if (visible) {
      void loadMobileBrands();
    }
  }, [visible]);

  // Sync initial brand when modal opens
  useEffect(() => {
    if (visible && brands.length > 0) {
      const targetBrand = initialBrand
        ? brands.find((b) => {
            const bName = String(b.name || (b as any).brandName || "").toLowerCase();
            const init = String(initialBrand).toLowerCase();
            return bName.includes(init) || init.includes(bName);
          })
        : brands[0];

      const active = targetBrand || brands[0];
      const activeName = active?.name || (active as any)?.brandName || "Apple";
      setSelectedBrandName(activeName);
      const firstModel = active?.models?.[0] || "";
      setIsCustomModel(!firstModel);
      setCustomModelInput("");
      setSelectedModel(firstModel);

      // Default first repair selected (using model-specific price if available)
      const firstOverride = (active?.modelPricing || []).find(
        (mp) => mp.modelName.trim().toLowerCase() === firstModel.trim().toLowerCase()
      );
      const initialRepairs =
        firstOverride && firstOverride.repairs.length > 0 ? firstOverride.repairs : active?.repairs || [];
      if (initialRepairs.length > 0 && initialRepairs[0]?.name) {
        setSelectedIssues([initialRepairs[0].name]);
      } else {
        setSelectedIssues([]);
      }
    const handlePrefillAddr = activeSavedAddress?.formattedAddress || user?.address || "";
    setCustomProblem("");
    setCustomerAddress(handlePrefillAddr);
    setCustomerCoordinates(
      activeSavedAddress &&
      typeof activeSavedAddress.latitude === "number" &&
      typeof activeSavedAddress.longitude === "number"
        ? { latitude: activeSavedAddress.latitude, longitude: activeSavedAddress.longitude }
        : null
    );
    }
  }, [visible, initialBrand, brands, user]);

  const handleDetectLocation = async () => {
    try {
      const location = await LocationService.getCurrentLocation();
      setCustomerAddress(location.formattedAddress);
      setCustomerCoordinates({ latitude: location.latitude, longitude: location.longitude });
    } catch (error: any) {
      Alert.alert("Location Required", error?.message || "Allow GPS to set the service address.");
    }
  };

  const activeBrand =
    brands.find((b) => (b.name || (b as any).brandName) === selectedBrandName) ||
    brands[0] ||
    null;

  const handleBrandSelect = (brandName: string) => {
    setSelectedBrandName(brandName);
    const b = brands.find((it) => (it.name || (it as any).brandName) === brandName) || brands[0];
    const firstModel = b?.models?.[0] || "";
    setIsCustomModel(!firstModel);
    setCustomModelInput("");
    setSelectedModel(firstModel);
    const firstOverride = (b?.modelPricing || []).find(
      (mp) => mp.modelName.trim().toLowerCase() === firstModel.trim().toLowerCase()
    );
    const nextRepairs =
      firstOverride && firstOverride.repairs.length > 0 ? firstOverride.repairs : b?.repairs || [];
    if (nextRepairs.length > 0 && nextRepairs[0]?.name) {
      setSelectedIssues([nextRepairs[0].name]);
    } else {
      setSelectedIssues([]);
    }
  };

  const effectiveModelName = isCustomModel ? customModelInput.trim() : selectedModel.trim();

  const displayedRepairs = React.useMemo(() => {
    if (!activeBrand) return [];
    const overrides = Array.isArray(activeBrand.modelPricing) ? activeBrand.modelPricing : [];
    const norm = effectiveModelName.toLowerCase();
    const matched = norm
      ? overrides.find((mp) => mp.modelName.trim().toLowerCase() === norm)
      : undefined;
    if (matched && Array.isArray(matched.repairs) && matched.repairs.length > 0) {
      return matched.repairs;
    }
    return Array.isArray(activeBrand.repairs) ? activeBrand.repairs : [];
  }, [activeBrand, effectiveModelName]);

  const handleModelSelect = (modelName: string) => {
    setIsCustomModel(false);
    setSelectedModel(modelName);
    const overrides = Array.isArray(activeBrand?.modelPricing) ? activeBrand!.modelPricing! : [];
    const matched = overrides.find(
      (mp) => mp.modelName.trim().toLowerCase() === modelName.trim().toLowerCase()
    );
    const nextRepairs =
      matched && matched.repairs.length > 0 ? matched.repairs : activeBrand?.repairs || [];
    if (nextRepairs.length > 0) {
      const preserved = selectedIssues.filter((s) => nextRepairs.some((r) => r.name === s));
      setSelectedIssues(preserved.length > 0 ? preserved : [nextRepairs[0].name]);
    }
  };

  const handleToggleIssue = (issueName: string) => {
    if (selectedIssues.includes(issueName)) {
      setSelectedIssues(selectedIssues.filter((i) => i !== issueName));
    } else {
      setSelectedIssues([...selectedIssues, issueName]);
    }
  };

  // Calculate dynamic total price strictly for the chosen model
  const repairsTotal = displayedRepairs
    .filter((r: any) => selectedIssues.includes(r.name))
    .reduce((sum: number, r: any) => sum + Number(r.price || 0), 0);

  // If no common repair issue checked but custom problem typed, standard inspection fee ₹499
  const totalAmount = repairsTotal > 0 ? repairsTotal : customProblem.trim().length > 0 ? 499 : 499;

  const handleBookRepair = async () => {
    if (!user) {
      Alert.alert(
        "Login Required 🔐",
        "Please login with your mobile number to book your doorstep repair.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Login / Register",
            onPress: () => {
              onClose();
              router.push("/(auth)/login");
            },
          },
        ]
      );
      return;
    }

    if (!effectiveModelName) {
      Alert.alert("Select Model", "Please select or enter your mobile model.");
      return;
    }

    if (selectedIssues.length === 0 && !customProblem.trim()) {
      Alert.alert(
        "Select Problem",
        "Please select at least one repair issue or describe your custom mobile problem."
      );
      return;
    }

    if (serviceability.checked && !serviceability.serviceable) {
      Alert.alert(
        "Unserviceable Area",
        serviceability.message || "Doorstep repair is not available in your selected location yet."
      );
      return;
    }
    if (!customerAddress.trim()) {
      Alert.alert("Address Required", "Please enter your doorstep address so our technician can reach you.");
      return;
    }
    if (
      !customerCoordinates ||
      !Number.isFinite(customerCoordinates.latitude) ||
      !Number.isFinite(customerCoordinates.longitude) ||
      (customerCoordinates.latitude === 0 && customerCoordinates.longitude === 0)
    ) {
      Alert.alert("Location Required", "Use GPS to set the exact service location before booking.");
      return;
    }

    setIsSubmitting(true);

    const brandName = activeBrand?.name || (activeBrand as any)?.brandName || selectedBrandName || "Smartphone";
    const payload = {
      brand: brandName,
      model: effectiveModelName,
      selectedIssues: selectedIssues.length > 0 ? selectedIssues : ["Doorstep Mobile Inspection & Repair"],
      customProblem: customProblem.trim(),
      totalAmount,
      paymentMethod,
      userId: user.id || (user as any)._id,
      customerName: user.name || "",
      customerPhone: user.phoneNumber,
      address: {
        ...(activeSavedAddress
          ? {
              state: activeSavedAddress.state,
              district: activeSavedAddress.district,
              block: activeSavedAddress.block,
              city: activeSavedAddress.city,
              wardNumber: activeSavedAddress.wardNumber,
              mohalla: activeSavedAddress.mohalla,
              road: activeSavedAddress.road,
              houseNo: activeSavedAddress.houseNo,
              pincode: activeSavedAddress.pincode,
              contactName: activeSavedAddress.contactName,
              receiverPhone: activeSavedAddress.receiverPhone,
            }
          : {}),
        formattedAddress: customerAddress.trim(),
        latitude: customerCoordinates.latitude,
        longitude: customerCoordinates.longitude,
      },
      latitude: customerCoordinates.latitude,
      longitude: customerCoordinates.longitude,
      scheduledDate: new Date().toISOString().split("T")[0],
      scheduledTime,
    };

    try {
      const response = await apiClient.post("/bookings/repair", payload, { timeout: 12000 });
      const createdBooking = response.data?.booking;
      const bookingId = String(createdBooking?.bookingId || createdBooking?._id || "");
      if (!response.data?.success || !bookingId || !createdBooking) {
        throw new Error(response.data?.message || "Server did not confirm the repair booking.");
      }
      useBookingStore.getState().setActiveBooking({ ...createdBooking, id: bookingId } as any);

      setIsSubmitting(false);
      onClose();
      setTimeout(() => {
        router.push(`/(customer)/track-booking/${bookingId}` as any);
      }, 200);
    } catch (err: any) {
      setIsSubmitting(false);
      Alert.alert(
        "Booking Failed",
        err?.response?.data?.message || err?.message || "Could not place repair booking. Please try again."
      );
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent={false} onRequestClose={onClose}>
      <View style={styles.container}>
        {/* Top Header */}
        <View style={styles.topHeader}>
          <View style={styles.headerTitleWrap}>
            <View style={styles.headerIconWrap}>
              <Smartphone size={20} color="#ffffff" />
            </View>
            <View>
              <Text style={styles.headerTitle}>Doorstep Mobile Repair</Text>
              <Text style={styles.headerSub}>60 Mins Service • 15 Days Spares Warranty</Text>
            </View>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} activeOpacity={0.7}>
            <X size={20} color="#334155" />
          </TouchableOpacity>
        </View>

        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Brand Horizontal Carousel */}
          <View style={styles.sectionContainer}>
            <Text style={styles.sectionHeading}>1. Select Mobile Brand</Text>
            {brandsLoading ? (
              <View style={{ paddingVertical: 12, flexDirection: "row", gap: 10 }}>
                {[0, 1, 2, 3].map((k) => (
                  <View
                    key={k}
                    style={{ width: 88, height: 84, borderRadius: 16, backgroundColor: "#e2e8f0" }}
                  />
                ))}
              </View>
            ) : brandsError ? (
              <View style={{ backgroundColor: "#fef2f2", borderWidth: 1, borderColor: "#fecaca", borderRadius: 12, padding: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                <Text style={{ color: "#991b1b", fontSize: 12, fontWeight: "700", flex: 1 }}>{brandsError}</Text>
                <TouchableOpacity onPress={() => void loadMobileBrands()} style={{ backgroundColor: "#dc2626", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 }}>
                  <Text style={{ color: "#ffffff", fontSize: 12, fontWeight: "800" }}>Retry</Text>
                </TouchableOpacity>
              </View>
            ) : brands.length === 0 ? (
              <View style={{ paddingVertical: 16, backgroundColor: "#f8fafc", borderRadius: 12, alignItems: "center" }}>
                <Text style={{ color: "#64748b", fontSize: 12, fontWeight: "600" }}>No mobile repair brands published yet.</Text>
              </View>
            ) : null}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.brandRow}>
              {brands.map((brand) => {
                const isSelected = brand.name === selectedBrandName;
                return (
                  <TouchableOpacity
                    key={brand.id || (brand as any).brandId || brand.name}
                    style={[styles.brandChip, isSelected && styles.brandChipSelected]}
                    onPress={() => handleBrandSelect(brand.name)}
                    activeOpacity={0.8}
                  >
                    <View style={styles.brandChipLogoBox}>
                      <SafeImage uri={brand.logoUrl} style={styles.brandChipLogo} resizeMode="contain" />
                    </View>
                    <Text style={[styles.brandChipName, isSelected && styles.brandChipNameSelected]} numberOfLines={1}>
                      {brand.name}
                    </Text>
                    {isSelected && (
                      <View style={styles.brandSelectedBadge}>
                        <Check size={10} color="#ffffff" />
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          {/* Popular Models Selectable Chips + Custom Model */}
          <View style={styles.sectionContainer}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionHeading}>2. Choose Your Model</Text>
              <Text style={styles.modelCountBadge}>
                {(activeBrand?.models?.length || 0)} Models
              </Text>
            </View>
            <View style={styles.modelsWrap}>
              {(activeBrand?.models || []).map((modelName: string, idx: number) => {
                const isSelected = !isCustomModel && selectedModel === modelName;
                const hasCustomPrice = (activeBrand?.modelPricing || []).some(
                  (mp) => mp.modelName.trim().toLowerCase() === modelName.trim().toLowerCase()
                );
                return (
                  <TouchableOpacity
                    key={idx}
                    style={[styles.modelChip, isSelected && styles.modelChipSelected]}
                    onPress={() => handleModelSelect(modelName)}
                    activeOpacity={0.7}
                  >
                    <Smartphone size={13} color={isSelected ? "#dc2626" : "#64748b"} />
                    <Text style={[styles.modelChipText, isSelected && styles.modelChipTextSelected]}>
                      {modelName}
                    </Text>
                    {hasCustomPrice ? (
                      <Text style={{ fontSize: 10, fontWeight: "800", color: isSelected ? "#dc2626" : "#16a34a" }}>
                        ₹
                      </Text>
                    ) : null}
                    {isSelected && <Check size={14} color="#dc2626" />}
                  </TouchableOpacity>
                );
              })}
              <TouchableOpacity
                style={[styles.modelChip, isCustomModel && styles.modelChipSelected]}
                onPress={() => setIsCustomModel(true)}
                activeOpacity={0.7}
              >
                <Smartphone size={13} color={isCustomModel ? "#dc2626" : "#64748b"} />
                <Text style={[styles.modelChipText, isCustomModel && styles.modelChipTextSelected]}>
                  + Other Model
                </Text>
              </TouchableOpacity>
            </View>
            {isCustomModel && (
              <View style={[styles.customInputWrap, { marginTop: 10 }]}>
                <Smartphone size={17} color="#64748b" style={styles.inputPrefixIcon} />
                <TextInput
                  style={[styles.customTextInput, { minHeight: 36 }]}
                  placeholder="Type your exact mobile model (e.g. Samsung A55 5G)"
                  placeholderTextColor="#94a3b8"
                  value={customModelInput}
                  onChangeText={setCustomModelInput}
                />
              </View>
            )}
          </View>

          {/* Common Repairs & Pricing Checkboxes (Dynamic per Model) */}
          <View style={styles.sectionContainer}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionHeading}>
                3. Select Repair Issues{effectiveModelName ? ` • ${effectiveModelName}` : ""}
              </Text>
              <Text style={styles.multiSelectNotice}>Model-wise rates</Text>
            </View>

            <View style={styles.repairsGrid}>
              {displayedRepairs.map((repair: any, idx: number) => {
                const isChecked = selectedIssues.includes(repair.name);
                return (
                  <TouchableOpacity
                    key={idx}
                    style={[styles.repairCard, isChecked && styles.repairCardChecked]}
                    onPress={() => handleToggleIssue(repair.name)}
                    activeOpacity={0.8}
                  >
                    <View style={styles.repairCardLeft}>
                      {isChecked ? (
                        <CheckSquare size={20} color="#dc2626" />
                      ) : (
                        <Square size={20} color="#94a3b8" />
                      )}
                      <View style={{ flex: 1, marginLeft: 10 }}>
                        <Text style={[styles.repairCardName, isChecked && styles.repairCardNameChecked]}>
                          {repair.name}
                        </Text>
                        <Text style={styles.repairCardWarranty}>
                          {repair.description || "✓ 100% Genuine Spares • 15D Warranty"}
                        </Text>
                      </View>
                    </View>
                    <View style={[styles.repairPricePill, isChecked && styles.repairPricePillChecked]}>
                      <Text style={[styles.repairPriceText, isChecked && styles.repairPriceTextChecked]}>
                        ₹{repair.price}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* Custom Issue Input Field */}
          <View style={styles.sectionContainer}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionHeading}>4. Custom Issue / Problem Details</Text>
              <Text style={styles.optionalBadge}>Optional</Text>
            </View>
            <View style={styles.customInputWrap}>
              <Wrench size={18} color="#64748b" style={styles.inputPrefixIcon} />
              <TextInput
                style={styles.customTextInput}
                placeholder="Other Issue / Describe your mobile problem (Optional)"
                placeholderTextColor="#94a3b8"
                value={customProblem}
                onChangeText={setCustomProblem}
                multiline={true}
                numberOfLines={2}
              />
            </View>
            <Text style={styles.inputHelperText}>
              Need water damage repair, volume button fix, or diagnostics? Describe it here.
            </Text>
          </View>

          {/* Doorstep Address Bar */}
          <View style={styles.sectionContainer}>
            <Text style={styles.sectionHeading}>5. Doorstep Service Location</Text>
            <TouchableOpacity onPress={handleDetectLocation} style={styles.addressBox}>
              <Crosshair size={18} color="#dc2626" />
              <Text style={styles.inputHelperText}>Use current GPS coordinates</Text>
            </TouchableOpacity>
            <View style={styles.addressBox}>
              <MapPin size={18} color="#dc2626" />
              <TextInput
                style={styles.addressInput}
                value={customerAddress}
                onChangeText={(value) => {
                  setCustomerAddress(value);
                  setCustomerCoordinates(null);
                }}
                placeholder="Enter doorstep delivery address (House No, Street, Landmark)"
                placeholderTextColor="#94a3b8"
              />
            </View>
          </View>

          {/* Time Slot & Payment Method */}
          <View style={styles.sectionContainer}>
            <Text style={styles.sectionHeading}>6. Visit Slot & Payment Method</Text>
            <View style={{ flexDirection: "row", gap: 8, marginBottom: 10 }}>
              {["Within 60 Minutes", "Today 2-5 PM", "Tomorrow 10 AM"].map((slot) => (
                <TouchableOpacity
                  key={slot}
                  onPress={() => setScheduledTime(slot)}
                  style={{
                    flex: 1,
                    paddingVertical: 8,
                    paddingHorizontal: 6,
                    borderRadius: 10,
                    borderWidth: 1.5,
                    borderColor: scheduledTime === slot ? "#dc2626" : "#e2e8f0",
                    backgroundColor: scheduledTime === slot ? "#fef2f2" : "#f8fafc",
                    alignItems: "center",
                  }}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: "700",
                      color: scheduledTime === slot ? "#dc2626" : "#475569",
                    }}
                    numberOfLines={1}
                  >
                    {slot}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={{ flexDirection: "row", gap: 10 }}>
              <TouchableOpacity
                onPress={() => setPaymentMethod("CASH_AFTER_SERVICE")}
                style={{
                  flex: 1,
                  paddingVertical: 11,
                  paddingHorizontal: 10,
                  borderRadius: 12,
                  borderWidth: 1.5,
                  borderColor: paymentMethod === "CASH_AFTER_SERVICE" ? "#16a34a" : "#e2e8f0",
                  backgroundColor: paymentMethod === "CASH_AFTER_SERVICE" ? "#f0fdf4" : "#f8fafc",
                  alignItems: "center",
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: "800",
                    color: paymentMethod === "CASH_AFTER_SERVICE" ? "#15803d" : "#475569",
                  }}
                >
                  Pay After Service (Cash)
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setPaymentMethod("UPI")}
                style={{
                  flex: 1,
                  paddingVertical: 11,
                  paddingHorizontal: 10,
                  borderRadius: 12,
                  borderWidth: 1.5,
                  borderColor: paymentMethod === "UPI" ? "#dc2626" : "#e2e8f0",
                  backgroundColor: paymentMethod === "UPI" ? "#fef2f2" : "#f8fafc",
                  alignItems: "center",
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: "800",
                    color: paymentMethod === "UPI" ? "#dc2626" : "#475569",
                  }}
                >
                  Pay via UPI / QR
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Pickup -> Partner Repair Shop -> Safe Return Flow */}
          <View style={{ marginHorizontal: 16, marginBottom: 14, backgroundColor: "#f0fdf4", borderRadius: 14, padding: 12, borderWidth: 1, borderColor: "#bbf7d0" }}>
            <Text style={{ fontSize: 12, fontWeight: "800", color: "#15803d", marginBottom: 4 }}>
              Pickup & Partner Repair Shop Flow
            </Text>
            <Text style={{ fontSize: 11, color: "#166534", fontWeight: "600", lineHeight: 17 }}>
              1. Delivery partner picks up phone from your doorstep (OTP verified){"\n"}
              2. Repaired cleanly at our linked Partner Repair Shop{"\n"}
              3. Delivery partner brings the repaired phone back to your doorstep
            </Text>
          </View>

          {/* Trust Guarantees */}
          <View style={styles.guaranteeRow}>
            <View style={styles.guaranteeCard}>
              <Award size={18} color="#16a34a" />
              <Text style={styles.guaranteeCardTitle}>100% Genuine</Text>
              <Text style={styles.guaranteeCardSub}>Original Spares</Text>
            </View>
            <View style={styles.guaranteeCard}>
              <ShieldCheck size={18} color="#0284c7" />
              <Text style={styles.guaranteeCardTitle}>15 Days</Text>
              <Text style={styles.guaranteeCardSub}>Full Warranty</Text>
            </View>
            <View style={styles.guaranteeCard}>
              <Clock size={18} color="#ea580c" />
              <Text style={styles.guaranteeCardTitle}>60 Mins</Text>
              <Text style={styles.guaranteeCardSub}>Doorstep Repair</Text>
            </View>
          </View>
        </ScrollView>

        {/* Sticky Bottom Bar with Safe Area Insets Protection */}
        <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={styles.bottomPriceCol}>
            <Text style={styles.bottomPriceLabel}>Total Estimated Price</Text>
            <View style={styles.bottomPriceRow}>
              <Text style={styles.bottomPriceVal}>₹{totalAmount}</Text>
              <Text style={styles.taxInclusiveText}>incl. all taxes & doorstep visit</Text>
            </View>
          </View>

          <TouchableOpacity
            style={[styles.bookBtn, isSubmitting && styles.bookBtnDisabled]}
            onPress={handleBookRepair}
            disabled={isSubmitting}
            activeOpacity={0.85}
          >
            {isSubmitting ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <>
                <Sparkles size={16} color="#ffffff" style={{ marginRight: 6 }} />
                <Text style={styles.bookBtnText}>Book Pickup & Repair</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const { width } = Dimensions.get("window");

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#ffffff",
  },
  topHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 54,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
    backgroundColor: "#ffffff",
  },
  headerTitleWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  headerIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: "#dc2626",
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#0f172a",
  },
  headerSub: {
    fontSize: 11,
    fontWeight: "600",
    color: "#64748b",
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#f8fafc",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 24,
  },
  sectionContainer: {
    marginBottom: 20,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  sectionHeading: {
    fontSize: 15,
    fontWeight: "800",
    color: "#0f172a",
    marginBottom: 10,
  },
  modelCountBadge: {
    fontSize: 12,
    fontWeight: "700",
    color: "#dc2626",
    backgroundColor: "#fef2f2",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  multiSelectNotice: {
    fontSize: 12,
    fontWeight: "600",
    color: "#16a34a",
  },
  optionalBadge: {
    fontSize: 11,
    fontWeight: "600",
    color: "#64748b",
    backgroundColor: "#f1f5f9",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  brandRow: {
    gap: 10,
    paddingVertical: 4,
  },
  brandChip: {
    alignItems: "center",
    width: 76,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    backgroundColor: "#ffffff",
    position: "relative",
  },
  brandChipSelected: {
    borderColor: "#dc2626",
    backgroundColor: "#fef2f2",
  },
  brandChipLogoBox: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: "#f8fafc",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 6,
    padding: 4,
  },
  brandChipLogo: {
    width: "100%",
    height: "100%",
  },
  brandChipName: {
    fontSize: 11,
    fontWeight: "700",
    color: "#334155",
    textAlign: "center",
  },
  brandChipNameSelected: {
    color: "#dc2626",
    fontWeight: "800",
  },
  brandSelectedBadge: {
    position: "absolute",
    top: -4,
    right: -4,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: "#dc2626",
    alignItems: "center",
    justifyContent: "center",
  },
  modelsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  modelChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    backgroundColor: "#f8fafc",
  },
  modelChipSelected: {
    backgroundColor: "#fef2f2",
    borderColor: "#dc2626",
    borderWidth: 1.5,
  },
  modelChipText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#334155",
  },
  modelChipTextSelected: {
    color: "#dc2626",
    fontWeight: "700",
  },
  repairsGrid: {
    gap: 10,
  },
  repairCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    backgroundColor: "#ffffff",
  },
  repairCardChecked: {
    borderColor: "#dc2626",
    backgroundColor: "#fef2f2",
    borderWidth: 1.5,
  },
  repairCardLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  repairCardName: {
    fontSize: 13,
    fontWeight: "700",
    color: "#1e293b",
  },
  repairCardNameChecked: {
    color: "#0f172a",
    fontWeight: "800",
  },
  repairCardWarranty: {
    fontSize: 11,
    color: "#16a34a",
    marginTop: 2,
    fontWeight: "600",
  },
  repairPricePill: {
    backgroundColor: "#f1f5f9",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  repairPricePillChecked: {
    backgroundColor: "#fee2e2",
  },
  repairPriceText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0f172a",
  },
  repairPriceTextChecked: {
    color: "#dc2626",
  },
  customInputWrap: {
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  inputPrefixIcon: {
    marginRight: 8,
    marginTop: 2,
  },
  customTextInput: {
    flex: 1,
    fontSize: 13,
    color: "#0f172a",
    paddingVertical: 0,
    minHeight: 40,
    textAlignVertical: "top",
  },
  inputHelperText: {
    fontSize: 11,
    color: "#64748b",
    marginTop: 6,
    marginLeft: 4,
  },
  addressBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  addressInput: {
    flex: 1,
    fontSize: 13,
    color: "#0f172a",
    paddingVertical: 0,
  },
  guaranteeRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 10,
  },
  guaranteeCard: {
    flex: 1,
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 12,
    alignItems: "center",
    paddingVertical: 10,
    paddingHorizontal: 4,
  },
  guaranteeCardTitle: {
    fontSize: 11,
    fontWeight: "800",
    color: "#0f172a",
    marginTop: 4,
  },
  guaranteeCardSub: {
    fontSize: 10,
    fontWeight: "600",
    color: "#64748b",
    marginTop: 1,
  },
  bottomBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#ffffff",
    borderTopWidth: 1,
    borderTopColor: "#e2e8f0",
    paddingHorizontal: 16,
    paddingTop: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 8,
  },
  bottomPriceCol: {
    flex: 1,
  },
  bottomPriceLabel: {
    fontSize: 11,
    fontWeight: "600",
    color: "#64748b",
  },
  bottomPriceRow: {
    marginTop: 2,
  },
  bottomPriceVal: {
    fontSize: 20,
    fontWeight: "900",
    color: "#0f172a",
  },
  taxInclusiveText: {
    fontSize: 10,
    color: "#16a34a",
    fontWeight: "600",
  },
  bookBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#dc2626",
    paddingVertical: 13,
    paddingHorizontal: 18,
    borderRadius: 14,
    shadowColor: "#dc2626",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
  },
  bookBtnDisabled: {
    opacity: 0.6,
  },
  bookBtnText: {
    fontSize: 14,
    fontWeight: "800",
    color: "#ffffff",
  },
});
