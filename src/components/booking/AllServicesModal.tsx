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
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  X,
  Search,
  Star,
  Clock,
  ChevronRight,
  Sparkles,
  Zap,
  Wind,
  Droplets,
  Scissors,
  Smartphone,
  Bug,
  Wrench,
  Cpu,
  Hammer,
} from "lucide-react-native";
import { Category, Subcategory } from "../../types";
import SafeImage from "../common/SafeImage";
import ServiceSubListDrillDown from "./ServiceSubListDrillDown";
import BrandRepairModal from "./BrandRepairModal";
import {
  CatalogServiceItem,
  filterLiveServicesByCategory,
  isBeautyServiceText,
  isMobileRepairText,
} from "../../api/catalog";

const { width } = Dimensions.get("window");
const CARD_WIDTH = (width - 52) / 2;

interface AllServicesModalProps {
  visible: boolean;
  onClose: () => void;
  categories: Category[];
  liveServices?: CatalogServiceItem[];
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  initialQuery?: string;
  onSelectService: (category: Category, subcategory: Subcategory) => void;
}

interface CityCategoryBox {
  id: string;
  title: string;
  subtitle: string;
  startsAt: number;
  serviceCountLabel: string;
  imageUrl: string;
  cardBg: string;
  cardBorder: string;
  orbBg: string;
  accentBg: string;
  accentColor: string;
  badgeText?: string;
  drillCategory: string;
  drillSubCategory: string;
  isMobileRepair?: boolean;
  dbCategory?: Category;
}

const getBoxTheme = (name: string) => {
  const norm = name.toLowerCase();
  if (norm.includes("mobile") || norm.includes("phone")) {
    return { cardBg: "#eff6ff", cardBorder: "#bfdbfe", orbBg: "#dbeafe", accentBg: "#dbeafe", accentColor: "#1d4ed8" };
  }
  if (norm.includes("women") || norm.includes("beauty") || norm.includes("parlour") || norm.includes("salon")) {
    return { cardBg: "#fdf2f8", cardBorder: "#fbcfe8", orbBg: "#fce7f3", accentBg: "#fce7f3", accentColor: "#be185d" };
  }
  if (norm.includes("ac") || norm.includes("air") || norm.includes("cool")) {
    return { cardBg: "#ecfeff", cardBorder: "#a5f3fc", orbBg: "#cffafe", accentBg: "#cffafe", accentColor: "#0e7490" };
  }
  if (norm.includes("elec")) {
    return { cardBg: "#fefce8", cardBorder: "#fef08a", orbBg: "#fef9c3", accentBg: "#fef9c3", accentColor: "#a16207" };
  }
  if (norm.includes("plumb")) {
    return { cardBg: "#f0fdf4", cardBorder: "#bbf7d0", orbBg: "#dcfce7", accentBg: "#dcfce7", accentColor: "#15803d" };
  }
  if (norm.includes("carpent")) {
    return { cardBg: "#fffbeb", cardBorder: "#fde68a", orbBg: "#fef3c7", accentBg: "#fef3c7", accentColor: "#b45309" };
  }
  if (norm.includes("clean")) {
    return { cardBg: "#f5f3ff", cardBorder: "#ddd6fe", orbBg: "#ede9fe", accentBg: "#ede9fe", accentColor: "#6d28d9" };
  }
  return { cardBg: "#fff7ed", cardBorder: "#fed7aa", orbBg: "#ffedd5", accentBg: "#ffedd5", accentColor: "#c2410c" };
};

const getBoxIcon = (id: string, color: string) => {
  switch (id) {
    case "box_beauty":
      return <Scissors size={15} color={color} />;
    case "box_mobile":
      return <Smartphone size={15} color={color} />;
    case "box_ac":
      return <Wind size={15} color={color} />;
    case "box_electrician":
      return <Zap size={15} color={color} />;
    case "box_plumber":
      return <Droplets size={15} color={color} />;
    case "box_carpenter":
      return <Hammer size={15} color={color} />;
    case "box_cleaning":
      return <Sparkles size={15} color={color} />;
    case "box_appliance":
      return <Cpu size={15} color={color} />;
    case "box_pest":
      return <Bug size={15} color={color} />;
    default:
      return <Wrench size={15} color={color} />;
  }
};

