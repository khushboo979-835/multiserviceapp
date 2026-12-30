import React, { useState, useMemo, useEffect } from "react";
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  TextInput,
  ScrollView,
  StyleSheet,
  Dimensions,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  X,
  Search,
  Clock,
  Sparkles,
  Smartphone,
  Scissors,
  Check,
  ChevronRight,
  ShieldCheck,
  Wrench,
} from "lucide-react-native";
import SafeImage from "../common/SafeImage";
import {
  CatalogServiceItem,
  filterLiveServicesByCategory,
  isBeautyServiceText,
  isWomenBeautyText,
  isMobileRepairText,
} from "../../api/catalog";

const { width } = Dimensions.get("window");

export interface ServiceSubListDrillDownProps {
  visible: boolean;
  onClose: () => void;
  initialCategory?: "Beauty Parlour" | "Mobile Repair" | "Home Repair" | string;
  initialSubCategory?: "Men's Grooming" | "Women's Beauty Services" | "Doorstep Mobile Repair" | string;
  customServices?: Array<{
    id: string;
    name: string;
    basePrice: number;
    description?: string;
    imageUrl?: string;
  }>;
  liveServices?: CatalogServiceItem[];
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onBookService: (service: {
    serviceName: string;
    category: string;
    subCategory: string;
    price: number;
    duration: string;
    imageUrl: string;
    description: string;
    selectedBrand?: string;
  }) => void;
}

