import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import io from "socket.io-client";
import {
  View,
  Text,
  TextInput,
  ScrollView,
  TouchableOpacity,
  Modal,
  ActivityIndicator,
  StyleSheet,
  Dimensions,
  Linking,
  Alert,
  Image,
  RefreshControl,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { useRouter, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuthStore } from "../../../src/store/useAuthStore";
import { useBookingStore } from "../../../src/store/useBookingStore";
import { Category, Subcategory, Booking, BookingStatus, BookingFormConfig } from "../../../src/types";
import DynamicFormBuilder from "../../../src/components/booking/DynamicFormBuilder";
import SafeImage from "../../../src/components/common/SafeImage";
import {
  catalogKeys,
  fetchCatalogBanners,
  fetchCatalogCategories,
  fetchCatalogOffers,
  fetchCatalogProducts,
  fetchCatalogServices,
  filterLiveServicesByCategory,
} from "../../../src/api/catalog";
import SponsoredAdsBanner from "../../../src/components/common/SponsoredAdsBanner";
import { LocationService, UserAddressDetails } from "../../../src/services/location.service";
import LocationPickerModal from "../../../src/components/location/LocationPickerModal";
import UnserviceableBanner from "../../../src/components/location/UnserviceableBanner";
import { fetchServiceAreas, PublicServiceArea } from "../../../src/api/serviceability";
import { useAddressStore } from "../../../src/store/useAddressStore";
import { sendNewJobDispatchNotification } from "../../../src/utils/notifications";
import AIChatSupportModal from "../../../src/components/common/AIChatSupportModal";
import VoiceBookingModal from "../../../src/components/common/VoiceBookingModal";
import ProductCatalogModal from "../../../src/components/ecommerce/ProductCatalogModal";
import BrandRepairModal from "../../../src/components/booking/BrandRepairModal";
import GSTInvoiceModal from "../../../src/components/booking/GSTInvoiceModal";
import RatingReviewModal from "../../../src/components/booking/RatingReviewModal";
import AllServicesModal from "../../../src/components/booking/AllServicesModal";
import ServiceSubListDrillDown from "../../../src/components/booking/ServiceSubListDrillDown";
import LanguageCitySelectorModal from "../../../src/components/common/LanguageCitySelectorModal";
import CallSimulationModal from "../../../src/components/common/CallSimulationModal";
import InAppAdminPortalModal from "../../../src/components/admin/InAppAdminPortalModal";
import ShopRegistrationModal from "../../../src/components/shop/ShopRegistrationModal";
import MerchantHubModal from "../../../src/components/merchant/MerchantHubModal";
import { apiClient } from "../../../src/api/apiClient";
import {
  Store,
  Utensils,
  Smartphone,
  Scissors,
  Wrench,
  Search,
  MapPin,
  ChevronRight,
  Sparkles,
  X,
  Compass,
  ArrowRight,
  ShieldCheck,
  Star,
  Clock,
  Zap,
  Wind,
  Droplets,
  Hammer,
  Paintbrush,
  Camera,
  Droplet,
  Disc,
  Snowflake,
  Bug,
  Mic,
  Bot,
  ShoppingBag,
  FileText,
  Phone,
  Video,
  Globe,
  Tag,
  ShieldAlert,
  MessageCircle,
  Bell,
  User,
  Plus,
  ShoppingCart,
  Lock,
  Truck,
  Wallet,
  CheckCircle2,
} from "lucide-react-native";

const SUGGESTIONS = [
  "Electrician",
  "Parlour",
  "Mobile",
  "Grocery",
  "AC Repair",
  "Cleaning",
];

export default function CustomerHomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user } = useAuthStore();
  const {
    activeBooking,
    initDraftBooking,
    draftBooking,
    setActiveBooking,
    addBookingToHistory,
  } = useBookingStore();

  const queryClient = useQueryClient();
  const categoriesQuery = useQuery({ queryKey: catalogKeys.categories, queryFn: () => fetchCatalogCategories(), staleTime: 0 });
  const servicesQuery = useQuery({ queryKey: catalogKeys.services, queryFn: () => fetchCatalogServices(), staleTime: 0 });
  const bannersQuery = useQuery({ queryKey: catalogKeys.banners, queryFn: () => fetchCatalogBanners(), staleTime: 0 });
  const offersQuery = useQuery({ queryKey: catalogKeys.offers, queryFn: () => fetchCatalogOffers(), staleTime: 0 });
  const liveServices = servicesQuery.data ?? [];
  const adsCarouselQuery = useQuery({
    queryKey: ["catalog", "home-ads"],
    queryFn: async () => {
      try {
        const res = await apiClient.get("/ads", { params: { active: "true" } });
        return Array.isArray(res.data?.ads) ? res.data.ads : [];
      } catch {
        return [];
      }
    },
    staleTime: 10000,
  });
  const productsQuery = useQuery({ queryKey: catalogKeys.products, queryFn: () => fetchCatalogProducts(), staleTime: 0 });
  const serviceAreasQuery = useQuery({
    queryKey: ["serviceability", "areas"],
    queryFn: fetchServiceAreas,
    staleTime: 60000,
  });
  const serviceAreas = serviceAreasQuery.data ?? [];
  const rawCategories = categoriesQuery.data ?? [];
  const categories = useMemo(() => {
    const seen = new Set<string>();
    return rawCategories.filter((c) => {
      const norm = (c.name || c.slug || "").toLowerCase();
      const key =
        norm.includes("salon") || norm.includes("parlour") || norm.includes("beauty")
          ? "beauty_parlour"
          : norm;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [rawCategories]);
  const banners = bannersQuery.data ?? [];
  const specialOffers = useMemo(() => {
    const baseOffers = (offersQuery.data && offersQuery.data.length > 0) ? offersQuery.data : banners;
    const mappedAds = (adsCarouselQuery.data || []).map((ad: any) => ({
      id: `ad_${ad._id || ad.id}`,
      title: ad.title,
      subtitle: ad.subtitle || "Featured Sponsored Promotion",
      tag: "SPONSORED AD",
      imageUrl: ad.imageUrl,
      targetCategory: ad.targetValue || "",
      targetType: ad.targetType || "category",
      targetValue: ad.targetValue || "",
      ctaText: ad.ctaText || "Explore Now",
      isActive: true,
      order: ad.priority || 0,
    }));
    return [...mappedAds, ...baseOffers];
  }, [adsCarouselQuery.data, offersQuery.data, banners]);
  const topDeals = (productsQuery.data ?? []).filter(
    (p) => Number(p.price) > 0 && !p.name?.toLowerCase().includes("home")
  );
  const shopsQuery = useQuery({
    queryKey: ["nearbyShops"],
    queryFn: async () => {
      const res = await apiClient.get("/catalog/shops");
      return Array.isArray(res.data?.shops) ? res.data.shops : [];
    },
    staleTime: 0,
  });
  const localShops = Array.isArray(shopsQuery.data) ? shopsQuery.data : [];

  // Focus refetch for instant live sync
  useFocusEffect(
    useCallback(() => {
      categoriesQuery.refetch();
      servicesQuery.refetch();
      bannersQuery.refetch();
      offersQuery.refetch();
      adsCarouselQuery.refetch();
      productsQuery.refetch();
      shopsQuery.refetch();
    }, [categoriesQuery, servicesQuery, bannersQuery, offersQuery, adsCarouselQuery, productsQuery, shopsQuery])
  );

  // Real-time Socket.IO synchronization for live products, shops & catalog updates
  useEffect(() => {
    const socket = io(
      process.env.EXPO_PUBLIC_API_URL?.replace(/\/api\/?$/, "") || "https://multiserviceapp-4pdw.onrender.com",
      { transports: ["websocket", "polling"], reconnectionAttempts: 5 }
    );
    const handleProductUpdate = () => {
      queryClient.invalidateQueries({ queryKey: catalogKeys.products });
      productsQuery.refetch();
    };
    const handleShopUpdate = () => {
      queryClient.invalidateQueries({ queryKey: ["nearbyShops"] });
      shopsQuery.refetch();
    };
    const handleServiceCatalogUpdate = () => {
      queryClient.invalidateQueries({ queryKey: catalogKeys.services });
      queryClient.invalidateQueries({ queryKey: catalogKeys.categories });
      servicesQuery.refetch();
      categoriesQuery.refetch();
    };
    socket.on("product:change", handleProductUpdate);
    socket.on("product:updated", handleProductUpdate);
    socket.on("shop:updated", handleShopUpdate);
    socket.on("service:updated", handleServiceCatalogUpdate);
    socket.on("category:updated", handleServiceCatalogUpdate);
    socket.on("ads:updated", () => {
      queryClient.invalidateQueries({ queryKey: ["catalog", "home-ads"] });
      adsCarouselQuery.refetch();
    });
    socket.on("catalog_updated", () => {
      queryClient.invalidateQueries({ queryKey: catalogKeys.products });
      queryClient.invalidateQueries({ queryKey: catalogKeys.categories });
      queryClient.invalidateQueries({ queryKey: catalogKeys.services });
      queryClient.invalidateQueries({ queryKey: catalogKeys.banners });
      queryClient.invalidateQueries({ queryKey: ["catalog", "home-ads"] });
      queryClient.invalidateQueries({ queryKey: ["nearbyShops"] });
      productsQuery.refetch();
      categoriesQuery.refetch();
      servicesQuery.refetch();
      bannersQuery.refetch();
      adsCarouselQuery.refetch();
      shopsQuery.refetch();
    });
    return () => {
      socket.disconnect();
    };
  }, [queryClient, productsQuery, categoriesQuery, servicesQuery, bannersQuery, adsCarouselQuery, shopsQuery]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null);
  const [selectedSubcategory, setSelectedSubcategory] = useState<Subcategory | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isLocationModalOpen, setIsLocationModalOpen] = useState(false);
  const [currentPrice, setCurrentPrice] = useState(0);
  const [bookingLoading, setBookingLoading] = useState(false);
  const [liveLocation, setLiveLocation] = useState<UserAddressDetails | null>(null);
  const [detectingGps, setDetectingGps] = useState(false);
  const serviceability = useAddressStore((s) => s.serviceability);
  const verifyServiceability = useAddressStore((s) => s.verifyServiceability);
  const markLocationUnverified = useAddressStore((s) => s.markLocationUnverified);
  const activeSavedAddress = useAddressStore((s) =>
    s.savedAddresses.find((a) => a.id === s.activeAddressId) ||
    s.savedAddresses.find((a) => a.isDefault) ||
    s.savedAddresses[0] ||
    null
  );
  const isCheckingServiceability = !serviceability.checked;
  const isUnserviceable = serviceability.checked && !serviceability.serviceable;
  const [activeBannerIndex, setActiveBannerIndex] = useState(0);
  const [activeOfferIndex, setActiveOfferIndex] = useState(0);
  const offersScrollRef = useRef<ScrollView>(null);
  const homeScrollRef = useRef<ScrollView>(null);
  const searchInputRef = useRef<TextInput>(null);

  // Auto-scroll Special Offers banner slider every 4.5 seconds
  useEffect(() => {
    if (specialOffers.length <= 1) return;
    const interval = setInterval(() => {
      setActiveOfferIndex((prev) => {
        const nextIndex = (prev + 1) % specialOffers.length;
        const screenWidth = Dimensions.get('window').width;
        offersScrollRef.current?.scrollTo({
          x: nextIndex * (screenWidth - 32),
          animated: true,
        });
        return nextIndex;
      });
    }, 4500);
    return () => clearInterval(interval);
  }, [specialOffers.length]);

  // Modals State
  const [drillDownService, setDrillDownService] = useState<{
    visible: boolean;
    category: string;
    subCategory?: string;
    customServices?: Array<{
      id: string;
      name: string;
      basePrice: number;
      description?: string;
      imageUrl?: string;
    }>;
  } | null>(null);
  const [isAIChatOpen, setIsAIChatOpen] = useState(false);
  const [isVoiceOpen, setIsVoiceOpen] = useState(false);
  const [isAllServicesOpen, setIsAllServicesOpen] = useState(false);
  const [isStoreOpen, setIsStoreOpen] = useState(false);
  const [isBrandModalOpen, setIsBrandModalOpen] = useState(false);
  const [isInvoiceOpen, setIsInvoiceOpen] = useState(false);
  const [isRatingOpen, setIsRatingOpen] = useState(false);
  const [isLangCityOpen, setIsLangCityOpen] = useState(false);
  const [isAdminOpen, setIsAdminOpen] = useState(false);
  const [isShopRegisterOpen, setIsShopRegisterOpen] = useState(false);
  const [isMerchantHubOpen, setIsMerchantHubOpen] = useState(false);
  const [selectedShopFilter, setSelectedShopFilter] = useState("ALL");
  const [activeHomeMode, setActiveHomeMode] = useState<"ALL" | "DELIVERY" | "SERVICES">("ALL");
  const [isCallOpen, setIsCallOpen] = useState(false);
  const [callType, setCallType] = useState<"AUDIO" | "VIDEO">("AUDIO");

  // Preferences State
  const [selectedCity, setSelectedCity] = useState("Select City");
  const [selectedLanguage, setSelectedLanguage] = useState<"en" | "hi" | "hinglish">("en");

  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([categoriesQuery.refetch(), servicesQuery.refetch(), bannersQuery.refetch(), productsQuery.refetch()]);
    setRefreshing(false);
  };

  useEffect(() => {
    setActiveBannerIndex((index) => Math.min(index, Math.max(0, banners.length - 1)));
  }, [banners.length]);

  // Restore user's chosen delivery address/coords or fetch live GPS on mount
  useEffect(() => {
    const hydrateHomeLocation = async () => {
      try {
        await useAddressStore.getState().initAddresses(user);
        const saved = useAddressStore.getState().getActiveAddress();
        if (
          saved &&
          Number.isFinite(Number(saved.latitude)) &&
          Number.isFinite(Number(saved.longitude)) &&
          (Number(saved.latitude) !== 0 || Number(saved.longitude) !== 0)
        ) {
          const hydrated: UserAddressDetails = {
            formattedAddress: saved.formattedAddress,
            state: saved.state,
            district: saved.district,
            block: saved.block,
            city: saved.city,
            wardNumber: saved.wardNumber,
            mohalla: saved.mohalla,
            road: saved.road,
            houseNo: saved.houseNo,
            postalCode: saved.pincode,
            landmark: saved.landmark,
            contactName: saved.contactName,
            receiverPhone: saved.receiverPhone,
            latitude: Number(saved.latitude),
            longitude: Number(saved.longitude),
          };
          setLiveLocation(hydrated);
          if (saved.city) setSelectedCity(saved.city);
          void verifyServiceability({
            lat: hydrated.latitude,
            lng: hydrated.longitude,
            pincode: hydrated.postalCode,
            state: hydrated.state,
            district: hydrated.district,
            block: hydrated.block,
            city: hydrated.city,
            wardNumber: hydrated.wardNumber,
          });
          return;
        }

        const AsyncStorage = require("@react-native-async-storage/async-storage").default;
        const [savedAddr, savedCoordsRaw, savedCity] = await Promise.all([
          AsyncStorage.getItem("@user_delivery_address"),
          AsyncStorage.getItem("@user_delivery_coords"),
          AsyncStorage.getItem("@user_selected_city"),
        ]);
        if (savedCity) setSelectedCity(savedCity);
        if (savedAddr && savedCoordsRaw) {
          const parsed = JSON.parse(savedCoordsRaw);
          if (
            Array.isArray(parsed) &&
            parsed.length === 2 &&
            Number.isFinite(Number(parsed[0])) &&
            Number.isFinite(Number(parsed[1])) &&
            (Number(parsed[0]) !== 0 || Number(parsed[1]) !== 0)
          ) {
            const hydrated: UserAddressDetails = {
              formattedAddress: savedAddr,
              city: savedCity || "",
              latitude: Number(parsed[1]),
              longitude: Number(parsed[0]),
            };
            setLiveLocation(hydrated);
            void verifyServiceability({
              lat: hydrated.latitude,
              lng: hydrated.longitude,
              city: hydrated.city || undefined,
            });
            return;
          }
        }
      } catch {}
      fetchLiveGps();
    };
    hydrateHomeLocation();
  }, []);

  const fetchLiveGps = async () => {
    setDetectingGps(true);
    try {
      const loc = await LocationService.getCurrentLocation();
      setLiveLocation(loc);
      if (loc.city) setSelectedCity(loc.city);
      const AsyncStorage = require("@react-native-async-storage/async-storage").default;
      AsyncStorage.setItem("@user_delivery_address", loc.formattedAddress || loc.city || "Current GPS").catch(() => {});
      AsyncStorage.setItem("@user_selected_city", loc.city || "").catch(() => {});
      AsyncStorage.setItem("@user_delivery_coords", JSON.stringify([Number(loc.longitude), Number(loc.latitude)])).catch(() => {});
      void verifyServiceability({
        lat: loc.latitude,
        lng: loc.longitude,
        pincode: loc.postalCode,
      });
    } catch (error) {
      setLiveLocation(null);
      markLocationUnverified("Enable GPS or choose your delivery address to view available stores & services.");
      console.warn("Could not load customer GPS location:", error);
    } finally {
      setDetectingGps(false);
    }
  };

  const handleSelectServiceArea = (area: PublicServiceArea) => {
    const chosenLoc: UserAddressDetails = {
      formattedAddress: `${area.city}, ${area.district}, ${area.state}${area.pincodes?.[0] ? ` - ${area.pincodes[0]}` : ""}`,
      state: area.state,
      district: area.district,
      block: area.block,
      city: area.city,
      postalCode: area.pincodes?.[0] || "",
      latitude: Number(area.centerLat),
      longitude: Number(area.centerLng),
    };
    setLiveLocation(chosenLoc);
    setSelectedCity(area.city);
    const AsyncStorage = require("@react-native-async-storage/async-storage").default;
    AsyncStorage.setItem("@user_delivery_address", chosenLoc.formattedAddress).catch(() => {});
    AsyncStorage.setItem("@user_selected_city", area.city).catch(() => {});
    AsyncStorage.setItem("@user_delivery_coords", JSON.stringify([Number(area.centerLng), Number(area.centerLat)])).catch(() => {});
    void verifyServiceability({
      lat: Number(area.centerLat),
      lng: Number(area.centerLng),
      pincode: area.pincodes?.[0],
      state: area.state,
      district: area.district,
      block: area.block,
      city: area.city,
    });
  };

  const userLocationCity = liveLocation?.city || selectedCity || "Select City";

  const handleCategoryPress = (category: Category) => {
    const norm = (category.name || category.slug || "").toLowerCase();
    if (norm.includes("mobile") || norm.includes("phone")) {
      setIsBrandModalOpen(true);
      return;
    }
    const fallbackCustom =
      Array.isArray(category.subcategories) && category.subcategories.length > 0
        ? category.subcategories.map((sub) => ({
            id: sub.id,
            name: sub.name,
            basePrice: Number(sub.basePrice || category.basePrice || 0),
            description: sub.description || category.description,
            imageUrl: sub.imageUrl || category.imageUrl,
          }))
        : Number(category.basePrice || 0) > 0
        ? [
            {
              id: category.id,
              name: category.name,
              basePrice: Number(category.basePrice),
              description: category.description || "Verified doorstep visit & service",
              imageUrl: category.imageUrl,
            },
          ]
        : [];
    if (
      norm.includes("beauty") ||
      norm.includes("parlour") ||
      norm.includes("salon") ||
      norm.includes("groom")
    ) {
      setDrillDownService({
        visible: true,
        category: "Beauty Parlour",
        subCategory: "Men's Grooming",
        customServices: fallbackCustom,
      });
      return;
    }
    setDrillDownService({
      visible: true,
      category: category.name,
      subCategory: category.subcategories?.[0]?.name,
      customServices: fallbackCustom,
    });
  };

  const ensureBookingScheduleFields = (formConfig?: BookingFormConfig): BookingFormConfig => {
    const existingFields = Array.isArray(formConfig?.fields) ? [...formConfig.fields] : [];
    const hasField = (id: string, type: string) =>
      existingFields.some((f) => f.id === id || f.type === type);

    const normalized = existingFields.filter((f) => f.id !== "service_address");

    if (!hasField("preferred_date", "DATE")) {
      normalized.push({
        id: "preferred_date",
        label: "Preferred Visit Date",
        type: "DATE",
        validation: { required: true },
      });
    }
    if (!hasField("preferred_time", "TIME_SLOT")) {
      normalized.push({
        id: "preferred_time",
        label: "Preferred Time Slot",
        type: "TIME_SLOT",
        validation: { required: true },
      });
    }

    const existingAddrField = existingFields.find((f) => f.id === "service_address" || f.type === "ADDRESS_GPS");
    normalized.push(
      existingAddrField
        ? { ...existingAddrField, validation: { ...(existingAddrField.validation || {}), required: true } }
        : {
            id: "service_address",
            label: "Doorstep Service Address",
            type: "ADDRESS_GPS",
            validation: { required: true },
          }
    );

    return { fields: normalized };
  };

  const handleSubcategoryPress = (subcategory: Subcategory) => {
    setSelectedSubcategory({
      ...subcategory,
      formConfig: ensureBookingScheduleFields(subcategory.formConfig),
    });
    const taxInclusiveBase =
      Math.round(subcategory.basePrice) +
      Math.round(Math.round(subcategory.basePrice) * 0.18);
    setCurrentPrice(taxInclusiveBase);
    initDraftBooking(subcategory.categoryId, subcategory.id, subcategory.basePrice);
    setIsFormOpen(true);
  };

  const handleSuggestionClick = (query: string) => {
    setSearchQuery(query);
    const qLower = query.toLowerCase();
    if (qLower.includes("mobile")) {
      setIsBrandModalOpen(true);
      return;
    }
    if (qLower.includes("grocery") || qLower.includes("store") || qLower.includes("shop")) {
      setIsStoreOpen(true);
      return;
    }
    if (qLower.includes("parlour") || qLower.includes("salon") || qLower.includes("men") || qLower.includes("women") || qLower.includes("beauty")) {
      setDrillDownService({
        visible: true,
        category: "Beauty Parlour",
        subCategory: qLower.includes("women") ? "Women's Beauty Services" : "Men's Grooming",
      });
      return;
    }
    const found = categories.find(
      (c) => c.name.toLowerCase().includes(qLower) || c.slug.toLowerCase().includes(qLower)
    );
    if (found) handleCategoryPress(found);
    else setIsAllServicesOpen(true);
  };

  const handleHeaderSearchPress = () => {
    homeScrollRef.current?.scrollTo({ y: 0, animated: true });
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 150);
  };

  const liveSearchServices = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean);
    return (liveServices || [])
      .filter((item) => {
        const hay = `${item.serviceName} ${item.category} ${item.subCategory} ${item.description}`.toLowerCase();
        return tokens.every((t) => hay.includes(t));
      })
      .slice(0, 6);
  }, [searchQuery, liveServices]);

  const liveSearchProducts = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean);
    return topDeals
      .filter((p) => {
        const hay = `${p.name} ${p.categoryName || p.category} ${p.brand || ""} ${p.description || ""}`.toLowerCase();
        return tokens.every((t) => hay.includes(t));
      })
      .slice(0, 4);
  }, [searchQuery, topDeals]);

  const handleSearchSubmit = () => {
    const q = searchQuery.trim();
    if (!q) {
      setIsAllServicesOpen(true);
      return;
    }
    if (liveSearchServices.length === 0 && liveSearchProducts.length === 0) {
      setIsAllServicesOpen(true);
    }
  };

  const handleFormSubmit = async (formValues: Record<string, any>) => {
    if (isUnserviceable) {
      Alert.alert(
        "Unserviceable Area",
        serviceability.message || "We are not available in your selected location yet."
      );
      return;
    }
    const chosenServiceName =
      selectedSubcategory?.name ||
      draftBooking?.formValues?.service_name;
    const resolvedAddress = formValues.service_address;
    const latitude = Number(resolvedAddress?.latitude);
    const longitude = Number(resolvedAddress?.longitude);
    const resolvedCustomerName = String(user?.name || "").trim();
    const resolvedCustomerPhone = (user?.phoneNumber || "").trim();
    const chosenPaymentMethod = (formValues.payment_method as any) || "CASH_AFTER_SERVICE";
    const scheduledDate = formValues.preferred_date || new Date().toISOString().split("T")[0];
    const scheduledTime = formValues.preferred_time || "Immediate / Next 45 Mins";

    if (!resolvedCustomerPhone) {
      Alert.alert("Login Required", "Please log in with your mobile number to book a service.");
      return;
    }
    if (!user?.id) {
      Alert.alert("Account Required", "Please sign in again before booking this service.");
      return;
    }
    if (!resolvedCustomerName) {
      Alert.alert("Profile Incomplete", "Add your name to your account before booking this service.");
      return;
    }
    if (!chosenServiceName) {
      Alert.alert("Service Required", "Select a service before submitting this booking.");
      return;
    }
    if (!scheduledTime) {
      Alert.alert("Time Required", "Select a service time before submitting this booking.");
      return;
    }
    if (
      !resolvedAddress?.formattedAddress ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180 ||
      (latitude === 0 && longitude === 0)
    ) {
      Alert.alert("Location Required", "Please select or auto-detect your doorstep address with GPS.");
      return;
    }
    const selectedAddress = {
      ...(activeSavedAddress
        ? {
            state: activeSavedAddress.state,
            district: activeSavedAddress.district,
            block: activeSavedAddress.block,
            city: activeSavedAddress.city,
            wardNumber: activeSavedAddress.wardNumber,
            mohalla: activeSavedAddress.mohalla,
            road: activeSavedAddress.road,
            houseNo: activeSavedAddress.houseNo,
            pincode: activeSavedAddress.pincode,
            contactName: activeSavedAddress.contactName,
            receiverPhone: activeSavedAddress.receiverPhone,
          }
        : {}),
      ...resolvedAddress,
      latitude,
      longitude,
    };

    setBookingLoading(true);
    const idempotencyKey = `bk_idem_${user.id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const bookingPayload = {
      idempotencyKey,
      customerName: resolvedCustomerName,
      customerPhone: resolvedCustomerPhone,
      categoryId: draftBooking?.categoryId || selectedCategory?.id || "",
      subcategoryId: draftBooking?.subcategoryId || selectedSubcategory?.id || "",
      serviceName: chosenServiceName,
      serviceTitle: chosenServiceName,
      formValues: formValues,
      selectedAddress,
      paymentMethod: chosenPaymentMethod,
      scheduledDate,
      scheduledTime,
      address: selectedAddress.formattedAddress,
      latitude: selectedAddress.latitude,
      longitude: selectedAddress.longitude,
    };

    try {
      let res: any = null;
      let lastErr: any = null;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          res = await apiClient.post("/bookings", bookingPayload, {
            timeout: 20000,
            headers: { "X-Idempotency-Key": idempotencyKey },
          });
          break;
        } catch (err: any) {
          lastErr = err;
          const st = err?.response?.status;
          const retryable = !err?.response || st >= 500 || err?.code === "ECONNABORTED";
          if (!retryable || attempt === 3) throw lastErr;
          await new Promise((r) => setTimeout(r, attempt * 1500));
        }
      }

      if (!res?.data?.success || !res?.data?.booking?.bookingId) {
        throw new Error(res?.data?.message || "Booking could not be confirmed by server.");
      }

      const b = res.data.booking;
      const persistedBookingId = b.bookingId;
      const confirmedBooking: Booking = {
        ...b,
        id: persistedBookingId,
        bookingId: persistedBookingId,
      };

      // Save verified server booking in local store
      setActiveBooking(confirmedBooking);
      addBookingToHistory(confirmedBooking);

      // Close modal & stop loading
      setIsFormOpen(false);
      setSelectedSubcategory(null);
      setSelectedCategory(null);
      setBookingLoading(false);

      // Navigate to Live Tracking screen
      setTimeout(() => {
        try {
          router.push(`/(customer)/track-booking/${persistedBookingId}` as any);
        } catch {
          router.push({
            pathname: "/(customer)/track-booking/[id]",
            params: { id: persistedBookingId },
          } as any);
        }
      }, 50);
    } catch (err: any) {
      setBookingLoading(false);
      Alert.alert(
        "Booking Failed",
        err?.response?.data?.message || err?.message || "Unable to place booking right now. Please try again."
      );
    }
  };

  const handleCloseForm = () => {
    setIsFormOpen(false);
    setSelectedSubcategory(null);
  };

  const openWhatsAppSupport = () => {
    const message = encodeURIComponent(
      "Hello Inisha Team! I need doorstep service assistance."
    );
    Linking.openURL(`https://wa.me/919507860048?text=${message}`).catch(() => {
      Alert.alert("WhatsApp Support", "Reach us at +91 95078 60048 on WhatsApp.");
    });
  };

  const getStatusText = (status: BookingStatus) => {
    switch (status) {
      case "PENDING_PROVIDER":
        return "Finding partner...";
      case "ACCEPTED":
        return "Partner Assigned";
      case "EN_ROUTE":
        return "On the way";
      case "ARRIVED":
        return "Arrived";
      case "IN_PROGRESS":
        return "In progress";
      default:
        return status;
    }
  };

  return (
    <View style={styles.screenContainer}>
      <ScrollView
        ref={homeScrollRef}
        style={styles.scrollView}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: 0,
            paddingBottom: Math.max(insets.bottom, 24) + 64,
          },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={["#0b532f"]}
            tintColor="#0b532f"
          />
        }
      >
        {/* Reference-inspired Green Hero Header (own Inisha assets & real modes only) */}
        <View style={[styles.heroHeader, { paddingTop: insets.top + 10 }]}>
          <View style={styles.heroTopRow}>
            <TouchableOpacity
              onPress={() => setIsLocationModalOpen(true)}
              style={styles.heroLocationBtn}
              activeOpacity={0.8}
            >
              <Image
                source={require("../../../assets/icon.png")}
                style={styles.heroBrandLogo}
                resizeMode="cover"
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.heroDeliverLabel}>INISHA CITY • DELIVER / SERVICE AT</Text>
                <View style={styles.heroCityRow}>
                  <MapPin size={14} color="#a7f3d0" />
                  <Text style={styles.heroCityText} numberOfLines={1}>
                    {userLocationCity}
                    {activeSavedAddress?.wardNumber ? ` • Ward ${activeSavedAddress.wardNumber}` : ""}
                  </Text>
                  <ChevronRight size={15} color="#ffffff" />
                </View>
              </View>
            </TouchableOpacity>

            <View style={styles.heroActionsRow}>
              <TouchableOpacity
                onPress={() => router.push("/(customer)/(tabs)/wallet" as any)}
                style={styles.heroWalletBtn}
                activeOpacity={0.8}
              >
                <Wallet size={14} color="#fde047" />
                <Text style={styles.heroWalletText}>₹{Number(user?.walletBalance || 0).toFixed(0)}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => router.push("/(customer)/(tabs)/profile")}
                style={styles.heroIconBtn}
                activeOpacity={0.8}
              >
                <User size={17} color="#ffffff" />
              </TouchableOpacity>
            </View>
          </View>

          {/* Segmented Mode Tabs: only real features (All, Delivery, Services) */}
          <View style={styles.heroModeBar}>
            {(
              [
                { id: "ALL", label: "ALL" },
                { id: "DELIVERY", label: "DELIVERY" },
                { id: "SERVICES", label: "SERVICES" },
              ] as const
            ).map((tab) => {
              const active = activeHomeMode === tab.id;
              return (
                <TouchableOpacity
                  key={tab.id}
                  onPress={() => setActiveHomeMode(tab.id)}
                  style={[styles.heroModeTab, active && styles.heroModeTabActive]}
                  activeOpacity={0.85}
                >
                  <Text style={[styles.heroModeTabText, active && styles.heroModeTabTextActive]}>
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Hero Search Input */}
          <View style={styles.heroSearchBar}>
            <TouchableOpacity onPress={handleSearchSubmit} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Search size={18} color="#a7f3d0" />
            </TouchableOpacity>
            <TextInput
              ref={searchInputRef}
              placeholder="Search products, local shops, electrician..."
              placeholderTextColor="#cbd5e1"
              value={searchQuery}
              onChangeText={setSearchQuery}
              returnKeyType="search"
              onSubmitEditing={handleSearchSubmit}
              style={styles.heroSearchInput}
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity
                onPress={() => setSearchQuery("")}
                style={{ padding: 6 }}
                activeOpacity={0.7}
              >
                <X size={16} color="#ffffff" />
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={() => setIsVoiceOpen(true)}
              style={styles.voiceMicBtn}
              activeOpacity={0.7}
            >
              <Mic size={17} color="#e2e8f0" />
            </TouchableOpacity>
          </View>

          {/* Quick Suggestions */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              {SUGGESTIONS.map((sug, idx) => (
                <TouchableOpacity
                  key={idx}
                  onPress={() => handleSuggestionClick(sug)}
                  style={styles.heroSuggestionChip}
                >
                  <Text style={styles.heroSuggestionText}>{sug}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>

          {/* Compact Serviceability Status Strip */}
          {!serviceability.checked ? (
            <View style={styles.heroServiceablePill}>
              <ActivityIndicator size="small" color="#86efac" />
              <Text style={styles.heroServiceableText} numberOfLines={1}>
                Checking delivery availability...
              </Text>
            </View>
          ) : serviceability.serviceable ? (
            <TouchableOpacity
              onPress={() => setIsLocationModalOpen(true)}
              style={styles.heroServiceablePill}
              activeOpacity={0.85}
            >
              <CheckCircle2 size={14} color="#86efac" />
              <Text style={styles.heroServiceableText} numberOfLines={1}>
                Serviceable in {serviceability.area?.city || "your area"}
                {serviceability.area?.pincodes?.[0] ? ` (${serviceability.area.pincodes[0]})` : ""}
              </Text>
              <Text style={styles.heroServiceableAction}>Change</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Live Home Search Results Panel */}
        <View style={styles.searchContainer}>
          {searchQuery.trim().length > 0 && (
            <View
              style={{
                marginTop: 10,
                backgroundColor: "#ffffff",
                borderRadius: 16,
                borderWidth: 1,
                borderColor: "#e2e8f0",
                padding: 12,
                shadowColor: "#0f172a",
                shadowOffset: { width: 0, height: 3 },
                shadowOpacity: 0.08,
                shadowRadius: 8,
                elevation: 3,
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                <Text style={{ fontSize: 13, fontWeight: "800", color: "#0f172a" }}>
                  Results for "{searchQuery.trim()}"
                </Text>
                <TouchableOpacity onPress={() => setSearchQuery("")}>
                  <Text style={{ fontSize: 12, fontWeight: "700", color: "#2563eb" }}>Clear</Text>
                </TouchableOpacity>
              </View>

              {liveSearchServices.length === 0 && liveSearchProducts.length === 0 ? (
                <TouchableOpacity
                  onPress={() => setIsAllServicesOpen(true)}
                  style={{ paddingVertical: 10, alignItems: "center" }}
                >
                  <Text style={{ fontSize: 12, color: "#64748b", fontWeight: "600" }}>
                    No direct match — Tap to browse all City Services
                  </Text>
                </TouchableOpacity>
              ) : (
                <>
                  {liveSearchServices.map((svc) => (
                    <TouchableOpacity
                      key={svc.id}
                      onPress={() => {
                        setSearchQuery("");
                        if (svc.category === "Mobile Repair") {
                          setIsBrandModalOpen(true);
                          return;
                        }
                        setDrillDownService({
                          visible: true,
                          category: svc.category,
                          subCategory: svc.subCategory,
                        });
                      }}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        paddingVertical: 8,
                        borderTopWidth: 1,
                        borderTopColor: "#f1f5f9",
                      }}
                    >
                      <SafeImage
                        uri={svc.imageUrl}
                        style={{ width: 42, height: 42, borderRadius: 10, backgroundColor: "#f1f5f9" }}
                        resizeMode="cover"
                      />
                      <View style={{ flex: 1, marginLeft: 10 }}>
                        <Text style={{ fontSize: 13, fontWeight: "800", color: "#0f172a" }} numberOfLines={1}>
                          {svc.serviceName}
                        </Text>
                        <Text style={{ fontSize: 11, color: "#64748b" }} numberOfLines={1}>
                          {svc.category} • {svc.duration}
                        </Text>
                      </View>
                      <View style={{ backgroundColor: "#eff6ff", paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 }}>
                        <Text style={{ fontSize: 12, fontWeight: "800", color: "#1d4ed8" }}>₹{svc.price}</Text>
                      </View>
                    </TouchableOpacity>
                  ))}

                  {liveSearchProducts.map((prod) => (
                    <TouchableOpacity
                      key={prod.id}
                      onPress={() => {
                        setSearchQuery("");
                        router.push(`/product/${prod.id}` as any);
                      }}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        paddingVertical: 8,
                        borderTopWidth: 1,
                        borderTopColor: "#f1f5f9",
                      }}
                    >
                      <SafeImage
                        uri={prod.imageUrl}
                        style={{ width: 42, height: 42, borderRadius: 10, backgroundColor: "#f1f5f9" }}
                        resizeMode="cover"
                      />
                      <View style={{ flex: 1, marginLeft: 10 }}>
                        <Text style={{ fontSize: 13, fontWeight: "800", color: "#0f172a" }} numberOfLines={1}>
                          {prod.name}
                        </Text>
                        <Text style={{ fontSize: 11, color: "#64748b" }} numberOfLines={1}>
                          Store Product • {prod.categoryName || prod.category}
                        </Text>
                      </View>
                      <View style={{ backgroundColor: "#fff7ed", paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 }}>
                        <Text style={{ fontSize: 12, fontWeight: "800", color: "#c2410c" }}>₹{prod.price}</Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </>
              )}
            </View>
          )}
        </View>

        {/* Prevent 1-second flash: show skeletons until initial serviceability check resolves */}
        {isCheckingServiceability ? (
          <View style={{ gap: 12, marginTop: 4, marginBottom: 16 }}>
            <View style={styles.mainHubRow}>
              <View style={[styles.visualHubCard, { backgroundColor: "#e2e8f0", borderColor: "#e2e8f0", minHeight: 140 }]} />
              <View style={[styles.visualHubCard, { backgroundColor: "#e2e8f0", borderColor: "#e2e8f0", minHeight: 140 }]} />
            </View>
            <View style={styles.mainHubRow}>
              <View style={[styles.visualHubCard, { backgroundColor: "#f1f5f9", borderColor: "#e2e8f0", minHeight: 140 }]} />
              <View style={[styles.visualHubCard, { backgroundColor: "#f1f5f9", borderColor: "#e2e8f0", minHeight: 140 }]} />
            </View>
            <View style={{ height: 110, backgroundColor: "#e2e8f0", borderRadius: 16 }} />
          </View>
        ) : isUnserviceable ? (
          <UnserviceableBanner
            message={serviceability.message}
            cityLabel={liveLocation?.formattedAddress || userLocationCity}
            serviceAreas={serviceAreas}
            onSelectServiceArea={handleSelectServiceArea}
            onChangeLocation={() => setIsLocationModalOpen(true)}
          />
        ) : (
        <>
        {/* Main Visual Hub Grid: Own icons only (no external Unsplash food/shop images) */}
        <View style={styles.mainHubGridWrapper}>
          {activeHomeMode !== "DELIVERY" && (
          <View style={styles.mainHubRow}>
            {/* 1. City Service Card */}
            <TouchableOpacity
              onPress={() => setIsAllServicesOpen(true)}
              style={[styles.visualHubCard, styles.hubThemeBlue]}
              activeOpacity={0.9}
            >
              <View style={[styles.hubCornerOrb, { backgroundColor: "#dbeafe" }]} />
              <View style={styles.hubCardTopRow}>
                <View style={[styles.hubPillBadge, { backgroundColor: "#dbeafe" }]}>
                  <Text style={[styles.hubPillText, { color: "#1d4ed8" }]}>Verified Experts</Text>
                </View>
              </View>
              <View style={styles.hubTextSection}>
                <Text style={styles.hubCardTitle} numberOfLines={1}>City Service</Text>
                <Text style={styles.hubCardSubSingle} numberOfLines={2}>
                  Doorstep Repair, Parlour, AC & Cleaning
                </Text>
              </View>
              <View style={styles.hubCardBottomRow}>
                <View style={[styles.hubArrowBtn, { backgroundColor: "#0284c7" }]}>
                  <ArrowRight size={14} color="#ffffff" />
                </View>
                <View style={[styles.hubThumbFrame, { backgroundColor: "#eff6ff" }]}>
                  <Wrench size={26} color="#0284c7" />
                </View>
              </View>
            </TouchableOpacity>

            {/* 2. Inisha Store Card */}
            <TouchableOpacity
              onPress={() => setIsStoreOpen(true)}
              style={[styles.visualHubCard, styles.hubThemeOrange]}
              activeOpacity={0.9}
            >
              <View style={[styles.hubCornerOrb, { backgroundColor: "#ffedd5" }]} />
              <View style={styles.hubCardTopRow}>
                <View style={[styles.hubPillBadge, { backgroundColor: "#ffedd5" }]}>
                  <Text style={[styles.hubPillText, { color: "#c2410c" }]}>Local Delivery</Text>
                </View>
              </View>
              <View style={styles.hubTextSection}>
                <Text style={styles.hubCardTitle} numberOfLines={1}>Inisha Store</Text>
                <Text style={styles.hubCardSubSingle} numberOfLines={2}>
                  Electronics, Mobiles & Local Retail
                </Text>
              </View>
              <View style={styles.hubCardBottomRow}>
                <View style={[styles.hubArrowBtn, { backgroundColor: "#ea580c" }]}>
                  <ArrowRight size={14} color="#ffffff" />
                </View>
                <View style={[styles.hubThumbFrame, { backgroundColor: "#fff7ed" }]}>
                  <ShoppingBag size={26} color="#ea580c" />
                </View>
              </View>
            </TouchableOpacity>
          </View>
          )}

          {activeHomeMode !== "SERVICES" && (
          <View style={styles.mainHubRow}>
            {/* 3. Inisha Food Card */}
            <TouchableOpacity
              onPress={() =>
                router.push({
                  pathname: "/(customer)/shops",
                  params: { vertical: "FOOD", category: "RESTAURANT" },
                } as any)
              }
              style={[styles.visualHubCard, styles.hubThemeRed]}
              activeOpacity={0.9}
            >
              <View style={[styles.hubCornerOrb, { backgroundColor: "#fee2e2" }]} />
              <View style={styles.hubCardTopRow}>
                <View style={[styles.hubPillBadge, { backgroundColor: "#fee2e2" }]}>
                  <Text style={[styles.hubPillText, { color: "#b91c1c" }]}>Fresh Delivery</Text>
                </View>
              </View>
              <View style={styles.hubTextSection}>
                <Text style={styles.hubCardTitle} numberOfLines={1}>Inisha Food</Text>
                <Text style={styles.hubCardSubSingle} numberOfLines={2}>
                  Local Restaurants & Meals
                </Text>
              </View>
              <View style={styles.hubCardBottomRow}>
                <View style={[styles.hubArrowBtn, { backgroundColor: "#dc2626" }]}>
                  <ArrowRight size={14} color="#ffffff" />
                </View>
                <View style={[styles.hubThumbFrame, { backgroundColor: "#fef2f2" }]}>
                  <Utensils size={26} color="#dc2626" />
                </View>
              </View>
            </TouchableOpacity>

            {/* 4. Inisha Grocery Card */}
            <TouchableOpacity
              onPress={() =>
                router.push({
                  pathname: "/(customer)/shops",
                  params: { vertical: "GROCERY", category: "GROCERY" },
                } as any)
              }
              style={[styles.visualHubCard, styles.hubThemeGreen]}
              activeOpacity={0.9}
            >
              <View style={[styles.hubCornerOrb, { backgroundColor: "#dcfce7" }]} />
              <View style={styles.hubCardTopRow}>
                <View style={[styles.hubPillBadge, { backgroundColor: "#dcfce7" }]}>
                  <Text style={[styles.hubPillText, { color: "#15803d" }]}>Daily Essentials</Text>
                </View>
              </View>
              <View style={styles.hubTextSection}>
                <Text style={styles.hubCardTitle} numberOfLines={1}>Inisha Grocery</Text>
                <Text style={styles.hubCardSubSingle} numberOfLines={2}>
                  Fresh Vegetables, Atta, Oil & Kirana
                </Text>
              </View>
              <View style={styles.hubCardBottomRow}>
                <View style={[styles.hubArrowBtn, { backgroundColor: "#16a34a" }]}>
                  <ArrowRight size={14} color="#ffffff" />
                </View>
                <View style={[styles.hubThumbFrame, { backgroundColor: "#f0fdf4" }]}>
                  <ShoppingCart size={26} color="#16a34a" />
                </View>
              </View>
            </TouchableOpacity>
          </View>
          )}
        </View>

        {/* 3. Special Offers Banner Carousel (Single Auto-Scrolling Carousel) */}
        <View style={styles.offersSectionContainer}>
          <ScrollView
            ref={offersScrollRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onScroll={(e) => {
              const slide = Math.round(
                e.nativeEvent.contentOffset.x / (Dimensions.get("window").width - 32)
              );
              setActiveOfferIndex(slide);
            }}
            scrollEventThrottle={16}
            contentContainerStyle={styles.offersScrollContent}
          >
            {specialOffers.map((offer, idx) => {
              const offerTitle =
                !offer.title || offer.title.toLowerCase() === "home" || offer.title.trim() === ""
                  ? "Flat 50% Off on Doorstep Service"
                  : offer.title;
              const offerTag =
                !offer.tag || offer.tag.toLowerCase() === "home" ? "SPECIAL OFFER" : offer.tag;
              const offerSubtitle = offer.subtitle || "Book certified technicians & instant delivery";

              return (
                <TouchableOpacity
                  key={offer.id || `offer-${idx}`}
                  style={styles.offerSlideCard}
                  activeOpacity={0.9}
                  onPress={() => {
                    if ((offer as any).targetType === "external_url" && (offer as any).targetValue) {
                      Linking.openURL((offer as any).targetValue).catch(() => {});
                      return;
                    }
                    if ((offer as any).targetType === "product" && (offer as any).targetValue) {
                      router.push(`/product/${(offer as any).targetValue}` as any);
                      return;
                    }
                    if ((offer as any).targetType === "shop") {
                      const val = String((offer as any).targetValue || "ALL");
                      if (val && !["ALL", "RESTAURANT", "GROCERY", "MOBILE_ELECTRONICS"].includes(val.toUpperCase())) {
                        router.push(`/(customer)/shop/${val}` as any);
                      } else {
                        router.push({ pathname: "/(customer)/shops", params: { category: val } } as any);
                      }
                      return;
                    }
                    const target = ((offer as any).targetValue || offer.targetCategory || "").toLowerCase();
                    if (target.includes("food") || target.includes("restaurant")) {
                      router.push({ pathname: "/(customer)/shops", params: { category: "RESTAURANT" } } as any);
                    } else if (target.includes("grocery")) {
                      router.push({ pathname: "/(customer)/shops", params: { category: "GROCERY" } } as any);
                    } else if (target.includes("mobile") || target.includes("repair")) {
                      setIsBrandModalOpen(true);
                    } else if (target.includes("store") || target.includes("product")) {
                      router.push("/(customer)/(tabs)/explore" as any);
                    } else if (target) {
                      const matched = categories.find(
                        (c) =>
                          c.name.toLowerCase().includes(target) ||
                          (c.slug || "").toLowerCase().includes(target)
                      );
                      if (matched) handleCategoryPress(matched);
                      else setIsAllServicesOpen(true);
                    } else {
                      setIsAllServicesOpen(true);
                    }
                  }}
                >
                  <View style={styles.offerTextCol}>
                    <View style={styles.offerTagBadge}>
                      <Text style={styles.offerTagBadgeText}>{offerTag}</Text>
                    </View>
                    <Text style={styles.offerCardTitle} numberOfLines={2}>
                      {offerTitle}
                    </Text>
                    <Text style={styles.offerCardSubtitle} numberOfLines={2}>
                      {offerSubtitle}
                    </Text>
                    <View style={styles.offerCtaBtn}>
                      <Text style={styles.offerCtaBtnText}>Claim Offer</Text>
                      <ArrowRight size={13} color="#ffffff" />
                    </View>
                  </View>
                  <View style={styles.offerImgBox}>
                    {offer.imageUrl ? (
                      <SafeImage uri={offer.imageUrl} style={styles.offerImg} resizeMode="cover" />
                    ) : (
                      <View style={{ flex: 1, backgroundColor: "#0b532f", alignItems: "center", justifyContent: "center" }}>
                        <Image
                          source={require("../../../assets/icon.png")}
                          style={{ width: 52, height: 52, borderRadius: 12 }}
                          resizeMode="cover"
                        />
                      </View>
                    )}
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Dots Pagination */}
          <View style={styles.dotsPagination}>
            {specialOffers.map((_, idx) => (
              <View
                key={idx}
                style={[
                  styles.dotItem,
                  activeOfferIndex === idx && styles.dotItemActive,
                ]}
              />
            ))}
          </View>
        </View>

        {/* 4. Explore Categories: MongoDB-backed live catalog */}
        {activeHomeMode !== "DELIVERY" && (
        <View style={styles.exploreSection}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Explore Categories</Text>
            <TouchableOpacity onPress={() => setIsAllServicesOpen(true)}>
              <Text style={styles.viewAllLink}>View All ({categories.length})</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.circularCategoriesGrid}>
            {/* 1. All Local Shops */}
            <TouchableOpacity
              onPress={() => {
                router.push({
                  pathname: "/(customer)/shops",
                  params: { category: "ALL" },
                } as any);
              }}
              style={styles.circularCatItem}
              activeOpacity={0.8}
            >
              <View style={[styles.circularIconBox, { backgroundColor: "#fee2e2" }]}>
                <Store size={22} color="#dc2626" />
              </View>
              <Text style={styles.circularCatLabel} numberOfLines={1}>All Shops</Text>
            </TouchableOpacity>

            {/* 2. Food & Restaurants */}
            <TouchableOpacity
              onPress={() => {
                router.push({
                  pathname: "/(customer)/shops",
                  params: { vertical: "FOOD", category: "RESTAURANT" },
                } as any);
              }}
              style={styles.circularCatItem}
              activeOpacity={0.8}
            >
              <View style={[styles.circularIconBox, { backgroundColor: "#ffedd5" }]}>
                <Utensils size={22} color="#ea580c" />
              </View>
              <Text style={styles.circularCatLabel} numberOfLines={1}>Food</Text>
            </TouchableOpacity>

            {/* 3. Grocery 15m Express */}
            <TouchableOpacity
              onPress={() => {
                router.push({
                  pathname: "/(customer)/shops",
                  params: { vertical: "GROCERY", category: "GROCERY" },
                } as any);
              }}
              style={styles.circularCatItem}
              activeOpacity={0.8}
            >
              <View style={[styles.circularIconBox, { backgroundColor: "#dcfce7" }]}>
                <ShoppingCart size={22} color="#16a34a" />
              </View>
              <Text style={styles.circularCatLabel} numberOfLines={1}>Grocery</Text>
            </TouchableOpacity>

            {/* 4. Mobile & Tech Hub */}
            <TouchableOpacity
              onPress={() => {
                router.push({
                  pathname: "/(customer)/shops",
                  params: { category: "MOBILE_ELECTRONICS" },
                } as any);
              }}
              style={styles.circularCatItem}
              activeOpacity={0.8}
            >
              <View style={[styles.circularIconBox, { backgroundColor: "#dbeafe" }]}>
                <Smartphone size={22} color="#2563eb" />
              </View>
              <Text style={styles.circularCatLabel} numberOfLines={1}>Mobiles</Text>
            </TouchableOpacity>

            {/* 5-11. Dynamic Live Services from MongoDB (e.g. AC, Electrician, Plumber, Salon & Spa) */}
            {categories
              .filter((c) => c.id !== "cat_mobile" && !c.slug?.includes("mobile"))
              .slice(0, 7)
              .map((cat, idx) => {
                const bgColors = ["#fce7f3", "#ede9fe", "#cffafe", "#fef9c3", "#e0f2fe", "#d1fae5"];
                const iconColors = ["#db2777", "#7c3aed", "#0891b2", "#ca8a04", "#0284c7", "#059669"];
                const bgColor = bgColors[idx % bgColors.length];
                const iconColor = iconColors[idx % iconColors.length];
                const norm = (cat.imageUrl || (cat as any).iconName || cat.slug || cat.name || "").toLowerCase();
                const displayName = cat.name.toLowerCase() === "salon" ? "Salon & Spa" : cat.name;

                return (
                  <TouchableOpacity
                    key={cat.id}
                    onPress={() => handleCategoryPress(cat)}
                    style={styles.circularCatItem}
                    activeOpacity={0.8}
                  >
                    <View style={[styles.circularIconBox, { backgroundColor: bgColor }]}>
                      {cat.imageUrl && (cat.imageUrl.startsWith("http://") || cat.imageUrl.startsWith("https://") || cat.imageUrl.startsWith("data:image")) ? (
                        <SafeImage uri={cat.imageUrl} style={{ width: 26, height: 26, borderRadius: 6 }} resizeMode="cover" />
                      ) : norm.includes("salon") || norm.includes("parlour") || norm.includes("beauty") ? (
                        <Scissors size={24} color={iconColor} />
                      ) : norm.includes("elec") || norm.includes("zap") ? (
                        <Zap size={24} color={iconColor} />
                      ) : norm.includes("plumb") || norm.includes("water") || norm.includes("droplet") ? (
                        <Droplets size={24} color={iconColor} />
                      ) : norm.includes("ac") || norm.includes("wind") || norm.includes("air") ? (
                        <Snowflake size={24} color={iconColor} />
                      ) : norm.includes("clean") ? (
                        <Sparkles size={24} color={iconColor} />
                      ) : norm.includes("carpenter") || norm.includes("hammer") ? (
                        <Hammer size={24} color={iconColor} />
                      ) : (
                        <Wrench size={24} color={iconColor} />
                      )}
                    </View>
                    <Text style={styles.circularCatLabel} numberOfLines={1}>{displayName}</Text>
                  </TouchableOpacity>
                );
              })}

            {/* 12. More / View All */}
            <TouchableOpacity
              onPress={() => setIsAllServicesOpen(true)}
              style={styles.circularCatItem}
              activeOpacity={0.8}
            >
              <View style={[styles.circularIconBox, { backgroundColor: "#f1f5f9" }]}>
                <Plus size={24} color="#475569" />
              </View>
              <Text style={styles.circularCatLabel}>More</Text>
            </TouchableOpacity>
          </View>
        </View>
        )}

        {/* 4.8 Local Neighborhood Shops & Food Express Delivery */}
        {activeHomeMode !== "SERVICES" && (
        <View style={styles.topDealsSection}>
          <View style={styles.sectionHeaderRow}>
            <View>
              <Text style={styles.sectionTitle}>Local Shops & Restaurants 🏪</Text>
              <Text style={styles.sectionSubtitle}>Doorstep delivery from neighborhood shops</Text>
            </View>
            <TouchableOpacity onPress={() => router.push({ pathname: "/(customer)/shops", params: { category: selectedShopFilter } } as any)}>
              <Text style={[styles.viewAllLink, { color: "#dc2626", fontWeight: "700" }]}>View All →</Text>
            </TouchableOpacity>
          </View>

          {/* Shop Category Filter Chips */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.shopFilterScroll}>
            {[
              { id: "ALL", label: "🌟 All Stores" },
              { id: "RESTAURANT", label: "🍔 Food & Dining" },
              { id: "GROCERY", label: "🛒 Grocery Marts" },
              { id: "MOBILE_ELECTRONICS", label: "📱 Mobile & Tech" },
              { id: "SWEETS_BAKERY", label: "🥐 Sweets & Bakery" },
            ].map((f) => {
              const active = selectedShopFilter === f.id;
              return (
                <TouchableOpacity
                  key={f.id}
                  style={[styles.shopFilterChip, active && styles.shopFilterChipActive]}
                  onPress={() => setSelectedShopFilter(f.id)}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.shopFilterChipText, active && styles.shopFilterChipTextActive]}>
                    {f.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {shopsQuery.isLoading && localShops.length === 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.horizontalScroll}>
              {[0, 1, 2].map((idx) => (
                <View
                  key={idx}
                  style={[styles.localShopCard, { backgroundColor: "#f1f5f9", height: 170 }]}
                />
              ))}
            </ScrollView>
          ) : shopsQuery.isError && localShops.length === 0 ? (
            <View style={{ backgroundColor: "#fef2f2", borderRadius: 14, padding: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8 }}>
              <Text style={{ color: "#991b1b", fontSize: 12, fontWeight: "700", flex: 1 }}>
                Could not load local shops.
              </Text>
              <TouchableOpacity
                onPress={() => void shopsQuery.refetch()}
                style={{ backgroundColor: "#dc2626", paddingHorizontal: 14, paddingVertical: 7, borderRadius: 10 }}
              >
                <Text style={{ color: "#ffffff", fontSize: 12, fontWeight: "800" }}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : localShops.filter((shop: any) => selectedShopFilter === "ALL" || shop.category === selectedShopFilter).length === 0 ? (
            <View style={{ backgroundColor: "#f8fafc", borderRadius: 14, padding: 16, alignItems: "center", marginTop: 8, borderWidth: 1, borderColor: "#e2e8f0" }}>
              <Text style={{ color: "#64748b", fontSize: 12, fontWeight: "600" }}>
                No approved shops live in this category yet.
              </Text>
            </View>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.horizontalScroll}>
              {localShops
                .filter((shop: any) => selectedShopFilter === "ALL" || shop.category === selectedShopFilter)
                .map((shop: any) => (
                  <TouchableOpacity
                    key={shop.shopId || shop._id}
                    style={styles.localShopCard}
                    activeOpacity={0.88}
                    onPress={() => router.push(`/(customer)/shop/${shop.shopId}` as any)}
                  >
                    <View style={styles.shopCoverContainer}>
                      <SafeImage uri={shop.coverImageUrl || shop.logoUrl} style={styles.shopLogoThumbnail} resizeMode="cover" />
                      <View style={styles.zomatoRatingBadge}>
                        <Text style={styles.zomatoRatingText}>{shop.rating || 4.8} ★</Text>
                      </View>
                    </View>
                    <View style={styles.shopCardContent}>
                      <Text style={styles.shopCardName} numberOfLines={1}>{shop.name}</Text>
                      <Text style={styles.zomatoCuisineText} numberOfLines={1}>
                        {shop.subCategories?.slice(0, 2).join(", ") || String(shop.category || "Store").replace("_", " ")} • {shop.address?.city || "Local"}
                      </Text>
                      <View style={styles.shopCardMetaRow}>
                        <View style={styles.zomatoTimePill}>
                          <Clock size={11} color="#16a34a" />
                          <Text style={styles.zomatoTimeText}>{shop.deliverySettings?.estimatedPrepMins || 20} mins</Text>
                        </View>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                          <Text style={styles.shopCardActionBtnText}>Order Now</Text>
                          <ArrowRight size={11} color="#dc2626" />
                        </View>
                      </View>
                    </View>
                  </TouchableOpacity>
                ))}
            </ScrollView>
          )}
        </View>
        )}

        {/* Sponsored Ads (Middle Slot - Admin Controlled) */}
        <SponsoredAdsBanner
          placement="home_middle"
          onOpenCategory={(catName) => {
            const matched = categories.find(
              (c) =>
                c.name.toLowerCase().includes(catName.toLowerCase()) ||
                (c.slug || "").toLowerCase().includes(catName.toLowerCase())
            );
            if (matched) {
              handleCategoryPress(matched);
            } else {
              setDrillDownService({
                visible: true,
                category: catName,
                subCategory: catName,
              });
            }
          }}
        />

        {/* 5. Popular Services (2-Column Vertical Up/Down Grid - Dynamic Live Data) */}
        {activeHomeMode !== "DELIVERY" && (
        <View style={styles.popularServicesSection}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Popular Services</Text>
            <TouchableOpacity onPress={() => setIsAllServicesOpen(true)}>
              <Text style={styles.viewAllLink}>View All</Text>
            </TouchableOpacity>
          </View>

          {(categoriesQuery.isLoading || servicesQuery.isLoading) && categories.length === 0 ? (
            <View style={styles.popularServicesGrid}>
              {[0, 1, 2, 3].map((k) => (
                <View
                  key={k}
                  style={[styles.popularServiceCard, { backgroundColor: "#f1f5f9", height: 195 }]}
                />
              ))}
            </View>
          ) : (categoriesQuery.isError || servicesQuery.isError) && categories.length === 0 ? (
            <View style={{ backgroundColor: "#fef2f2", borderRadius: 14, padding: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ color: "#991b1b", fontSize: 12, fontWeight: "700", flex: 1 }}>
                Could not load services.
              </Text>
              <TouchableOpacity
                onPress={() => {
                  void categoriesQuery.refetch();
                  void servicesQuery.refetch();
                }}
                style={{ backgroundColor: "#dc2626", paddingHorizontal: 14, paddingVertical: 7, borderRadius: 10 }}
              >
                <Text style={{ color: "#ffffff", fontSize: 12, fontWeight: "800" }}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : categories.length === 0 ? (
            <View style={{ backgroundColor: "#f8fafc", borderRadius: 14, padding: 18, alignItems: "center", borderWidth: 1, borderColor: "#e2e8f0" }}>
              <Text style={{ color: "#64748b", fontSize: 12, fontWeight: "600" }}>
                No services published yet. Add categories in Admin to show them here.
              </Text>
            </View>
          ) : (
            <View style={styles.popularServicesGrid}>
              {categories.slice(0, 6).map((cat) => {
                const matchedLive = filterLiveServicesByCategory(liveServices, cat.name);
                const livePrices = matchedLive.map((s) => Number(s.price) || 0).filter((p) => p > 0);
                const basePrice = livePrices.length > 0 ? Math.min(...livePrices) : (cat.subcategories?.[0]?.basePrice || 0);
                const isValidImg = (uri?: string) => !!uri && (uri.startsWith("http") || uri.startsWith("data:image"));
                const imgUri = isValidImg(cat.imageUrl)
                  ? cat.imageUrl
                  : isValidImg(matchedLive[0]?.imageUrl)
                  ? matchedLive[0].imageUrl
                  : "";

                const serviceDisplayName = cat.name.toLowerCase() === "salon" ? "Beauty Parlour" : cat.name;

                return (
                  <TouchableOpacity
                    key={cat.id}
                    onPress={() => handleCategoryPress(cat)}
                    activeOpacity={0.9}
                    style={styles.popularServiceCard}
                  >
                    <SafeImage uri={imgUri} style={styles.popularServiceImg} resizeMode="cover" />
                    <View style={styles.popularServiceContent}>
                      <Text style={styles.popularServiceName} numberOfLines={1}>
                        {serviceDisplayName}
                      </Text>
                      <View style={styles.ratingRow}>
                        <Star size={12} color="#f59e0b" fill="#f59e0b" />
                        <Text style={styles.ratingText}>4.9 Rating</Text>
                      </View>

                      <Text style={styles.popularPriceText}>
                        {basePrice > 0 ? `Starting ₹${basePrice}` : "View Options"}
                      </Text>

                      <View style={styles.bookNowBtn}>
                        <Text style={styles.bookNowBtnText}>Book Now</Text>
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </View>
        )}

        {/* 6. Top Deals (2-Column Vertical Grid with Real Product Photos & Add button) */}
        {activeHomeMode !== "SERVICES" && (
        <View style={styles.topDealsSection}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Top Deals</Text>
            <TouchableOpacity onPress={() => router.push("/(customer)/(tabs)/explore" as any)}>
              <Text style={styles.viewAllLink}>View All</Text>
            </TouchableOpacity>
          </View>

          {productsQuery.isLoading && topDeals.length === 0 ? (
            <View style={styles.topDealsGrid}>
              {[0, 1, 2, 3].map((k) => (
                <View
                  key={k}
                  style={[styles.topDealGridCard, { backgroundColor: "#f1f5f9", height: 210 }]}
                />
              ))}
            </View>
          ) : productsQuery.isError && topDeals.length === 0 ? (
            <View style={{ backgroundColor: "#fef2f2", borderRadius: 14, padding: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ color: "#991b1b", fontSize: 12, fontWeight: "700", flex: 1 }}>
                Could not load store products.
              </Text>
              <TouchableOpacity
                onPress={() => void productsQuery.refetch()}
                style={{ backgroundColor: "#dc2626", paddingHorizontal: 14, paddingVertical: 7, borderRadius: 10 }}
              >
                <Text style={{ color: "#ffffff", fontSize: 12, fontWeight: "800" }}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : topDeals.length === 0 ? (
            <View style={{ backgroundColor: "#f8fafc", borderRadius: 14, padding: 18, alignItems: "center", borderWidth: 1, borderColor: "#e2e8f0" }}>
              <Text style={{ color: "#64748b", fontSize: 12, fontWeight: "600" }}>
                No store products live yet.
              </Text>
            </View>
          ) : (
            <View style={styles.topDealsGrid}>
              {topDeals.map((deal) => (
                <TouchableOpacity
                  key={deal.id}
                  style={styles.topDealGridCard}
                  activeOpacity={0.9}
                  onPress={() => router.push(`/product/${deal.id}` as any)}
                >
                  <SafeImage uri={deal.imageUrl} style={styles.topDealGridImg} resizeMode="cover" />
                  {deal.discountPercentage > 0 && (
                    <View style={styles.dealDiscountBadge}>
                      <Text style={styles.dealDiscountText}>{deal.discountPercentage}% OFF</Text>
                    </View>
                  )}

                  <View style={styles.topDealContent}>
                    <Text style={styles.topDealName} numberOfLines={1}>
                      {deal.name}
                    </Text>
                    {deal.originalPrice > deal.price ? (
                      <Text style={styles.dealOriginalPrice}>₹{deal.originalPrice}</Text>
                    ) : null}

                    <View style={styles.topDealBottomRow}>
                      <Text style={styles.dealFinalPrice}>₹{deal.price}</Text>
                      <TouchableOpacity
                        onPress={(e) => {
                          e.stopPropagation();
                          router.push(`/product/${deal.id}` as any);
                        }}
                        style={styles.dealAddBtn}
                        activeOpacity={0.85}
                      >
                        <Text style={styles.dealAddBtnText}>View</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>
        )}

        {/* Sponsored Ads (Bottom Slot - Admin Controlled) */}
        <SponsoredAdsBanner
          placement="home_bottom"
          onOpenCategory={(catName) => {
            setDrillDownService({
              visible: true,
              category: catName,
              subCategory: catName,
            });
          }}
        />
        </>
        )}

        {/* Inisha AI Assistant Floating Box */}
        <TouchableOpacity
          onPress={() => setIsAIChatOpen(true)}
          style={styles.aiAssistantBanner}
          activeOpacity={0.85}
        >
          <View style={styles.aiBadgeBox}>
            <Bot size={20} color="#ffffff" />
          </View>
          <View style={{ flex: 1, marginLeft: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text style={styles.aiBannerTitle}>Inisha AI Assistant ⚡</Text>
              <View style={styles.aiLivePill}>
                <Text style={styles.aiLiveText}>24x7</Text>
              </View>
            </View>
            <Text style={styles.aiBannerSub}>
              Ask about repair costs, diagnose mobile/AC issues & get instant booking help
            </Text>
          </View>
          <ChevronRight size={18} color="#0284c7" />
        </TouchableOpacity>

        {/* Active Booking Tracker */}
        {activeBooking && (
          <View style={styles.activeBookingCard}>
            <View style={styles.activeBookingHeader}>
              <View style={styles.activeBookingTitleRow}>
                <Compass size={18} color="#0284c7" />
                <Text style={styles.activeBookingTitle}>Active Service Tracker</Text>
              </View>
              <View style={styles.statusBadge}>
                <Text style={styles.statusBadgeText}>
                  {getStatusText(activeBooking.status)}
                </Text>
              </View>
            </View>

            <Text style={styles.activeBookingId}>Booking: #{activeBooking.id}</Text>
            <Text style={styles.activeBookingOtp}>
              Start OTP: <Text style={styles.otpHighlight}>{activeBooking.otp}</Text>
            </Text>

            <View style={styles.bookingQuickActionsRow}>
              <TouchableOpacity
                onPress={() => {
                  setCallType("AUDIO");
                  setIsCallOpen(true);
                }}
                style={styles.quickActionPill}
              >
                <Phone size={14} color="#0f172a" />
                <Text style={styles.quickActionText}>Audio Call</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  setCallType("VIDEO");
                  setIsCallOpen(true);
                }}
                style={styles.quickActionPill}
              >
                <Video size={14} color="#0f172a" />
                <Text style={styles.quickActionText}>Video Call</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setIsInvoiceOpen(true)}
                style={styles.quickActionPill}
              >
                <FileText size={14} color="#0f172a" />
                <Text style={styles.quickActionText}>Invoice</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setIsRatingOpen(true)}
                style={styles.quickActionPill}
              >
                <Star size={14} color="#f59e0b" fill="#f59e0b" />
                <Text style={styles.quickActionText}>Review</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              onPress={() => {
                router.push({
                  pathname: "/(customer)/track-booking/[id]",
                  params: { id: activeBooking.id },
                });
              }}
              style={styles.trackBookingButton}
              activeOpacity={0.85}
            >
              <Text style={styles.trackBookingText}>Live GPS Map & Route</Text>
              <ArrowRight size={16} color="#ffffff" />
            </TouchableOpacity>
          </View>
        )}

        {/* WhatsApp Direct Help Banner */}
        <TouchableOpacity
          onPress={openWhatsAppSupport}
          style={styles.whatsappBanner}
          activeOpacity={0.85}
        >
          <View style={styles.whatsappIconBox}>
            <MessageCircle size={22} color="#ffffff" />
          </View>
          <View style={{ flex: 1, marginLeft: 12 }}>
            <Text style={styles.whatsappTitle}>Instant WhatsApp Support 💬</Text>
            <Text style={styles.whatsappSub}>
              Helpline: +91 95078 60048 | Chat for custom bookings & spares
            </Text>
          </View>
          <ArrowRight size={16} color="#16a34a" />
        </TouchableOpacity>
      </ScrollView>

      {/* Booking Form Bottom Sheet Modal */}
      <Modal
        visible={isFormOpen && !isLocationModalOpen}
        animationType="slide"
        transparent={true}
        onRequestClose={handleCloseForm}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.modalOverlay}
        >
          <View style={[styles.modalContent, { paddingBottom: Math.max(insets.bottom, 24) + 12 }]}>
            <View style={styles.modalDragHandle} />

            <View style={styles.modalHeader}>
              <View style={{ flex: 1, paddingRight: 16 }}>
                <Text style={styles.modalTitle}>{selectedSubcategory?.name}</Text>
                <Text style={styles.modalSubtitle}>Customize your service details</Text>
              </View>
              <TouchableOpacity
                onPress={handleCloseForm}
                style={styles.modalCloseButton}
              >
                <X size={20} color="#0f172a" />
              </TouchableOpacity>
            </View>

            {selectedSubcategory && (
              <DynamicFormBuilder
                formConfig={selectedSubcategory.formConfig}
                onSubmit={handleFormSubmit}
                basePrice={selectedSubcategory.basePrice}
                onPriceChange={setCurrentPrice}
                submitButtonText={`Book Service • ₹${currentPrice}`}
                isLoading={bookingLoading}
                initialAddress={liveLocation}
                defaultPhone={user?.phoneNumber || ""}
                onRequestChangeAddress={() => setIsLocationModalOpen(true)}
              />
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Brand Repair / Doorstep Repair Modal */}
      <BrandRepairModal
        visible={isBrandModalOpen}
        onClose={() => setIsBrandModalOpen(false)}
        onSelectBrandService={(brand, mode, model) => {
          const mobileCat = categories.find((c) => c.id === "cat_mobile");
          if (mobileCat && mobileCat.subcategories.length > 0) {
            const firstSub = mobileCat.subcategories[0];
            setSelectedCategory(mobileCat);
            setSelectedSubcategory({
              ...firstSub,
              formConfig: ensureBookingScheduleFields(firstSub.formConfig),
            });
            const firstSubTax =
              Math.round(firstSub.basePrice) +
              Math.round(Math.round(firstSub.basePrice) * 0.18);
            setCurrentPrice(firstSubTax);
            setIsFormOpen(true);
          } else {
            Alert.alert(
              "Service Catalog Unavailable",
              `Could not load live repair catalog for ${brand}${model ? ` (${model})` : ""}. Please pull down to refresh and try again.`
            );
          }
        }}
      />

      {/* Interactive Modals */}
      <LocationPickerModal
        visible={isLocationModalOpen}
        onClose={() => setIsLocationModalOpen(false)}
        currentLocation={liveLocation}
        onSelectLocation={(loc) => {
          setLiveLocation(loc);
          if (loc.city) setSelectedCity(loc.city);
          void verifyServiceability({
            lat: loc.latitude,
            lng: loc.longitude,
            pincode: loc.postalCode,
            state: loc.state,
            district: loc.district,
            block: loc.block,
            city: loc.city,
            wardNumber: loc.wardNumber,
          });
          if (loc.formattedAddress) {
            const AsyncStorage = require("@react-native-async-storage/async-storage").default;
            AsyncStorage.setItem("@user_delivery_address", loc.formattedAddress).catch(() => {});
            AsyncStorage.setItem("@user_selected_city", loc.city || "").catch(() => {});
            if (
              Number.isFinite(Number(loc.latitude)) &&
              Number.isFinite(Number(loc.longitude)) &&
              (Number(loc.latitude) !== 0 || Number(loc.longitude) !== 0)
            ) {
              AsyncStorage.setItem(
                "@user_delivery_coords",
                JSON.stringify([Number(loc.longitude), Number(loc.latitude)])
              ).catch(() => {});
            }
            useAuthStore.getState().updateUser({
              address: loc.formattedAddress,
              city: loc.city || selectedCity,
            });
          }
        }}
      />

      <AIChatSupportModal
        visible={isAIChatOpen}
        onClose={() => setIsAIChatOpen(false)}
        onSelectService={(catId) => {
          const found = categories.find((c) => c.id === catId);
          if (found) handleCategoryPress(found);
          else if (catId === "GROCERY") setIsStoreOpen(true);
        }}
      />

      <VoiceBookingModal
        visible={isVoiceOpen}
        onClose={() => setIsVoiceOpen(false)}
        onServiceDetected={(catId) => {
          const found = categories.find((c) => c.id === catId);
          if (found) handleCategoryPress(found);
        }}
      />

      <ProductCatalogModal
        visible={isStoreOpen}
        onClose={() => setIsStoreOpen(false)}
      />

      <GSTInvoiceModal
        visible={isInvoiceOpen}
        onClose={() => setIsInvoiceOpen(false)}
        booking={activeBooking}
      />

      {activeBooking?.id ? (
        <RatingReviewModal
          visible={isRatingOpen}
          onClose={() => setIsRatingOpen(false)}
          bookingId={activeBooking.id}
          providerName={activeBooking.providerName || "Verified Technician"}
          onSubmit={() => {}}
        />
      ) : null}

      <LanguageCitySelectorModal
        visible={isLangCityOpen}
        onClose={() => setIsLangCityOpen(false)}
        selectedCity={selectedCity}
        selectedLanguage={selectedLanguage}
        onSelectCity={setSelectedCity}
        onSelectLanguage={setSelectedLanguage}
      />

      <CallSimulationModal
        visible={isCallOpen}
        onClose={() => setIsCallOpen(false)}
        technicianName={activeBooking?.providerName || "Verified Technician"}
        technicianPhone={activeBooking?.providerPhone || "+91 95078 60048"}
        callType={callType}
      />

      <InAppAdminPortalModal
        visible={isAdminOpen}
        onClose={() => setIsAdminOpen(false)}
        onAddCategory={() => {
          void categoriesQuery.refetch();
        }}
      />

      <AllServicesModal
        visible={isAllServicesOpen}
        onClose={() => setIsAllServicesOpen(false)}
        categories={categories}
        liveServices={liveServices}
        loading={categoriesQuery.isLoading || servicesQuery.isLoading}
        error={
          categoriesQuery.isError || servicesQuery.isError
            ? "Could not load city services. Please retry."
            : null
        }
        onRetry={() => {
          void categoriesQuery.refetch();
          void servicesQuery.refetch();
        }}
        initialQuery={searchQuery}
        onSelectService={(cat, sub) => {
          setSelectedCategory(cat);
          setSelectedSubcategory({
            ...sub,
            formConfig: ensureBookingScheduleFields(
              sub?.formConfig && Array.isArray((sub.formConfig as any).fields)
                ? sub.formConfig
                : {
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
                        label: "Doorstep Service Address",
                        type: "ADDRESS_GPS" as const,
                        validation: { required: true },
                      },
                    ],
                  }
            ),
          });
          const subTax =
            Math.round(sub.basePrice) +
            Math.round(Math.round(sub.basePrice) * 0.18);
          setCurrentPrice(subTax);
          initDraftBooking(cat.id, sub.id, sub.basePrice);
          setTimeout(() => {
            setIsFormOpen(true);
          }, 180);
        }}
      />

      {drillDownService && (
        <ServiceSubListDrillDown
          visible={drillDownService.visible}
          onClose={() => setDrillDownService(null)}
          initialCategory={drillDownService.category}
          initialSubCategory={drillDownService.subCategory}
          customServices={drillDownService.customServices}
          liveServices={liveServices}
          loading={servicesQuery.isLoading}
          error={servicesQuery.isError ? "Could not load services. Please retry." : null}
          onRetry={() => void servicesQuery.refetch()}
          onBookService={(svc) => {
            setDrillDownService(null);
            const matchedCat = categories.find(
              (c) =>
                c.name.toLowerCase().includes(svc.category.toLowerCase()) ||
                svc.category.toLowerCase().includes(c.name.toLowerCase())
            );
            const parentCat: Category = matchedCat || {
              id: `cat_${Date.now()}`,
              name: svc.category,
              slug: svc.category.toLowerCase().replace(/\s+/g, "-"),
              description: `${svc.category} services`,
              imageUrl: svc.imageUrl,
              subcategories: [],
              isActive: true,
            };
            const customSub: Subcategory = {
              id: `sub_${Date.now()}`,
              categoryId: parentCat.id,
              name: `${svc.serviceName}${
                svc.selectedBrand && svc.selectedBrand !== "All Brands"
                  ? ` (${svc.selectedBrand})`
                  : ""
              }`,
              slug: svc.serviceName.toLowerCase().replace(/\s+/g, "-"),
              basePrice: svc.price,
              description: `${svc.duration} • ${svc.description}`,
              imageUrl: svc.imageUrl,
              formConfig: ensureBookingScheduleFields({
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
                    label: "Doorstep Service Address",
                    type: "ADDRESS_GPS" as const,
                    validation: { required: true },
                  },
                ],
              }),
            };
            setSelectedCategory(parentCat);
            setSelectedSubcategory(customSub);
            setCurrentPrice(
              Math.round(svc.price) + Math.round(Math.round(svc.price) * 0.18)
            );
            initDraftBooking(parentCat.id, customSub.id, svc.price);
            setTimeout(() => {
              setIsFormOpen(true);
            }, 180);
          }}
        />
      )}
          <ShopRegistrationModal
        visible={isShopRegisterOpen}
        onClose={() => setIsShopRegisterOpen(false)}
        onShopCreated={() => {
          void shopsQuery.refetch();
          setIsMerchantHubOpen(true);
        }}
      />

      <MerchantHubModal
        visible={isMerchantHubOpen}
        onClose={() => setIsMerchantHubOpen(false)}
      />
    </View>
  );
}

const { width } = Dimensions.get("window");
const bannerWidth = width - 36;
const categoryCircleSize = (width - 36 - 36) / 4;

const styles = StyleSheet.create({
  screenContainer: {
    flex: 1,
    backgroundColor: "#f8fafc",
  },
  heroHeader: {
    backgroundColor: "#0b532f",
    marginHorizontal: -18,
    paddingHorizontal: 18,
    paddingBottom: 16,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    marginBottom: 10,
  },
  heroTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
    gap: 8,
  },
  heroLocationBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  heroBrandLogo: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
  },
  heroDeliverLabel: {
    fontSize: 9,
    fontWeight: "800",
    color: "#a7f3d0",
    letterSpacing: 0.6,
  },
  heroCityRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 1,
  },
  heroCityText: {
    fontSize: 14,
    fontWeight: "900",
    color: "#ffffff",
    flexShrink: 1,
  },
  heroActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  heroWalletBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(255,255,255,0.14)",
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
  },
  heroWalletText: {
    fontSize: 12,
    fontWeight: "900",
    color: "#ffffff",
  },
  heroIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "rgba(255,255,255,0.14)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  heroModeBar: {
    flexDirection: "row",
    backgroundColor: "#083d22",
    borderRadius: 14,
    padding: 4,
    marginBottom: 10,
    gap: 4,
  },
  heroModeTab: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  heroModeTabActive: {
    backgroundColor: "#ffffff",
  },
  heroModeTabText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#cbd5e1",
    letterSpacing: 0.4,
  },
  heroModeTabTextActive: {
    color: "#0b532f",
  },
  heroSearchBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#14663c",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
    paddingHorizontal: 12,
    height: 44,
  },
  heroSearchInput: {
    flex: 1,
    marginLeft: 8,
    fontSize: 13,
    color: "#ffffff",
    fontWeight: "600",
    paddingVertical: 0,
  },
  heroSuggestionChip: {
    backgroundColor: "rgba(255,255,255,0.14)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.15)",
  },
  heroSuggestionText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#ecfdf5",
  },
  heroServiceablePill: {
    marginTop: 10,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(6, 78, 59, 0.72)",
    borderWidth: 1,
    borderColor: "rgba(134, 239, 172, 0.35)",
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 6,
  },
  heroServiceableText: {
    flex: 1,
    fontSize: 11,
    fontWeight: "700",
    color: "#dcfce7",
  },
  heroServiceableAction: {
    fontSize: 11,
    fontWeight: "900",
    color: "#86efac",
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 18,
  },
  topHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  locationContainer: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  locationPinBox: {
    marginRight: 6,
  },
  deliverLabel: {
    fontSize: 11,
    color: "#64748b",
    fontWeight: "500",
  },
  cityNameRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  cityNameText: {
    fontSize: 15,
    fontWeight: "900",
    color: "#0f172a",
    marginRight: 2,
  },
  headerRightButtons: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  bellBadge: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#ef4444",
  },
  avatarBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    overflow: "hidden",
  },
  avatarCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#e0f2fe",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#bae6fd",
  },
  searchContainer: {
    marginBottom: 14,
  },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#ffffff",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    paddingHorizontal: 14,
    height: 48,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 1,
  },
  searchInput: {
    flex: 1,
    marginLeft: 8,
    fontSize: 13,
    color: "#0f172a",
    paddingVertical: 0,
  },
  voiceMicBtn: {
    padding: 6,
  },
  suggestionRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 6,
    paddingLeft: 2,
  },
  suggestionLabel: {
    fontSize: 11,
    color: "#64748b",
    fontWeight: "500",
  },
  suggestionChip: {
    marginRight: 4,
  },
  suggestionText: {
    fontSize: 11,
    color: "#475569",
    fontWeight: "600",
  },
  bannerCarouselContainer: {
    marginBottom: 18,
  },
  bannerSlideCard: {
    width: bannerWidth,
    height: 140,
    backgroundColor: "#0f172a",
    borderRadius: 18,
    flexDirection: "row",
    overflow: "hidden",
    alignItems: "center",
    paddingHorizontal: 16,
    position: "relative",
  },
  bannerTextContent: {
    flex: 1,
    zIndex: 2,
    justifyContent: "center",
  },
  bannerTagText: {
    fontSize: 11,
    fontWeight: "900",
    color: "#94a3b8",
    letterSpacing: 1,
    marginBottom: 2,
  },
  bannerTitleText: {
    fontSize: 14,
    fontWeight: "900",
    color: "#ffffff",
    lineHeight: 18,
    marginBottom: 10,
  },
  bannerActionBtn: {
    backgroundColor: "#2563eb",
    alignSelf: "flex-start",
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
  },
  bannerActionBtnText: {
    color: "#ffffff",
    fontSize: 11,
    fontWeight: "800",
  },
  bannerImage: {
    width: 140,
    height: 140,
    position: "absolute",
    right: 0,
    top: 0,
    opacity: 0.85,
  },
  dotsPagination: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    marginTop: 8,
    gap: 4,
  },
  dotItem: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#cbd5e1",
  },
  dotItemActive: {
    width: 14,
    backgroundColor: "#64748b",
  },
  exploreSection: {
    marginBottom: 18,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: "900",
    color: "#0f172a",
  },
  viewAllLink: {
    fontSize: 13,
    fontWeight: "700",
    color: "#2563eb",
  },
  circularCategoriesGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 14,
  },
  circularCatItem: {
    width: categoryCircleSize,
    alignItems: "center",
  },
  circularIconBox: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 6,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  circularCatLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: "#334155",
    textAlign: "center",
  },
  popularServicesSection: {
    marginBottom: 20,
  },
  popularServicesGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 12,
  },
  horizontalScroll: {
    marginHorizontal: -18,
    paddingHorizontal: 18,
  },
  popularServiceCard: {
    width: "48.5%",
    backgroundColor: "#ffffff",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  popularServiceImg: {
    width: "100%",
    height: 110,
  },
  popularServiceContent: {
    padding: 10,
  },
  popularServiceName: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0f172a",
    marginBottom: 2,
  },
  ratingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 6,
  },
  ratingText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#475569",
  },
  popularServiceBottomRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
  },
  startingLabel: {
    fontSize: 9,
    color: "#94a3b8",
  },
  popularPriceText: {
    fontSize: 13,
    fontWeight: "900",
    color: "#0f172a",
  },
  bookNowBtn: {
    backgroundColor: "#2563eb",
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  bookNowBtnText: {
    color: "#ffffff",
    fontSize: 11,
    fontWeight: "800",
    textAlign: "center",
  },
  topDealsSection: {
    marginBottom: 20,
  },
  topDealsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 12,
  },
  topDealGridCard: {
    width: "48.5%",
    backgroundColor: "#ffffff",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    overflow: "hidden",
    position: "relative",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
    marginBottom: 2,
  },
  topDealGridImg: {
    width: "100%",
    height: 125,
    backgroundColor: "#f8fafc",
  },
  topDealCard: {
    width: 140,
    backgroundColor: "#ffffff",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    overflow: "hidden",
    marginRight: 12,
    position: "relative",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 1,
  },
  topDealImg: {
    width: "100%",
    height: 110,
    backgroundColor: "#f8fafc",
  },
  dealDiscountBadge: {
    position: "absolute",
    top: 6,
    left: 6,
    backgroundColor: "#2563eb",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  dealDiscountText: {
    color: "#ffffff",
    fontSize: 9,
    fontWeight: "800",
  },
  topDealContent: {
    padding: 8,
  },
  topDealName: {
    fontSize: 11,
    fontWeight: "800",
    color: "#0f172a",
    marginBottom: 2,
  },
  dealOriginalPrice: {
    fontSize: 10,
    color: "#94a3b8",
    textDecorationLine: "line-through",
  },
  topDealBottomRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 2,
  },
  dealFinalPrice: {
    fontSize: 12,
    fontWeight: "900",
    color: "#0f172a",
  },
  dealAddBtn: {
    backgroundColor: "#2563eb",
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 6,
  },
  dealAddBtnText: {
    color: "#ffffff",
    fontSize: 11,
    fontWeight: "800",
  },
  whyChooseSection: {
    backgroundColor: "#ffffff",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    padding: 14,
    marginBottom: 18,
  },
  whyChooseTitle: {
    fontSize: 14,
    fontWeight: "900",
    color: "#0f172a",
    marginBottom: 12,
  },
  whyChooseRow: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  whyChooseItem: {
    alignItems: "center",
    flex: 1,
  },
  whyChooseLabel: {
    fontSize: 10,
    fontWeight: "700",
    color: "#475569",
    textAlign: "center",
    marginTop: 4,
    lineHeight: 13,
  },
  aiAssistantBanner: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#eff6ff",
    borderWidth: 1.5,
    borderColor: "#bfdbfe",
    borderRadius: 18,
    padding: 12,
    marginBottom: 14,
  },
  aiBadgeBox: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#2563eb",
    alignItems: "center",
    justifyContent: "center",
  },
  aiBannerTitle: {
    fontSize: 13,
    fontWeight: "900",
    color: "#0f172a",
  },
  aiLivePill: {
    backgroundColor: "#22c55e",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  aiLiveText: {
    color: "#ffffff",
    fontSize: 9,
    fontWeight: "800",
  },
  aiBannerSub: {
    fontSize: 11,
    color: "#64748b",
    marginTop: 2,
  },
  activeBookingCard: {
    backgroundColor: "#eff6ff",
    borderWidth: 1.5,
    borderColor: "#bfdbfe",
    borderRadius: 18,
    padding: 14,
    marginBottom: 14,
  },
  activeBookingHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
  },
  activeBookingTitleRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  activeBookingTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0f172a",
    marginLeft: 6,
  },
  statusBadge: {
    backgroundColor: "#2563eb",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: "800",
    color: "#ffffff",
  },
  activeBookingId: {
    fontSize: 12,
    fontWeight: "800",
    color: "#0f172a",
  },
  activeBookingOtp: {
    fontSize: 11,
    fontWeight: "700",
    color: "#64748b",
    marginTop: 2,
  },
  otpHighlight: {
    color: "#2563eb",
    fontWeight: "900",
    letterSpacing: 2,
  },
  bookingQuickActionsRow: {
    flexDirection: "row",
    gap: 6,
    marginVertical: 10,
  },
  quickActionPill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#bfdbfe",
    paddingVertical: 6,
    borderRadius: 8,
    gap: 4,
  },
  quickActionText: {
    fontSize: 10,
    fontWeight: "800",
    color: "#0f172a",
  },
  trackBookingButton: {
    backgroundColor: "#2563eb",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 9,
    borderRadius: 10,
    gap: 6,
  },
  trackBookingText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "800",
  },
  whatsappBanner: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f0fdf4",
    borderWidth: 1.5,
    borderColor: "#bbf7d0",
    borderRadius: 18,
    padding: 12,
    marginBottom: 14,
  },
  whatsappIconBox: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#22c55e",
    alignItems: "center",
    justifyContent: "center",
  },
  whatsappTitle: {
    fontSize: 13,
    fontWeight: "900",
    color: "#0f172a",
  },
  whatsappSub: {
    fontSize: 11,
    color: "#16a34a",
    marginTop: 2,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.6)",
    justifyContent: "flex-end",
  },
  modalContent: {
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: "90%",
    paddingHorizontal: 20,
    paddingBottom: 24,
  },
  modalDragHandle: {
    width: 40,
    height: 5,
    backgroundColor: "#e2e8f0",
    borderRadius: 3,
    alignSelf: "center",
    marginVertical: 10,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: "900",
    color: "#0f172a",
  },
  modalSubtitle: {
    fontSize: 12,
    color: "#64748b",
  },
  modalCloseButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
  },
  mainHubGridWrapper: {
    gap: 12,
    marginBottom: 16,
  },
  mainHubRow: {
    flexDirection: "row",
    gap: 12,
  },
  visualHubCard: {
    flex: 1,
    borderRadius: 16,
    padding: 13,
    minHeight: 146,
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
  hubThemeBlue: {
    backgroundColor: "#eff6ff",
    borderColor: "#bfdbfe",
  },
  hubThemeOrange: {
    backgroundColor: "#fff7ed",
    borderColor: "#fed7aa",
  },
  hubThemeRed: {
    backgroundColor: "#fef2f2",
    borderColor: "#fecaca",
  },
  hubThemeGreen: {
    backgroundColor: "#f0fdf4",
    borderColor: "#bbf7d0",
  },
  hubCornerOrb: {
    position: "absolute",
    right: -18,
    bottom: -18,
    width: 92,
    height: 92,
    borderRadius: 46,
    opacity: 0.75,
  },
  hubCardTopRow: {
    flexDirection: "row",
    justifyContent: "flex-start",
    marginBottom: 8,
  },
  hubPillBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 99,
  },
  hubPillText: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  hubTextSection: {
    marginBottom: 8,
    zIndex: 2,
  },
  hubCardSubSingle: {
    fontSize: 11,
    color: "#475569",
    fontWeight: "600",
    marginTop: 2,
  },
  hubCardBottomRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    zIndex: 2,
  },
  hubArrowBtn: {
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
  hubThumbFrame: {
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
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 1,
  },
  hubCornerThumb: {
    width: 52,
    height: 52,
  },
  mainHubContainer: {
    flexDirection: "row",
    gap: 12,
    marginBottom: 16,
  },
  hubCardCityService: {
    flex: 1,
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 14,
    borderWidth: 1.5,
    borderColor: "#e0f2fe",
    shadowColor: "#0284c7",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
    justifyContent: "space-between",
  },
  hubCardInishaStore: {
    flex: 1,
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 14,
    borderWidth: 1.5,
    borderColor: "#ffedd5",
    shadowColor: "#ea580c",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
    justifyContent: "space-between",
  },
  hubCardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  hubIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  hubBadgeBlue: {
    backgroundColor: "#e0f2fe",
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
  },
  hubBadgeBlueText: {
    fontSize: 10,
    fontWeight: "800",
    color: "#0284c7",
  },
  hubBadgeOrange: {
    backgroundColor: "#ffedd5",
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
  },
  hubBadgeOrangeText: {
    fontSize: 10,
    fontWeight: "800",
    color: "#ea580c",
  },
  hubCardTitle: {
    fontSize: 15,
    fontWeight: "900",
    color: "#0f172a",
    marginBottom: 2,
  },
  hubCardSub: {
    fontSize: 11,
    color: "#64748b",
    lineHeight: 15,
    marginBottom: 10,
  },
  hubActionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: "#f1f5f9",
  },
  hubActionTextBlue: {
    fontSize: 12,
    fontWeight: "900",
    color: "#0284c7",
  },
  hubActionTextOrange: {
    fontSize: 12,
    fontWeight: "900",
    color: "#ea580c",
  },
  notifBannerCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#ffffff",
    marginHorizontal: 16,
    marginBottom: 16,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#f1f5f9",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  notifBadgeCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#0369a1",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  notifDot: {
    position: "absolute",
    top: 2,
    right: 2,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#ea580c",
    borderWidth: 1.5,
    borderColor: "#ffffff",
  },
  notifContent: {
    flex: 1,
    marginRight: 8,
  },
  notifTitle: {
    fontSize: 13,
    fontWeight: "900",
    color: "#0f172a",
    marginBottom: 2,
  },
  notifDesc: {
    fontSize: 11,
    color: "#64748b",
    lineHeight: 15,
  },
  sectionSubtitle: {
    fontSize: 11,
    color: "#64748b",
    marginTop: 1,
  },
  localShopCard: {
    width: 215,
    backgroundColor: "#ffffff",
    borderRadius: 16,
    overflow: "hidden",
    marginRight: 14,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  shopCoverContainer: {
    position: "relative",
    width: "100%",
    height: 115,
  },
  zomatoRatingBadge: {
    position: "absolute",
    top: 8,
    right: 8,
    backgroundColor: "#15803d",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  zomatoRatingText: {
    color: "#ffffff",
    fontSize: 11,
    fontWeight: "900",
  },
  zomatoCuisineText: {
    fontSize: 11,
    color: "#64748b",
    marginBottom: 6,
  },
  zomatoTimePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "#f1f5f9",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  zomatoTimeText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#334155",
  },
  shopLogoThumbnail: {
    width: "100%",
    height: 115,
    backgroundColor: "#f1f5f9",
  },
  shopCardContent: {
    padding: 10,
  },
  shopCategoryPill: {
    backgroundColor: "#fee2e2",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    alignSelf: "flex-start",
    marginBottom: 4,
  },
  shopCategoryPillText: {
    fontSize: 9,
    fontWeight: "800",
    color: "#dc2626",
    textTransform: "uppercase",
  },
  shopCardName: {
    fontSize: 13,
    fontWeight: "800",
    color: "#0f172a",
    marginBottom: 4,
  },
  shopCardMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 8,
  },
  shopRatingBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  shopRatingText: {
    fontSize: 10,
    fontWeight: "700",
    color: "#0f172a",
  },
  shopMetaDot: {
    fontSize: 10,
    color: "#94a3b8",
  },
  shopPrepTime: {
    fontSize: 10,
    fontWeight: "600",
    color: "#475569",
  },
  shopCityText: {
    fontSize: 10,
    color: "#94a3b8",
  },
  shopCardActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    backgroundColor: "#fef2f2",
    paddingVertical: 6,
    borderRadius: 8,
  },
  shopCardActionBtnText: {
    fontSize: 11,
    fontWeight: "800",
    color: "#dc2626",
  },
  notifTime: {
    fontSize: 10,
    fontWeight: "600",
    color: "#94a3b8",
    marginTop: 4,
  },
  merchantPartnerBanner: {
    marginHorizontal: 18,
    marginTop: 14,
    marginBottom: 6,
    backgroundColor: "#991b1b",
    borderRadius: 16,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    shadowColor: "#991b1b",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
  },
  merchantBannerLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginRight: 10,
  },
  merchantBannerIconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: "rgba(255, 255, 255, 0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  merchantTagRow: {
    backgroundColor: "#fef3c7",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    alignSelf: "flex-start",
    marginBottom: 3,
  },
  merchantTagText: {
    fontSize: 9,
    fontWeight: "900",
    color: "#b45309",
    letterSpacing: 0.5,
  },
  merchantBannerTitle: {
    fontSize: 14,
    fontWeight: "900",
    color: "#ffffff",
    marginBottom: 2,
  },
  merchantBannerSub: {
    fontSize: 10,
    color: "#fecaca",
    lineHeight: 14,
  },
  merchantBannerArrowBox: {
    backgroundColor: "rgba(255, 255, 255, 0.2)",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
  },
  merchantBannerActionText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#ffffff",
  },
  shopFilterScroll: {
    paddingHorizontal: 18,
    marginBottom: 12,
  },
  shopFilterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    marginRight: 8,
  },
  shopFilterChipActive: {
    backgroundColor: "#dc2626",
    borderColor: "#dc2626",
  },
  shopFilterChipText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#475569",
  },
  shopFilterChipTextActive: {
    color: "#ffffff",
  },
  foodGroceryHubContainer: {
    flexDirection: 'row',
    gap: 12,
    marginHorizontal: 16,
    marginBottom: 16,
  },
  hubCardFood: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 14,
    borderWidth: 1.5,
    borderColor: '#fee2e2',
    shadowColor: '#dc2626',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
    justifyContent: 'space-between',
  },
  hubCardGrocery: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 14,
    borderWidth: 1.5,
    borderColor: '#dcfce7',
    shadowColor: '#16a34a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
    justifyContent: 'space-between',
  },
  hubBadgeRed: {
    backgroundColor: '#fee2e2',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
  },
  hubBadgeRedText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#dc2626',
  },
  hubBadgeGreen: {
    backgroundColor: '#dcfce7',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
  },
  hubBadgeGreenText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#16a34a',
  },
  hubActionTextRed: {
    fontSize: 12,
    fontWeight: '900',
    color: '#dc2626',
  },
  hubActionTextGreen: {
    fontSize: 12,
    fontWeight: '900',
    color: '#16a34a',
  },
  offersSectionContainer: {
    marginBottom: 20,
  },
  offersScrollContent: {
    gap: 12,
    paddingVertical: 4,
  },
  offerSlideCard: {
    width: Dimensions.get('window').width - 32,
    backgroundColor: '#0f172a',
    borderRadius: 20,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 4,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  offerTextCol: {
    flex: 1,
    paddingRight: 12,
    justifyContent: 'space-between',
  },
  offerTagBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#dc2626',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginBottom: 6,
  },
  offerTagBadgeText: {
    fontSize: 10,
    fontWeight: '900',
    color: '#ffffff',
    letterSpacing: 0.5,
  },
  offerCardTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: '#ffffff',
    marginBottom: 4,
    lineHeight: 20,
  },
  offerCardSubtitle: {
    fontSize: 11,
    color: '#94a3b8',
    lineHeight: 15,
    marginBottom: 10,
  },
  offerCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    backgroundColor: '#2563eb',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  offerCtaBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#ffffff',
  },
  offerImgBox: {
    width: 96,
    height: 96,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#1e293b',
  },
  offerImg: {
    width: '100%',
    height: '100%',
  },
});
