import React, { useState, useEffect, useRef } from "react";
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
} from "lucide-react-native";
import { LocationService, UserAddressDetails } from "../../services/location.service";
import { useAddressStore } from "../../store/useAddressStore";
import { useAuthStore } from "../../store/useAuthStore";
import { SavedAddress } from "../../types";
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
  } = useAddressStore();

  const [mode, setMode] = useState<"LIST" | "ADD">(initialMode);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [detectingGps, setDetectingGps] = useState(false);
  const [searching, setSearching] = useState(false);
  const [savingAddr, setSavingAddr] = useState(false);

  // Add/Edit Address Form State
  const [tag, setTag] = useState<"Home" | "Work" | "Other">("Home");
  const [houseNo, setHouseNo] = useState("");
  const [street, setStreet] = useState("");
  const [landmark, setLandmark] = useState("");
  const [city, setCity] = useState(user?.city || "");
  const [pincode, setPincode] = useState("");
  const [receiverPhone, setReceiverPhone] = useState(user?.phoneNumber || "");
  const [formLat, setFormLat] = useState<number | undefined>(undefined);
  const [formLng, setFormLng] = useState<number | undefined>(undefined);
  const [makeDefault, setMakeDefault] = useState(true);
  const reverseGeocodeRequestId = useRef(0);

  const popularCities = LocationService.getPopularCities();

  useEffect(() => {
    if (visible) {
      setMode(initialMode);
      setOpenMenuId(null);
      initAddresses(user);
      if (initialMode === "ADD") {
        resetForm();
      }
    }
  }, [visible, initialMode, user?.id]);

  const resetForm = () => {
    setEditingId(null);
    setTag("Home");
    setHouseNo("");
    setStreet("");
    setLandmark("");
    setCity(currentLocation?.city || user?.city || "");
    setPincode(currentLocation?.postalCode || "");
    setReceiverPhone(user?.phoneNumber || "");
    setFormLat(currentLocation?.latitude);
    setFormLng(currentLocation?.longitude);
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
    setHouseNo(addr.houseNo || "");
    setStreet(addr.street || addr.formattedAddress || "");
    setLandmark(addr.landmark || "");
    setCity(addr.city || "");
    setPincode(addr.pincode || "");
    setReceiverPhone(addr.receiverPhone || user?.phoneNumber || "");
    setFormLat(addr.latitude);
    setFormLng(addr.longitude);
    setMakeDefault(Boolean(addr.isDefault));
    setMode("ADD");
  };

  const handleDetectGpsForSelection = async () => {
    setDetectingGps(true);
    try {
      const loc = await LocationService.getCurrentLocation();
      if (!isValidMapCoordinate(loc.latitude, loc.longitude)) {
        throw new Error("Device returned invalid GPS coordinates.");
      }
      setHouseNo("");
      setStreet(loc.formattedAddress || "");
      setLandmark(loc.landmark || "");
      setCity(loc.city || "");
      setPincode(loc.postalCode || "");
      setFormLat(loc.latitude);
      setFormLng(loc.longitude);
      setMode("ADD");
    } catch {
      Alert.alert("Location Required", "Allow device location or select a saved address with coordinates.");
    } finally {
      setDetectingGps(false);
    }
  };

  const handleAutoFillFormWithGps = async () => {
    setDetectingGps(true);
    try {
      const loc = await LocationService.getCurrentLocation();
      if (!isValidMapCoordinate(loc.latitude, loc.longitude)) {
        throw new Error("Device returned invalid GPS coordinates.");
      }
      setStreet(loc.formattedAddress || "");
      if (loc.landmark) setLandmark(loc.landmark);
      if (loc.city) setCity(loc.city);
      if (loc.postalCode) setPincode(loc.postalCode);
      setFormLat(loc.latitude);
      setFormLng(loc.longitude);
    } catch {
      Alert.alert("Location Notice", "Could not detect GPS cleanly. Please enter address manually.");
    } finally {
      setDetectingGps(false);
    }
  };

  const handleMapCoordinateChange = async (latitude: number, longitude: number) => {
    setFormLat(latitude);
    setFormLng(longitude);
    const requestId = ++reverseGeocodeRequestId.current;
    try {
      const location = await LocationService.reverseGeocodeCoordinates(latitude, longitude);
      if (requestId !== reverseGeocodeRequestId.current) return;
      setStreet(location.formattedAddress);
      setLandmark(location.landmark || "");
      setCity(location.city || "");
      setPincode(location.postalCode || "");
    } catch (error) {
      if (requestId !== reverseGeocodeRequestId.current) return;
      Alert.alert(
        "Address Lookup Failed",
        error instanceof Error ? error.message : "Enter the address for this map pin manually."
      );
    }
  };

  const handleSaveAddressForm = async () => {
    if (!houseNo.trim() && !street.trim()) {
      Alert.alert("Address Required", "Please enter your House/Flat No. and Road/Area details.");
      return;
    }
    if (!street.trim()) {
      Alert.alert("Road / Area Required", "Please enter your Apartment, Road, or Area name.");
      return;
    }
    if (!city.trim()) {
      Alert.alert("City Required", "Please enter your city.");
      return;
    }

    const cleanParts = [
      houseNo.trim(),
      street.trim(),
      landmark.trim() ? `Near ${landmark.trim()}` : "",
      city.trim(),
      pincode.trim(),
    ].filter(Boolean);
    const formattedAddress = cleanParts.join(", ");

    let latitude = formLat;
    let longitude = formLng;
    const hasCoords =
      typeof latitude === "number" &&
      typeof longitude === "number" &&
      Number.isFinite(latitude) &&
      Number.isFinite(longitude) &&
      Math.abs(latitude) <= 90 &&
      Math.abs(longitude) <= 180 &&
      !(latitude === 0 && longitude === 0);

    setSavingAddr(true);
    try {
      if (!hasCoords) {
        try {
          const geocoded = await LocationService.geocodeAddress(
            [street.trim(), city.trim(), pincode.trim(), "India"].filter(Boolean).join(", ")
          );
          latitude = geocoded.latitude;
          longitude = geocoded.longitude;
        } catch {
          try {
            const cityGeocoded = await LocationService.geocodeAddress(`${city.trim()}, India`);
            latitude = cityGeocoded.latitude;
            longitude = cityGeocoded.longitude;
          } catch {
            try {
              const gpsLoc = await LocationService.getCurrentLocation();
              latitude = gpsLoc.latitude;
              longitude = gpsLoc.longitude;
            } catch {
              setSavingAddr(false);
              Alert.alert("Pin Required", "Could not locate this address automatically. Please tap 'GPS' to place a map pin.");
              return;
            }
          }
        }
        setFormLat(latitude);
        setFormLng(longitude);
      }

      if (typeof latitude !== "number" || typeof longitude !== "number") {
        setSavingAddr(false);
        Alert.alert("Pin Required", "Use device GPS or enter a valid city/area before saving.");
        return;
      }
      if (editingId) {
        await updateAddress(editingId, {
          tag,
          houseNo: houseNo.trim(),
          street: street.trim(),
          landmark: landmark.trim(),
          city: city.trim(),
          pincode: pincode.trim(),
          receiverPhone: receiverPhone.trim() || user?.phoneNumber || "",
          formattedAddress,
          latitude,
          longitude,
          isDefault: makeDefault,
        });
        const updatedAddr: SavedAddress = {
          id: editingId,
          tag,
          houseNo: houseNo.trim(),
          street: street.trim(),
          landmark: landmark.trim(),
          city: city.trim(),
          pincode: pincode.trim(),
          receiverPhone: receiverPhone.trim() || user?.phoneNumber || "",
          formattedAddress,
          latitude,
          longitude,
          isDefault: makeDefault,
        };
        await selectActiveAddress(updatedAddr);
        onSelectLocation({
          formattedAddress,
          city: city.trim(),
          postalCode: pincode.trim(),
          landmark: landmark.trim(),
          latitude,
          longitude,
        });
      } else {
        const created = await addAddress({
          tag,
          houseNo: houseNo.trim(),
          street: street.trim(),
          landmark: landmark.trim(),
          city: city.trim(),
          pincode: pincode.trim(),
          receiverPhone: receiverPhone.trim() || user?.phoneNumber || "",
          formattedAddress,
          latitude,
          longitude,
          isDefault: makeDefault,
        });
        onSelectLocation({
          formattedAddress: created.formattedAddress,
          city: created.city,
          postalCode: created.pincode,
          landmark: created.landmark,
          latitude,
          longitude,
        });
      }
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
      Alert.alert("Address Needs Location", "Edit this saved address and set a valid map pin before selecting it.");
      return;
    }
    setOpenMenuId(null);
    await selectActiveAddress(addr);
    onSelectLocation({
      formattedAddress: addr.formattedAddress,
      city: addr.city,
      postalCode: addr.pincode,
      landmark: addr.landmark || addr.tag,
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
      setHouseNo("");
      setStreet(geocoded.formattedAddress);
      setLandmark(geocoded.landmark || "");
      setCity(geocoded.city || "");
      setPincode(geocoded.postalCode || "");
      setFormLat(geocoded.latitude);
      setFormLng(geocoded.longitude);
      setMode("ADD");
    } catch {
      Alert.alert("Address Not Located", "Could not find coordinates. Please use GPS or select a valid address.");
    } finally {
      setSearching(false);
    }
  };

  const handleSelectPopularCity = async (c: { name: string; state: string }) => {
    setCity(c.name);
    setStreet("");
    setFormLat(undefined);
    setFormLng(undefined);
    setMode("ADD");
  };

  const renderTagIcon = (addrTag: string, selected: boolean) => {
    const color = selected ? "#ef4444" : "#475569";
    if (addrTag === "Home") return <Home size={18} color={color} />;
    if (addrTag === "Work") return <Briefcase size={18} color={color} />;
    return <MapPin size={18} color={color} />;
  };

  const computeDistanceLabel = (addr: SavedAddress) => {
    const addressLatitude = addr.latitude;
    const addressLongitude = addr.longitude;
    if (
      currentLocation &&
      isValidMapCoordinate(currentLocation.latitude, currentLocation.longitude) &&
      typeof addressLatitude === "number" &&
      typeof addressLongitude === "number" &&
      isValidMapCoordinate(addressLatitude, addressLongitude)
    ) {
      const km = LocationService.calculateDistanceKm(
        currentLocation.latitude,
        currentLocation.longitude,
        addressLatitude,
        addressLongitude
      );
      if (km < 500) {
        return LocationService.formatDistance(km) + " away";
      }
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
          {/* Header */}
          <View style={styles.headerRow}>
            <View style={{ flexDirection: "row", alignItems: "center", flex: 1 }}>
              {mode === "ADD" && (
                <TouchableOpacity
                  onPress={() => setMode("LIST")}
                  style={styles.backBtn}
                >
                  <ChevronLeft size={20} color="#0f172a" />
                </TouchableOpacity>
              )}
              <View>
                <Text style={styles.sheetTitle}>
                  {mode === "ADD"
                    ? editingId
                      ? "Edit Saved Address"
                      : "Add New Address"
                    : "Select delivery location"}
                </Text>
                <Text style={styles.sheetSubtitle}>
                  {mode === "ADD"
                    ? "Enter complete doorstep details for fast delivery"
                    : "Choose GPS, saved address, or add a new doorstep"}
                </Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} activeOpacity={0.7}>
              <X size={20} color="#64748b" />
            </TouchableOpacity>
          </View>

          {mode === "ADD" ? (
            /* ================= ADD / EDIT ADDRESS FORM ================= */
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              automaticallyAdjustKeyboardInsets={true}
              contentContainerStyle={{ paddingBottom: 40 }}
            >
              {/* Auto-Fill with Current GPS Button */}
              <TouchableOpacity
                onPress={handleAutoFillFormWithGps}
                disabled={detectingGps}
                style={styles.autoFillGpsBtn}
                activeOpacity={0.85}
              >
                {detectingGps ? (
                  <ActivityIndicator size="small" color="#ef4444" />
                ) : (
                  <Crosshair size={16} color="#ef4444" />
                )}
                <Text style={styles.autoFillGpsText}>
                  {detectingGps ? "Detecting GPS Coordinates..." : "Use current location to auto-fill"}
                </Text>
              </TouchableOpacity>

              {isValidMapCoordinate(formLat, formLng) && (
                <>
                  <Text style={styles.formLabel}>DRAG THE PIN TO YOUR DOORSTEP</Text>
                  <DraggableLocationMap
                    latitude={Number(formLat)}
                    longitude={Number(formLng)}
                    onCoordinateChange={(latitude, longitude) => {
                      void handleMapCoordinateChange(latitude, longitude);
                    }}
                    style={{ height: 190, borderRadius: 14, marginBottom: 14 }}
                  />
                </>
              )}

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
                      <Text style={[styles.tagPillText, active && styles.tagPillTextActive]}>
                        {t}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.formLabel}>HOUSE / FLAT / FLOOR NO. *</Text>
              <TextInput
                style={styles.formInput}
                placeholder="e.g. Flat 402, Shivam Residency"
                placeholderTextColor="#94a3b8"
                value={houseNo}
                onChangeText={setHouseNo}
              />

              <Text style={styles.formLabel}>APARTMENT / ROAD / AREA *</Text>
              <TextInput
                style={styles.formInput}
                placeholder="e.g. Rahmatnagar, Dilgouri Road"
                placeholderTextColor="#94a3b8"
                value={street}
                onChangeText={setStreet}
              />

              <Text style={styles.formLabel}>LANDMARK (OPTIONAL)</Text>
              <TextInput
                style={styles.formInput}
                placeholder="e.g. Near Railway Station / Kali Mandir"
                placeholderTextColor="#94a3b8"
                value={landmark}
                onChangeText={setLandmark}
              />

              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 1.3 }}>
                  <Text style={styles.formLabel}>CITY *</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="Bhagalpur / Patna"
                    placeholderTextColor="#94a3b8"
                    value={city}
                    onChangeText={setCity}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.formLabel}>PINCODE</Text>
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

              <Text style={styles.formLabel}>RECEIVER PHONE NUMBER *</Text>
              <TextInput
                style={styles.formInput}
                placeholder="+91 98765 43210"
                placeholderTextColor="#94a3b8"
                keyboardType="phone-pad"
                value={receiverPhone}
                onChangeText={setReceiverPhone}
              />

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
                  placeholder="Search for area, street name (e.g. Boring Road)"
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
                      <Text style={styles.applyBtnText}>Set</Text>
                    )}
                  </TouchableOpacity>
                )}
              </View>

              {/* Blinkit Action Block: Use current location + Add new address */}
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
                        : currentLocation?.formattedAddress || "Auto-detect doorstep via GPS"}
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
                    <Plus size={18} color="#ef4444" strokeWidth={2.5} />
                  </View>
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={[styles.gpsTitle, { color: "#ef4444" }]}>+ Add new address</Text>
                    <Text style={styles.gpsSubtitle}>
                      Save Home, Work or Other doorstep addresses
                    </Text>
                  </View>
                  <ArrowRight size={16} color="#94a3b8" />
                </TouchableOpacity>
              </View>

              {/* Your Saved Addresses List */}
              <Text style={styles.sectionLabel}>YOUR SAVED ADDRESSES ({savedAddresses.length})</Text>
              {savedAddresses.length === 0 ? (
                <View style={styles.emptySavedBox}>
                  <MapPin size={24} color="#94a3b8" />
                  <Text style={styles.emptySavedTitle}>No saved addresses yet</Text>
                  <Text style={styles.emptySavedSub}>
                    Tap "+ Add new address" above to save your Home or Work address for 1-tap checkout.
                  </Text>
                </View>
              ) : (
                savedAddresses.map((addr) => {
                  const isActive = addr.id === activeAddressId;
                  const menuOpen = openMenuId === addr.id;
                  return (
                    <View
                      key={addr.id}
                      style={[styles.savedCard, isActive && styles.savedCardActive]}
                    >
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
                              Phone: {addr.receiverPhone}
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

                      {/* Inline 3-dot Menu Options */}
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

              {/* Popular Cities & Hubs */}
              <Text style={[styles.sectionLabel, { marginTop: 18 }]}>POPULAR SERVICE CITIES</Text>
              {popularCities.map((c, idx) => {
                const isSelected =
                  currentLocation?.city?.toLowerCase() === c.name.toLowerCase();

                return (
                  <TouchableOpacity
                    key={idx}
                    onPress={() => handleSelectPopularCity(c)}
                    style={[styles.cityRow, isSelected ? styles.cityRowSelected : null]}
                    activeOpacity={0.7}
                  >
                    <View style={styles.cityLeft}>
                      <View style={[styles.cityIconBox, isSelected ? styles.cityIconBoxSelected : null]}>
                        <Building2 size={16} color={isSelected ? "#ef4444" : "#64748b"} />
                      </View>
                      <View style={{ marginLeft: 12 }}>
                        <Text style={[styles.cityName, isSelected ? styles.cityNameSelected : null]}>
                          {c.name}
                        </Text>
                        <Text style={styles.cityState}>{c.state} • Express Service Available</Text>
                      </View>
                    </View>
                    {isSelected ? (
                      <Check size={18} color="#ef4444" />
                    ) : (
                      <ArrowRight size={16} color="#cbd5e1" />
                    )}
                  </TouchableOpacity>
                );
              })}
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
    paddingTop: 18,
    paddingBottom: 24,
    maxHeight: "90%",
    minHeight: 520,
    shadowColor: "#0f172a",
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.15,
    shadowRadius: 18,
    elevation: 20,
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
    backgroundColor: "#fee2e2",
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
    borderColor: "#ef4444",
    backgroundColor: "#fffbfa",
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
    backgroundColor: "#fee2e2",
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
    gap: 8,
    backgroundColor: "#fff1f2",
    borderWidth: 1,
    borderColor: "#fecdd3",
    borderRadius: 12,
    paddingVertical: 11,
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
  cityRowSelected: {
    backgroundColor: "#fff1f2",
    borderColor: "#fecdd3",
  },
  cityLeft: {
    flexDirection: "row",
    alignItems: "center",
  },
  cityIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
  },
  cityIconBoxSelected: {
    backgroundColor: "#fee2e2",
  },
  cityName: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0f172a",
  },
  cityNameSelected: {
    color: "#ef4444",
  },
  cityState: {
    fontSize: 11,
    color: "#64748b",
  },
});
