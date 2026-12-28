import React from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { MapPinOff, MapPin, ChevronRight } from "lucide-react-native";

interface UnserviceableBannerProps {
  message?: string;
  cityLabel?: string;
  compact?: boolean;
  onChangeLocation: () => void;
}

export default function UnserviceableBanner({
  message,
  cityLabel,
  compact = false,
  onChangeLocation,
}: UnserviceableBannerProps) {
  return (
    <View style={[styles.card, compact && styles.cardCompact]}>
      <View style={styles.topRow}>
        <View style={{ flex: 1, paddingRight: 12 }}>
          <View style={styles.statusPill}>
            <Text style={styles.statusPillText}>Currently UNSERVICEABLE</Text>
          </View>
          <Text style={[styles.title, compact && styles.titleCompact]}>
            No delivery in your area
          </Text>
          <Text style={styles.subtitle}>
            {message ||
              "We're getting there soon. Orders & doorstep services are currently available in Sultanganj (Wards 1–26), Bhagalpur."}
          </Text>
          {cityLabel ? (
            <View style={styles.selectedLocRow}>
              <MapPin size={12} color="#166534" />
              <Text style={styles.selectedLocText} numberOfLines={1}>
                Selected: {cityLabel}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.iconCircle}>
          <MapPinOff size={compact ? 24 : 32} color="#dc2626" />
        </View>
      </View>

      <TouchableOpacity
        onPress={onChangeLocation}
        style={styles.actionBtn}
        activeOpacity={0.85}
      >
        <MapPin size={15} color="#ffffff" />
        <Text style={styles.actionBtnText}>Change Delivery / Service Address</Text>
        <ChevronRight size={15} color="#ffffff" />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginTop: 14,
    marginBottom: 18,
    backgroundColor: "#ecfdf5",
    borderWidth: 1.5,
    borderColor: "#a7f3d0",
    borderRadius: 22,
    padding: 20,
    shadowColor: "#064e3b",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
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
    backgroundColor: "#dc2626",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    marginBottom: 10,
  },
  statusPillText: {
    color: "#ffffff",
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  title: {
    fontSize: 20,
    fontWeight: "900",
    color: "#064e3b",
    letterSpacing: -0.3,
  },
  titleCompact: {
    fontSize: 16,
  },
  subtitle: {
    fontSize: 13,
    color: "#166534",
    fontWeight: "600",
    lineHeight: 19,
    marginTop: 6,
  },
  selectedLocRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 8,
  },
  selectedLocText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#14532d",
    flex: 1,
  },
  iconCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: "#fef2f2",
    borderWidth: 1.5,
    borderColor: "#fecaca",
    alignItems: "center",
    justifyContent: "center",
  },
  actionBtn: {
    marginTop: 16,
    backgroundColor: "#065f46",
    borderRadius: 14,
    paddingVertical: 12,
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
});