export default function AllServicesModal({
  visible,
  onClose,
  categories,
  liveServices = [],
  loading = false,
  error = null,
  onRetry,
  initialQuery = "",
  onSelectService,
}: AllServicesModalProps) {
  const insets = useSafeAreaInsets();
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [isMobileRepairOpen, setIsMobileRepairOpen] = useState(false);
  const [drillDownState, setDrillDownState] = useState<{
    visible: boolean;
    category: string;
    subCategory: string;
    parentCategory?: Category;
    parentSubcategory?: Subcategory;
    customServices?: Array<{
      id: string;
      name: string;
      basePrice: number;
      description?: string;
      imageUrl?: string;
    }>;
  } | null>(null);

  useEffect(() => {
    if (visible) {
      setSearchQuery(initialQuery || "");
    }
  }, [visible, initialQuery]);

  // Build category boxes dynamically ONLY from live MongoDB categories & services (zero static catalog fallback)
  const categoryBoxes = useMemo(() => {
    const boxes: CityCategoryBox[] = [];
    const seenKeys = new Set<string>();

    (categories || []).forEach((cat) => {
      const catNorm = cat.name.trim().toLowerCase();
      seenKeys.add(catNorm);
      const isBeauty = isBeautyServiceText(cat.name);
      const isMobile = isMobileRepairText(cat.name);
      const matchedServices = filterLiveServicesByCategory(liveServices, cat.name);
      const prices = matchedServices.map((m) => Number(m.price) || 0).filter((p) => p > 0);
      const subPrices = (cat.subcategories || []).map((s) => Number(s.basePrice) || 0).filter((p) => p > 0);
      const minPrice = prices.length > 0 ? Math.min(...prices) : subPrices.length > 0 ? Math.min(...subPrices) : 0;
      const count = matchedServices.length > 0 ? matchedServices.length : cat.subcategories?.length || 0;
      const theme = getBoxTheme(cat.name);
      const firstImg =
        cat.imageUrl && (cat.imageUrl.startsWith("http") || cat.imageUrl.startsWith("data:image"))
          ? cat.imageUrl
          : matchedServices.find((m) => Boolean(m.imageUrl))?.imageUrl || "";

      boxes.push({
        id: `db_${cat.id}`,
        title: cat.name,
        subtitle: cat.description || cat.subcategories?.[0]?.name || "Verified doorstep specialists",
        startsAt: minPrice,
        serviceCountLabel: `${count} Service${count === 1 ? "" : "s"}`,
        imageUrl: firstImg,
        ...theme,
        drillCategory: cat.name,
        drillSubCategory: isBeauty ? "Men's Grooming" : cat.subcategories?.[0]?.name || cat.name,
        isMobileRepair: isMobile,
        dbCategory: cat,
      });
    });

    // Include any live Service category not present as a top-level CategoryModel document
    const extraGroups = new Map<string, CatalogServiceItem[]>();
    (liveServices || []).forEach((svc) => {
      const catName = String(svc.category || "General").trim();
      const norm = catName.toLowerCase();
      if (seenKeys.has(norm)) return;
      if (!extraGroups.has(catName)) extraGroups.set(catName, []);
      extraGroups.get(catName)!.push(svc);
    });

    extraGroups.forEach((items, catName) => {
      const prices = items.map((m) => Number(m.price) || 0).filter((p) => p > 0);
      const minPrice = prices.length > 0 ? Math.min(...prices) : 0;
      const theme = getBoxTheme(catName);
      boxes.push({
        id: `svc_cat_${catName.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
        title: catName,
        subtitle: items[0]?.description || "Verified doorstep service",
        startsAt: minPrice,
        serviceCountLabel: `${items.length} Service${items.length === 1 ? "" : "s"}`,
        imageUrl: items.find((m) => Boolean(m.imageUrl))?.imageUrl || "",
        ...theme,
        drillCategory: catName,
        drillSubCategory: items[0]?.subCategory || catName,
        isMobileRepair: isMobileRepairText(catName),
      });
    });

    return boxes;
  }, [categories, liveServices]);

  // Search filter strictly across live sub-services
  const searchResults = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean);

    return (liveServices || []).filter((item) => {
      const hay = `${item.serviceName} ${item.category} ${item.subCategory} ${item.description}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
  }, [searchQuery, liveServices]);

  const handleBoxPress = (box: CityCategoryBox) => {
    if (box.isMobileRepair) {
      setIsMobileRepairOpen(true);
      return;
    }

    const matchedCat =
      box.dbCategory ||
      categories.find((c) => {
        const norm = `${c.name} ${c.slug || ""}`.toLowerCase();
        return norm.includes(box.drillCategory.toLowerCase().split(" ")[0]);
      }) ||
      categories[0];

    const fallbackCustom =
      box.dbCategory?.subcategories && box.dbCategory.subcategories.length > 0
        ? box.dbCategory.subcategories
        : Number(box.dbCategory?.basePrice || 0) > 0 && box.dbCategory
        ? [
            {
              id: box.dbCategory.id,
              name: box.dbCategory.name,
              basePrice: Number(box.dbCategory.basePrice),
              description: box.dbCategory.description || "Verified doorstep visit & service",
              imageUrl: box.dbCategory.imageUrl,
            },
          ]
        : undefined;

    setDrillDownState({
      visible: true,
      category: box.drillCategory,
      subCategory: box.drillSubCategory,
      parentCategory: matchedCat,
      parentSubcategory: matchedCat?.subcategories?.[0],
      customServices: fallbackCustom,
    });
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View
          style={[
            styles.modalCard,
            {
              flex: 1,
              marginTop: Math.max(insets.top, 12) + 8,
            },
          ]}
        >
          {/* Header */}
          <View style={styles.headerRow}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={styles.title}>City Services</Text>
              <Text style={styles.subtitle}>Choose a category to explore doorstep services</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <X size={20} color="#0f172a" />
            </TouchableOpacity>
          </View>

          {/* Search Input Bar */}
          <View style={styles.searchBar}>
            <Search size={18} color="#94a3b8" style={{ marginRight: 8 }} />
            <TextInput
              style={styles.searchInput}
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search salon, mobile repair, AC, electrician, pest..."
              placeholderTextColor="#94a3b8"
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery("")}>
                <X size={16} color="#64748b" />
              </TouchableOpacity>
            )}
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{
              paddingBottom: Math.max(insets.bottom, 24) + 20,
            }}
          >
            {searchQuery.trim().length > 0 ? (
              searchResults.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Sparkles size={36} color="#94a3b8" />
                  <Text style={styles.emptyTitle}>No matching services</Text>
                  <Text style={styles.emptySub}>Try "Hair Cut", "Screen", "AC", or "Pest Control"</Text>
                </View>
              ) : (
                searchResults.map((item) => (
                  <TouchableOpacity
                    key={item.id}
                    activeOpacity={0.88}
                    onPress={() => {
                      if (item.category === "Mobile Repair") {
                        setIsMobileRepairOpen(true);
                        return;
                      }
                      setDrillDownState({
                        visible: true,
                        category: item.category,
                        subCategory: item.subCategory,
                        parentCategory: categories[0],
                        parentSubcategory: categories[0]?.subcategories?.[0],
                      });
                    }}
                    style={styles.searchResultCard}
                  >
                    <SafeImage
                      uri={item.imageUrl}
                      style={styles.searchResultImg}
                      resizeMode="cover"
                    />
                    <View style={{ flex: 1, paddingHorizontal: 12 }}>
                      <Text style={styles.searchCatBadge}>{item.category}</Text>
                      <Text style={styles.searchResultTitle} numberOfLines={1}>
                        {item.serviceName}
                      </Text>
                      <View style={styles.searchMetaRow}>
                        <Star size={12} color="#f59e0b" fill="#f59e0b" />
                        <Text style={styles.searchMetaText}>4.9</Text>
                        <Clock size={12} color="#64748b" style={{ marginLeft: 8 }} />
                        <Text style={styles.searchMetaText}>{item.duration}</Text>
                      </View>
                    </View>
                    <View style={{ alignItems: "flex-end" }}>
                      <Text style={styles.searchPrice}>₹{item.price}</Text>
                      <View style={styles.miniBookPill}>
                        <Text style={styles.miniBookText}>Open</Text>
                        <ChevronRight size={12} color="#ffffff" />
                      </View>
                    </View>
                  </TouchableOpacity>
                ))
              )
            ) : loading && categoryBoxes.length === 0 ? (
              <View style={styles.gridContainer}>
                {[0, 1, 2, 3, 4, 5].map((k) => (
                  <View
                    key={k}
                    style={[
                      styles.categoryBoxCard,
                      { backgroundColor: "#f1f5f9", borderColor: "#e2e8f0" },
                    ]}
                  />
                ))}
              </View>
            ) : error && categoryBoxes.length === 0 ? (
              <View style={styles.emptyBox}>
                <Sparkles size={36} color="#ef4444" />
                <Text style={[styles.emptyTitle, { color: "#991b1b" }]}>Could not load services</Text>
                <Text style={styles.emptySub}>{error}</Text>
                {onRetry && (
                  <TouchableOpacity
                    onPress={onRetry}
                    style={{
                      marginTop: 12,
                      backgroundColor: "#dc2626",
                      paddingHorizontal: 18,
                      paddingVertical: 10,
                      borderRadius: 12,
                    }}
                  >
                    <Text style={{ color: "#ffffff", fontWeight: "800", fontSize: 13 }}>Retry</Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : categoryBoxes.length === 0 ? (
              <View style={styles.emptyBox}>
                <Sparkles size={36} color="#94a3b8" />
                <Text style={styles.emptyTitle}>No services published yet</Text>
                <Text style={styles.emptySub}>Services added from Admin will appear here automatically.</Text>
              </View>
            ) : (
              /* Home-Style 2-Column Pastel Box Cards with Clear Thumbnails */
              <View style={styles.gridContainer}>
                {categoryBoxes.map((box) => (
                  <TouchableOpacity
                    key={box.id}
                    activeOpacity={0.88}
                    onPress={() => handleBoxPress(box)}
                    style={[
                      styles.categoryBoxCard,
                      {
                        backgroundColor: box.cardBg,
                        borderColor: box.cardBorder,
                      },
                    ]}
                  >
                    <View style={[styles.boxCornerOrb, { backgroundColor: box.orbBg }]} />

                    <View style={styles.boxTopPillRow}>
                      <View style={[styles.boxPillBadge, { backgroundColor: box.accentBg }]}>
                        <Text style={[styles.boxPillText, { color: box.accentColor }]}>
                          {box.serviceCountLabel}
                        </Text>
                      </View>
                      <Text style={styles.boxPriceBadge}>₹{box.startsAt}+</Text>
                    </View>

                    <View style={styles.boxTextWrap}>
                      <Text style={styles.boxTitle} numberOfLines={1}>
                        {box.title}
                      </Text>
                      <Text style={styles.boxSubtitle} numberOfLines={2}>
                        {box.subtitle}
                      </Text>
                    </View>

                    <View style={styles.boxBottomRow}>
                      <View style={[styles.arrowCircle, { backgroundColor: box.accentColor }]}>
                        <ChevronRight size={15} color="#ffffff" />
                      </View>
                      <View style={styles.boxThumbFrame}>
                        <SafeImage
                          uri={box.imageUrl}
                          style={styles.boxThumbImage}
                          resizeMode="cover"
                        />
                      </View>
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </ScrollView>
        </View>
      </View>

      {/* Sub-Services Full-Height Sheet (Image 3 Dark Sheet + Working Book Now) */}
      {drillDownState && (
        <ServiceSubListDrillDown
          visible={drillDownState.visible}
          onClose={() => setDrillDownState(null)}
          initialCategory={drillDownState.category}
          initialSubCategory={drillDownState.subCategory}
          customServices={drillDownState.customServices}
          liveServices={liveServices}
          loading={loading}
          error={error}
          onRetry={onRetry}
          onBookService={(selectedSvc) => {
            const fallbackCat: Category = drillDownState.parentCategory ||
              categories[0] || {
                id: `cat_${selectedSvc.category.toLowerCase().replace(/\s+/g, "_")}`,
                name: selectedSvc.category,
                slug: selectedSvc.category.toLowerCase().replace(/\s+/g, "-"),
                imageUrl: selectedSvc.imageUrl,
                subcategories: [],
              };
            const fallbackSub: Subcategory = {
              id: `sub_${Date.now()}`,
              categoryId: fallbackCat.id,
              name: `${selectedSvc.serviceName}${
                selectedSvc.selectedBrand && selectedSvc.selectedBrand !== "All Brands"
                  ? ` (${selectedSvc.selectedBrand})`
                  : ""
              }`,
              slug: selectedSvc.serviceName.toLowerCase().replace(/\s+/g, "-"),
              description: `${selectedSvc.duration} • ${selectedSvc.description}`,
              basePrice: selectedSvc.price,
              imageUrl: selectedSvc.imageUrl,
              formConfig: {
                fields: [
                  {
                    id: "f_phone",
                    label: "Contact Phone Number",
                    type: "NUMBER",
                    placeholder: "10-digit mobile number",
                    validation: { required: true, min: 10 },
                  },
                  {
                    id: "service_address",
                    label: "Doorstep Service Address (Optional)",
                    type: "ADDRESS_GPS",
                    validation: { required: false },
                  },
                ],
              },
            };
            setDrillDownState(null);
            onClose();
            onSelectService(
              {
                ...fallbackCat,
                name: selectedSvc.category,
              },
              fallbackSub
            );
          }}
        />
      )}

      {/* Mobile Repair Modal moved cleanly inside City Services */}
      <BrandRepairModal
        visible={isMobileRepairOpen}
        initialBrand="Apple"
        onClose={() => {
          setIsMobileRepairOpen(false);
        }}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.45)",
    justifyContent: "flex-start",
  },
  modalCard: {
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 18,
    paddingTop: 18,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 14,
  },
  title: {
    fontSize: 22,
    fontWeight: "900",
    color: "#0f172a",
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 13,
    color: "#64748b",
    marginTop: 2,
  },
  closeBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#f1f5f9",
    borderRadius: 18,
  },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f8fafc",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 44,
    marginBottom: 16,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: "#0f172a",
    fontWeight: "600",
    paddingVertical: 0,
  },
  gridContainer: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 12,
  },
  categoryBoxCard: {
    width: CARD_WIDTH,
    borderRadius: 16,
    padding: 13,
    minHeight: 148,
    borderWidth: 1.5,
    overflow: "hidden",
    position: "relative",
    justifyContent: "space-between",
    shadowColor: "#0f172a",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  boxCornerOrb: {
    position: "absolute",
    right: -18,
    bottom: -18,
    width: 90,
    height: 90,
    borderRadius: 45,
    opacity: 0.8,
  },
  boxTopPillRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
    zIndex: 2,
  },
  boxPillBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 99,
  },
  boxPillText: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  boxPriceBadge: {
    fontSize: 11,
    fontWeight: "900",
    color: "#0f172a",
  },
  boxTextWrap: {
    marginBottom: 8,
    zIndex: 2,
  },
  boxTitle: {
    fontSize: 15,
    fontWeight: "900",
    color: "#0f172a",
  },
  boxSubtitle: {
    fontSize: 11,
    color: "#475569",
    fontWeight: "600",
    lineHeight: 15,
    marginTop: 2,
    minHeight: 30,
  },
  boxBottomRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    zIndex: 2,
  },
  arrowCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 4,
    elevation: 2,
  },
  boxThumbFrame: {
    width: 56,
    height: 56,
    borderRadius: 14,
    backgroundColor: "#ffffff",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderWidth: 1.5,
    borderColor: "#ffffff",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2,
  },
  boxThumbImage: {
    width: 56,
    height: 56,
  },
  searchResultCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f8fafc",
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    marginBottom: 10,
  },
  searchResultImg: {
    width: 56,
    height: 56,
    borderRadius: 12,
    backgroundColor: "#e2e8f0",
  },
  searchCatBadge: {
    fontSize: 10,
    fontWeight: "800",
    color: "#dc2626",
    textTransform: "uppercase",
  },
  searchResultTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: "#0f172a",
    marginTop: 2,
  },
  searchMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 4,
    gap: 4,
  },
  searchMetaText: {
    fontSize: 11,
    color: "#64748b",
    fontWeight: "600",
  },
  searchPrice: {
    fontSize: 16,
    fontWeight: "900",
    color: "#0f172a",
    marginBottom: 4,
  },
  miniBookPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#ef4444",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    gap: 2,
  },
  miniBookText: {
    fontSize: 11,
    fontWeight: "800",
    color: "#ffffff",
  },
  emptyBox: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 48,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: "#0f172a",
    marginTop: 10,
  },
  emptySub: {
    fontSize: 12,
    color: "#64748b",
    marginTop: 4,
    textAlign: "center",
  },
});
