import React, { useState, useEffect } from "react";
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  ScrollView,
} from "react-native";
import { X, XCircle, Check } from "lucide-react-native";

const DEFAULT_ORDER_REASONS = [
  "Ordered by mistake / want to change items",
  "Delivery is taking too long",
  "Need to change delivery address or phone",
  "Changed my mind / no longer needed",
];

const DEFAULT_BOOKING_REASONS = [
  "Need to reschedule date / time slot",
  "Booked wrong service category",
  "Found another option / changed mind",
  "Wrong address or phone number",
];

interface CancelConfirmModalProps {
  visible: boolean;
  kind: "ORDER" | "BOOKING";
  referenceLabel: string;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}

/**
 * Simple, fast 1-tap bottom-sheet confirmation modal for cancelling orders or bookings.
 */
export default function CancelConfirmModal({
  visible,
  kind,
  referenceLabel,
  onClose,
  onConfirm,
}: CancelConfirmModalProps) {
  const reasons = kind === "ORDER" ? DEFAULT_ORDER_REASONS : DEFAULT_BOOKING_REASONS;
  const [selectedReason, setSelectedReason] = useState(reasons[0]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (visible) {
      setSelectedReason(reasons[0]);
      setSubmitting(false);
    }
  }, [visible, kind]);

  const handleConfirm = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onConfirm(selectedReason);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
              <View style={styles.iconCircle}>
                <XCircle size={20} color="#dc2626" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>
                  Cancel {kind === "ORDER" ? "Order" : "Booking"}?
                </Text>
                <Text style={styles.subtitle} numberOfLines={1}>
                  #{referenceLabel}
                </Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} disabled={submitting} style={styles.closeBtn}>
              <X size={18} color="#64748b" />
            </TouchableOpacity>
          </View>

          <Text style={styles.prompt}>Select a reason (1-tap cancel):</Text>
          <ScrollView style={{ maxHeight: 220 }} showsVerticalScrollIndicator={false}>
            <View style={{ gap: 8 }}>
              {reasons.map((reason) => {
                const active = selectedReason === reason;
                return (
                  <TouchableOpacity
                    key={reason}
                    onPress={() => setSelectedReason(reason)}
                    disabled={submitting}
                    style={[styles.reasonBtn, active && styles.reasonBtnActive]}
                  >
                    <Text style={[styles.reasonText, active && styles.reasonTextActive]}>
                      {reason}
                    </Text>
                    {active && <Check size={16} color="#dc2626" strokeWidth={2.5} />}
                  </TouchableOpacity>
                );
              })}
            </View>
          </ScrollView>

          <View style={styles.footer}>
            <TouchableOpacity
              onPress={onClose}
              disabled={submitting}
              style={styles.keepBtn}
            >
              <Text style={styles.keepText}>
                Keep {kind === "ORDER" ? "Order" : "Booking"}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleConfirm}
              disabled={submitting}
              style={styles.confirmBtn}
            >
              {submitting ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Text style={styles.confirmText}>
                  Yes, Cancel
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 26,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: "#fef2f2",
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontSize: 17,
    fontWeight: "900",
    color: "#0f172a",
  },
  subtitle: {
    fontSize: 12,
    fontWeight: "700",
    color: "#64748b",
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
  },
  prompt: {
    fontSize: 12,
    fontWeight: "800",
    color: "#475569",
    marginBottom: 10,
  },
  reasonBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: "#f8fafc",
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  reasonBtnActive: {
    backgroundColor: "#fef2f2",
    borderColor: "#fca5a5",
  },
  reasonText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#334155",
    flex: 1,
    paddingRight: 8,
  },
  reasonTextActive: {
    color: "#b91c1c",
    fontWeight: "800",
  },
  footer: {
    flexDirection: "row",
    gap: 10,
    marginTop: 18,
  },
  keepBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
  },
  keepText: {
    fontSize: 14,
    fontWeight: "800",
    color: "#334155",
  },
  confirmBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: "#dc2626",
    alignItems: "center",
    justifyContent: "center",
  },
  confirmText: {
    fontSize: 14,
    fontWeight: "900",
    color: "#ffffff",
  },
});
