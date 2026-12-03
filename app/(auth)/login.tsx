import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
  Keyboard,
  Dimensions,
  StatusBar,
} from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ArrowRight, ShieldCheck, Sparkles, Briefcase, ShoppingBag } from "lucide-react-native";
import BrandLogo from "../../src/components/common/BrandLogo";
import { fetchWithTimeout } from "../../src/api/fetchWithTimeout";

const { width } = Dimensions.get("window");

export default function LoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [phoneNumber, setPhoneNumber] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // Eager backend warmup on mount to eliminate Render cold-start latency
  useEffect(() => {
    const API_URL = process.env.EXPO_PUBLIC_API_URL || "https://multiserviceapp-4pdw.onrender.com/api";
    fetch(`${API_URL}/health`).catch(() => {});
  }, []);

  // Strictly validate 10-digit Indian mobile number
  const validatePhone = (phone: string): boolean => {
    const regex = /^[6-9]\d{9}$/;
    return regex.test(phone);
  };

  const sanitizePhoneNumber = (raw: string): string => {
    let digits = raw.replace(/\D/g, "");
    if (digits.startsWith("91") && digits.length > 10) {
      digits = digits.slice(2);
    }
    if (digits.startsWith("0")) {
      digits = digits.replace(/^0+/, "");
    }
    return digits.slice(0, 10);
  };

  const handlePhoneChange = (text: string) => {
    const cleaned = sanitizePhoneNumber(text);
    setPhoneNumber(cleaned);
    if (error) setError("");

    if (cleaned.length === 10) {
      Keyboard.dismiss();
    }
  };

  const handleSendOtp = async () => {
    setError("");
    const cleanNumber = sanitizePhoneNumber(phoneNumber);

    if (!cleanNumber) {
      setError("Please enter your 10-digit mobile number");
      return;
    }
    if (!validatePhone(cleanNumber)) {
      setError("Please enter a valid 10-digit Indian phone number (starting with 6, 7, 8, or 9)");
      return;
    }

    const formattedE164 = `+91${cleanNumber}`;
    setLoading(true);

    const API_URL = process.env.EXPO_PUBLIC_API_URL || "https://multiserviceapp-4pdw.onrender.com/api";

    try {
      const response = await fetchWithTimeout(`${API_URL}/auth/customer/send-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: cleanNumber,
          phoneNumber: formattedE164,
        }),
      }, 65000);
      const data = await response.json().catch(() => null);

      if (!response.ok || data?.success !== true) {
        setError(data?.message || "Could not send an OTP. Please try again.");
        return;
      }

      router.push({
        pathname: "/(auth)/verify-otp",
        params: {
          phone: cleanNumber,
        },
      });
    } catch (err: any) {
      console.warn("[SMS dispatch notice]:", err?.message);
      setError(err?.name === "AbortError"
        ? "The SMS service took too long to respond. Please retry."
        : "Could not connect to the SMS service. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={styles.container}
    >
      <StatusBar barStyle="dark-content" translucent backgroundColor="transparent" />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.innerContainer,
            {
              paddingTop: insets.top + 16,
              paddingBottom: Math.max(insets.bottom, 20),
            },
          ]}
        >
          {/* Header with Official Circular Inisha City Service Brand Logo */}
          <View style={styles.header}>
            <BrandLogo
              size="lg"
              showText={true}
              showTagline={true}
              textColor="#0f172a"
              taglineText="Your Need, Our Service"
              subText="On-Demand Doorstep Repairs, Home Services & Salon Experience"
            />
          </View>

          {/* Login Card Matching Reference Image */}
          <View style={styles.card}>
            <View style={styles.badgeRow}>
              <Sparkles size={13} color="#ef4444" />
              <Text style={styles.badgeText}>CUSTOMER VERIFIED ACCESS</Text>
            </View>

            <Text style={styles.cardTitle}>Welcome</Text>
            <Text style={styles.cardSubtitle}>
              Enter your mobile number to get instant OTP access
            </Text>

            <View style={styles.inputSection}>
              <Text style={styles.inputLabel}>MOBILE NUMBER</Text>

              <View style={[styles.inputContainer, error ? styles.inputContainerError : null]}>
                <View style={styles.countryCodeBox}>
                  <Text style={styles.flagEmoji}>🇮🇳</Text>
                  <Text style={styles.countryCodeText}>+91</Text>
                </View>

                <TextInput
                  placeholder="Enter 10-digit number"
                  placeholderTextColor="#94a3b8"
                  keyboardType="number-pad"
                  maxLength={10}
                  value={phoneNumber}
                  onChangeText={handlePhoneChange}
                  style={styles.phoneInput}
                  editable={!loading}
                />

                {phoneNumber.length === 10 && (
                  <View style={styles.validCheck}>
                    <ShieldCheck size={18} color="#16a34a" />
                  </View>
                )}
              </View>

              {error ? <Text style={styles.errorText}>{error}</Text> : null}
            </View>

            {/* Primary Action Button */}
            <TouchableOpacity
              onPress={handleSendOtp}
              disabled={loading || phoneNumber.length < 10}
              activeOpacity={0.88}
              style={[
                styles.primaryButton,
                loading || phoneNumber.length < 10 ? styles.primaryButtonDisabled : null,
              ]}
            >
              {loading ? (
                <ActivityIndicator size="small" color="#ffffff" style={{ marginRight: 8 }} />
              ) : (
                <>
                  <Text style={styles.primaryButtonText}>Send Verification Code</Text>
                  <ArrowRight size={18} color="#ffffff" style={{ marginLeft: 8 }} />
                </>
              )}
            </TouchableOpacity>

            <View style={styles.securityBadge}>
              <ShieldCheck size={15} color="#16a34a" />
              <Text style={styles.securityText}>100% Secure Telecom SMS Delivery</Text>
            </View>

            {/* Dedicated Partner, Rider & Shop Portals */}
            <View style={styles.providerLinkBox}>
              <Text style={{ fontSize: 11, fontWeight: "800", color: "#64748b", textAlign: "center", marginBottom: 8 }}>
                BUSINESS & FLEET PORTALS
              </Text>
              <View style={{ flexDirection: "row", gap: 6, justifyContent: "space-between" }}>
                <TouchableOpacity
                  onPress={() => router.push("/(auth)/provider-login")}
                  activeOpacity={0.7}
                  style={[styles.providerButton, { flex: 1, paddingHorizontal: 6, justifyContent: "center" }]}
                >
                  <Text style={[styles.providerButtonText, { fontSize: 11, color: "#ef4444", fontWeight: "900" }]}>
                    Technician
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => router.push("/(auth)/rider-login")}
                  activeOpacity={0.7}
                  style={[styles.providerButton, { flex: 1, paddingHorizontal: 6, justifyContent: "center" }]}
                >
                  <Text style={[styles.providerButtonText, { fontSize: 11, color: "#2563eb", fontWeight: "900" }]}>
                    Rider
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => router.push("/(auth)/shop-login")}
                  activeOpacity={0.7}
                  style={[styles.providerButton, { flex: 1, paddingHorizontal: 6, justifyContent: "center" }]}
                >
                  <Text style={[styles.providerButtonText, { fontSize: 11, color: "#059669", fontWeight: "900" }]}>
                    Shop / Food
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>

          {/* Footer with Terms */}
          <View style={styles.footer}>
            <Text style={styles.footerText}>
              By proceeding, you agree to our Terms of Service & Privacy Policy
            </Text>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#ffffff",
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
  },
  innerContainer: {
    paddingHorizontal: 20,
    alignItems: "center",
  },
  header: {
    alignItems: "center",
    marginBottom: 20,
  },
  card: {
    width: "100%",
    backgroundColor: "#ffffff",
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    padding: 22,
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 4,
  },
  badgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 8,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: "900",
    color: "#ef4444",
    letterSpacing: 0.5,
  },
  cardTitle: {
    fontSize: 24,
    fontWeight: "900",
    color: "#0f172a",
    letterSpacing: -0.5,
  },
  cardSubtitle: {
    fontSize: 13,
    color: "#64748b",
    marginTop: 4,
    marginBottom: 18,
    lineHeight: 18,
  },
  inputSection: {
    marginBottom: 16,
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: "800",
    color: "#334155",
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  inputContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f8fafc",
    borderWidth: 1.5,
    borderColor: "#cbd5e1",
    borderRadius: 16,
    paddingHorizontal: 14,
    height: 52,
  },
  inputContainerError: {
    borderColor: "#ef4444",
  },
  countryCodeBox: {
    flexDirection: "row",
    alignItems: "center",
    paddingRight: 10,
    borderRightWidth: 1.5,
    borderRightColor: "#cbd5e1",
    marginRight: 10,
  },
  flagEmoji: {
    fontSize: 18,
    marginRight: 6,
  },
  countryCodeText: {
    fontSize: 14,
    fontWeight: "800",
    color: "#0f172a",
  },
  phoneInput: {
    flex: 1,
    fontSize: 15,
    fontWeight: "700",
    color: "#0f172a",
    letterSpacing: 0.5,
    paddingVertical: 0,
  },
  validCheck: {
    paddingLeft: 6,
  },
  errorText: {
    color: "#ef4444",
    fontSize: 11,
    fontWeight: "700",
    marginTop: 6,
  },
  primaryButton: {
    backgroundColor: "#f87171", // Coral Red matching mockup
    borderRadius: 16,
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 6,
    shadowColor: "#ef4444",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 3,
  },
  primaryButtonDisabled: {
    backgroundColor: "#fca5a5",
    opacity: 0.7,
  },
  primaryButtonText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "900",
  },
  securityBadge: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 14,
  },
  securityText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#475569",
  },
  providerLinkBox: {
    marginTop: 18,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: "#f1f5f9",
  },
  providerButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fff1f2",
    borderWidth: 1,
    borderColor: "#fecaca",
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  providerButtonText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#334155",
  },
  footer: {
    marginTop: 20,
    alignItems: "center",
  },
  footerText: {
    fontSize: 11,
    color: "#94a3b8",
    textAlign: "center",
  },
});
