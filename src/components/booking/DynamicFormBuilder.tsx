import React, { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
  Platform,
  Alert,
} from "react-native";
import { FormField, BookingFormConfig, FormFieldOption } from "../../types";
import { Check, Calendar, MapPin, Upload, Compass, CreditCard, Banknote } from "lucide-react-native";
import { LocationService } from "../../services/location.service";
import DraggableLocationMap, { isValidMapCoordinate } from "../location/DraggableLocationMap";

interface DynamicFormAddressValue {
  formattedAddress?: string;
  landmark?: string;
  city?: string;
  postalCode?: string;
  latitude?: number;
  longitude?: number;
}

interface DynamicFormBuilderProps {
  formConfig: BookingFormConfig;
  onSubmit: (values: Record<string, any>) => void;
  basePrice: number;
  onPriceChange: (newPrice: number) => void;
  submitButtonText?: string;
  isLoading?: boolean;
  initialAddress?: DynamicFormAddressValue | null;
  defaultPhone?: string;
  onRequestChangeAddress?: () => void;
}

const DEFAULT_BOOKING_TIME_SLOT = "Immediate / Next 45 Mins";

const getLocalDateIso = (offsetDays = 0): string => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export default function DynamicFormBuilder({
  formConfig,
  onSubmit,
  basePrice,
  onPriceChange,
  submitButtonText = "Book Service",
  isLoading = false,
  initialAddress = null,
  defaultPhone = "",
  onRequestChangeAddress,
}: DynamicFormBuilderProps) {
  const [formValues, setFormValues] = useState<Record<string, any>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [gpsLoading, setGpsLoading] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"CASH_AFTER_SERVICE" | "UPI">("CASH_AFTER_SERVICE");
  const [addOnSum, setAddOnSum] = useState(0);
  const geocodeSequenceRef = useRef<Record<string, number>>({});

  // Pre-fill date, time, contact phone, and selected address when form opens or location changes
  useEffect(() => {
    const fields = Array.isArray(formConfig?.fields) ? formConfig.fields : [];
    setFormValues((prev) => {
      let changed = false;
      const next = { ...prev };

      fields.forEach((field) => {
        if (field.type === "DATE" && !next[field.id]) {
          next[field.id] = getLocalDateIso(0);
          changed = true;
        }
        if (field.type === "TIME_SLOT" && !next[field.id]) {
          next[field.id] = DEFAULT_BOOKING_TIME_SLOT;
          changed = true;
        }
        if (field.id === "f_phone" && !next[field.id] && defaultPhone) {
          next[field.id] = defaultPhone.replace(/\D/g, "").slice(-10);
          changed = true;
        }
        if (
          field.type === "ADDRESS_GPS" &&
          initialAddress?.formattedAddress &&
          isValidMapCoordinate(initialAddress.latitude, initialAddress.longitude)
        ) {
          const cur = next[field.id];
          if (
            !cur ||
            cur.formattedAddress !== initialAddress.formattedAddress ||
            cur.latitude !== initialAddress.latitude ||
            cur.longitude !== initialAddress.longitude
          ) {
            next[field.id] = {
              formattedAddress: LocationService.sanitizeAddress(initialAddress.formattedAddress),
              landmark: initialAddress.landmark || "",
              city: initialAddress.city || "",
              postalCode: initialAddress.postalCode || "",
              latitude: Number(initialAddress.latitude),
              longitude: Number(initialAddress.longitude),
            };
            changed = true;
          }
        }
      });

      return changed ? next : prev;
    });
  }, [
    formConfig,
    defaultPhone,
    initialAddress?.formattedAddress,
    initialAddress?.latitude,
    initialAddress?.longitude,
    initialAddress?.city,
    initialAddress?.landmark,
    initialAddress?.postalCode,
  ]);

  // Recalculate price modifications whenever form values change
  useEffect(() => {
    let priceModifierSum = 0;
    const fields = Array.isArray(formConfig?.fields) ? formConfig.fields : [];

    fields.forEach((field) => {
      const val = formValues[field.id];
      if (!val) return;

      if (field.type === "SELECT" && field.options) {
        const selectedOpt = field.options.find((opt) => opt.value === val);
        if (selectedOpt?.priceModifier) {
          priceModifierSum += selectedOpt.priceModifier;
        }
      } else if (field.type === "MULTI_SELECT" && Array.isArray(val) && field.options) {
        val.forEach((selectedVal) => {
          const selectedOpt = field.options?.find((opt) => opt.value === selectedVal);
          if (selectedOpt?.priceModifier) {
            priceModifierSum += selectedOpt.priceModifier;
          }
        });
      }
    });

    setAddOnSum(priceModifierSum);
    const serviceSubtotal = Math.round(basePrice + priceModifierSum);
    const serviceTax = Math.round(serviceSubtotal * 0.18);
    onPriceChange(serviceSubtotal + serviceTax);
  }, [formValues, formConfig?.fields, basePrice, onPriceChange]);

  const handleInputChange = (fieldId: string, value: any) => {
    setFormValues((prev) => ({ ...prev, [fieldId]: value }));
    if (errors[fieldId]) {
      setErrors((prev) => {
        const copy = { ...prev };
        delete copy[fieldId];
        return copy;
      });
    }
  };

  const validateForm = (): boolean => {
    const newErrors: Record<string, string> = {};
    const fields = Array.isArray(formConfig?.fields) ? formConfig.fields : [];

    fields.forEach((field) => {
      const val = formValues[field.id];
      const isRequired = Boolean(field.validation?.required);

      if (isRequired) {
        if (val === undefined || val === null || val === "" || (Array.isArray(val) && val.length === 0)) {
          newErrors[field.id] = `${field.label} is required`;
        }
      }

      if (
        field.type === "ADDRESS_GPS" &&
        (!val?.formattedAddress || !isValidMapCoordinate(val.latitude, val.longitude))
      ) {
        newErrors[field.id] = "Set a valid address and map pin using GPS or the draggable map.";
      }

      if (val && field.validation?.min !== undefined) {
        if (typeof val === "string" && val.length < field.validation.min) {
          newErrors[field.id] = `${field.label} must be at least ${field.validation.min} characters`;
        } else if (typeof val === "number" && val < field.validation.min) {
          newErrors[field.id] = `${field.label} must be at least ${field.validation.min}`;
        }
      }
    });

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = () => {
    if (validateForm()) {
      onSubmit({
        ...formValues,
        payment_method: paymentMethod,
      });
    }
  };

  const renderField = (field: FormField) => {
    const error = errors[field.id];
    const value = formValues[field.id];

    switch (field.type) {
      case "TEXT":
      case "NUMBER":
        return (
          <View key={field.id} style={styles.fieldContainer}>
            <Text style={styles.fieldLabel}>
              {field.label} {field.validation?.required && <Text style={styles.requiredStar}>*</Text>}
            </Text>
            <TextInput
              value={value || ""}
              onChangeText={(text) => handleInputChange(field.id, field.type === "NUMBER" ? text.replace(/[^0-9]/g, "") : text)}
              placeholder={field.placeholder || `Enter ${field.label.toLowerCase()}`}
              placeholderTextColor="#94a3b8"
              keyboardType={field.type === "NUMBER" ? "numeric" : "default"}
              style={[
                styles.textInput,
                error ? styles.textInputError : null,
              ]}
              editable={!isLoading}
            />
            {error ? <Text style={styles.errorText}>{error}</Text> : null}
          </View>
        );

      case "SELECT":
        return (
          <View key={field.id} style={styles.fieldContainer}>
            <Text style={styles.fieldLabel}>
              {field.label} {field.validation?.required && <Text style={styles.requiredStar}>*</Text>}
            </Text>
            <View style={styles.chipsWrap}>
              {field.options?.map((opt: FormFieldOption) => {
                const isSelected = value === opt.value;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    onPress={() => handleInputChange(field.id, opt.value)}
                    disabled={isLoading}
                    activeOpacity={0.8}
                    style={[
                      styles.selectChip,
                      isSelected ? styles.selectChipActive : null,
                    ]}
                  >
                    <Text style={[
                      styles.selectChipText,
                      isSelected ? styles.selectChipTextActive : null,
                    ]}>
                      {opt.label} {opt.priceModifier ? `(+₹${opt.priceModifier})` : ""}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {error ? <Text style={styles.errorText}>{error}</Text> : null}
          </View>
        );

      case "MULTI_SELECT":
        return (
          <View key={field.id} style={styles.fieldContainer}>
            <Text style={styles.fieldLabel}>
              {field.label} {field.validation?.required && <Text style={styles.requiredStar}>*</Text>}
            </Text>
            <View style={styles.multiSelectCol}>
              {field.options?.map((opt: FormFieldOption) => {
                const list = Array.isArray(value) ? value : [];
                const isSelected = list.includes(opt.value);
                
                const toggleSelect = () => {
                  if (isSelected) {
                    handleInputChange(
                      field.id,
                      list.filter((v) => v !== opt.value)
                    );
                  } else {
                    handleInputChange(field.id, [...list, opt.value]);
                  }
                };

                return (
                  <TouchableOpacity
                    key={opt.value}
                    onPress={toggleSelect}
                    disabled={isLoading}
                    activeOpacity={0.8}
                    style={[
                      styles.multiSelectItem,
                      isSelected ? styles.multiSelectItemActive : null,
                    ]}
                  >
                    <View style={styles.multiSelectLeft}>
                      <View style={[
                        styles.checkboxBox,
                        isSelected ? styles.checkboxBoxActive : null,
                      ]}>
                        {isSelected && <Check size={12} color="#ffffff" />}
                      </View>
                      <Text style={[
                        styles.multiSelectText,
                        isSelected ? styles.multiSelectTextActive : null,
                      ]}>
                        {opt.label}
                      </Text>
                    </View>
                    {opt.priceModifier ? (
                      <Text style={styles.priceModifierText}>+₹{opt.priceModifier}</Text>
                    ) : null}
                  </TouchableOpacity>
                );
              })}
            </View>
            {error ? <Text style={styles.errorText}>{error}</Text> : null}
          </View>
        );

      case "DATE": {
        const todayIso = getLocalDateIso(0);
        const tomorrowIso = getLocalDateIso(1);
        const selectedDate = value || todayIso;
        return (
          <View key={field.id} style={styles.fieldContainer}>
            <Text style={styles.fieldLabel}>
              {field.label} {field.validation?.required && <Text style={styles.requiredStar}>*</Text>}
            </Text>
            <View style={{ flexDirection: "row", gap: 10 }}>
              {[
                { label: `Today (${todayIso})`, val: todayIso },
                { label: `Tomorrow (${tomorrowIso})`, val: tomorrowIso },
              ].map((opt) => {
                const isSelected = selectedDate === opt.val;
                return (
                  <TouchableOpacity
                    key={opt.val}
                    onPress={() => handleInputChange(field.id, opt.val)}
                    disabled={isLoading}
                    style={[
                      styles.dateButton,
                      { flex: 1 },
                      isSelected ? styles.slotItemActive : null,
                      error ? styles.dateButtonError : null,
                    ]}
                  >
                    <Text
                      style={[
                        styles.dateText,
                        styles.dateTextFilled,
                        isSelected ? { color: "#ef4444" } : null,
                        { fontSize: 13 },
                      ]}
                      numberOfLines={1}
                    >
                      {opt.label}
                    </Text>
                    <Calendar size={16} color="#ef4444" />
                  </TouchableOpacity>
                );
              })}
            </View>
            {error ? <Text style={styles.errorText}>{error}</Text> : null}
          </View>
        );
      }

      case "TIME_SLOT": {
        const slots = [
          DEFAULT_BOOKING_TIME_SLOT,
          "09:00 AM - 11:00 AM",
          "11:00 AM - 01:00 PM",
          "02:00 PM - 04:00 PM",
          "04:00 PM - 06:00 PM",
          "06:00 PM - 08:00 PM",
        ];
        const activeSlot = value || DEFAULT_BOOKING_TIME_SLOT;
        return (
          <View key={field.id} style={styles.fieldContainer}>
            <Text style={styles.fieldLabel}>
              {field.label} {field.validation?.required && <Text style={styles.requiredStar}>*</Text>}
            </Text>
            <View style={styles.multiSelectCol}>
              {slots.map((slot) => {
                const isSelected = activeSlot === slot;
                return (
                  <TouchableOpacity
                    key={slot}
                    onPress={() => handleInputChange(field.id, slot)}
                    disabled={isLoading}
                    style={[
                      styles.slotItem,
                      isSelected ? styles.slotItemActive : null,
                    ]}
                  >
                    <Text style={[
                      styles.slotItemText,
                      isSelected ? styles.slotItemTextActive : null,
                    ]}>
                      {slot}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {error ? <Text style={styles.errorText}>{error}</Text> : null}
          </View>
        );
      }

      case "ADDRESS_GPS":
        return (
          <View key={field.id} style={styles.fieldContainer}>
            <Text style={styles.fieldLabel}>
              {field.label} {field.validation?.required && <Text style={styles.requiredStar}>*</Text>}
            </Text>
            <View style={[styles.addressBox, error ? styles.addressBoxError : null]}>
              <View style={styles.addressHeaderRow}>
                <View style={styles.addressTitleRow}>
                  <MapPin size={18} color="#ef4444" />
                  <Text style={styles.addressTitleText} numberOfLines={1}>
                    {value?.city ? `${value.city} Location` : "Service Address"}
                  </Text>
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  {onRequestChangeAddress && (
                    <TouchableOpacity
                      onPress={onRequestChangeAddress}
                      disabled={isLoading}
                      style={[styles.gpsDetectButton, { backgroundColor: "#ffffff" }]}
                    >
                      <Text style={[styles.gpsDetectText, { marginLeft: 0 }]}>Change</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    onPress={async () => {
                      const sequence = (geocodeSequenceRef.current[field.id] || 0) + 1;
                      geocodeSequenceRef.current[field.id] = sequence;
                      setGpsLoading(true);
                      try {
                        const loc = await LocationService.getCurrentLocation();
                        if (geocodeSequenceRef.current[field.id] !== sequence) return;
                        handleInputChange(field.id, {
                          ...loc,
                          formattedAddress: LocationService.sanitizeAddress(loc.formattedAddress),
                        });
                      } catch (error) {
                        Alert.alert(
                          "Location Required",
                          error instanceof Error ? error.message : "Allow device location access and try again."
                        );
                      } finally {
                        setGpsLoading(false);
                      }
                    }}
                    disabled={isLoading || gpsLoading}
                    style={styles.gpsDetectButton}
                  >
                    {gpsLoading ? (
                      <ActivityIndicator size="small" color="#ef4444" />
                    ) : (
                      <>
                        <Compass size={14} color="#ef4444" />
                        <Text style={styles.gpsDetectText}>GPS</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              </View>

              {isValidMapCoordinate(value?.latitude, value?.longitude) && (
                <>
                  <Text style={styles.fieldLabel}>DRAG THE PIN TO YOUR DOORSTEP</Text>
                  <DraggableLocationMap
                    latitude={Number(value.latitude)}
                    longitude={Number(value.longitude)}
                    onCoordinateChange={(latitude, longitude) => {
                      const sequence = (geocodeSequenceRef.current[field.id] || 0) + 1;
                      geocodeSequenceRef.current[field.id] = sequence;
                      setFormValues((previous) => ({
                        ...previous,
                        [field.id]: {
                          ...(previous[field.id] || {}),
                          latitude,
                          longitude,
                          formattedAddress: "",
                        },
                      }));
                      void LocationService.reverseGeocodeCoordinates(latitude, longitude)
                        .then((location) => {
                          if (geocodeSequenceRef.current[field.id] !== sequence) return;
                          setFormValues((previous) => ({
                            ...previous,
                            [field.id]: {
                              ...(previous[field.id] || {}),
                              formattedAddress: location.formattedAddress,
                              landmark: location.landmark || "",
                              city: location.city || "",
                              postalCode: location.postalCode || "",
                            },
                          }));
                        })
                        .catch((error) => {
                          if (geocodeSequenceRef.current[field.id] !== sequence) return;
                          Alert.alert(
                            "Address Lookup Failed",
                            error instanceof Error ? error.message : "Enter the address for this pin manually."
                          );
                        });
                    }}
                    style={{ height: 190, borderRadius: 14, marginBottom: 12 }}
                  />
                </>
              )}

              <TextInput
                value={value?.formattedAddress || ""}
                onChangeText={(txt) => {
                  geocodeSequenceRef.current[field.id] =
                    (geocodeSequenceRef.current[field.id] || 0) + 1;
                  handleInputChange(field.id, {
                    ...(value || {}),
                    formattedAddress: txt,
                    latitude: value?.latitude,
                    longitude: value?.longitude,
                  });
                }}
                onEndEditing={async () => {
                  const rawTxt = String(value?.formattedAddress || "").trim();
                  if (rawTxt.length < 5) return;
                  const seq = (geocodeSequenceRef.current[field.id] || 0) + 1;
                  geocodeSequenceRef.current[field.id] = seq;
                  try {
                    const loc = await LocationService.geocodeAddress(rawTxt);
                    if (geocodeSequenceRef.current[field.id] !== seq) return;
                    if (isValidMapCoordinate(loc.latitude, loc.longitude)) {
                      setFormValues((prev) => ({
                        ...prev,
                        [field.id]: {
                          ...(prev[field.id] || {}),
                          formattedAddress: rawTxt,
                          latitude: loc.latitude,
                          longitude: loc.longitude,
                          city: loc.city || prev[field.id]?.city || "",
                          postalCode: loc.postalCode || prev[field.id]?.postalCode || "",
                        },
                      }));
                    }
                  } catch {}
                }}
                placeholder="Tap 'Change', 'GPS' or enter street, house/flat no."
                placeholderTextColor="#94a3b8"
                multiline
                numberOfLines={2}
                style={styles.addressInput}
                editable={!isLoading}
              />
              <TextInput
                value={value?.landmark || ""}
                onChangeText={(landmark) =>
                  handleInputChange(field.id, { ...(value || {}), landmark })
                }
                placeholder="Flat / house number or landmark"
                placeholderTextColor="#94a3b8"
                style={styles.addressInput}
                editable={!isLoading}
              />
            </View>
            {error ? <Text style={styles.errorText}>{error}</Text> : null}
          </View>
        );

      case "IMAGE":
        return (
          <View key={field.id} style={styles.fieldContainer}>
            <Text style={styles.fieldLabel}>
              {field.label} {field.validation?.required && <Text style={styles.requiredStar}>*</Text>}
            </Text>
            <TouchableOpacity
              onPress={() => {
                Alert.alert(
                  "Upload unavailable",
                  "Secure image upload is not configured in this app. No file was attached."
                );
              }}
              disabled={isLoading}
              style={[
                styles.uploadBox,
                error ? styles.uploadBoxError : null,
              ]}
            >
              {value ? (
                <View style={styles.uploadInner}>
                  <Check size={22} color="#16a34a" />
                  <Text style={styles.uploadSuccessText}>Photo Attached Successfully</Text>
                </View>
              ) : (
                <View style={styles.uploadInner}>
                  <Upload size={22} color="#ef4444" />
                  <Text style={styles.uploadPromptText}>Photo upload unavailable in this app version</Text>
                </View>
              )}
            </TouchableOpacity>
            {error ? <Text style={styles.errorText}>{error}</Text> : null}
          </View>
        );

      default:
        return null;
    }
  };

  return (
    <ScrollView
      contentContainerStyle={styles.scrollContent}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {(Array.isArray(formConfig?.fields) ? formConfig.fields : []).map((field) => renderField(field))}

      {/* Payment Method Selector */}
      <View style={styles.paymentMethodContainer}>
        <Text style={styles.fieldLabel}>
          Payment Method <Text style={styles.requiredStar}>*</Text>
        </Text>
        <View style={styles.paymentOptionsCol}>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => setPaymentMethod("UPI")}
            style={[
              styles.paymentOptionCard,
              paymentMethod === "UPI" && styles.paymentOptionCardActive,
            ]}
          >
            <View style={styles.paymentRadioRow}>
              <View style={[
                styles.radioOuter,
                paymentMethod === "UPI" && styles.radioOuterActive,
              ]}>
                {paymentMethod === "UPI" && <View style={styles.radioInner} />}
              </View>
              <CreditCard size={18} color={paymentMethod === "UPI" ? "#dc2626" : "#64748b"} />
              <Text style={[
                styles.paymentOptionTitle,
                paymentMethod === "UPI" && styles.paymentOptionTitleActive,
              ]}>
                Instant UPI / Online QR
              </Text>
            </View>
            <Text style={styles.paymentOptionSubtitle}>Pay online securely via GPay, PhonePe, Paytm, QR</Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => setPaymentMethod("CASH_AFTER_SERVICE")}
            style={[
              styles.paymentOptionCard,
              paymentMethod === "CASH_AFTER_SERVICE" && styles.paymentOptionCardActive,
            ]}
          >
            <View style={styles.paymentRadioRow}>
              <View style={[
                styles.radioOuter,
                paymentMethod === "CASH_AFTER_SERVICE" && styles.radioOuterActive,
              ]}>
                {paymentMethod === "CASH_AFTER_SERVICE" && <View style={styles.radioInner} />}
              </View>
              <Banknote size={18} color={paymentMethod === "CASH_AFTER_SERVICE" ? "#dc2626" : "#64748b"} />
              <Text style={[
                styles.paymentOptionTitle,
                paymentMethod === "CASH_AFTER_SERVICE" && styles.paymentOptionTitleActive,
              ]}>
                Cash on Service (COD)
              </Text>
            </View>
            <Text style={styles.paymentOptionSubtitle}>Pay cash or scan QR after doorstep service is completed</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Transparent Price & 18% GST Breakdown (matches backend booking.pricing 1-to-1) */}
      <View
        style={{
          backgroundColor: "#f8fafc",
          borderWidth: 1,
          borderColor: "#e2e8f0",
          borderRadius: 16,
          padding: 14,
          marginBottom: 14,
          gap: 6,
        }}
      >
        <Text style={{ fontSize: 12, fontWeight: "800", color: "#0f172a", marginBottom: 2 }}>
          Booking Bill Summary
        </Text>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ fontSize: 12, color: "#475569", fontWeight: "600" }}>Service Base Charge</Text>
          <Text style={{ fontSize: 12, color: "#0f172a", fontWeight: "700" }}>₹{Math.round(basePrice)}</Text>
        </View>
        {addOnSum > 0 && (
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={{ fontSize: 12, color: "#475569", fontWeight: "600" }}>Selected Add-ons</Text>
            <Text style={{ fontSize: 12, color: "#0f172a", fontWeight: "700" }}>+₹{Math.round(addOnSum)}</Text>
          </View>
        )}
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ fontSize: 12, color: "#475569", fontWeight: "600" }}>GST (18%)</Text>
          <Text style={{ fontSize: 12, color: "#0f172a", fontWeight: "700" }}>
            ₹{Math.round(Math.round(basePrice + addOnSum) * 0.18)}
          </Text>
        </View>
        <View style={{ height: 1, backgroundColor: "#e2e8f0", marginVertical: 4 }} />
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <Text style={{ fontSize: 13, color: "#0f172a", fontWeight: "900" }}>Total Payable</Text>
          <Text style={{ fontSize: 15, color: "#dc2626", fontWeight: "900" }}>
            ₹{Math.round(basePrice + addOnSum) + Math.round(Math.round(basePrice + addOnSum) * 0.18)}
          </Text>
        </View>
      </View>

      <TouchableOpacity
        onPress={handleSubmit}
        disabled={isLoading}
        activeOpacity={0.85}
        style={[styles.submitButton, isLoading ? styles.submitButtonDisabled : null]}
      >
        {isLoading ? (
          <ActivityIndicator size="small" color="#ffffff" />
        ) : (
          <Text style={styles.submitButtonText}>{submitButtonText}</Text>
        )}
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  paymentMethodContainer: {
    marginBottom: 20,
    marginTop: 4,
  },
  paymentOptionsCol: {
    gap: 10,
  },
  paymentOptionCard: {
    backgroundColor: "#f8fafc",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 16,
    padding: 14,
  },
  paymentOptionCardActive: {
    borderColor: "#dc2626",
    backgroundColor: "#fef2f2",
  },
  paymentRadioRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 4,
  },
  radioOuter: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: "#94a3b8",
    alignItems: "center",
    justifyContent: "center",
  },
  radioOuterActive: {
    borderColor: "#dc2626",
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#dc2626",
  },
  paymentOptionTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: "#1e293b",
  },
  paymentOptionTitleActive: {
    color: "#dc2626",
  },
  paymentOptionSubtitle: {
    fontSize: 11,
    fontWeight: "500",
    color: "#64748b",
    marginLeft: 28,
  },
  scrollContent: {
    paddingBottom: Platform.OS === "android" ? 120 : 50,
  },
  fieldContainer: {
    marginBottom: 16,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: "800",
    color: "#334155",
    marginBottom: 6,
  },
  requiredStar: {
    color: "#ef4444",
  },
  textInput: {
    backgroundColor: "#f8fafc",
    borderWidth: 1.5,
    borderColor: "#cbd5e1",
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
    fontWeight: "700",
    color: "#0f172a",
  },
  textInputError: {
    borderColor: "#ef4444",
    backgroundColor: "#fef2f2",
  },
  errorText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#ef4444",
    marginTop: 4,
    marginLeft: 4,
  },
  chipsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  selectChip: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    backgroundColor: "#f8fafc",
    alignItems: "center",
  },
  selectChipActive: {
    borderColor: "#ef4444",
    backgroundColor: "#fef2f2",
  },
  selectChipText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#475569",
  },
  selectChipTextActive: {
    color: "#ef4444",
    fontWeight: "800",
  },
  multiSelectCol: {
    gap: 8,
  },
  multiSelectItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    backgroundColor: "#f8fafc",
  },
  multiSelectItemActive: {
    borderColor: "#ef4444",
    backgroundColor: "#fef2f2",
  },
  multiSelectLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    paddingRight: 8,
  },
  checkboxBox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: "#94a3b8",
    backgroundColor: "#ffffff",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  checkboxBoxActive: {
    borderColor: "#ef4444",
    backgroundColor: "#ef4444",
  },
  multiSelectText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#334155",
  },
  multiSelectTextActive: {
    color: "#0f172a",
    fontWeight: "800",
  },
  priceModifierText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#ef4444",
  },
  dateButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#f8fafc",
    borderWidth: 1.5,
    borderColor: "#cbd5e1",
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  dateButtonError: {
    borderColor: "#ef4444",
    backgroundColor: "#fef2f2",
  },
  dateText: {
    fontSize: 15,
    fontWeight: "600",
    color: "#94a3b8",
  },
  dateTextFilled: {
    color: "#0f172a",
    fontWeight: "700",
  },
  slotItem: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    backgroundColor: "#f8fafc",
    alignItems: "center",
  },
  slotItemActive: {
    borderColor: "#ef4444",
    backgroundColor: "#fef2f2",
  },
  slotItemText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#475569",
  },
  slotItemTextActive: {
    color: "#ef4444",
    fontWeight: "800",
  },
  addressBox: {
    backgroundColor: "#f8fafc",
    borderWidth: 1.5,
    borderColor: "#cbd5e1",
    borderRadius: 18,
    padding: 14,
  },
  addressBoxError: {
    borderColor: "#ef4444",
    backgroundColor: "#fef2f2",
  },
  addressHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  addressTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    paddingRight: 8,
  },
  addressTitleText: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0f172a",
    marginLeft: 6,
  },
  gpsDetectButton: {
    backgroundColor: "#fef2f2",
    borderWidth: 1,
    borderColor: "#fca5a5",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
  },
  gpsDetectText: {
    fontSize: 11,
    fontWeight: "800",
    color: "#ef4444",
    marginLeft: 4,
  },
  addressInput: {
    fontSize: 13,
    fontWeight: "600",
    color: "#0f172a",
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 12,
    padding: 10,
    minHeight: 52,
    textAlignVertical: "top",
  },
  uploadBox: {
    backgroundColor: "#f8fafc",
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: "#cbd5e1",
    borderRadius: 18,
    padding: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  uploadBoxError: {
    borderColor: "#ef4444",
    backgroundColor: "#fef2f2",
  },
  uploadInner: {
    alignItems: "center",
  },
  uploadSuccessText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#16a34a",
    marginTop: 6,
  },
  uploadPromptText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#64748b",
    marginTop: 6,
  },
  submitButton: {
    backgroundColor: "#ef4444",
    borderRadius: 18,
    height: 56,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#ef4444",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 6,
    marginTop: 10,
    marginBottom: Platform.OS === "android" ? 28 : 14,
  },
  submitButtonDisabled: {
    opacity: 0.5,
  },
  submitButtonText: {
    fontSize: 16,
    fontWeight: "800",
    color: "#ffffff",
    letterSpacing: 0.2,
  },
});

