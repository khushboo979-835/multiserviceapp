import React, { useState, useEffect, useMemo } from "react";
import Head from "next/head";
import {
  Store,
  Plus,
  Search,
  Filter,
  Edit2,
  Trash2,
  CheckCircle2,
  XCircle,
  Sparkles,
  MapPin,
  Clock,
  Phone,
  Truck,
  Percent,
  RefreshCw,
  X,
  Eye,
  AlertTriangle,
  Building,
  Star,
  KeyRound,
  Ban,
  ShieldCheck,
  Package,
  ShoppingBag,
} from "lucide-react";
import apiClient from "../api/apiClient";
import ImageUploadPicker from "../components/ImageUploadPicker";

interface ShopItem {
  _id?: string;
  shopId: string;
  name: string;
  legalName?: string;
  vertical?: "FOOD" | "GROCERY" | "STORE";
  category: string;
  subCategories: string[];
  description: string;
  logoUrl: string;
  coverImageUrl: string;
  phone: string;
  email?: string;
  address: {
    street: string;
    landmark?: string;
    city: string;
    state: string;
    pincode: string;
  };
  location: {
    type: string;
    coordinates?: [number, number]; // [lng, lat]
  };
  openingHours: {
    openTime: string;
    closeTime: string;
    isOpen: boolean;
  };
  deliverySettings: {
    deliveryModel: "SHOP_DELIVERY" | "INISHA_DELIVERY" | "HYBRID";
    radiusKm: number;
    minOrderAmount: number;
    baseDeliveryFee: number;
    freeDeliveryThreshold: number;
    estimatedPrepMins: number;
  };
  commissionRate: number;
  rating: number;
  ratingsCount: number;
  ownerName?: string;
  gstNumber?: string;
  fssaiLicenseNumber?: string;
  panNumber?: string;
  aadhaarNumber?: string;
  bankAccountNumber?: string;
  ifscCode?: string;
  licenseDocumentUrl?: string;
  isApproved?: boolean;
  isBlocked?: boolean;
  ownerLoginId?: string;
  kycStatus?: "PENDING" | "APPROVED" | "REJECTED";
  rejectionReason?: string;
  isActive: boolean;
  featured: boolean;
}

const CATEGORIES = [
  { id: "ALL", label: "All Categories" },
  { id: "RESTAURANT", label: "Food & Restaurant" },
  { id: "GROCERY", label: "Grocery & Mart" },
  { id: "MOBILE_ELECTRONICS", label: "Mobile & Electronics" },
  { id: "SWEETS_BAKERY", label: "Sweets & Bakery" },
  { id: "BEAUTY_WELLNESS", label: "Beauty & Wellness" },
  { id: "GENERAL", label: "General Retail" },
];

