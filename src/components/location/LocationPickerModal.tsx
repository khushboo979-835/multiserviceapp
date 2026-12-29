import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  View,
  Text,
  Modal,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from "react-native";
import {
  MapPin,
  Crosshair,
  Search,
  X,
  Check,
  Building2,
  Navigation,
  ArrowRight,
  Plus,
  Home,
  Briefcase,
  MoreVertical,
  Edit3,
  Trash2,
  Star,
  ChevronLeft,
  ChevronDown,
} from "lucide-react-native";
import { LocationService, UserAddressDetails } from "../../services/location.service";
import { useAddressStore } from "../../store/useAddressStore";
import { useAuthStore } from "../../store/useAuthStore";
import { SavedAddress } from "../../types";
import { fetchServiceAreas, PublicServiceArea } from "../../api/serviceability";
import DraggableLocationMap, { isValidMapCoordinate } from "./DraggableLocationMap";

interface LocationPickerModalProps {
  visible: boolean;
  onClose: () => void;
  currentLocation: UserAddressDetails | null;
  onSelectLocation: (location: UserAddressDetails) => void;
  initialMode?: "LIST" | "ADD";
}

export default function LocationPickerModal({
  visible,
  onClose,
  currentLocation,
  onSelectLocation,
  initialMode = "LIST",
}: LocationPickerModalProps) {
  const { user } = useAuthStore();
  const {
    savedAddresses,
    activeAddressId,
    initAddresses,
    addAddress,
    updateAddress,
    deleteAddress,
    setDefaultAddress,
    selectActiveAddress,
    verifyServiceability,
  } = useAddressStore();

  const [mode, setMode] = useState<"LIST" | "ADD">(initialMode);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [detectingGps, setDetectingGps] = useState(false);
  const [searching, setSearching] = useState(false);
  const [savingAddr, setSavingAddr] = useState(false);

  // Live service areas hierarchy loaded from backend
  const [serviceAreas, setServiceAreas] = useState<PublicServiceArea[]>([]);
  const [wardPickerOpen, setWardPickerOpen] = useState(false);

  // Structured Add/Edit Address Form State
  const [stateName, setStateName] = useState("Bihar");
  const [district, setDistrict] = useState("Bhagalpur");
  const [block, setBlock] = useState("Sultanganj");
  const [city, setCity] = useState("Sultanganj");
  const [wardNumber, setWardNumber] = useState<number | undefined>(undefined);
  const [mohalla, setMohalla] = useState("");
  const [road, setRoad] = useState("");
  const [houseNo, setHouseNo] = useState("");
  const [landmark, setLandmark] = useState("");
  const [pincode, setPincode] = useState("813213");
  const [contactName, setContactName] = useState(user?.name || "");
  const [receiverPhone, setReceiverPhone] = useState(user?.phoneNumber || "");
  const [tag, setTag] = useState<"Home" | "Work" | "Other">("Home");
  const [formLat, setFormLat] = useState<number | undefined>(undefined);
  const [formLng, setFormLng] = useState<number | undefined>(undefined);
  const [makeDefault, setMakeDefault] = useState(true);
  const [reverseSuggestion, setReverseSuggestion] = useState<{
    formattedAddress?: string;
    city?: string;
    pincode?: string;
    landmark?: string;
  } | null>(null);
  const reverseGeocodeRequestId = useRef(0);

  useEffect(() => {
    if (visible) {
      setMode(initialMode);
      setOpenMenuId(null);
      setWardPickerOpen(false);
      initAddresses(user);
      void fetchServiceAreas()
        .then((areas) => setServiceAreas(areas))
        .catch(() => setServiceAreas([]));
      if (initialMode === "ADD") {
        resetForm();
      }
    }
  }, [visible, initialMode, user?.id]);

  const matchedArea = useMemo(() => {
    return (
      serviceAreas.find(
        (a) =>
          a.city.toLowerCase() === city.trim().toLowerCase() &&
          a.district.toLowerCase() === district.trim().toLowerCase()
      ) ||
      serviceAreas[0] ||
      null
    );
  }, [serviceAreas, city, district]);

  const availableWards = useMemo(() => {
    if (matchedArea?.wards && matchedArea.wards.length > 0) {
      return [...matchedArea.wards].sort((a, b) => a.number - b.number);
    }
    return Array.from({ length: 26 }, (_, idx) => ({
      number: idx + 1,
      name: `Ward ${idx + 1}`,
      mohallas: [] as string[],
    }));
  }, [matchedArea]);

  const mohallaSuggestions = useMemo(() => {
    if (!wardNumber) return [];
    const found = availableWards.find((w) => Number(w.number) === Number(wardNumber));
    return Array.isArray(found?.mohallas) ? found!.mohallas : [];
  }, [availableWards, wardNumber]);

  const resetForm = (areaOverride?: PublicServiceArea | null) => {
    const refArea = areaOverride || serviceAreas[0] || null;
    setEditingId(null);
    setTag("Home");
    setStateName(refArea?.state || "Bihar");
    setDistrict(refArea?.district || "Bhagalpur");
    setBlock(refArea?.block || "Sultanganj");
    setCity(refArea?.city || "Sultanganj");
    setWardNumber(undefined);
    setMohalla("");
    setRoad("");
    setHouseNo("");
    setLandmark("");
    setPincode(refArea?.pincodes?.[0] || "813213");
    setContactName(user?.name || "");
    setReceiverPhone(user?.phoneNumber || "");
    setFormLat(
      isValidMapCoordinate(currentLocation?.latitude, currentLocation?.longitude)
        ? currentLocation!.latitude
        : undefined
    );
    setFormLng(
      isValidMapCoordinate(currentLocation?.latitude, currentLocation?.longitude)
        ? currentLocation!.longitude
        : undefined
    );
    setReverseSuggestion(null);
    setMakeDefault(savedAddresses.length === 0);
  };

  const handleOpenAddForm = () => {
    resetForm();
    setMode("ADD");
  };

  const handleOpenEditForm = (addr: SavedAddress) => {
    setOpenMenuId(null);
    setEditingId(addr.id);
    setTag(addr.tag || "Home");
    setStateName(addr.state || "Bihar");
    setDistrict(addr.district || "Bhagalpur");
    setBlock(addr.block || addr.city || "Sultanganj");
    setCity(addr.city || "Sultanganj");
    setWardNumber(addr.wardNumber);
    setMohalla(addr.mohalla || addr.street || "");
    setRoad(addr.road || "");
    setHouseNo(addr.houseNo || "");
    setLandmark(addr.landmark || "");
    setPincode(addr.pincode || "");
    setContactName(addr.contactName || user?.name || "");
    setReceiverPhone(addr.receiverPhone || user?.phoneNumber || "");
    setFormLat(addr.latitude);
    setFormLng(addr.longitude);
    setReverseSuggestion(null);
    setMakeDefault(Boolean(addr.isDefault));
    setMode("ADD");
  };

  // Detect live GPS in LIST mode to check serviceability immediately without adding a half-baked address
  const handleDetectGpsForSelection = async () => {
    setDetectingGps(true);
    try {
      const loc = await LocationService.getCurrentLocation();
      if (!isValidMapCoordinate(loc.latitude, loc.longitude)) {
        throw new Error("Device returned invalid GPS coordinates.");
      }
      await verifyServiceability({
        lat: loc.latitude,
        lng: loc.longitude,
        pincode: loc.postalCode,
      });
      onSelectLocation({
        formattedAddress: loc.formattedAddress,
        city: loc.city || loc.district || "Current GPS",
        district: loc.district,
        state: loc.region,
        postalCode: loc.postalCode,
        landmark: loc.landmark,
        latitude: loc.latitude,
        longitude: loc.longitude,
      });
      onClose();
    } catch {
      Alert.alert("Location Required", "Allow device location or select/add a saved address.");
    } finally {
      setDetectingGps(false);
    }
  };

  // Reverse-geocode ONLY sets helper suggestion; user controls pin & typed fields
  const handleAutoFillFormWithGps = async () => {
    setDetectingGps(true);
    try {
      const loc = await LocationService.getCurrentLocation();
      if (!isValidMapCoordinate(loc.latitude, loc.longitude)) {
        throw new Error("Device returned invalid GPS coordinates.");
      }
      setFormLat(loc.latitude);
      setFormLng(loc.longitude);
      setReverseSuggestion({
        formattedAddress: loc.formattedAddress,
        city: loc.city,
        pincode: loc.postalCode,
        landmark: loc.landmark,
      });
    } catch {
      Alert.alert("GPS Unavailable", "Allow location permission or drop the pin manually on the map.");
    } finally {
      setDetectingGps(false);
    }
  };

  const handleOpenMapAtAreaCenter = () => {
    if (isValidMapCoordinate(formLat, formLng)) return;
    if (matchedArea && isValidMapCoordinate(matchedArea.centerLat, matchedArea.centerLng)) {
      setFormLat(matchedArea.centerLat);
      setFormLng(matchedArea.centerLng);
    } else {
      void handleAutoFillFormWithGps();
    }
  };

  const handleMapCoordinateChange = async (latitude: number, longitude: number) => {
    setFormLat(latitude);
    setFormLng(longitude);
    const requestId = ++reverseGeocodeRequestId.current;
    try {
      const location = await LocationService.reverseGeocodeCoordinates(latitude, longitude);
      if (requestId !== reverseGeocodeRequestId.current) return;
      setReverseSuggestion({
        formattedAddress: location.formattedAddress,
        city: location.city,
        pincode: location.postalCode,
        landmark: location.landmark,
      });
    } catch {
      // Pin coordinates still stay saved even if offline / reverse geocode fails
    }
  };

  const applySuggestion = () => {
    if (!reverseSuggestion) return;
    if (reverseSuggestion.pincode && /^\d{6}$/.test(reverseSuggestion.pincode)) {
      setPincode(reverseSuggestion.pincode);
    }
    if (reverseSuggestion.landmark && !landmark.trim()) {
      setLandmark(reverseSuggestion.landmark);
    }
    setReverseSuggestion(null);
  };

  const handleSaveAddressForm = async () => {
    if (!stateName.trim() || !district.trim() || !block.trim() || !city.trim()) {
      Alert.alert("Required Fields", "Please enter State, District, Block, and City.");
      return;
    }
    if (!wardNumber || !Number.isInteger(wardNumber) || wardNumber < 1) {
      Alert.alert("Ward Required", "Please select your Ward Number from the dropdown.");
      return;
    }
    if (!mohalla.trim()) {
      Alert.alert("Mohalla / Tola Required", "Please select or enter your Mohalla / Tola.");
      return;
    }
    if (!houseNo.trim()) {
      Alert.alert("House No. Required", "Please enter your House / Building / Flat No.");
      return;
    }
    if (!/^\d{6}$/.test(pincode.trim())) {
      Alert.alert("PIN Code Required", "Please enter a valid 6-digit PIN code.");
      return;
    }
    if (!contactName.trim() || receiverPhone.replace(/\D/g, "").length < 10) {
      Alert.alert("Contact Required", "Please enter valid Contact Name and 10-digit Phone number.");
      return;
    }
    if (!isValidMapCoordinate(formLat, formLng)) {
      Alert.alert(
        "Map Pin Required",
        "Tap 'Use current location' or 'Place Map Pin' and drag the pin to your exact doorstep."
      );
      return;
    }

    const latitude = Number(formLat);
    const longitude = Number(formLng);
    const streetCombined = [road.trim(), mohalla.trim()].filter(Boolean).join(", ");
    const formattedAddress = [
      houseNo.trim(),
      road.trim(),
      mohalla.trim(),
      `Ward ${wardNumber}`,
      block.trim(),
      city.trim(),
      district.trim(),
      `${stateName.trim()} - ${pincode.trim()}`,
    ]
      .filter(Boolean)
      .join(", ");

    const addressPayload: Omit<SavedAddress, "id"> = {
      tag,
      state: stateName.trim(),
      district: district.trim(),
      block: block.trim(),
      city: city.trim(),
      wardNumber,
      mohalla: mohalla.trim(),
      road: road.trim(),
      houseNo: houseNo.trim(),
      street: streetCombined,
      landmark: landmark.trim(),
      pincode: pincode.trim(),
      contactName: contactName.trim(),
      receiverPhone: receiverPhone.trim(),
      formattedAddress,
      latitude,
      longitude,
      isDefault: makeDefault,
    };

    setSavingAddr(true);
    try {
      let activeSaved: SavedAddress;
      if (editingId) {
        await updateAddress(editingId, addressPayload);
        activeSaved = { id: editingId, ...addressPayload };
        await selectActiveAddress(activeSaved);
      } else {
        activeSaved = await addAddress(addressPayload);
      }

      onSelectLocation({
        formattedAddress: activeSaved.formattedAddress,
        state: activeSaved.state,
        district: activeSaved.district,
        block: activeSaved.block,
        city: activeSaved.city,
        wardNumber: activeSaved.wardNumber,
        mohalla: activeSaved.mohalla,
        road: activeSaved.road,
        houseNo: activeSaved.houseNo,
        postalCode: activeSaved.pincode,
        landmark: activeSaved.landmark,
        contactName: activeSaved.contactName,
        receiverPhone: activeSaved.receiverPhone,
        latitude,
        longitude,
      });
      setMode("LIST");
      onClose();
    } catch (err: any) {
      Alert.alert("Error", err?.message || "Failed to save address.");
    } finally {
      setSavingAddr(false);
    }
  };

  const handleSelectSavedCard = async (addr: SavedAddress) => {
    if (!isValidMapCoordinate(addr.latitude, addr.longitude)) {
      Alert.alert("Address Needs Map Pin", "Edit this saved address and set a valid map pin before selecting it.");
      return;
    }
    setOpenMenuId(null);
    await selectActiveAddress(addr);
    onSelectLocation({
      formattedAddress: addr.formattedAddress,
      state: addr.state,
      district: addr.district,
      block: addr.block,
      city: addr.city,
      wardNumber: addr.wardNumber,
      mohalla: addr.mohalla,
      road: addr.road,
      houseNo: addr.houseNo,
      postalCode: addr.pincode,
      landmark: addr.landmark || addr.tag,
      contactName: addr.contactName,
      receiverPhone: addr.receiverPhone,
      latitude: Number(addr.latitude),
      longitude: Number(addr.longitude),
    });
    onClose();
  };

  const handleDeleteSaved = (addr: SavedAddress) => {
    setOpenMenuId(null);
    Alert.alert("Delete Address?", `Remove your saved "${addr.tag}" address?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => deleteAddress(addr.id),
      },
    ]);
  };

  const handleCustomAddressSubmit = async () => {
    if (!searchQuery.trim()) return;
    setSearching(true);
    try {
      const geocoded = await LocationService.geocodeAddress(searchQuery.trim());
      setSearchQuery("");
      await verifyServiceability({
        lat: geocoded.latitude,
        lng: geocoded.longitude,
        pincode: geocoded.postalCode,
      });
      onSelectLocation({
        formattedAddress: geocoded.formattedAddress,
        city: geocoded.city || geocoded.district || searchQuery.trim(),
        district: geocoded.district,
        state: geocoded.region,
        postalCode: geocoded.postalCode,
        landmark: geocoded.landmark,
        latitude: geocoded.latitude,
        longitude: geocoded.longitude,
      });
      onClose();
    } catch {
      Alert.alert("Address Not Located", "Could not find coordinates. Use 'Use current location' or add your address manually.");
    } finally {
      setSearching(false);
    }
  };

  const renderTagIcon = (addrTag: string, selected: boolean) => {
    const color = selected ? "#0b532f" : "#475569";
    if (addrTag === "Home") return <Home size={18} color={color} />;
    if (addrTag === "Work") return <Briefcase size={18} color={color} />;
    return <MapPin size={18} color={color} />;
  };

  const computeDistanceLabel = (addr: SavedAddress) => {
    if (addr.wardNumber) {
      return `Ward ${addr.wardNumber}${addr.mohalla ? ` • ${addr.mohalla}` : ""}`;
    }
    return addr.city || "Saved";
  };

  return (
    <Modal visible={visible} animationType="slide" transparent={true} onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.overlay}
      >
        <View style={styles.sheet}>
          <View style={styles.sheetHandle} />
          {/* Header */}
          <View style={styles.headerRow}>
            <View style={{ flexDirection: "row", alignItems: "center", flex: 1 }}>
              {mode === "ADD" && (
                <TouchableOpacity onPress={() => setMode("LIST")} style={styles.backBtn}>
                  <ChevronLeft size={20} color="#0f172a" />
                </TouchableOpacity>
              )}
              <View>
                <Text style={styles.sheetTitle}>
                  {mode === "ADD"
                    ? editingId
                      ? "Edit Doorstep Address"
                      : "Add Doorstep Address"
                    : "Select delivery location"}
                </Text>
                <Text style={styles.sheetSubtitle}>
                  {mode === "ADD"
                    ? "State → District → Block → Ward (1–26) → Mohalla + Map Pin"
                    : "Choose GPS, saved address, or add a structured address"}
                </Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} activeOpacity={0.7}>
              <X size={20} color="#64748b" />
            </TouchableOpacity>
          </View>

          {mode === "ADD" ? (
            /* ================= STRUCTURED ADD / EDIT ADDRESS FORM ================= */
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              automaticallyAdjustKeyboardInsets={true}
              contentContainerStyle={{ paddingBottom: 40 }}
            >
              {/* 1. State -> District */}
              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.formLabel}>STATE *</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="Bihar"
                    placeholderTextColor="#94a3b8"
                    value={stateName}
                    onChangeText={setStateName}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.formLabel}>DISTRICT *</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="Bhagalpur"
                    placeholderTextColor="#94a3b8"
                    value={district}
                    onChangeText={setDistrict}
                  />
                </View>
              </View>

              {/* 2. Block -> City */}
              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.formLabel}>BLOCK *</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="Sultanganj"
                    placeholderTextColor="#94a3b8"
                    value={block}
                    onChangeText={setBlock}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.formLabel}>CITY / TOWN *</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="Sultanganj"
                    placeholderTextColor="#94a3b8"
                    value={city}
                    onChangeText={setCity}
                  />
                </View>
              </View>

              {/* 3. Ward Number Dropdown (1-26) */}
              <Text style={styles.formLabel}>WARD NUMBER (1–26) *</Text>
              <TouchableOpacity
                onPress={() => setWardPickerOpen(!wardPickerOpen)}
                style={styles.dropdownTrigger}
                activeOpacity={0.8}
              >
                <Text style={[styles.dropdownText, !wardNumber && { color: "#94a3b8" }]}>
                  {wardNumber
                    ? `Ward ${wardNumber}${mohallaSuggestions.length > 0 ? ` (${mohallaSuggestions.length} areas listed)` : ""}`
                    : "Select Ward Number (1 to 26)"}
                </Text>
                <ChevronDown size={18} color="#475569" />
              </TouchableOpacity>

              {wardPickerOpen && (
                <View style={styles.wardGridBox}>
                  <ScrollView style={{ maxHeight: 190 }} nestedScrollEnabled>
                    <View style={styles.wardGrid}>
                      {availableWards.map((w) => {
                        const selected = Number(wardNumber) === Number(w.number);
                        return (
                          <TouchableOpacity
                            key={w.number}
                            onPress={() => {
                              setWardNumber(w.number);
                              setWardPickerOpen(false);
                            }}
                            style={[styles.wardChip, selected && styles.wardChipSelected]}
                          >
                            <Text style={[styles.wardChipText, selected && styles.wardChipTextSelected]}>
                              Ward {w.number}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </ScrollView>
                </View>
              )}

              {/* 4. Mohalla / Tola Suggestions + Free Text */}
              <Text style={styles.formLabel}>MOHALLA / TOLA *</Text>
              {mohallaSuggestions.length > 0 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ marginBottom: 8 }}
                  contentContainerStyle={{ gap: 6 }}
                >
                  {mohallaSuggestions.map((m) => {
                    const active = mohalla.trim().toLowerCase() === m.toLowerCase();
                    return (
                      <TouchableOpacity
                        key={m}
                        onPress={() => setMohalla(m)}
                        style={[styles.mohallaSuggestionChip, active && styles.mohallaSuggestionChipActive]}
                      >
                        <Text
                          style={[
                            styles.mohallaSuggestionText,
                            active && styles.mohallaSuggestionTextActive,
                          ]}
                        >
                          {m}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}
              <TextInput
                style={styles.formInput}
                placeholder={
                  wardNumber
                    ? "Tap a suggestion above or type Mohalla / Tola"
                    : "Select Ward above or enter Mohalla / Tola"
                }
                placeholderTextColor="#94a3b8"
                value={mohalla}
                onChangeText={setMohalla}
              />

              {/* 5. Road / Gali (Optional) & House No (Required) */}
              <Text style={styles.formLabel}>ROAD / GALI (OPTIONAL)</Text>
              <TextInput
                style={styles.formInput}
                placeholder="e.g. Station Road / Gali No. 2"
                placeholderTextColor="#94a3b8"
                value={road}
                onChangeText={setRoad}
              />

              <Text style={styles.formLabel}>HOUSE NO. / BUILDING *</Text>
              <TextInput
                style={styles.formInput}
                placeholder="e.g. House No. 14 / Shop 3"
                placeholderTextColor="#94a3b8"
                value={houseNo}
                onChangeText={setHouseNo}
              />

              {/* 6. Landmark (Optional) & PIN Code (Required) */}
              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 1.5 }}>
                  <Text style={styles.formLabel}>LANDMARK (OPTIONAL)</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="e.g. Near Kali Mandir"
                    placeholderTextColor="#94a3b8"
                    value={landmark}
                    onChangeText={setLandmark}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.formLabel}>PIN CODE *</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="813213"
                    placeholderTextColor="#94a3b8"
                    keyboardType="number-pad"
                    maxLength={6}
                    value={pincode}
                    onChangeText={setPincode}
                  />
                </View>
              </View>

              {/* 7. Contact Name & Phone */}
              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.formLabel}>CONTACT NAME *</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="Receiver name"
                    placeholderTextColor="#94a3b8"
                    value={contactName}
                    onChangeText={setContactName}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.formLabel}>PHONE NUMBER *</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="10-digit mobile"
                    placeholderTextColor="#94a3b8"
                    keyboardType="phone-pad"
                    value={receiverPhone}
                    onChangeText={setReceiverPhone}
                  />
                </View>
              </View>

              {/* 8. Draggable Map Pin & Use current location */}
              <Text style={styles.formLabel}>EXACT DOORSTEP PIN (REQUIRED) *</Text>
              <View style={{ flexDirection: "row", gap: 8, marginBottom: 10 }}>
                <TouchableOpacity
                  onPress={handleAutoFillFormWithGps}
                  disabled={detectingGps}
                  style={[styles.autoFillGpsBtn, { flex: 1, marginBottom: 0 }]}
                  activeOpacity={0.85}
                >
                  {detectingGps ? (
                    <ActivityIndicator size="small" color="#ef4444" />
                  ) : (
                    <Crosshair size={15} color="#ef4444" />
                  )}
                  <Text style={styles.autoFillGpsText}>
                    {detectingGps ? "Locating..." : "Use current location"}
                  </Text>
                </TouchableOpacity>

                {!isValidMapCoordinate(formLat, formLng) && (
                  <TouchableOpacity
                    onPress={handleOpenMapAtAreaCenter}
                    style={[
                      styles.autoFillGpsBtn,
                      { flex: 1, marginBottom: 0, backgroundColor: "#eff6ff", borderColor: "#bfdbfe" },
                    ]}
                    activeOpacity={0.85}
                  >
                    <MapPin size={15} color="#1d4ed8" />
                    <Text style={[styles.autoFillGpsText, { color: "#1d4ed8" }]}>Drop Map Pin</Text>
                  </TouchableOpacity>
                )}
              </View>

              {isValidMapCoordinate(formLat, formLng) && (
                <>
                  <Text style={{ fontSize: 11, color: "#0f766e", fontWeight: "700", marginBottom: 6 }}>
                    Pin saved at: {Number(formLat).toFixed(5)}, {Number(formLng).toFixed(5)} (drag pin to fine-tune)
                  </Text>
                  <DraggableLocationMap
                    latitude={Number(formLat)}
                    longitude={Number(formLng)}
                    onCoordinateChange={(latitude, longitude) => {
                      void handleMapCoordinateChange(latitude, longitude);
                    }}
                    style={{ height: 190, borderRadius: 14, marginBottom: 10 }}
                  />
                </>
              )}

              {reverseSuggestion?.formattedAddress ? (
                <View style={styles.suggestionBox}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.suggestionTitle}>Map suggestion (reverse-geocode):</Text>
                    <Text style={styles.suggestionBody} numberOfLines={2}>
                      {reverseSuggestion.formattedAddress}
                    </Text>
                  </View>
                  <TouchableOpacity onPress={applySuggestion} style={styles.suggestionApplyBtn}>
                    <Text style={styles.suggestionApplyText}>Use PIN/Landmark</Text>
                  </TouchableOpacity>
                </View>
              ) : null}

              {/* Tag Selector */}
              <Text style={styles.formLabel}>SAVE ADDRESS AS *</Text>
              <View style={styles.tagRow}>
                {(["Home", "Work", "Other"] as const).map((t) => {
                  const active = tag === t;
                  return (
                    <TouchableOpacity
                      key={t}
                      onPress={() => setTag(t)}
                      style={[styles.tagPill, active && styles.tagPillActive]}
                    >
                      {renderTagIcon(t, active)}
                      <Text style={[styles.tagPillText, active && styles.tagPillTextActive]}>{t}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity
                onPress={() => setMakeDefault(!makeDefault)}
                style={styles.defaultCheckRow}
                activeOpacity={0.8}
              >
                <View style={[styles.checkboxBox, makeDefault && styles.checkboxBoxChecked]}>
                  {makeDefault && <Check size={13} color="#ffffff" strokeWidth={3} />}
                </View>
                <Text style={styles.defaultCheckText}>Set as default delivery address</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleSaveAddressForm}
                disabled={savingAddr}
                style={[styles.saveFormBtn, savingAddr && { opacity: 0.7 }]}
                activeOpacity={0.88}
              >
                {savingAddr ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <Text style={styles.saveFormBtnText}>
                    {editingId ? "Update & Use Address" : "Save Address & Select"}
                  </Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          ) : (
            /* ================= SAVED ADDRESSES & GPS PICKER LIST ================= */
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: 30 }}
            >
              {/* Search Bar */}
              <View style={styles.searchInputContainer}>
                <Search size={18} color="#64748b" style={{ marginRight: 8 }} />
                <TextInput
                  placeholder="Check PIN or locality (e.g. Sultanganj 813213)"
                  placeholderTextColor="#94a3b8"
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  onSubmitEditing={handleCustomAddressSubmit}
                  returnKeyType="done"
                  style={styles.searchInput}
                />
                {searchQuery.length > 0 && (
                  <TouchableOpacity
                    onPress={handleCustomAddressSubmit}
                    disabled={searching}
                    style={styles.applyBtn}
                    activeOpacity={0.8}
                  >
                    {searching ? (
                      <ActivityIndicator size="small" color="#ffffff" />
                    ) : (
                      <Text style={styles.applyBtnText}>Check</Text>
                    )}
                  </TouchableOpacity>
                )}
              </View>

              {/* Quick Actions */}
              <View style={styles.quickActionsGroup}>
                <TouchableOpacity
                  onPress={handleDetectGpsForSelection}
                  disabled={detectingGps}
                  style={styles.quickActionRow}
                  activeOpacity={0.75}
                >
                  <View style={styles.gpsIconCircle}>
                    {detectingGps ? (
                      <ActivityIndicator size="small" color="#ffffff" />
                    ) : (
                      <Crosshair size={18} color="#ffffff" />
                    )}
                  </View>
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={styles.gpsTitle}>Use current location</Text>
                    <Text style={styles.gpsSubtitle} numberOfLines={1}>
                      {detectingGps
                        ? "Detecting GPS coordinates..."
                        : "Auto-detect your live GPS & check area"}
                    </Text>
                  </View>
                  <Navigation size={16} color="#16a34a" />
                </TouchableOpacity>

                <View style={styles.quickActionDivider} />

                <TouchableOpacity
                  onPress={handleOpenAddForm}
                  style={styles.quickActionRow}
                  activeOpacity={0.75}
                >
                  <View style={styles.addAddrIconCircle}>
                    <Plus size={18} color="#0b532f" strokeWidth={2.5} />
                  </View>
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={[styles.gpsTitle, { color: "#0b532f" }]}>Add new doorstep address</Text>
                    <Text style={styles.gpsSubtitle}>
                      Ward (1–26), Mohalla, House No & Doorstep Pin
                    </Text>
                  </View>
                  <ArrowRight size={16} color="#64748b" />
                </TouchableOpacity>
              </View>

              {/* Your Saved Addresses List */}
              <Text style={styles.sectionLabel}>YOUR SAVED ADDRESSES ({savedAddresses.length})</Text>
              {savedAddresses.length === 0 ? (
                <View style={styles.emptySavedBox}>
                  <MapPin size={24} color="#94a3b8" />
                  <Text style={styles.emptySavedTitle}>No saved addresses yet</Text>
                  <Text style={styles.emptySavedSub}>
                    Tap "+ Add new address" above to enter Ward, Mohalla & doorstep pin.
                  </Text>
                </View>
              ) : (
                savedAddresses.map((addr) => {
                  const isActive = addr.id === activeAddressId;
                  const menuOpen = openMenuId === addr.id;
                  return (
                    <View key={addr.id} style={[styles.savedCard, isActive && styles.savedCardActive]}>
                      <TouchableOpacity
                        onPress={() => handleSelectSavedCard(addr)}
                        style={styles.savedCardTapArea}
                        activeOpacity={0.75}
                      >
                        <View style={[styles.savedTagIconBox, isActive && styles.savedTagIconBoxActive]}>
                          {renderTagIcon(addr.tag, isActive)}
                        </View>
                        <View style={{ flex: 1, marginLeft: 12 }}>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                            <Text style={styles.savedTagTitle}>{addr.tag}</Text>
                            <Text style={styles.savedDistText}>• {computeDistanceLabel(addr)}</Text>
                            {addr.isDefault && (
                              <View style={styles.defaultBadge}>
                                <Text style={styles.defaultBadgeText}>DEFAULT</Text>
                              </View>
                            )}
                            {isActive && (
                              <View style={styles.selectedBadge}>
                                <Check size={10} color="#16a34a" strokeWidth={3} />
                                <Text style={styles.selectedBadgeText}>ACTIVE</Text>
                              </View>
                            )}
                          </View>
                          <Text style={styles.savedFullAddr} numberOfLines={2}>
                            {addr.formattedAddress}
                          </Text>
                          {addr.receiverPhone ? (
                            <Text style={styles.savedPhoneText}>
                              {addr.contactName ? `${addr.contactName} • ` : ""}
                              {addr.receiverPhone}
                            </Text>
                          ) : null}
                        </View>
                      </TouchableOpacity>

                      {/* 3-dot Menu Trigger */}
                      <TouchableOpacity
                        onPress={() => setOpenMenuId(menuOpen ? null : addr.id)}
                        style={styles.threeDotBtn}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <MoreVertical size={18} color="#64748b" />
                      </TouchableOpacity>

                      {menuOpen && (
                        <View style={styles.inlineMenuBar}>
                          <TouchableOpacity
                            onPress={() => handleOpenEditForm(addr)}
                            style={styles.inlineMenuItem}
                          >
                            <Edit3 size={13} color="#0f172a" />
                            <Text style={styles.inlineMenuText}>Edit</Text>
                          </TouchableOpacity>
                          {!addr.isDefault && (
                            <TouchableOpacity
                              onPress={() => {
                                setOpenMenuId(null);
                                setDefaultAddress(addr.id);
                              }}
                              style={styles.inlineMenuItem}
                            >
                              <Star size={13} color="#d97706" />
                              <Text style={[styles.inlineMenuText, { color: "#b45309" }]}>Set Default</Text>
                            </TouchableOpacity>
                          )}
                          <TouchableOpacity
                            onPress={() => handleDeleteSaved(addr)}
                            style={styles.inlineMenuItem}
                          >
                            <Trash2 size={13} color="#dc2626" />
                            <Text style={[styles.inlineMenuText, { color: "#dc2626" }]}>Delete</Text>
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  );
                })
              )}

              {/* Live Active Service Areas */}
              {serviceAreas.length > 0 && (
                <>
                  <Text style={[styles.sectionLabel, { marginTop: 18 }]}>CURRENTLY SERVICEABLE AREAS</Text>
                  {serviceAreas.map((area) => (
                    <View key={area.areaId} style={styles.cityRow}>
                      <View style={[styles.cityLeft, { flex: 1, marginRight: 8 }]}>
                        <View style={styles.cityIconBox}>
                          <Building2 size={16} color="#0b532f" />
                        </View>
                        <View style={{ marginLeft: 10, flex: 1 }}>
                          <Text style={styles.cityName} numberOfLines={1}>
                            {area.city}, {area.district}
                          </Text>
                          <Text style={styles.cityState} numberOfLines={1}>
                            {area.state} • {area.wards?.length || 0} Wards • PIN {area.pincodes.join(", ")}
                          </Text>
                        </View>
                      </View>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <TouchableOpacity
                          onPress={async () => {
                            await verifyServiceability({
                              lat: area.centerLat,
                              lng: area.centerLng,
                              pincode: area.pincodes?.[0],
                              state: area.state,
                              district: area.district,
                              block: area.block,
                              city: area.city,
                            });
                            onSelectLocation({
                              formattedAddress: `${area.city}, ${area.district}, ${area.state}`,
                              state: area.state,
                              district: area.district,
                              block: area.block,
                              city: area.city,
                              postalCode: area.pincodes?.[0] || "",
                              latitude: Number(area.centerLat),
                              longitude: Number(area.centerLng),
                            });
                            onClose();
                          }}
                          style={{
                            backgroundColor: "#0b532f",
                            paddingHorizontal: 10,
                            paddingVertical: 6,
                            borderRadius: 9,
                          }}
                          activeOpacity={0.85}
                        >
                          <Text style={{ color: "#ffffff", fontSize: 11, fontWeight: "800" }}>Browse</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => {
                            resetForm(area);
                            setMode("ADD");
                          }}
                          style={{
                            backgroundColor: "#f0fdf4",
                            borderWidth: 1,
                            borderColor: "#bbf7d0",
                            paddingHorizontal: 9,
                            paddingVertical: 6,
                            borderRadius: 9,
                          }}
                          activeOpacity={0.85}
                        >
                          <Text style={{ color: "#0b532f", fontSize: 11, fontWeight: "800" }}>+ Address</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                </>
              )}
            </ScrollView>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.65)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: "#f8fafc",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 24,
    maxHeight: "92%",
    minHeight: 540,
    shadowColor: "#0f172a",
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.15,
    shadowRadius: 18,
    elevation: 20,
  },
  sheetHandle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#cbd5e1",
    alignSelf: "center",
    marginBottom: 12,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 14,
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#e2e8f0",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: "900",
    color: "#0f172a",
    letterSpacing: -0.3,
  },
  sheetSubtitle: {
    fontSize: 11,
    fontWeight: "600",
    color: "#64748b",
    marginTop: 2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#e2e8f0",
    alignItems: "center",
    justifyContent: "center",
  },
  searchInputContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 46,
    marginBottom: 14,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    fontWeight: "600",
    color: "#0f172a",
    padding: 0,
  },
  applyBtn: {
    backgroundColor: "#ef4444",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 9,
  },
  applyBtnText: {
    color: "#ffffff",
    fontWeight: "800",
    fontSize: 12,
  },
  quickActionsGroup: {
    backgroundColor: "#ffffff",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    marginBottom: 16,
    overflow: "hidden",
  },
  quickActionRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
  },
  quickActionDivider: {
    height: 1,
    backgroundColor: "#f1f5f9",
    marginHorizontal: 14,
  },
  gpsIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#16a34a",
    alignItems: "center",
    justifyContent: "center",
  },
  addAddrIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#dcfce7",
    alignItems: "center",
    justifyContent: "center",
  },
  gpsTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: "#16a34a",
  },
  gpsSubtitle: {
    fontSize: 11,
    fontWeight: "500",
    color: "#64748b",
    marginTop: 1,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: "800",
    color: "#64748b",
    letterSpacing: 0.7,
    marginBottom: 8,
  },
  emptySavedBox: {
    backgroundColor: "#ffffff",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    padding: 18,
    alignItems: "center",
    gap: 4,
  },
  emptySavedTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0f172a",
    marginTop: 4,
  },
  emptySavedSub: {
    fontSize: 11,
    color: "#64748b",
    textAlign: "center",
  },
  savedCard: {
    backgroundColor: "#ffffff",
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    marginBottom: 10,
    padding: 12,
    position: "relative",
  },
  savedCardActive: {
    borderColor: "#16a34a",
    backgroundColor: "#f0fdf4",
  },
  savedCardTapArea: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingRight: 28,
  },
  savedTagIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  savedTagIconBoxActive: {
    backgroundColor: "#dcfce7",
  },
  savedTagTitle: {
    fontSize: 14,
    fontWeight: "900",
    color: "#0f172a",
  },
  savedDistText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#64748b",
  },
  defaultBadge: {
    backgroundColor: "#fef3c7",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  defaultBadgeText: {
    fontSize: 9,
    fontWeight: "900",
    color: "#b45309",
  },
  selectedBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#dcfce7",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    gap: 2,
  },
  selectedBadgeText: {
    fontSize: 9,
    fontWeight: "900",
    color: "#15803d",
  },
  savedFullAddr: {
    fontSize: 12,
    fontWeight: "500",
    color: "#475569",
    marginTop: 4,
    lineHeight: 17,
  },
  savedPhoneText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#64748b",
    marginTop: 4,
  },
  threeDotBtn: {
    position: "absolute",
    top: 12,
    right: 10,
    padding: 4,
  },
  inlineMenuBar: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 12,
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: "#f1f5f9",
  },
  inlineMenuItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: "#f8fafc",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  inlineMenuText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#0f172a",
  },
  autoFillGpsBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#fff1f2",
    borderWidth: 1,
    borderColor: "#fecdd3",
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 10,
    marginBottom: 14,
  },
  autoFillGpsText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#ef4444",
  },
  formLabel: {
    fontSize: 10,
    fontWeight: "800",
    color: "#64748b",
    letterSpacing: 0.5,
    marginBottom: 5,
  },
  formInput: {
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    fontWeight: "600",
    color: "#0f172a",
    marginBottom: 12,
  },
  dropdownTrigger: {
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    marginBottom: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  dropdownText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#0f172a",
  },
  wardGridBox: {
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 14,
    padding: 10,
    marginBottom: 12,
  },
  wardGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  wardChip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
    backgroundColor: "#f1f5f9",
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  wardChipSelected: {
    backgroundColor: "#0f172a",
    borderColor: "#0f172a",
  },
  wardChipText: {
    fontSize: 11,
    fontWeight: "800",
    color: "#334155",
  },
  wardChipTextSelected: {
    color: "#ffffff",
  },
  mohallaSuggestionChip: {
    backgroundColor: "#ecfdf5",
    borderWidth: 1,
    borderColor: "#a7f3d0",
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  mohallaSuggestionChipActive: {
    backgroundColor: "#065f46",
    borderColor: "#065f46",
  },
  mohallaSuggestionText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#065f46",
  },
  mohallaSuggestionTextActive: {
    color: "#ffffff",
  },
  suggestionBox: {
    backgroundColor: "#eff6ff",
    borderWidth: 1,
    borderColor: "#bfdbfe",
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  suggestionTitle: {
    fontSize: 10,
    fontWeight: "800",
    color: "#1e40af",
    textTransform: "uppercase",
  },
  suggestionBody: {
    fontSize: 11,
    color: "#1e3a8a",
    marginTop: 2,
  },
  suggestionApplyBtn: {
    backgroundColor: "#1d4ed8",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  suggestionApplyText: {
    color: "#ffffff",
    fontSize: 10,
    fontWeight: "800",
  },
  tagRow: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 14,
  },
  tagPill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#e2e8f0",
  },
  tagPillActive: {
    borderColor: "#ef4444",
    backgroundColor: "#fff1f2",
  },
  tagPillText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#475569",
  },
  tagPillTextActive: {
    color: "#ef4444",
    fontWeight: "800",
  },
  defaultCheckRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 4,
    marginBottom: 16,
  },
  checkboxBox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: "#cbd5e1",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ffffff",
  },
  checkboxBoxChecked: {
    backgroundColor: "#ef4444",
    borderColor: "#ef4444",
  },
  defaultCheckText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#334155",
  },
  saveFormBtn: {
    backgroundColor: "#ef4444",
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  saveFormBtnText: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "900",
  },
  cityRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 14,
    marginBottom: 6,
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  cityLeft: {
    flexDirection: "row",
    alignItems: "center",
  },
  cityIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: "#dcfce7",
    alignItems: "center",
    justifyContent: "center",
  },
  cityName: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0f172a",
  },
  cityState: {
    fontSize: 11,
    color: "#64748b",
  },
});
