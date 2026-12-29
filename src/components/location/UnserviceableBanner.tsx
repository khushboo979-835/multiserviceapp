import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { MapPinOff, MapPin, ChevronRight, Building2, Sparkles } from "lucide-react-native";
import type { PublicServiceArea } from "../../api/serviceability";

interface UnserviceableBannerProps {
  message?: string;
  cityLabel?: string;
  compact?: boolean;
  serviceAreas?: PublicServiceArea[];
  onSelectServiceArea?: (area: PublicServiceArea) => void;
  onChangeLocation: () => void;
}

export default function UnserviceableBanner({
  message,
  cityLabel,
  compact = false,
  serviceAreas = [],
  onSelectServiceArea,
  onChangeLocation,
}: UnserviceableBannerProps) {
  return (
    <View style={styles.wrapper}>
      <View style={[styles.card, compact && styles.cardCompact]}>
        <View style={styles.topRow}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <View style={styles.statusPill}>
              <Text style={styles.statusPillText}>Not delivering here yet</Text>
            </View>
            <Text style={[styles.title, compact && styles.titleCompact]}>
              Currently unserviceable
            </Text>
            <Text style={styles.subtitle}>
              {message ||
                "We're expanding fast! Orders & doorstep services are live in Sultanganj, Bhagalpur (Wards 1–26)."}
            </Text>
            {cityLabel ? (
              <View style={styles.selectedLocChip}>
                <MapPin size={12} color="#166534" />
                <Text style={styles.selectedLocText} numberOfLines={1}>
                  Current pin: {cityLabel}
                </Text>
              </View>
            ) : null}
          </View>

          <View style={styles.iconCircle}>
            <MapPinOff size={compact ? 22 : 28} color="#dc2626" />
          </View>
        </View>

        <TouchableOpacity
          onPress={onChangeLocation}
          style={styles.actionBtn}
          activeOpacity={0.85}
        >
          <MapPin size={15} color="#ffffff" />
          <Text style={styles.actionBtnText}>Change / Add Delivery Address</Text>
          <ChevronRight size={15} color="#ffffff" />
        </TouchableOpacity>
      </View>

      {!compact && serviceAreas.length > 0 && onSelectServiceArea && (
        <View style={styles.switchSectionCard}>
          <View style={styles.switchHeaderRow}>
            <Sparkles size={14} color="#0b532f" />
            <Text style={styles.switchHeaderText}>AVAILABLE NOW — ORDER FOR SOMEONE OR BROWSE</Text>
          </View>
          {serviceAreas.map((area) => (
            <TouchableOpacity
              key={area.areaId}
              onPress={() => onSelectServiceArea(area)}
              style={styles.areaRow}
              activeOpacity={0.82}
            >
              <View style={styles.areaIconBox}>
                <Building2 size={18} color="#0b532f" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.areaTitle}>
                  {area.city}, {area.district}
                </Text>
                <Text style={styles.areaSub} numberOfLines={1}>
                  {area.state} • {area.wards?.length || 26} Wards • PIN {area.pincodes.join(", ")}
                </Text>
              </View>
              <View style={styles.browsePill}>
                <Text style={styles.browsePillText}>Browse</Text>
                <ChevronRight size={13} color="#ffffff" />
              </View>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginBottom: 14,
  },
  card: {
    marginTop: 8,
    marginBottom: 12,
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#bbf7d0",
    borderRadius: 22,
    padding: 18,
    shadowColor: "#064e3b",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.07,
    shadowRadius: 12,
    elevation: 3,
  },
  cardCompact: {
    marginHorizontal: 14,
    marginTop: 10,
    marginBottom: 8,
    padding: 15,
    borderRadius: 16,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
  },
  statusPill: {
    alignSelf: "flex-start",
    backgroundColor: "#fef2f2",
    borderWidth: 1,
    borderColor: "#fecaca",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 99,
    marginBottom: 10,
  },
  statusPillText: {
    color: "#dc2626",
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  title: {
    fontSize: 20,
    fontWeight: "900",
    color: "#0f172a",
    letterSpacing: -0.3,
  },
  titleCompact: {
    fontSize: 16,
  },
  subtitle: {
    fontSize: 13,
    color: "#475569",
    fontWeight: "500",
    lineHeight: 19,
    marginTop: 6,
  },
  selectedLocChip: {
    marginTop: 10,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#f0fdf4",
    borderWidth: 1,
    borderColor: "#bbf7d0",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
    maxWidth: "100%",
  },
  selectedLocText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#166534",
    flexShrink: 1,
  },
  iconCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: "#fef2f2",
    borderWidth: 1,
    borderColor: "#fecaca",
    alignItems: "center",
    justifyContent: "center",
  },
  actionBtn: {
    marginTop: 16,
    backgroundColor: "#0b532f",
    borderRadius: 14,
    paddingVertical: 13,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  actionBtnText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "800",
  },
  switchSectionCard: {
    backgroundColor: "#ffffff",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    padding: 14,
  },
  switchHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 10,
  },
  switchHeaderText: {
    fontSize: 10,
    fontWeight: "900",
    color: "#0b532f",
    letterSpacing: 0.5,
  },
  areaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#f0fdf4",
    borderWidth: 1,
    borderColor: "#bbf7d0",
    borderRadius: 14,
    padding: 12,
    marginTop: 6,
  },
  areaIconBox: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: "#dcfce7",
    alignItems: "center",
    justifyContent: "center",
  },
  areaTitle: {
    fontSize: 14,
    fontWeight: "900",
    color: "#0f172a",
  },
  areaSub: {
    fontSize: 11,
    fontWeight: "600",
    color: "#475569",
    marginTop: 1,
  },
  browsePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "#0b532f",
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
  },
  browsePillText: {
    color: "#ffffff",
    fontSize: 11,
    fontWeight: "800",
  },
});
