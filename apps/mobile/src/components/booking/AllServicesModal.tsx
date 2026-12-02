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
  MEN_GROOMING_CATALOG,
  WOMEN_BEAUTY_CATALOG,
  MOBILE_REPAIR_CATALOG,
  OTHER_HOME_SERVICES_CATALOG,
} from "../../constants/servicesCatalogData";

const { width } = Dimensions.get("window");
const CARD_WIDTH = (width - 52) / 2;

interface AllServicesModalProps {
  visible: boolean;
  onClose: () => void;
  categories: Category[];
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
  accentBg: string;
  accentColor: string;
  badgeText?: string;
  drillCategory: string;
  drillSubCategory: string;
  isMobileRepair?: boolean;
  dbCategory?: Category;
}

const CORE_CITY_BOXES: CityCategoryBox[] = [
  {
    id: "box_mobile",
    title: "Mobile Repair",
    subtitle: "Apple, Samsung, Redmi, OnePlus & 18 Fixes",
    startsAt: 150,
    serviceCountLabel: `${MOBILE_REPAIR_CATALOG.length} Services`,
    imageUrl: "https://images.unsplash.com/photo-1598327105666-5b89351aff97?w=500&q=80",
    accentBg: "#eff6ff",
    accentColor: "#2563eb",
    badgeText: "6 Brands • 60m",
    drillCategory: "Mobile Repair",
    drillSubCategory: "Doorstep Mobile Repair",
    isMobileRepair: true,
  },
  {
    id: "box_beauty",
    title: "Beauty Parlour",
    subtitle: "Men's Grooming (15) & Women's Beauty (24)",
    startsAt: 80,
    serviceCountLabel: `${MEN_GROOMING_CATALOG.length + WOMEN_BEAUTY_CATALOG.length} Services`,
    imageUrl: "https://images.unsplash.com/photo-1560066984-138dadb4c035?w=500&q=80",
    accentBg: "#fdf2f8",
    accentColor: "#db2777",
    badgeText: "Salon at Home",
    drillCategory: "Beauty Parlour",
    drillSubCategory: "Men's Grooming",
  },
  {
    id: "box_ac",
    title: "AC Repair & Service",
    subtitle: "Jet Cleaning, Gas Refill & Installation",
    startsAt: 399,
    serviceCountLabel: "3 Services",
    imageUrl: "https://images.unsplash.com/photo-1621905251189-08b45d6a269e?w=500&q=80",
    accentBg: "#ecfeff",
    accentColor: "#0891b2",
    drillCategory: "AC Repair",
    drillSubCategory: "Home Repair",
  },
  {
    id: "box_electrician",
    title: "Electrician",
    subtitle: "Wiring, Fan, MCB & Switchboard",
    startsAt: 149,
    serviceCountLabel: "3 Services",
    imageUrl: "https://images.unsplash.com/photo-1621905252507-b35492cc74b4?w=500&q=80",
    accentBg: "#fefce8",
    accentColor: "#ca8a04",
    drillCategory: "Electrician",
    drillSubCategory: "Home Repair",
  },
  {
    id: "box_plumber",
    title: "Plumber",
    subtitle: "Leakage, Tap, Drain & RO Fix",
    startsAt: 149,
    serviceCountLabel: "3 Services",
    imageUrl: "https://images.unsplash.com/photo-1585704032915-c3400ca199e7?w=500&q=80",
    accentBg: "#f0fdf4",
    accentColor: "#16a34a",
    drillCategory: "Plumber",
    drillSubCategory: "Home Repair",
  },
  {
    id: "box_carpenter",
    title: "Carpenter",
    subtitle: "Door Lock, Furniture & Wall Drill",
    startsAt: 149,
    serviceCountLabel: "3 Services",
    imageUrl: "https://images.unsplash.com/photo-1504148455328-c376907d081c?w=500&q=80",
    accentBg: "#fef3c7",
    accentColor: "#b45309",
    drillCategory: "Carpenter",
    drillSubCategory: "Home Repair",
  },
  {
    id: "box_cleaning",
    title: "Home Cleaning",
    subtitle: "Full Home, Kitchen & Bathroom",
    startsAt: 499,
    serviceCountLabel: "3 Services",
    imageUrl: "https://images.unsplash.com/photo-1581578731548-c64695cc6952?w=500&q=80",
    accentBg: "#f5f3ff",
    accentColor: "#7c3aed",
    drillCategory: "Cleaning",
    drillSubCategory: "Home Repair",
  },
  {
    id: "box_appliance",
    title: "Appliance Repair",
    subtitle: "Laptop, Washing Machine & Fridge",
    startsAt: 349,
    serviceCountLabel: "3 Services",
    imageUrl: "https://images.unsplash.com/photo-1626806787461-102c1bfaaea1?w=500&q=80",
    accentBg: "#fff7ed",
    accentColor: "#ea580c",
    drillCategory: "Appliance Repair",
    drillSubCategory: "Home Repair",
  },
];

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

  // Merge core Urban-Company style boxes + any extra DB categories not already represented
  const categoryBoxes = useMemo(() => {
    const coreKeywords = [
      "beauty",
      "parlour",
      "salon",
      "mobile",
      "phone",
      "ac",
      "air",
      "elec",
      "plumb",
      "carpent",
      "wood",
      "clean",
      "appliance",
      "laptop",
      "washing",
      "fridge",
      "refrigerator",
    ];

    const extraBoxes: CityCategoryBox[] = [];
    (categories || []).forEach((cat) => {
      const norm = `${cat.name} ${cat.slug || ""}`.toLowerCase();
      if (coreKeywords.some((k) => norm.includes(k))) return;
      const firstSub = cat.subcategories?.[0];
      extraBoxes.push({
        id: `db_${cat.id}`,
        title: cat.name,
        subtitle: firstSub?.name || "Verified doorstep specialists",
        startsAt: firstSub?.basePrice || 249,
        serviceCountLabel: `${cat.subcategories?.length || 1} Services`,
        imageUrl:
          cat.imageUrl && cat.imageUrl.startsWith("http")
            ? cat.imageUrl
            : "https://images.unsplash.com/photo-1581092160607-ee22621dd758?w=500&q=80",
        accentBg: "#f8fafc",
        accentColor: "#dc2626",
        drillCategory: cat.name,
        drillSubCategory: firstSub?.name || cat.name,
        dbCategory: cat,
      });
    });

    return [...CORE_CITY_BOXES, ...extraBoxes];
  }, [categories]);

  // Search filter across all catalog items when typing in Search
  const searchResults = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean);

    const allCatalog = [
      ...MEN_GROOMING_CATALOG,
      ...WOMEN_BEAUTY_CATALOG,
      ...MOBILE_REPAIR_CATALOG,
      ...OTHER_HOME_SERVICES_CATALOG,
    ];

    return allCatalog.filter((item) => {
      const hay = `${item.serviceName} ${item.category} ${item.subCategory} ${item.description}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
  }, [searchQuery]);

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

    setDrillDownState({
      visible: true,
      category: box.drillCategory,
      subCategory: box.drillSubCategory,
      parentCategory: matchedCat,
      parentSubcategory: matchedCat?.subcategories?.[0],
      customServices: box.dbCategory?.subcategories,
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
            ) : (
              /* Clean 2-Column Urban Company Style Category Grid */
              <View style={styles.gridContainer}>
                {categoryBoxes.map((box) => (
                  <TouchableOpacity
                    key={box.id}
                    activeOpacity={0.88}
                    onPress={() => handleBoxPress(box)}
                    style={styles.categoryBoxCard}
                  >
                    <View style={styles.boxImageWrap}>
                      <SafeImage
                        uri={box.imageUrl}
                        style={styles.boxImage}
                        resizeMode="cover"
                      />
                      <View style={[styles.boxCountBadge, { backgroundColor: box.accentBg }]}>
                        {getBoxIcon(box.id, box.accentColor)}
                        <Text style={[styles.boxCountText, { color: box.accentColor }]}>
                          {box.serviceCountLabel}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.boxBody}>
                      <Text style={styles.boxTitle} numberOfLines={1}>
                        {box.title}
                      </Text>
                      <Text style={styles.boxSubtitle} numberOfLines={2}>
                        {box.subtitle}
                      </Text>

                      <View style={styles.boxFooterRow}>
                        <View style={styles.pricePill}>
                          <Text style={styles.pricePillText}>Starts ₹{box.startsAt}</Text>
                        </View>
                        <View style={[styles.arrowCircle, { backgroundColor: box.accentColor }]}>
                          <ChevronRight size={14} color="#ffffff" />
                        </View>
                      </View>
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </ScrollView>
        </View>
      </View>

      {/* Sub-Services Full-Height Light Sheet */}
      {drillDownState && (
        <ServiceSubListDrillDown
          visible={drillDownState.visible}
          onClose={() => setDrillDownState(null)}
          initialCategory={drillDownState.category}
          initialSubCategory={drillDownState.subCategory}
          customServices={drillDownState.customServices}
          onBookService={(selectedSvc) => {
            const fallbackCat: Category = drillDownState.parentCategory ||
              categories[0] || {
                id: `cat_${selectedSvc.category.toLowerCase().replace(/\s+/g, "_")}`,
                name: selectedSvc.category,
                slug: selectedSvc.category.toLowerCase().replace(/\s+/g, "-"),
                imageUrl: selectedSvc.imageUrl,
                subcategories: [],
              };
            const fallbackSub: Subcategory = drillDownState.parentSubcategory ||
              fallbackCat.subcategories?.[0] || {
                id: `sub_${Date.now()}`,
                categoryId: fallbackCat.id,
                name: selectedSvc.serviceName,
                description: selectedSvc.description,
                basePrice: selectedSvc.price,
                imageUrl: selectedSvc.imageUrl,
                formConfig: [],
              };
            setDrillDownState(null);
            onClose();
            onSelectService(
              {
                ...fallbackCat,
                name: selectedSvc.category,
              },
              {
                ...fallbackSub,
                name: `${selectedSvc.serviceName}${
                  selectedSvc.selectedBrand && selectedSvc.selectedBrand !== "All Brands"
                    ? ` (${selectedSvc.selectedBrand})`
                    : ""
                }`,
                basePrice: selectedSvc.price,
                description: `${selectedSvc.duration} • ${selectedSvc.description}`,
              }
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
    rowGap: 14,
  },
  categoryBoxCard: {
    width: CARD_WIDTH,
    backgroundColor: "#ffffff",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    overflow: "hidden",
    shadowColor: "#0f172a",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  boxImageWrap: {
    height: 98,
    width: "100%",
    backgroundColor: "#f1f5f9",
    position: "relative",
  },
  boxImage: {
    width: "100%",
    height: "100%",
  },
  boxCountBadge: {
    position: "absolute",
    bottom: 8,
    left: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 99,
  },
  boxCountText: {
    fontSize: 10,
    fontWeight: "800",
  },
  boxBody: {
    padding: 12,
  },
  boxTitle: {
    fontSize: 15,
    fontWeight: "900",
    color: "#0f172a",
  },
  boxSubtitle: {
    fontSize: 11,
    color: "#64748b",
    lineHeight: 15,
    marginTop: 3,
    minHeight: 30,
  },
  boxFooterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 10,
  },
  pricePill: {
    backgroundColor: "#f1f5f9",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  pricePillText: {
    fontSize: 11,
    fontWeight: "800",
    color: "#0f172a",
  },
  arrowCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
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