export default function ShopsManagementPage() {
  const [shops, setShops] = useState<ShopItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");
  const [kycFilter, setKycFilter] = useState<"ALL" | "PENDING" | "APPROVED" | "REJECTED">("ALL");

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingShop, setEditingShop] = useState<ShopItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successToast, setSuccessToast] = useState("");
  const [credModal, setCredModal] = useState<{ title: string; loginId: string; temporaryPassword: string } | null>(null);
  const [shopLongitude, setShopLongitude] = useState("");
  const [shopLatitude, setShopLatitude] = useState("");

  // Form State
  const [formData, setFormData] = useState<Partial<ShopItem>>({
    name: "",
    legalName: "",
    vertical: "FOOD",
    category: "RESTAURANT",
    description: "",
    logoUrl: "",
    coverImageUrl: "",
    phone: "",
    email: "",
    address: {
      street: "",
      landmark: "",
      city: "",
      state: "",
      pincode: "",
    },
    location: {
      type: "Point",
    },
    openingHours: {
      openTime: "09:00 AM",
      closeTime: "10:00 PM",
      isOpen: true,
    },
    deliverySettings: {
      deliveryModel: "INISHA_DELIVERY",
      radiusKm: 10,
      minOrderAmount: 99,
      baseDeliveryFee: 25,
      freeDeliveryThreshold: 499,
      estimatedPrepMins: 20,
    },
    commissionRate: 8,
    isActive: true,
    featured: false,
  });

  // Shop Catalog / Food Menu Manager Modal state
  const [catalogShop, setCatalogShop] = useState<ShopItem | null>(null);
  const [catalogItems, setCatalogItems] = useState<any[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogSaving, setCatalogSaving] = useState(false);
  const [editingCatalogItem, setEditingCatalogItem] = useState<any | null>(null);
  const [catalogItemForm, setCatalogItemForm] = useState({
    name: "",
    price: "",
    mrp: "",
    unit: "1 Plate",
    category: "Food & Main Course",
    customCategory: "",
    description: "",
    imageUrl: "",
    isVeg: true,
    spicyLevel: "MILD",
    inStock: true,
  });

  const SHOP_ITEM_CATEGORY_OPTIONS = [
    "Food & Main Course",
    "Biryani & Rice",
    "Fast Food & Snacks",
    "Sweets & Mithai",
    "Bakery & Cakes",
    "Beverages & Shakes",
    "Grocery & Staples",
    "Fruits & Vegetables",
    "Dairy & Eggs",
    "Mobile & Accessories",
    "Electronics & Gadgets",
    "Beauty & Personal Care",
    "Home Needs & General",
    "CUSTOM",
  ];

  const getDefaultItemCategoryForShop = (shop: ShopItem) => {
    const vertical = inferVertical(shop);
    if (shop.category === "SWEETS_BAKERY") return "Sweets & Mithai";
    if (vertical === "FOOD") return "Food & Main Course";
    if (vertical === "GROCERY") return "Grocery & Staples";
    if (shop.category === "MOBILE_ELECTRONICS") return "Mobile & Accessories";
    if (shop.category === "BEAUTY_WELLNESS") return "Beauty & Personal Care";
    return "Home Needs & General";
  };

  const resetCatalogFormForShop = (shop: ShopItem) => {
    setEditingCatalogItem(null);
    setCatalogItemForm({
      name: "",
      price: "",
      mrp: "",
      unit: inferVertical(shop) === "FOOD" ? "1 Plate" : "1 Unit",
      category: getDefaultItemCategoryForShop(shop),
      customCategory: "",
      description: "",
      imageUrl: "",
      isVeg: true,
      spicyLevel: "MILD",
      inStock: true,
    });
  };

  const openShopCatalogManager = async (shop: ShopItem) => {
    setCatalogShop(shop);
    resetCatalogFormForShop(shop);
    setCatalogLoading(true);
    try {
      const targetId = shop.shopId || (shop as any)._id;
      const res = await apiClient.get(`/shops/${encodeURIComponent(targetId)}/products?includeOutOfStock=true`);
      setCatalogItems(Array.isArray(res.data?.products) ? res.data.products : []);
    } catch (err: any) {
      alert("Failed to load shop menu/products: " + (err?.response?.data?.message || err.message));
      setCatalogItems([]);
    } finally {
      setCatalogLoading(false);
    }
  };

  const handleEditCatalogItem = (item: any) => {
    const rawCat = String(item.categoryName || item.category || "").trim();
    const isKnown = SHOP_ITEM_CATEGORY_OPTIONS.includes(rawCat) && rawCat !== "CUSTOM";
    setEditingCatalogItem(item);
    setCatalogItemForm({
      name: item.name || "",
      price: String(item.price ?? ""),
      mrp: String(item.originalPrice ?? item.mrp ?? item.price ?? ""),
      unit: item.unit || "1 Unit",
      category: isKnown ? rawCat : "CUSTOM",
      customCategory: isKnown ? "" : rawCat,
      description: item.description || "",
      imageUrl: item.imageUrl || item.image || item.images?.[0] || "",
      isVeg: item.foodAttributes?.isVeg !== false,
      spicyLevel: item.foodAttributes?.spicyLevel || "MILD",
      inStock: item.inStock !== false,
    });
  };

  const handleSaveCatalogItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catalogShop) return;
    const numPrice = Number(catalogItemForm.price);
    if (!catalogItemForm.name.trim() || !Number.isFinite(numPrice) || numPrice <= 0) {
      alert("Please enter a valid item name and price greater than 0.");
      return;
    }

    const resolvedCategory =
      catalogItemForm.category === "CUSTOM"
        ? catalogItemForm.customCategory.trim() || getDefaultItemCategoryForShop(catalogShop)
        : catalogItemForm.category;
    const targetShopId = catalogShop.shopId || (catalogShop as any)._id;
    const resolvedImage =
      catalogItemForm.imageUrl.trim() ||
      catalogShop.logoUrl ||
      "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=600&q=80";

    const payload = {
      name: catalogItemForm.name.trim(),
      price: numPrice,
      originalPrice: Number(catalogItemForm.mrp) || numPrice,
      mrp: Number(catalogItemForm.mrp) || numPrice,
      unit: catalogItemForm.unit.trim() || "1 Unit",
      category: resolvedCategory,
      categoryName: resolvedCategory,
      description: catalogItemForm.description.trim() || `${catalogItemForm.name.trim()} from ${catalogShop.name}`,
      imageUrl: resolvedImage,
      image: resolvedImage,
      images: [resolvedImage],
      isVeg: catalogItemForm.isVeg,
      spicyLevel: catalogItemForm.spicyLevel,
      inStock: catalogItemForm.inStock,
    };

    setCatalogSaving(true);
    try {
      if (editingCatalogItem) {
        const itemId = editingCatalogItem.id || editingCatalogItem._id;
        await apiClient.put(`/shops/${encodeURIComponent(targetShopId)}/items/${encodeURIComponent(itemId)}`, payload);
      } else {
        await apiClient.post(`/shops/${encodeURIComponent(targetShopId)}/items`, payload);
      }
      await openShopCatalogManager(catalogShop);
    } catch (err: any) {
      alert("Failed to save item: " + (err?.response?.data?.message || err.message));
    } finally {
      setCatalogSaving(false);
    }
  };

  const handleToggleCatalogItemStock = async (item: any) => {
    if (!catalogShop) return;
    const targetShopId = catalogShop.shopId || (catalogShop as any)._id;
    const itemId = item.id || item._id;
    const nextInStock = item.inStock === false;
    setCatalogItems((prev) =>
      prev.map((p) => ((p.id || p._id) === itemId ? { ...p, inStock: nextInStock } : p))
    );
    try {
      await apiClient.put(`/shops/${encodeURIComponent(targetShopId)}/items/${encodeURIComponent(itemId)}`, {
        inStock: nextInStock,
      });
    } catch {
      await openShopCatalogManager(catalogShop);
    }
  };

  const handleDeleteCatalogItem = async (item: any) => {
    if (!catalogShop) return;
    if (!window.confirm(`Delete "${item.name}" from ${catalogShop.name}?`)) return;
    const targetShopId = catalogShop.shopId || (catalogShop as any)._id;
    const itemId = item.id || item._id;
    try {
      await apiClient.delete(`/shops/${encodeURIComponent(targetShopId)}/items/${encodeURIComponent(itemId)}`);
      setCatalogItems((prev) => prev.filter((p) => (p.id || p._id) !== itemId));
    } catch (err: any) {
      alert("Failed to delete item: " + (err?.response?.data?.message || err.message));
    }
  };

  const fetchShops = async () => {
    try {
      setLoading(true);
      const res = await apiClient.get("/shops?activeOnly=false");
      if (res.data?.success && Array.isArray(res.data?.shops)) {
        setShops(res.data.shops);
      }
    } catch (err: any) {
      console.error("Failed to fetch shops:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchShops();
  }, []);

  const handleOpenAddModal = () => {
    setEditingShop(null);
    setShopLongitude("");
    setShopLatitude("");
    setFormData({
      name: "",
      legalName: "",
      vertical: "FOOD",
      category: "RESTAURANT",
      description: "",
      logoUrl: "",
      coverImageUrl: "",
      phone: "",
      email: "",
      address: {
        street: "",
        landmark: "",
        city: "",
        state: "",
        pincode: "",
      },
      location: {
        type: "Point",
      },
      openingHours: {
        openTime: "09:00 AM",
        closeTime: "10:00 PM",
        isOpen: true,
      },
      deliverySettings: {
        deliveryModel: "INISHA_DELIVERY",
        radiusKm: 12,
        minOrderAmount: 99,
        baseDeliveryFee: 25,
        freeDeliveryThreshold: 499,
        estimatedPrepMins: 20,
      },
      commissionRate: 8,
      isActive: true,
      featured: false,
    });
    setErrorMessage("");
    setIsModalOpen(true);
  };

  const inferVertical = (shop: ShopItem): "FOOD" | "GROCERY" | "STORE" => {
    if (shop.vertical === "FOOD" || shop.vertical === "GROCERY" || shop.vertical === "STORE") {
      return shop.vertical;
    }
    if (shop.category === "GROCERY") return "GROCERY";
    if (shop.category === "RESTAURANT" || shop.category === "SWEETS_BAKERY") return "FOOD";
    return "STORE";
  };

  const handleOpenEditModal = (shop: ShopItem) => {
    setEditingShop(shop);
    setShopLongitude(String(shop.location.coordinates?.[0] ?? ""));
    setShopLatitude(String(shop.location.coordinates?.[1] ?? ""));
    setFormData({
      ...shop,
      vertical: inferVertical(shop),
      address: { ...shop.address },
      location: { ...shop.location },
      openingHours: { ...shop.openingHours },
      deliverySettings: { ...shop.deliverySettings },
    });
    setErrorMessage("");
    setIsModalOpen(true);
  };

  const handleSaveShop = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMessage("");

    try {
      const longitude = shopLongitude.trim() ? Number(shopLongitude) : NaN;
      const latitude = shopLatitude.trim() ? Number(shopLatitude) : NaN;
      if (
        !Number.isFinite(longitude) ||
        !Number.isFinite(latitude) ||
        Math.abs(longitude) > 180 ||
        Math.abs(latitude) > 90 ||
        (longitude === 0 && latitude === 0)
      ) {
        setErrorMessage("Enter the shop's real longitude and latitude before saving.");
        return;
      }
      const coordinates: [number, number] = [longitude, latitude];
      const shopData = {
        ...formData,
        location: { type: "Point", coordinates },
      };

      if (editingShop) {
        const targetId = editingShop.shopId || (editingShop as any)._id;
        await apiClient.put(`/shops/${targetId}`, shopData);
        setSuccessToast(`Shop "${formData.name}" updated successfully!`);
      } else {
        const res = await apiClient.post("/shops", shopData);
        setSuccessToast(`Shop "${formData.name}" onboarded successfully!`);
        if (res.data?.credentials) {
          setCredModal({
            title: `Owner Portal Credentials — ${formData.name}`,
            loginId: res.data.credentials.loginId,
            temporaryPassword: res.data.credentials.temporaryPassword,
          });
        }
      }

      setIsModalOpen(false);
      fetchShops();
      setTimeout(() => setSuccessToast(""), 4000);
    } catch (err: any) {
      setErrorMessage(err.response?.data?.message || err.message || "Failed to save shop");
    } finally {
      setSaving(false);
    }
  };

  const handleResetOwnerPassword = async (shop: ShopItem) => {
    const targetId = shop.shopId || (shop as any)._id;
    try {
      const res = await apiClient.put(`/admin/shops/${targetId}/reset-password`, {});
      if (res.data?.credentials) {
        setCredModal({
          title: `Password Reset — ${shop.name}`,
          loginId: res.data.credentials.loginId,
          temporaryPassword: res.data.credentials.temporaryPassword,
        });
      }
    } catch (err: any) {
      alert("Failed to reset owner password: " + (err.response?.data?.message || err.message));
    }
  };

  const handleToggleShopBlock = async (shop: ShopItem) => {
    const targetId = shop.shopId || (shop as any)._id;
    try {
      const nextBlocked = !shop.isBlocked;
      await apiClient.put(`/admin/shops/${targetId}/block`, { isBlocked: nextBlocked });
      setShops((prev) => prev.map((s) => (s.shopId === shop.shopId ? { ...s, isBlocked: nextBlocked } : s)));
      setSuccessToast(`Shop "${shop.name}" ${nextBlocked ? "blocked" : "unblocked"}.`);
      setTimeout(() => setSuccessToast(""), 3500);
    } catch (err: any) {
      alert("Failed to update block status: " + (err.response?.data?.message || err.message));
    }
  };

  const handleDeleteShop = async (shop: ShopItem) => {
    const shopName = shop.name || "this shop";
    const confirmed = window.confirm(
      `Are you sure you want to permanently delete "${shopName}"?\n\nThis will remove the store from customer mobile apps and delete all its catalog items.`
    );
    if (!confirmed) return;

    try {
      const targetId = shop.shopId || (shop as any)._id;
      try {
        await apiClient.delete(`/admin/shops/${targetId}`);
      } catch {
        await apiClient.delete(`/shops/${targetId}`);
      }
      setSuccessToast(`Shop "${shopName}" deleted successfully.`);
      setShops((prev) => prev.filter((s) => s.shopId !== shop.shopId && (s as any)._id !== (shop as any)._id));
      setTimeout(() => setSuccessToast(""), 4000);
    } catch (err: any) {
      alert("Failed to delete shop: " + (err.response?.data?.message || err.message || "Server error"));
    }
  };

  const handleToggleActive = async (shop: ShopItem) => {
    try {
      await apiClient.put(`/shops/${shop.shopId}`, { isActive: !shop.isActive });
      setShops((prev) =>
        prev.map((s) => (s.shopId === shop.shopId ? { ...s, isActive: !s.isActive } : s))
      );
    } catch (err: any) {
      alert("Failed to toggle shop status");
    }
  };

  const handleToggleStoreOpen = async (shop: ShopItem) => {
    try {
      const newIsOpen = !shop.openingHours?.isOpen;
      await apiClient.put(`/shops/${shop.shopId}`, {
        "openingHours.isOpen": newIsOpen,
      });
      setShops((prev) =>
        prev.map((s) =>
          s.shopId === shop.shopId
            ? { ...s, openingHours: { ...s.openingHours, isOpen: newIsOpen } }
            : s
        )
      );
    } catch (err: any) {
      alert("Failed to toggle shop opening status");
    }
  };

  const handleApproveKyc = async (shop: ShopItem, requireConfirm = false) => {
    if (
      requireConfirm &&
      !window.confirm(`Approve "${shop.name}" and mark its KYC as APPROVED so it appears in the Customer App?`)
    ) {
      return;
    }
    try {
      await apiClient.put(`/admin/shops/${shop.shopId}/approve`);
      setSuccessToast(`Shop "${shop.name}" approved and KYC verified!`);
      setShops((prev) =>
        prev.map((s) =>
          s.shopId === shop.shopId
            ? { ...s, isApproved: true, kycStatus: "APPROVED", isActive: true }
            : s
        )
      );
    } catch (err: any) {
      try {
        await apiClient.put(`/shops/${shop.shopId}/approve`);
        setSuccessToast(`Shop "${shop.name}" approved and KYC verified!`);
        setShops((prev) =>
          prev.map((s) =>
            s.shopId === shop.shopId
              ? { ...s, isApproved: true, kycStatus: "APPROVED", isActive: true }
              : s
          )
        );
      } catch (e: any) {
        alert("Failed to approve shop: " + (e.message || "Unknown error"));
      }
    }
  };

  const handleRejectKyc = async (shop: ShopItem) => {
    const reason = window.prompt(
      "Enter rejection reason for this vendor:",
      "KYC documents could not be verified"
    );
    if (!reason) return;
    try {
      await apiClient.put(`/admin/shops/${shop.shopId}/reject`, { reason });
      setSuccessToast(`Shop "${shop.name}" KYC application rejected.`);
      setShops((prev) =>
        prev.map((s) =>
          s.shopId === shop.shopId
            ? { ...s, isApproved: false, kycStatus: "REJECTED", rejectionReason: reason, isActive: false }
            : s
        )
      );
    } catch (err: any) {
      try {
        await apiClient.put(`/shops/${shop.shopId}/reject`, { reason });
        setSuccessToast(`Shop "${shop.name}" KYC application rejected.`);
        setShops((prev) =>
          prev.map((s) =>
            s.shopId === shop.shopId
              ? { ...s, isApproved: false, kycStatus: "REJECTED", rejectionReason: reason, isActive: false }
              : s
          )
        );
      } catch (e: any) {
        alert("Failed to reject shop: " + (e.message || "Unknown error"));
      }
    }
  };

  const pendingKycCount = useMemo(() => {
    return shops.filter((s) => s.kycStatus === "PENDING").length;
  }, [shops]);

  const filteredShops = useMemo(() => {
    return shops.filter((s) => {
      const matchesSearch =
        searchQuery === "" ||
        s.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (s.ownerName && s.ownerName.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (s.fssaiLicenseNumber && s.fssaiLicenseNumber.includes(searchQuery)) ||
        (s.gstNumber && s.gstNumber.toLowerCase().includes(searchQuery.toLowerCase())) ||
        s.phone.includes(searchQuery) ||
        s.address.city.toLowerCase().includes(searchQuery.toLowerCase());

      const matchesCategory =
        selectedCategory === "ALL" || s.category === selectedCategory;

      const matchesStatus =
        statusFilter === "ALL" ||
        (statusFilter === "ACTIVE" && s.isActive) ||
        (statusFilter === "INACTIVE" && !s.isActive);

      const matchesKyc =
        kycFilter === "ALL" ||
        (kycFilter === "PENDING" && s.kycStatus === "PENDING") ||
        (kycFilter === "APPROVED" && (s.kycStatus === "APPROVED" || s.isApproved === true)) ||
        (kycFilter === "REJECTED" && s.kycStatus === "REJECTED");

      return matchesSearch && matchesCategory && matchesStatus && matchesKyc;
    });
  }, [shops, searchQuery, selectedCategory, statusFilter, kycFilter]);

  return (
    <>
      <Head>
        <title>Local Shops & Merchants | Inisha Super Admin</title>
      </Head>

      <div className="p-6 max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
          <div>
            <div className="flex items-center gap-3">
              <div className="p-3 bg-red-50 text-red-600 rounded-xl">
                <Store className="w-7 h-7" />
              </div>
              <div>
                <h1 className="text-2xl font-bold text-slate-900">
                  Local Shops & Marketplace Vendors
                </h1>
                <p className="text-sm text-slate-500">
                  Manage multi-vendor onboarded shops, restaurants, grocery marts, and electronics partners.
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={fetchShops}
              disabled={loading}
              className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl flex items-center gap-2 transition"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <button
              onClick={handleOpenAddModal}
              className="px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-xl flex items-center gap-2 shadow-sm transition"
            >
              <Plus className="w-5 h-5" />
              Onboard New Shop
            </button>
          </div>
        </div>

        {/* Success Alert */}
        {successToast && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            <span className="font-medium">{successToast}</span>
          </div>
        )}

        {/* KYC Status Filter Tabs */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
          <button
            onClick={() => setKycFilter("ALL")}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
              kycFilter === "ALL"
                ? "bg-slate-900 text-white shadow-sm"
                : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
            }`}
          >
            All Stores ({shops.length})
          </button>

          <button
            onClick={() => setKycFilter("PENDING")}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
              kycFilter === "PENDING"
                ? "bg-amber-500 text-white shadow-sm"
                : "bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200"
            }`}
          >
            Pending KYC Verification
            {pendingKycCount > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-600 text-white">
                {pendingKycCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setKycFilter("APPROVED")}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
              kycFilter === "APPROVED"
                ? "bg-emerald-600 text-white shadow-sm"
                : "bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200"
            }`}
          >
            ✓ Approved & Active ({shops.filter((s) => s.kycStatus === "APPROVED" || s.isApproved === true).length})
          </button>

          <button
            onClick={() => setKycFilter("REJECTED")}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
              kycFilter === "REJECTED"
                ? "bg-rose-600 text-white shadow-sm"
                : "bg-rose-50 text-rose-800 hover:bg-rose-100 border border-rose-200"
            }`}
          >
            ✕ Rejected ({shops.filter((s) => s.kycStatus === "REJECTED").length})
          </button>
        </div>

        {/* Filters Bar */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="relative md:col-span-2">
            <Search className="w-5 h-5 absolute left-3.5 top-3.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search shop by name, phone, or city..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-3 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
            />
          </div>

          <div>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-red-500"
            >
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-red-500"
            >
              <option value="ALL">All Status</option>
              <option value="ACTIVE">Active Only</option>
              <option value="INACTIVE">Inactive Only</option>
            </select>
          </div>
        </div>

        {/* Shops Table */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <div className="inline-block min-w-full align-middle">
              <table className="min-w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    <th className="py-3.5 px-4">Shop Details</th>
                    <th className="py-3.5 px-3">Category</th>
                    <th className="py-3.5 px-3">Contact & Location</th>
                    <th className="py-3.5 px-3">KYC & Compliance</th>
                    <th className="py-3.5 px-3">Delivery Model</th>
                    <th className="py-3.5 px-3">Comm.</th>
                    <th className="py-3.5 px-3">Live Status</th>
                    <th className="py-3.5 px-4 text-center sticky right-0 bg-slate-50 z-10 shadow-[-4px_0_8px_-4px_rgba(0,0,0,0.08)]">
                      Actions
                    </th>
                  </tr>
                </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="text-center py-12 text-slate-400">
                      <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-red-500" />
                      Loading verified shops...
                    </td>
                  </tr>
                ) : filteredShops.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="text-center py-12 text-slate-500">
                      No shops found matching filters.
                    </td>
                  </tr>
                ) : (
                  filteredShops.map((shop) => (
                    <tr key={shop.shopId} className="group hover:bg-slate-50 transition">
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2.5 max-w-[220px]">
                          <img
                            src={shop.logoUrl || "https://images.unsplash.com/photo-1541832676-9b763b0239ab?w=100&q=80"}
                            alt={shop.name}
                            className="w-10 h-10 rounded-xl object-cover border border-slate-200 shadow-sm shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                              <span className="truncate">{shop.name}</span>
                              {shop.featured && (
                                <span className="bg-amber-100 text-amber-700 text-[9px] font-bold px-1.5 py-0.5 rounded">
                                  FEATURED
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">ID: {shop.shopId}</div>
                            <div className="flex items-center gap-1 text-[11px] text-amber-600 mt-0.5">
                              <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                              <span className="font-semibold">{shop.rating || 4.8}</span>
                              <span className="text-slate-400">({shop.ratingsCount || 0})</span>
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-3">
                        <div className="flex flex-col gap-1 items-start">
                          <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 whitespace-nowrap">
                            Inisha {inferVertical(shop)}
                          </span>
                          <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold bg-red-50 text-red-700 whitespace-nowrap">
                            {shop.category}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-3 text-xs text-slate-600 max-w-[180px]">
                        <div className="flex items-center gap-1 font-medium text-slate-800 whitespace-nowrap">
                          <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                          {shop.phone}
                        </div>
                        <div className="flex items-center gap-1 text-slate-500 mt-1 truncate">
                          <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                          <span className="truncate">{shop.address.street}, {shop.address.city}</span>
                        </div>
                      </td>

                      {/* KYC & Compliance Column */}
                      <td className="py-3.5 px-3 text-xs">
                        <div className="space-y-1">
                          {/* KYC Pill */}
                          {shop.kycStatus === "PENDING" ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                              ⏳ Pending Review
                            </span>
                          ) : shop.kycStatus === "REJECTED" ? (
                            <span
                              title={shop.rejectionReason || "Documents rejected"}
                              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-300"
                            >
                              ✕ Rejected
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                              ✓ KYC Verified
                            </span>
                          )}

                          {/* FSSAI info */}
                          {shop.fssaiLicenseNumber ? (
                            <div className="font-mono text-[10px] text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded w-fit">
                              FSSAI: {shop.fssaiLicenseNumber}
                            </div>
                          ) : ["RESTAURANT", "GROCERY", "SWEETS_BAKERY"].includes(shop.category) ? (
                            <div className="text-[10px] text-amber-600 font-semibold">
                              ⚠️ FSSAI Missing
                            </div>
                          ) : null}

                          {/* Owner & GST */}
                          {shop.ownerName && (
                            <div className="text-[11px] text-slate-500">
                              Owner: <span className="font-semibold text-slate-700">{shop.ownerName}</span>
                            </div>
                          )}

                          {/* License Document Link */}
                          {shop.licenseDocumentUrl && (
                            <a
                              href={shop.licenseDocumentUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline"
                            >
                              <Eye className="w-3 h-3" /> View Doc
                            </a>
                          )}

                          {/* Quick Approve + KYC Verify Action (for pending OR legacy shops missing approval/KYC) */}
                          {(!shop.isApproved || shop.kycStatus !== "APPROVED") && (
                            <div className="flex items-center gap-1.5 pt-1 flex-wrap">
                              <button
                                onClick={() => handleApproveKyc(shop, true)}
                                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[11px] font-bold shadow-sm transition"
                              >
                                Approve + Mark KYC Approved
                              </button>
                              {shop.kycStatus === "PENDING" && (
                                <button
                                  onClick={() => handleRejectKyc(shop)}
                                  className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded text-[11px] font-bold shadow-sm transition"
                                >
                                  Reject
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-3">
                        <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 whitespace-nowrap">
                          <Truck className="w-3.5 h-3.5 text-blue-500" />
                          {shop.deliverySettings?.deliveryModel === "SHOP_DELIVERY"
                            ? "Shop Rider"
                            : shop.deliverySettings?.deliveryModel === "INISHA_DELIVERY"
                            ? "Inisha Pool"
                            : "Hybrid"}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Radius: {shop.deliverySettings?.radiusKm || 10} km
                        </div>
                      </td>

                      <td className="py-3.5 px-3">
                        <span className="font-bold text-slate-800">
                          {shop.commissionRate || 8}%
                        </span>
                      </td>

                      <td className="py-3.5 px-3">
                        {(() => {
                          const hiddenReason = shop.isBlocked
                            ? "Hidden: Shop blocked"
                            : shop.kycStatus !== "APPROVED"
                            ? "Hidden: KYC not approved"
                            : shop.isApproved === false
                            ? "Hidden: Not approved"
                            : !shop.isActive
                            ? "Hidden: Hidden by Admin"
                            : "";
                          return (
                            <div className="flex flex-col gap-1">
                              <button
                                onClick={() => handleToggleActive(shop)}
                                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1.5 w-fit whitespace-nowrap ${
                                  shop.isActive
                                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                    : "bg-slate-200 text-slate-700 border border-slate-300"
                                }`}
                                title={shop.isActive ? "Click to hide from Customer App" : "Click to make active"}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    shop.isActive ? "bg-emerald-500" : "bg-slate-500"
                                  }`}
                                />
                                {shop.isActive ? "Active" : "Hidden"}
                              </button>

                              {hiddenReason ? (
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 w-fit whitespace-nowrap">
                                  {hiddenReason}
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 w-fit whitespace-nowrap">
                                  Live in App
                                </span>
                              )}

                              <button
                                onClick={() => handleToggleStoreOpen(shop)}
                                className={`px-2 py-0.5 rounded text-[10px] font-medium w-fit whitespace-nowrap ${
                                  shop.openingHours?.isOpen
                                    ? "text-emerald-600 bg-emerald-50"
                                    : "text-rose-600 bg-rose-50"
                                }`}
                              >
                                {shop.openingHours?.isOpen ? "● Store Open" : "○ Store Closed"}
                              </button>
                            </div>
                          );
                        })()}
                      </td>

                      <td className="py-3.5 px-3 text-center whitespace-nowrap sticky right-0 bg-white group-hover:bg-slate-50 z-10 shadow-[-4px_0_8px_-4px_rgba(0,0,0,0.08)]">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            onClick={() => openShopCatalogManager(shop)}
                            className="px-2 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition"
                            title="Manage Shop Products / Food Menu"
                          >
                            <ShoppingBag className="w-3.5 h-3.5" />
                            Menu
                          </button>
                          <button
                            onClick={() => handleOpenEditModal(shop)}
                            className="p-2 text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded-lg transition border border-transparent hover:border-blue-200"
                            title="Edit Shop"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleResetOwnerPassword(shop)}
                            className="p-2 text-amber-600 hover:text-amber-800 hover:bg-amber-50 rounded-lg transition border border-transparent hover:border-amber-200"
                            title="Reset Owner Password"
                          >
                            <KeyRound className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleToggleShopBlock(shop)}
                            className={`p-2 rounded-lg transition border border-transparent ${
                              shop.isBlocked
                                ? "text-emerald-600 hover:bg-emerald-50 hover:border-emerald-200"
                                : "text-slate-600 hover:bg-slate-100 hover:border-slate-200"
                            }`}
                            title={shop.isBlocked ? "Unblock Shop" : "Block Shop"}
                          >
                            <Ban className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDeleteShop(shop)}
                            className="p-2 text-rose-600 hover:text-rose-800 hover:bg-rose-50 rounded-lg transition border border-transparent hover:border-rose-200"
                            title="Delete Shop"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            </div>
          </div>
        </div>

        {/* Modal: Add/Edit Shop */}
        {isModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-100">
              <div className="p-6 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white z-10">
                <div className="flex items-center gap-2">
                  <Store className="w-6 h-6 text-red-600" />
                  <h2 className="text-xl font-bold text-slate-900">
                    {editingShop ? "Edit Shop Profile" : "Onboard New Partner Shop"}
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  {editingShop && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsModalOpen(false);
                        openShopCatalogManager(editingShop);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" />
                      Manage Products / Menu
                    </button>
                  )}
                  <button
                    onClick={() => setIsModalOpen(false)}
                    className="p-2 text-slate-400 hover:text-slate-600 rounded-lg"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <form onSubmit={handleSaveShop} className="p-6 space-y-4">
                {errorMessage && (
                  <div className="p-3 bg-red-50 text-red-700 text-sm rounded-xl flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                    {errorMessage}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Shop Brand Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={formData.name || ""}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      placeholder="e.g. Royal Sweets & Snacks"
                      className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Owner / Proprietor Name
                    </label>
                    <input
                      type="text"
                      value={formData.ownerName || ""}
                      onChange={(e) => setFormData({ ...formData, ownerName: e.target.value })}
                      placeholder="e.g. Md. Chhotu"
                      className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      App Vertical *
                    </label>
                    <select
                      value={formData.vertical || "FOOD"}
                      onChange={(e) => {
                        const v = e.target.value as "FOOD" | "GROCERY" | "STORE";
                        const nextCat =
                          v === "GROCERY" ? "GROCERY" : v === "FOOD" ? "RESTAURANT" : "MOBILE_ELECTRONICS";
                        setFormData({ ...formData, vertical: v, category: nextCat });
                      }}
                      className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-500 font-semibold"
                    >
                      <option value="FOOD">Inisha Food (Restaurants & Cloud Kitchens)</option>
                      <option value="GROCERY">Inisha Grocery (Daily Mart & Fresh)</option>
                      <option value="STORE">Inisha Store (Fashion, Mobiles & Retail)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Category *
                    </label>
                    <select
                      value={formData.category || "RESTAURANT"}
                      onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                      className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
                    >
                      <option value="RESTAURANT">Food & Restaurant</option>
                      <option value="GROCERY">Grocery & Mart</option>
                      <option value="MOBILE_ELECTRONICS">Mobile & Electronics</option>
                      <option value="SWEETS_BAKERY">Sweets & Bakery</option>
                      <option value="BEAUTY_WELLNESS">Beauty & Wellness</option>
                      <option value="GENERAL">General Retail</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Phone Number *
                    </label>
                    <input
                      type="text"
                      required
                      value={formData.phone || ""}
                      onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                      placeholder="+91 95078 60048"
                      className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Delivery Model
                    </label>
                    <select
                      value={formData.deliverySettings?.deliveryModel || "INISHA_DELIVERY"}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          deliverySettings: {
                            ...formData.deliverySettings!,
                            deliveryModel: e.target.value as any,
                          },
                        })
                      }
                      className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
                    >
                      <option value="INISHA_DELIVERY">Inisha Delivery Fleet Pool</option>
                      <option value="SHOP_DELIVERY">Shop's Own Delivery Boy</option>
                      <option value="HYBRID">Hybrid (Both)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Delivery Radius (KM)
                    </label>
                    <input
                      type="number"
                      value={formData.deliverySettings?.radiusKm || 10}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          deliverySettings: {
                            ...formData.deliverySettings!,
                            radiusKm: parseFloat(e.target.value) || 10,
                          },
                        })
                      }
                      className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Platform Commission Rate (%)
                    </label>
                    <input
                      type="number"
                      value={formData.commissionRate || 8}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          commissionRate: parseFloat(e.target.value) || 8,
                        })
                      }
                      className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Min Order Value (₹)
                    </label>
                    <input
                      type="number"
                      value={formData.deliverySettings?.minOrderAmount || 99}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          deliverySettings: {
                            ...formData.deliverySettings!,
                            minOrderAmount: parseFloat(e.target.value) || 99,
                          },
                        })
                      }
                      className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Base Delivery Fee (₹)
                    </label>
                    <input
                      type="number"
                      value={formData.deliverySettings?.baseDeliveryFee ?? 25}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          deliverySettings: {
                            ...formData.deliverySettings!,
                            baseDeliveryFee: parseFloat(e.target.value) || 25,
                          },
                        })
                      }
                      className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Street Address *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.address?.street || ""}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        address: { ...formData.address!, street: e.target.value },
                      })
                    }
                    placeholder="Boring Road, Kidwaipuri"
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      City
                    </label>
                    <input
                      type="text"
                      value={formData.address?.city || ""}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          address: { ...formData.address!, city: e.target.value },
                        })
                      }
                      className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Pincode
                    </label>
                    <input
                      type="text"
                      value={formData.address?.pincode || ""}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          address: { ...formData.address!, pincode: e.target.value },
                        })
                      }
                      className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Shop Longitude *
                    </label>
                    <input
                      type="number"
                      required
                      min={-180}
                      max={180}
                      step="any"
                      value={shopLongitude}
                      onChange={(e) => setShopLongitude(e.target.value)}
                      className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Shop Latitude *
                    </label>
                    <input
                      type="number"
                      required
                      min={-90}
                      max={90}
                      step="any"
                      value={shopLatitude}
                      onChange={(e) => setShopLatitude(e.target.value)}
                      className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <ImageUploadPicker
                    label="Shop Logo *"
                    value={formData.logoUrl || ""}
                    onChange={(url) => setFormData({ ...formData, logoUrl: url })}
                    placeholderText="Upload Shop Logo from Gallery / File Manager"
                    accept="image/*"
                  />
                  <ImageUploadPicker
                    label="Shop Cover Banner"
                    value={formData.coverImageUrl || ""}
                    onChange={(url) => setFormData({ ...formData, coverImageUrl: url })}
                    placeholderText="Upload Cover Banner Photo"
                    accept="image/*"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Description
                  </label>
                  <textarea
                    rows={2}
                    value={formData.description || ""}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    placeholder="Brief description of the store specialty..."
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm"
                  />
                </div>

                {/* KYC & Licensing Compliance Form Block */}
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                  <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                    KYC & Business Verification
                  </h3>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        FSSAI License Number (Food/Grocery)
                      </label>
                      <input
                        type="text"
                        value={formData.fssaiLicenseNumber || ""}
                        onChange={(e) => setFormData({ ...formData, fssaiLicenseNumber: e.target.value })}
                        placeholder="14-digit FSSAI No."
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        GSTIN Number
                      </label>
                      <input
                        type="text"
                        value={formData.gstNumber || ""}
                        onChange={(e) => setFormData({ ...formData, gstNumber: e.target.value.toUpperCase() })}
                        placeholder="10AAECP9824Q1ZP"
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        PAN Card Number
                      </label>
                      <input
                        type="text"
                        value={formData.panNumber || ""}
                        onChange={(e) => setFormData({ ...formData, panNumber: e.target.value.toUpperCase() })}
                        placeholder="ABCDE1234F"
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Aadhaar Number
                      </label>
                      <input
                        type="text"
                        value={formData.aadhaarNumber || ""}
                        onChange={(e) => setFormData({ ...formData, aadhaarNumber: e.target.value })}
                        placeholder="12-digit Aadhaar No."
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Bank Account Number
                      </label>
                      <input
                        type="text"
                        value={formData.bankAccountNumber || ""}
                        onChange={(e) => setFormData({ ...formData, bankAccountNumber: e.target.value })}
                        placeholder="Payout Account Number"
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Bank IFSC Code
                      </label>
                      <input
                        type="text"
                        value={formData.ifscCode || ""}
                        onChange={(e) => setFormData({ ...formData, ifscCode: e.target.value.toUpperCase() })}
                        placeholder="SBIN0001234"
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm"
                      />
                    </div>
                  </div>

                  <ImageUploadPicker
                    label="License / KYC Document (Image or PDF)"
                    value={formData.licenseDocumentUrl || ""}
                    onChange={(url) => setFormData({ ...formData, licenseDocumentUrl: url })}
                    placeholderText="Upload FSSAI / GST / Shop License (JPG, PNG, PDF)"
                    accept="image/*,.pdf"
                  />

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      KYC Status Approval
                    </label>
                    <select
                      value={formData.kycStatus || "APPROVED"}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          kycStatus: e.target.value as any,
                          isApproved: e.target.value === "APPROVED",
                        })
                      }
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-semibold"
                    >
                      <option value="APPROVED">✓ APPROVED (Verified Vendor)</option>
                      <option value="PENDING">⏳ PENDING (Under Review)</option>
                      <option value="REJECTED">✕ REJECTED</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-6 pt-2">
                  <label className="flex items-center gap-2 cursor-pointer text-sm font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={formData.isActive}
                      onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                      className="w-4 h-4 text-red-600 rounded"
                    />
                    Shop Verified & Active
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer text-sm font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={formData.featured}
                      onChange={(e) => setFormData({ ...formData, featured: e.target.checked })}
                      className="w-4 h-4 text-amber-600 rounded"
                    />
                    Featured on Home Screen
                  </label>
                </div>

                <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-sm transition"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-6 py-2.5 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-xl text-sm shadow-sm transition disabled:opacity-50"
                  >
                    {saving ? "Saving..." : editingShop ? "Update Shop" : "Complete Onboarding"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal: Shop Catalog & Food Menu Manager */}
        {catalogShop && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
            <div className="bg-white rounded-3xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200">
              <div className="shrink-0 px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-white">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shrink-0">
                    <ShoppingBag className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-black text-base text-slate-900 truncate">
                      {catalogShop.name} — Menu & Products ({catalogItems.length})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Vertical: Inisha {inferVertical(catalogShop)} • Category: {catalogShop.category} • Live synced to Mobile App
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setCatalogShop(null)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                >
                  <X className="w-4 h-4" />
                  Close
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Add / Edit Shop Item Form */}
                <form onSubmit={handleSaveCatalogItem} className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3 h-fit">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                    <h4 className="font-black text-sm text-slate-900 flex items-center gap-1.5">
                      <Package className="w-4 h-4 text-emerald-600" />
                      {editingCatalogItem ? "Edit Shop Item" : "Add Product / Food Dish"}
                    </h4>
                    {editingCatalogItem && (
                      <button
                        type="button"
                        onClick={() => resetCatalogFormForShop(catalogShop)}
                        className="text-[11px] font-bold text-slate-500 hover:text-slate-900 underline"
                      >
                        + Add New Instead
                      </button>
                    )}
                  </div>

                  <div>
                    <label className="text-[10px] font-black text-slate-600 uppercase block mb-1">
                      Product / Dish Name *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Chicken Dum Biryani / Fresh Milk / Phone Case"
                      value={catalogItemForm.name}
                      onChange={(e) => setCatalogItemForm({ ...catalogItemForm, name: e.target.value })}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-900"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-[10px] font-black text-slate-600 uppercase block mb-1">
                        Price (₹) *
                      </label>
                      <input
                        type="number"
                        required
                        min={1}
                        value={catalogItemForm.price}
                        onChange={(e) => setCatalogItemForm({ ...catalogItemForm, price: e.target.value })}
                        className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono font-bold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black text-slate-600 uppercase block mb-1">
                        MRP (₹)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={catalogItemForm.mrp}
                        onChange={(e) => setCatalogItemForm({ ...catalogItemForm, mrp: e.target.value })}
                        className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono font-bold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black text-slate-600 uppercase block mb-1">
                        Unit / Pack
                      </label>
                      <input
                        type="text"
                        placeholder="1 Plate / 500g"
                        value={catalogItemForm.unit}
                        onChange={(e) => setCatalogItemForm({ ...catalogItemForm, unit: e.target.value })}
                        className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-900"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-black text-slate-600 uppercase block mb-1">
                      Item Category / Menu Section *
                    </label>
                    <select
                      value={catalogItemForm.category}
                      onChange={(e) => setCatalogItemForm({ ...catalogItemForm, category: e.target.value })}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-900"
                    >
                      {SHOP_ITEM_CATEGORY_OPTIONS.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat === "CUSTOM" ? "Other / Type Custom Category..." : cat}
                        </option>
                      ))}
                    </select>
                    {catalogItemForm.category === "CUSTOM" && (
                      <input
                        type="text"
                        required
                        placeholder="Type custom category (e.g. Momos, Thali, Footwear)"
                        value={catalogItemForm.customCategory}
                        onChange={(e) => setCatalogItemForm({ ...catalogItemForm, customCategory: e.target.value })}
                        className="mt-2 w-full bg-white border border-emerald-400 rounded-xl px-3 py-2 text-xs font-bold text-slate-900"
                      />
                    )}
                  </div>

                  {(inferVertical(catalogShop) === "FOOD" || catalogShop.category === "SWEETS_BAKERY" || inferVertical(catalogShop) === "GROCERY") && (
                    <div className="grid grid-cols-2 gap-2 bg-white border border-slate-200 rounded-xl p-2.5">
                      <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={catalogItemForm.isVeg}
                          onChange={(e) => setCatalogItemForm({ ...catalogItemForm, isVeg: e.target.checked })}
                          className="w-4 h-4 text-emerald-600 rounded"
                        />
                        Pure Veg Item?
                      </label>
                      <select
                        value={catalogItemForm.spicyLevel}
                        onChange={(e) => setCatalogItemForm({ ...catalogItemForm, spicyLevel: e.target.value })}
                        className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs font-bold text-slate-700"
                      >
                        <option value="MILD">Spice: Mild</option>
                        <option value="MEDIUM">Spice: Medium</option>
                        <option value="SPICY">Spice: Spicy</option>
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="text-[10px] font-black text-slate-600 uppercase block mb-1">
                      Description
                    </label>
                    <textarea
                      rows={2}
                      placeholder="Ingredients, quantity, or highlights..."
                      value={catalogItemForm.description}
                      onChange={(e) => setCatalogItemForm({ ...catalogItemForm, description: e.target.value })}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900"
                    />
                  </div>

                  <ImageUploadPicker
                    value={catalogItemForm.imageUrl}
                    onChange={(url) => setCatalogItemForm({ ...catalogItemForm, imageUrl: url })}
                    label="Item Photo (Gallery / File Manager)"
                  />

                  <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={catalogItemForm.inStock}
                      onChange={(e) => setCatalogItemForm({ ...catalogItemForm, inStock: e.target.checked })}
                      className="w-4 h-4 text-emerald-600 rounded"
                    />
                    In Stock & Available Immediately
                  </label>

                  <button
                    type="submit"
                    disabled={catalogSaving}
                    className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-sm disabled:opacity-50"
                  >
                    {catalogSaving
                      ? "Saving..."
                      : editingCatalogItem
                      ? "Save Changes to Shop Item"
                      : "Add Item to Shop Menu"}
                  </button>
                </form>

                {/* Live Items List in this Shop */}
                <div className="lg:col-span-7 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="font-black text-sm text-slate-900">
                      Current Items & Menu ({catalogItems.length})
                    </h4>
                    <button
                      type="button"
                      onClick={() => openShopCatalogManager(catalogShop)}
                      className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-slate-900"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${catalogLoading ? "animate-spin" : ""}`} />
                      Refresh
                    </button>
                  </div>

                  {catalogLoading ? (
                    <div className="py-12 text-center text-slate-400 text-xs">Loading shop items...</div>
                  ) : catalogItems.length === 0 ? (
                    <div className="py-12 text-center bg-slate-50 border border-dashed border-slate-300 rounded-2xl text-xs text-slate-500 font-semibold">
                      No products or food dishes listed in this shop yet. Add one using the form!
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {catalogItems.map((item) => {
                        const itemId = item.id || item._id;
                        const thumb =
                          item.imageUrl ||
                          item.image ||
                          item.images?.[0] ||
                          "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=200&q=80";
                        return (
                          <div
                            key={itemId}
                            className="bg-white border border-slate-200 rounded-2xl p-3 flex items-center gap-3 shadow-xs"
                          >
                            <img
                              src={thumb}
                              alt={item.name}
                              onError={(e) => {
                                e.currentTarget.src = "/brand-logo.png";
                              }}
                              className="w-14 h-14 rounded-xl object-cover border border-slate-200 shrink-0"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span
                                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                    item.foodAttributes?.isVeg === false ? "bg-red-600" : "bg-emerald-600"
                                  }`}
                                  title={item.foodAttributes?.isVeg === false ? "Non-Veg" : "Veg"}
                                />
                                <span className="font-bold text-sm text-slate-900 truncate">{item.name}</span>
                              </div>
                              <div className="flex items-center gap-2 mt-1 flex-wrap text-xs">
                                <span className="font-black text-emerald-700">₹{item.price}</span>
                                <span className="text-slate-400">• {item.unit || "1 Unit"}</span>
                                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-bold">
                                  {item.categoryName || item.category || "General"}
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleToggleCatalogItemStock(item)}
                                className={`px-2 py-1 rounded-lg text-[10px] font-black border ${
                                  item.inStock !== false
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                    : "bg-red-50 text-red-700 border-red-200"
                                }`}
                              >
                                {item.inStock !== false ? "In Stock" : "Out"}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleEditCatalogItem(item)}
                                className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg"
                                title="Edit Item"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteCatalogItem(item)}
                                className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg"
                                title="Delete Item"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Modal: Shop Owner Credentials */}
        {credModal && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-100 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="font-bold text-slate-900 flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-emerald-600" />
                  {credModal.title}
                </h3>
                <button onClick={() => setCredModal(null)} className="text-slate-400 hover:text-slate-600">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-3">
                Share these credentials securely with the Shop/Restaurant owner. They will be required to change this temporary password on first login.
              </p>
              <div className="space-y-2 bg-slate-50 p-4 rounded-xl border border-slate-200 font-mono text-sm">
                <div><span className="text-slate-500">Owner Login ID:</span> <strong>{credModal.loginId}</strong></div>
                <div><span className="text-slate-500">Temp Password:</span> <strong>{credModal.temporaryPassword}</strong></div>
              </div>
              <div className="flex justify-end">
                <button
                  onClick={() => setCredModal(null)}
                  className="px-5 py-2 bg-slate-900 text-white rounded-xl text-sm font-semibold"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