export default function ServiceSubListDrillDown({
  visible,
  onClose,
  initialCategory = "Beauty Parlour",
  initialSubCategory = "Men's Grooming",
  customServices,
  liveServices = [],
  loading = false,
  error = null,
  onRetry,
  onBookService,
}: ServiceSubListDrillDownProps) {
  const insets = useSafeAreaInsets();
  // Category state
  const combined = `${initialCategory} ${initialSubCategory}`.toLowerCase();

  const isBeauty = isBeautyServiceText(combined);
  const isWomenPreferred = isWomenBeautyText(combined);
  const isMobile = isMobileRepairText(combined);

  const [activeTab, setActiveTab] = useState<"MEN" | "WOMEN">(
    isWomenPreferred ? "WOMEN" : "MEN"
  );
  const [selectedBrand, setSelectedBrand] = useState<string>("All Brands");
  const [searchQuery, setSearchQuery] = useState<string>("");

  useEffect(() => {
    if (visible) {
      setActiveTab(isWomenPreferred ? "WOMEN" : "MEN");
      setSearchQuery("");
    }
  }, [visible, isWomenPreferred, initialCategory]);

  const menCount = useMemo(
    () =>
      isBeauty
        ? filterLiveServicesByCategory(liveServices, initialCategory, "Men's Grooming").length
        : 0,
    [isBeauty, liveServices, initialCategory]
  );

  const womenCount = useMemo(
    () =>
      isBeauty
        ? filterLiveServicesByCategory(liveServices, initialCategory, "Women's Beauty Services").length
        : 0,
    [isBeauty, liveServices, initialCategory]
  );

  // Determine active catalog strictly from live backend services (zero static fallbacks)
  const activeCatalog: CatalogServiceItem[] = useMemo(() => {
    let list: CatalogServiceItem[] = [];

    if (Array.isArray(liveServices) && liveServices.length > 0) {
      const subQuery = isBeauty
        ? activeTab === "MEN"
          ? "Men's Grooming"
          : "Women's Beauty Services"
        : isMobile
        ? "Doorstep Mobile Repair"
        : "";
      list = filterLiveServicesByCategory(liveServices, initialCategory, subQuery);
    }
    if (list.length === 0 && Array.isArray(customServices) && customServices.length > 0) {
      list = customServices.map((cs) => ({
        id: cs.id,
        serviceName: cs.name,
        category: initialCategory || "General",
        subCategory: initialSubCategory || "Standard",
        price: Number(cs.basePrice || 0),
        duration: "45 Min",
        imageUrl: cs.imageUrl || "",
        description: cs.description || "Verified doorstep expert at transparent pricing.",
        rating: 4.9,
        isAvailable: true,
      }));
    }

    if (!searchQuery.trim()) return list;

    const query = searchQuery.toLowerCase().trim();
    return list.filter(
      (s: CatalogServiceItem) =>
        s.serviceName.toLowerCase().includes(query) ||
        s.description.toLowerCase().includes(query)
    );
  }, [isBeauty, isMobile, activeTab, initialCategory, initialSubCategory, searchQuery, liveServices, customServices]);

  const categoryHeaderTitle = useMemo(() => {
    if (isBeauty) {
      return activeTab === "MEN" ? "Men's Grooming Booking" : "Women's Beauty Booking";
    }
    if (isMobile) {
      return "Mobile Repair Booking";
    }
    return `${initialCategory} Booking`;
  }, [isBeauty, isMobile, activeTab, initialCategory]);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.modalOverlay}>
        <View
          style={[
            styles.modalContent,
            {
              flex: 1,
              marginTop: Math.max(insets.top, 6),
            },
          ]}
        >
          {/* Top Bar with Close button */}
          <View style={styles.topHandleBar}>
            <View style={styles.handleIndicator} />
            <TouchableOpacity onPress={onClose} style={styles.closeCircleBtn}>
              <X size={20} color="#334155" />
            </TouchableOpacity>
          </View>

          {/* Header Title & Subtitle */}
          <View style={styles.headerTitleWrap}>
            <Text style={styles.headerCategoryTitle}>
              {isBeauty
                ? "Beauty Parlour & Salon Services"
                : isMobile
                ? "Doorstep Mobile Repair"
                : `${initialCategory} Services`}
            </Text>
            <Text style={styles.headerSubtitle}>
              {isBeauty
                ? "Doorstep salon & grooming experts with hygienic kits & upfront pricing"
                : isMobile
                ? "Doorstep certified technicians with genuine parts & upfront pricing"
                : "Doorstep verified experts at transparent upfront pricing"}
            </Text>
          </View>

          {/* Segmented Tab Bar for Beauty Parlour (Men vs Women) */}
          {isBeauty && (
            <View style={styles.segmentContainer}>
              <TouchableOpacity
                style={[styles.segmentBtn, activeTab === "MEN" && styles.segmentBtnActive]}
                onPress={() => setActiveTab("MEN")}
                activeOpacity={0.85}
              >
                <Scissors size={15} color={activeTab === "MEN" ? "#ffffff" : "#64748b"} />
                <Text
                  style={[
                    styles.segmentBtnText,
                    activeTab === "MEN" && styles.segmentBtnTextActive,
                  ]}
                >
                  Men's Grooming ({menCount})
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.segmentBtn, activeTab === "WOMEN" && styles.segmentBtnActive]}
                onPress={() => setActiveTab("WOMEN")}
                activeOpacity={0.85}
              >
                <Sparkles size={15} color={activeTab === "WOMEN" ? "#ffffff" : "#64748b"} />
                <Text
                  style={[
                    styles.segmentBtnText,
                    activeTab === "WOMEN" && styles.segmentBtnTextActive,
                  ]}
                >
                  Women's Beauty ({womenCount})
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Search Box */}
          <View style={styles.searchBox}>
            <Search size={18} color="#64748b" style={{ marginRight: 8 }} />
            <TextInput
              style={styles.searchInput}
              placeholder={
                isBeauty
                  ? `Search beauty services (e.g. Hair Cut, Facial, Detan)...`
                  : isMobile
                  ? `Search mobile repair services (e.g. Screen, Battery)...`
                  : `Search services...`
              }
              placeholderTextColor="#94a3b8"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery("")}>
                <X size={16} color="#64748b" />
              </TouchableOpacity>
            )}
          </View>

          {/* Consistent Light Theme Sub-Services List */}
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[
              styles.cardsScrollContent,
              { paddingBottom: Math.max(insets.bottom, 28) + 52 },
            ]}
          >
            {/* Card Container - Clean Light Card */}
            <View style={styles.blackCardContainer}>
              {/* Card Header Row: Title on Left, Green "Available" pill on Right */}
              <View style={styles.blackCardHeaderRow}>
                <Text style={styles.blackCardHeaderTitle}>
                  {categoryHeaderTitle}
                </Text>
                <View style={styles.availableBadge}>
                  <Text style={styles.availableBadgeText}>Available</Text>
                </View>
              </View>

              {/* Items in the Card */}
              {loading && activeCatalog.length === 0 ? (
                <View style={{ gap: 12 }}>
                  {[0, 1, 2, 3].map((idx) => (
                    <View
                      key={idx}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 12,
                        backgroundColor: "#ffffff",
                        padding: 12,
                        borderRadius: 14,
                      }}
                    >
                      <View style={{ width: 64, height: 64, borderRadius: 12, backgroundColor: "#e2e8f0" }} />
                      <View style={{ flex: 1, gap: 8 }}>
                        <View style={{ height: 14, width: "65%", borderRadius: 6, backgroundColor: "#e2e8f0" }} />
                        <View style={{ height: 12, width: "35%", borderRadius: 6, backgroundColor: "#e2e8f0" }} />
                      </View>
                    </View>
                  ))}
                </View>
              ) : error && activeCatalog.length === 0 ? (
                <View style={styles.emptyStateWrap}>
                  <Text style={[styles.emptyStateText, { color: "#b91c1c", fontWeight: "700", marginBottom: 10 }]}>
                    {error}
                  </Text>
                  {onRetry && (
                    <TouchableOpacity
                      onPress={onRetry}
                      style={{ backgroundColor: "#dc2626", paddingHorizontal: 18, paddingVertical: 10, borderRadius: 12 }}
                    >
                      <Text style={{ color: "#ffffff", fontWeight: "800", fontSize: 13 }}>Retry</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ) : activeCatalog.length === 0 ? (
                <View style={styles.emptyStateWrap}>
                  <Text style={styles.emptyStateText}>
                    {searchQuery.trim()
                      ? `No services found matching "${searchQuery}"`
                      : `No active services added in ${initialCategory} yet.`}
                  </Text>
                </View>
              ) : (
                activeCatalog.map((item, idx) => (
                  <View key={item.id} style={styles.serviceItemRowWrapper}>
                    {idx > 0 && <View style={styles.serviceDivider} />}

                    <View style={styles.serviceItemRow}>
                      {/* Left: Thumbnail Image with Rounded Corners */}
                      <SafeImage
                        uri={item.imageUrl}
                        style={styles.serviceThumbnail}
                        resizeMode="cover"
                      />

                      {/* Middle: Service Name, Green Bold Price, Duration */}
                      <View style={styles.serviceInfoCol}>
                        <Text style={styles.serviceNameText} numberOfLines={2}>
                          {item.serviceName}
                        </Text>
                        <Text style={styles.neonPriceText}>₹{item.price}</Text>
                        <View style={styles.durationRow}>
                          <Clock size={13} color="#64748b" style={{ marginRight: 4 }} />
                          <Text style={styles.durationText}>{item.duration}</Text>
                        </View>
                      </View>

                      {/* Right: Crisp Action Button [ Book Now ] */}
                      <TouchableOpacity
                        style={styles.whitePillBookBtn}
                        activeOpacity={0.85}
                        onPress={() => {
                          onClose();
                          onBookService({
                            serviceName: item.serviceName,
                            category: item.category,
                            subCategory: item.subCategory,
                            price: item.price,
                            duration: item.duration,
                            imageUrl: item.imageUrl,
                            description: item.description,
                            selectedBrand: isMobile ? selectedBrand : undefined,
                          });
                        }}
                      >
                        <Text style={styles.whitePillBookBtnText}>Book Now</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))
              )}
            </View>

            {/* Bottom Safe Spacing */}
            <View style={{ height: 40 }} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "flex-start",
  },
  modalContent: {
    flex: 1,
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  topHandleBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  handleIndicator: {
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#cbd5e1",
    alignSelf: "center",
    marginLeft: 32,
  },
  closeCircleBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitleWrap: {
    marginBottom: 12,
  },
  headerCategoryTitle: {
    color: "#0f172a",
    fontSize: 22,
    fontWeight: "800",
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    color: "#64748b",
    fontSize: 13,
    marginTop: 2,
  },
  segmentContainer: {
    flexDirection: "row",
    backgroundColor: "#f1f5f9",
    borderRadius: 14,
    padding: 4,
    marginBottom: 12,
    gap: 6,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  segmentBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
    borderRadius: 10,
    gap: 6,
  },
  segmentBtnActive: {
    backgroundColor: "#ef4444",
  },
  segmentBtnText: {
    color: "#64748b",
    fontSize: 13,
    fontWeight: "600",
  },
  segmentBtnTextActive: {
    color: "#ffffff",
    fontWeight: "800",
  },
  brandSelectorSection: {
    marginBottom: 12,
  },
  brandSelectorLabel: {
    color: "#475569",
    fontSize: 12,
    fontWeight: "600",
    marginBottom: 6,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  brandChipsScroll: {
    gap: 8,
    paddingRight: 10,
  },
  brandChip: {
    backgroundColor: "#f8fafc",
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  brandChipActive: {
    backgroundColor: "#ef4444",
    borderColor: "#ef4444",
  },
  brandChipText: {
    color: "#334155",
    fontSize: 13,
    fontWeight: "600",
  },
  brandChipTextActive: {
    color: "#ffffff",
    fontWeight: "800",
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f8fafc",
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    marginBottom: 12,
  },
  searchInput: {
    flex: 1,
    color: "#0f172a",
    fontSize: 14,
    paddingVertical: 0,
  },
  cardsScrollContent: {
    paddingBottom: 20,
  },

  /* Card Container - Unified Clean Light Theme */
  blackCardContainer: {
    backgroundColor: "#f8fafc",
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  blackCardHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
    marginBottom: 12,
  },
  blackCardHeaderTitle: {
    color: "#0f172a",
    fontSize: 18,
    fontWeight: "800",
    letterSpacing: -0.2,
    flex: 1,
  },
  availableBadge: {
    backgroundColor: "#dcfce7",
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#bbf7d0",
  },
  availableBadgeText: {
    color: "#15803d",
    fontSize: 12,
    fontWeight: "700",
  },
  serviceItemRowWrapper: {
    width: "100%",
  },
  serviceDivider: {
    height: 1,
    backgroundColor: "#e2e8f0",
    marginVertical: 14,
  },
  serviceItemRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  serviceThumbnail: {
    width: 72,
    height: 72,
    borderRadius: 14,
    backgroundColor: "#e2e8f0",
  },
  serviceInfoCol: {
    flex: 1,
    paddingHorizontal: 14,
    justifyContent: "center",
  },
  serviceNameText: {
    color: "#0f172a",
    fontSize: 15,
    fontWeight: "700",
    lineHeight: 20,
    marginBottom: 4,
  },
  neonPriceText: {
    color: "#16a34a",
    fontSize: 18,
    fontWeight: "900",
    letterSpacing: -0.4,
    marginBottom: 4,
  },
  durationRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  durationText: {
    color: "#64748b",
    fontSize: 12,
    fontWeight: "500",
  },
  whitePillBookBtn: {
    backgroundColor: "#ef4444",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    minWidth: 94,
  },
  whitePillBookBtnText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "800",
  },
  emptyStateWrap: {
    paddingVertical: 40,
    alignItems: "center",
  },
  emptyStateText: {
    color: "#64748b",
    fontSize: 14,
  },
});
