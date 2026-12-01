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
  MEN_GROOMING_CATALOG,
  WOMEN_BEAUTY_CATALOG,
  MOBILE_REPAIR_CATALOG,
  OTHER_HOME_SERVICES_CATALOG,
  CatalogServiceItem,
} from "../../constants/servicesCatalogData";

const { width } = Dimensions.get("window");

const MOBILE_BRANDS = [
  "All Brands",
  "Apple",
  "Samsung",
  "Xiaomi / Redmi",
  "OnePlus",
  "Realme",
  "Vivo",
  "Oppo",
  "Motorola",
  "Other",
];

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
  onBookService,
}: ServiceSubListDrillDownProps) {
  const insets = useSafeAreaInsets();
  // Category state
  const combined = `${initialCategory} ${initialSubCategory}`.toLowerCase();

  const isBeauty =
    combined.includes("beauty") ||
    combined.includes("parlour") ||
    combined.includes("salon") ||
    combined.includes("groom") ||
    combined.includes("hair") ||
    combined.includes("cut") ||
    combined.includes("beard") ||
    combined.includes("facial") ||
    combined.includes("cleanup") ||
    combined.includes("detan") ||
    combined.includes("bleach") ||
    combined.includes("spa") ||
    combined.includes("massage") ||
    combined.includes("wax") ||
    combined.includes("makeup") ||
    combined.includes("bridal") ||
    combined.includes("threading") ||
    combined.includes("nail") ||
    combined.includes("manicure") ||
    combined.includes("pedicure");

  const isWomenPreferred =
    combined.includes("women") ||
    combined.includes("female") ||
    combined.includes("bridal") ||
    combined.includes("saree") ||
    combined.includes("wax") ||
    combined.includes("makeup") ||
    combined.includes("threading") ||
    combined.includes("mehndi");

  const isMobile =
    combined.includes("mobile") ||
    combined.includes("phone") ||
    combined.includes("screen") ||
    combined.includes("display") ||
    combined.includes("jack") ||
    combined.includes("battery");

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

  // Determine current active catalog list
  const activeCatalog: CatalogServiceItem[] = useMemo(() => {
    let list: CatalogServiceItem[] = [];

    if (isBeauty) {
      list = activeTab === "MEN" ? MEN_GROOMING_CATALOG : WOMEN_BEAUTY_CATALOG;
    } else if (isMobile) {
      list = MOBILE_REPAIR_CATALOG;
    } else {
      // Home repairs (AC, Electrician, Plumber, Cleaning, Appliance Repair, Pest Control, or Custom)
      const catNorm = combined;
      if (catNorm.includes("ac") || catNorm.includes("air") || catNorm.includes("cool")) {
        list = OTHER_HOME_SERVICES_CATALOG.filter((s: CatalogServiceItem) => s.category === "AC Repair");
      } else if (
        catNorm.includes("elec") ||
        catNorm.includes("zap") ||
        catNorm.includes("wire") ||
        catNorm.includes("switch")
      ) {
        list = OTHER_HOME_SERVICES_CATALOG.filter((s: CatalogServiceItem) => s.category === "Electrician");
      } else if (
        catNorm.includes("plumb") ||
        catNorm.includes("pipe") ||
        catNorm.includes("tap") ||
        catNorm.includes("water") ||
        catNorm.includes("drain")
      ) {
        list = OTHER_HOME_SERVICES_CATALOG.filter((s: CatalogServiceItem) => s.category === "Plumber");
      } else if (catNorm.includes("clean") || catNorm.includes("sanit") || catNorm.includes("maid")) {
        list = OTHER_HOME_SERVICES_CATALOG.filter((s: CatalogServiceItem) => s.category === "Cleaning");
      } else if (
        catNorm.includes("appliance") ||
        catNorm.includes("laptop") ||
        catNorm.includes("washing") ||
        catNorm.includes("fridge") ||
        catNorm.includes("refrigerator")
      ) {
        list = OTHER_HOME_SERVICES_CATALOG.filter((s: CatalogServiceItem) => s.category === "Appliance Repair");
      } else if (catNorm.includes("pest") || catNorm.includes("termite") || catNorm.includes("bug")) {
        list = OTHER_HOME_SERVICES_CATALOG.filter((s: CatalogServiceItem) => s.category === "Pest Control");
      } else if (Array.isArray(customServices) && customServices.length > 0) {
        list = customServices.map((cs) => ({
          id: cs.id,
          serviceName: cs.name,
          category: "Electrician",
          subCategory: "Home Repair",
          price: cs.basePrice || 299,
          duration: "45 Min",
          imageUrl: cs.imageUrl || "https://images.unsplash.com/photo-1581092160607-ee22621dd758?w=600&q=80",
          description: cs.description || "Verified doorstep expert at transparent pricing.",
          rating: 4.9,
          isAvailable: true,
        }));
      } else {
        list = OTHER_HOME_SERVICES_CATALOG;
      }
    }

    if (!searchQuery.trim()) return list;

    const query = searchQuery.toLowerCase().trim();
    return list.filter(
      (s: CatalogServiceItem) =>
        s.serviceName.toLowerCase().includes(query) ||
        s.description.toLowerCase().includes(query)
    );
  }, [isBeauty, isMobile, activeTab, combined, searchQuery]);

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
              marginTop: Math.max(insets.top, 12) + 8,
            },
          ]}
        >
          {/* Top Bar with Close button */}
          <View style={styles.topHandleBar}>
            <View style={styles.handleIndicator} />
            <TouchableOpacity onPress={onClose} style={styles.closeCircleBtn}>
              <X size={20} color="#0f172a" />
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
                ? "Doorstep certified salon & parlour artists with hygienic single-use kits"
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
                <Scissors size={15} color={activeTab === "MEN" ? "#ffffff" : "#475569"} />
                <Text
                  style={[
                    styles.segmentBtnText,
                    activeTab === "MEN" && styles.segmentBtnTextActive,
                  ]}
                >
                  Men's Grooming (15)
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.segmentBtn, activeTab === "WOMEN" && styles.segmentBtnActive]}
                onPress={() => setActiveTab("WOMEN")}
                activeOpacity={0.85}
              >
                <Sparkles size={15} color={activeTab === "WOMEN" ? "#ffffff" : "#475569"} />
                <Text
                  style={[
                    styles.segmentBtnText,
                    activeTab === "WOMEN" && styles.segmentBtnTextActive,
                  ]}
                >
                  Women's Beauty (24)
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Brand Selector Chips for Mobile Repair */}
          {isMobile && (
            <View style={styles.brandSelectorSection}>
              <Text style={styles.brandSelectorLabel}>Select Smartphone Brand:</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.brandChipsScroll}
              >
                {MOBILE_BRANDS.map((brand) => (
                  <TouchableOpacity
                    key={brand}
                    onPress={() => setSelectedBrand(brand)}
                    style={[
                      styles.brandChip,
                      selectedBrand === brand && styles.brandChipActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.brandChipText,
                        selectedBrand === brand && styles.brandChipTextActive,
                      ]}
                    >
                      {brand}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}

          {/* Search Box */}
          <View style={styles.searchBox}>
            <Search size={18} color="#94a3b8" style={{ marginRight: 8 }} />
            <TextInput
              style={styles.searchInput}
              placeholder={
                isBeauty
                  ? `Search ${activeCatalog.length} beauty services (e.g. Hair Cut, Facial, Detan)...`
                  : isMobile
                  ? `Search ${activeCatalog.length} mobile repair services (e.g. Screen, Battery, Jack)...`
                  : `Search ${activeCatalog.length} services...`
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

          {/* Light Theme Sub-Services List */}
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[
              styles.cardsScrollContent,
              { paddingBottom: Math.max(insets.bottom, 28) + 20 },
            ]}
          >
            {/* Dark Card Container (Screenshot 6) */}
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
              {activeCatalog.length === 0 ? (
                <View style={styles.emptyStateWrap}>
                  <Text style={styles.emptyStateText}>No services found matching "{searchQuery}"</Text>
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

                      {/* Middle: Service Name, Neon Green Bold Price, Duration */}
                      <View style={styles.serviceInfoCol}>
                        <Text style={styles.serviceNameText} numberOfLines={2}>
                          {item.serviceName}
                        </Text>
                        <Text style={styles.neonPriceText}>₹{item.price}</Text>
                        <View style={styles.durationRow}>
                          <Clock size={13} color="#a1a1aa" style={{ marginRight: 4 }} />
                          <Text style={styles.durationText}>{item.duration}</Text>
                        </View>
                      </View>

                      {/* Right: Crisp White Pill Button [ Book Now ] with Black Text */}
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
    backgroundColor: "rgba(15, 23, 42, 0.45)",
    justifyContent: "flex-start",
  },
  modalContent: {
    flex: 1,
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  topHandleBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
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
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitleWrap: {
    marginBottom: 14,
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
    marginBottom: 14,
    gap: 6,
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
    backgroundColor: "#dc2626",
  },
  segmentBtnText: {
    color: "#475569",
    fontSize: 13,
    fontWeight: "600",
  },
  segmentBtnTextActive: {
    color: "#ffffff",
    fontWeight: "800",
  },
  brandSelectorSection: {
    marginBottom: 14,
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
    backgroundColor: "#fef2f2",
    borderColor: "#dc2626",
  },
  brandChipText: {
    color: "#475569",
    fontSize: 13,
    fontWeight: "600",
  },
  brandChipTextActive: {
    color: "#dc2626",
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
    marginBottom: 14,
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

  /* Card Container - Light Modern Theme */
  blackCardContainer: {
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: "#f1f5f9",
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.08,
        shadowRadius: 8,
      },
      android: {
        elevation: 3,
      },
    }),
  },
  blackCardHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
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
    backgroundColor: "#ecfdf5",
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#a7f3d0",
  },
  availableBadgeText: {
    color: "#059669",
    fontSize: 12,
    fontWeight: "700",
  },
  serviceItemRowWrapper: {
    width: "100%",
  },
  serviceDivider: {
    height: 1,
    backgroundColor: "#f1f5f9",
    marginVertical: 14,
  },
  serviceItemRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  serviceThumbnail: {
    width: 76,
    height: 76,
    borderRadius: 14,
    backgroundColor: "#f1f5f9",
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
    color: "#dc2626",
    fontSize: 20,
    fontWeight: "900",
    letterSpacing: -0.5,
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
    backgroundColor: "#dc2626",
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    minWidth: 96,
    ...Platform.select({
      ios: {
        shadowColor: "#dc2626",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.25,
        shadowRadius: 4,
      },
      android: {
        elevation: 3,
      },
    }),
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
    color: "#94a3b8",
    fontSize: 14,
  },
});
