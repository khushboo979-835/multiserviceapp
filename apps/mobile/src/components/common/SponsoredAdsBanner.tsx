import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Dimensions,
  Linking,
} from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import io from "socket.io-client";
import { ArrowRight, Megaphone, Sparkles, X } from "lucide-react-native";
import SafeImage from "./SafeImage";
import { apiClient } from "../../api/apiClient";

const { width } = Dimensions.get("window");

export interface AdBannerItem {
  _id?: string;
  id?: string;
  title: string;
  subtitle?: string;
  imageUrl: string;
  ctaText: string;
  targetType: "category" | "shop" | "product" | "external_url";
  targetValue: string;
  placement: "home_middle" | "home_bottom" | "explore_top";
  isActive: boolean;
  priority: number;
}

interface SponsoredAdsBannerProps {
  placement: "home_middle" | "home_bottom" | "explore_top";
  onOpenCategory?: (categoryName: string) => void;
}

export default function SponsoredAdsBanner({
  placement,
  onOpenCategory,
}: SponsoredAdsBannerProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);

  const adsQuery = useQuery<AdBannerItem[]>({
    queryKey: ["ads", "active", placement],
    queryFn: async () => {
      try {
        const res = await apiClient.get("/ads", {
          params: { active: "true", placement },
        });
        const list = Array.isArray(res.data?.ads) ? res.data.ads : [];
        return list.map((ad: any) => ({
          ...ad,
          id: String(ad._id || ad.id),
        }));
      } catch {
        return [];
      }
    },
    staleTime: 10000,
    refetchInterval: 15000,
  });

  useEffect(() => {
    const socket = io(
      process.env.EXPO_PUBLIC_SOCKET_URL || "https://multiserviceapp-4pdw.onrender.com",
      { transports: ["websocket", "polling"], reconnectionAttempts: 5 }
    );
    const refresh = () => {
      queryClient.invalidateQueries({ queryKey: ["ads"] });
    };
    socket.on("ads:updated", refresh);
    socket.on("catalog_updated", refresh);
    return () => {
      socket.disconnect();
    };
  }, [queryClient]);

  const visibleAds = (adsQuery.data || []).filter((ad) => {
    const id = String(ad.id || ad._id || "");
    return id && !dismissedIds.includes(id);
  });

  if (visibleAds.length === 0) return null;

  const handleAdPress = (ad: AdBannerItem) => {
    const val = String(ad.targetValue || "").trim();
    if (ad.targetType === "external_url" && val) {
      Linking.openURL(val).catch(() => {});
      return;
    }
    if (ad.targetType === "product" && val) {
      router.push(`/product/${val}` as any);
      return;
    }
    if (ad.targetType === "shop") {
      if (val && !["ALL", "RESTAURANT", "GROCERY", "MOBILE_ELECTRONICS"].includes(val.toUpperCase())) {
        router.push(`/(customer)/shop/${val}` as any);
      } else {
        router.push({
          pathname: "/(customer)/shops",
          params: { category: val || "ALL" },
        } as any);
      }
      return;
    }
    if (onOpenCategory) {
      onOpenCategory(val || "Beauty Parlour");
    } else {
      router.push("/(customer)/(tabs)/explore" as any);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.sectionHeader}>
        <View style={styles.titleLeft}>
          <Megaphone size={14} color="#dc2626" />
          <Text style={styles.sectionTitle}>Featured Promotions</Text>
        </View>
        <View style={styles.sponsoredPill}>
          <Sparkles size={10} color="#64748b" />
          <Text style={styles.sponsoredText}>SPONSORED</Text>
        </View>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {visibleAds.map((ad) => {
          const adId = String(ad.id || ad._id);
          return (
            <TouchableOpacity
              key={adId}
              activeOpacity={0.92}
              onPress={() => handleAdPress(ad)}
              style={[
                styles.adCard,
                visibleAds.length === 1 && { width: width - 32 },
              ]}
            >
              <SafeImage
                uri={ad.imageUrl}
                style={styles.adImage}
                resizeMode="cover"
              />
              <View style={styles.adDarkGradientOverlay} />

              {/* Dismiss button */}
              <TouchableOpacity
                onPress={(e) => {
                  e.stopPropagation();
                  setDismissedIds((prev) => [...prev, adId]);
                }}
                style={styles.dismissBtn}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <X size={13} color="#ffffff" />
              </TouchableOpacity>

              <View style={styles.adContentBottom}>
                <View style={styles.adBadge}>
                  <Text style={styles.adBadgeText}>AD • FEATURED</Text>
                </View>
                <Text style={styles.adTitle} numberOfLines={1}>
                  {ad.title}
                </Text>
                {ad.subtitle ? (
                  <Text style={styles.adSubtitle} numberOfLines={1}>
                    {ad.subtitle}
                  </Text>
                ) : null}
                <View style={styles.ctaRow}>
                  <Text style={styles.ctaText}>{ad.ctaText || "Explore Now"}</Text>
                  <ArrowRight size={13} color="#ffffff" />
                </View>
              </View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginVertical: 14,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  titleLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: "900",
    color: "#0f172a",
  },
  sponsoredPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#f1f5f9",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 99,
  },
  sponsoredText: {
    fontSize: 9,
    fontWeight: "800",
    color: "#64748b",
    letterSpacing: 0.6,
  },
  scrollContent: {
    gap: 12,
  },
  adCard: {
    width: Math.min(width - 48, 320),
    height: 154,
    borderRadius: 18,
    overflow: "hidden",
    backgroundColor: "#0f172a",
    position: "relative",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 3,
  },
  adImage: {
    ...StyleSheet.absoluteFillObject,
    width: "100%",
    height: "100%",
  },
  adDarkGradientOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(15, 23, 42, 0.56)",
  },
  dismissBtn: {
    position: "absolute",
    top: 10,
    right: 10,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "rgba(15, 23, 42, 0.7)",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 4,
  },
  adContentBottom: {
    position: "absolute",
    left: 14,
    right: 14,
    bottom: 12,
    zIndex: 3,
  },
  adBadge: {
    alignSelf: "flex-start",
    backgroundColor: "#ef4444",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    marginBottom: 5,
  },
  adBadgeText: {
    fontSize: 9,
    fontWeight: "900",
    color: "#ffffff",
    letterSpacing: 0.5,
  },
  adTitle: {
    fontSize: 16,
    fontWeight: "900",
    color: "#ffffff",
  },
  adSubtitle: {
    fontSize: 11,
    color: "#e2e8f0",
    marginTop: 2,
  },
  ctaRow: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 5,
    backgroundColor: "#2563eb",
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 8,
    marginTop: 8,
  },
  ctaText: {
    fontSize: 11,
    fontWeight: "800",
    color: "#ffffff",
  },
});
