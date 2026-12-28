import React, { useState, useEffect, useMemo } from "react";
import Head from "next/head";
import {
  Package,
  Plus,
  Search,
  Filter,
  Edit2,
  Trash2,
  CheckCircle2,
  XCircle,
  Sparkles,
  Layers,
  ArrowUpDown,
  Tag,
  Store,
  RefreshCw,
  X,
  Eye,
  AlertTriangle,
  Boxes,
} from "lucide-react";
import apiClient from "../api/apiClient";
import MultiImageUploadPicker from "../components/MultiImageUploadPicker";

interface ProductVariant {
  name: string;
  options: string[];
  price?: number;
  mrp?: number;
  image?: string;
}

interface ProductSpecification {
  label: string;
  value: string;
}

interface ProductItem {
  id: string;
  _id?: string;
  shopId?: string;
  shopName?: string;
  name: string;
  category: string;
  categoryName: string;
  description: string;
  price: number;
  originalPrice: number;
  mrp?: number;
  discountPercentage: number;
  unit: string;
  imageUrl: string;
  images: string[];
  inStock: boolean;
  isActive?: boolean;
  stock?: number;
  rating: number;
  ratingsCount?: number;
  deliveryTimeMins: number;
  sellerName?: string;
  brand?: string;
  offerTitle?: string;
  couponCode?: string;
  offerDescription?: string;
  badgeText?: string;
  variants?: ProductVariant[];
  specifications?: ProductSpecification[];
  createdAt?: string;
}

interface AdminShopRef {
  shopId: string;
  name: string;
  isActive?: boolean;
  isApproved?: boolean;
  isBlocked?: boolean;
  kycStatus?: string;
}

const CATEGORY_OPTIONS = [
  { label: "Footwear & Slippers", value: "FOOTWEAR" },
  { label: "Men's Fashion & Clothing", value: "MENS_FASHION" },
  { label: "Women's Sarees & Ethnic", value: "WOMENS_FASHION" },
  { label: "Beauty & Personal Care", value: "BEAUTY_PARLOUR" },
  { label: "Mobile Accessories & Wallets", value: "MOBILE_ACCESSORIES" },
  { label: "Mobile Phones & Devices", value: "MOBILE_PHONES" },
  { label: "Electronics & Appliances", value: "ELECTRONICS" },
  { label: "Grocery & Daily Essentials", value: "GROCERY" },
  { label: "Food, Meals & Snacks", value: "FOOD" },
  { label: "Sweets, Cake & Bakery", value: "SWEETS_BAKERY" },
  { label: "Home Needs & Spares", value: "HOME_NEEDS" },
  { label: "Other / Custom Category...", value: "CUSTOM" },
];

export default function ProductsPage() {
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [shopsList, setShopsList] = useState<AdminShopRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("ALL");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [productToDelete, setProductToDelete] = useState<ProductItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [customCategoryName, setCustomCategoryName] = useState("");

  // Bulk Selection + Preview Tool State
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkShopId, setBulkShopId] = useState<string>("");
  const [bulkPreviewAction, setBulkPreviewAction] = useState<"ASSIGN_SHOP" | "HIDE" | null>(null);
  const [bulkExecuting, setBulkExecuting] = useState(false);

  // Form State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    name: "",
    shopId: "",
    category: "MOBILE_ACCESSORIES",
    categoryName: "Mobile Accessories",
    brand: "",
    sellerName: "",
    unit: "1 Pc",
    price: 0,
    mrp: 0,
    stock: 100,
    inStock: true,
    isActive: true,
    deliveryTimeMins: 30,
    description: "",
    offerTitle: "% Off up to ₹150",
    couponCode: "PREPAID_12",
    offerDescription: "Valid on prepaid orders • Tap for details",
    badgeText: "",
    images: [] as string[],
    variants: [] as ProductVariant[],
    specifications: [] as ProductSpecification[],
  });

  const shopsById = useMemo(() => {
    const map = new Map<string, AdminShopRef>();
    shopsList.forEach((s) => map.set(s.shopId, s));
    return map;
  }, [shopsList]);

  // Fetch products and real shops from backend
  const fetchProducts = async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const [prodRes, shopRes] = await Promise.all([
        apiClient.get("/ecommerce/products"),
        apiClient.get("/shops?activeOnly=false").catch(() => ({ data: { shops: [] } })),
      ]);
      setProducts(Array.isArray(prodRes.data) ? prodRes.data : []);
      if (Array.isArray(shopRes.data?.shops)) {
        setShopsList(shopRes.data.shops);
      }
    } catch (err: any) {
      console.error("Failed to load products:", err);
      setErrorMsg(err?.response?.data?.message || err.message || "Failed to load products catalog.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProducts();
  }, []);

  const approvedShops = useMemo(
    () =>
      shopsList.filter(
        (s) =>
          s.shopId !== "inisha_official" &&
          s.isActive !== false &&
          Boolean(s.isApproved) &&
          !s.isBlocked &&
          String(s.kycStatus || "").toUpperCase() === "APPROVED"
      ),
    [shopsList]
  );

  const selectedProductsList = useMemo(
    () => products.filter((p) => selectedIds.includes(p.id)),
    [products, selectedIds]
  );

  const toggleSelectProduct = (productId: string) => {
    setSelectedIds((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]
    );
  };

  const toggleSelectAllFiltered = () => {
    const visibleIds = filteredProducts.map((p) => p.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const handleConfirmBulkAction = async () => {
    if (!bulkPreviewAction || selectedIds.length === 0) return;
    if (bulkPreviewAction === "ASSIGN_SHOP" && !bulkShopId) {
      alert("Please select an approved shop first.");
      return;
    }
    setBulkExecuting(true);
    try {
      await apiClient.post("/ecommerce/products/bulk", {
        productIds: selectedIds,
        action: bulkPreviewAction,
        shopId: bulkPreviewAction === "ASSIGN_SHOP" ? bulkShopId : undefined,
      });
      setBulkPreviewAction(null);
      setSelectedIds([]);
      await fetchProducts();
    } catch (err: any) {
      alert(err?.response?.data?.message || err?.message || "Bulk update failed.");
    } finally {
      setBulkExecuting(false);
    }
  };

  // Filter products by search & category
  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const matchesCategory =
        selectedCategory === "ALL" ||
        p.category === selectedCategory ||
        p.categoryName === selectedCategory;
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.brand && p.brand.toLowerCase().includes(q)) ||
        (p.description && p.description.toLowerCase().includes(q));
      return matchesCategory && matchesSearch;
    });
  }, [products, selectedCategory, searchQuery]);

  // Handle open modal for new product
  const handleOpenCreateModal = () => {
    setEditingId(null);
    setCustomCategoryName("");
    const firstApprovedShop = shopsList.find((s) => s.isActive && s.isApproved && s.kycStatus === "APPROVED") || shopsList[0];
    setFormData({
      name: "",
      shopId: firstApprovedShop?.shopId || "",
      category: "MOBILE_ACCESSORIES",
      categoryName: "Mobile Accessories",
      brand: "",
      sellerName: firstApprovedShop?.name || "",
      unit: "1 Unit",
      price: 0,
      mrp: 0,
      stock: 100,
      inStock: true,
      isActive: true,
      deliveryTimeMins: 30,
      description: "",
      offerTitle: "% Off up to ₹150",
      couponCode: "PREPAID_12",
      offerDescription: "Valid on prepaid orders • Tap for details",
      badgeText: "",
      images: [],
      variants: [],
      specifications: [
        { label: "Brand", value: "" },
        { label: "Warranty", value: "1 Year Brand Warranty" },
      ],
    });
    setIsModalOpen(true);
  };

  // Handle open modal for edit
  const handleOpenEditModal = (p: ProductItem) => {
    setEditingId(p.id);
    const knownCat = CATEGORY_OPTIONS.some((c) => c.value !== "CUSTOM" && c.value === p.category);
    setCustomCategoryName(knownCat ? "" : p.categoryName || p.category || "");
    const existingImages = Array.isArray(p.images) && p.images.length > 0
      ? p.images
      : p.imageUrl ? [p.imageUrl] : [];
    const matchedShop = p.shopId && shopsById.has(p.shopId) ? p.shopId : "";

    setFormData({
      name: p.name || "",
      shopId: matchedShop,
      category: knownCat ? p.category : "CUSTOM",
      categoryName: p.categoryName || p.category || "Mobile Accessories",
      brand: p.brand || "",
      sellerName: p.shopName || p.sellerName || "",
      unit: p.unit || "1 Unit",
      price: p.price || 0,
      mrp: p.mrp || p.originalPrice || p.price || 0,
      stock: p.stock !== undefined ? p.stock : 100,
      inStock: p.inStock !== false,
      isActive: p.isActive !== false,
      deliveryTimeMins: p.deliveryTimeMins || 30,
      description: p.description || "",
      offerTitle: p.offerTitle || "% Off up to ₹150",
      couponCode: p.couponCode || "PREPAID_12",
      offerDescription: p.offerDescription || "Valid on prepaid orders • Tap for details",
      badgeText: p.badgeText || (p.mrp && p.price && p.mrp > p.price ? `₹${p.mrp - p.price} OFF` : ""),
      images: existingImages,
      variants: Array.isArray(p.variants) ? p.variants : [],
      specifications: Array.isArray(p.specifications) && p.specifications.length > 0
        ? p.specifications
        : [{ label: "Brand", value: p.brand || "" }],
    });
    setIsModalOpen(true);
  };

  // Handle Save (Create or Update)
  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.shopId) {
      alert("Please select a linked Shop / Store for this product.");
      return;
    }
    if (!formData.name.trim()) {
      alert("Product name is required.");
      return;
    }
    if (formData.price <= 0) {
      alert("Please enter a valid price greater than 0.");
      return;
    }
    if (formData.images.length === 0) {
      alert("Please upload at least one product photo.");
      return;
    }

    setSaving(true);
    try {
      const cleanedSpecifications = (formData.specifications || [])
        .map((s) => ({ label: s.label.trim(), value: s.value.trim() }))
        .filter((s) => s.label.length > 0 && s.value.length > 0);
      const cleanedVariants = (formData.variants || [])
        .map((v) => ({
          ...v,
          name: String(v.name || "").trim(),
          options: Array.isArray(v.options)
            ? v.options.map((o) => String(o || "").trim()).filter(Boolean)
            : [],
        }))
        .filter((v) => v.name.length > 0 && v.options.length > 0);

      const isCustomCat = formData.category === "CUSTOM";
      const resolvedCategoryLabel = isCustomCat
        ? customCategoryName.trim() || formData.categoryName || "General"
        : CATEGORY_OPTIONS.find((c) => c.value === formData.category)?.label ||
          formData.categoryName ||
          formData.category;
      const resolvedCategoryCode = isCustomCat
        ? resolvedCategoryLabel.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "GENERAL"
        : formData.category;

      const payload = {
        ...formData,
        category: resolvedCategoryCode,
        categoryName: resolvedCategoryLabel,
        specifications: cleanedSpecifications,
        variants: cleanedVariants,
        imageUrl: formData.images[0] || "",
        originalPrice: formData.mrp || formData.price,
        discountPercentage:
          formData.mrp > formData.price
            ? Math.round(((formData.mrp - formData.price) / formData.mrp) * 100)
            : 0,
      };

      if (editingId) {
        await apiClient.put(`/ecommerce/products/${encodeURIComponent(editingId)}`, payload);
      } else {
        await apiClient.post("/ecommerce/products", payload);
      }

      setIsModalOpen(false);
      await fetchProducts();
    } catch (err: any) {
      const msg =
        err?.response?.data?.error ||
        err?.response?.data?.message ||
        err.message ||
        "Failed to save product.";
      alert(msg);
    } finally {
      setSaving(false);
    }
  };

  // Quick Active/Hidden Toggle
  const handleToggleProductActive = async (product: ProductItem) => {
    try {
      const nextActive = product.isActive === false;
      await apiClient.put(`/ecommerce/products/${encodeURIComponent(product.id)}`, {
        isActive: nextActive,
      });
      setProducts((prev) =>
        prev.map((p) => (p.id === product.id ? { ...p, isActive: nextActive } : p))
      );
    } catch (err: any) {
      alert("Failed to toggle product visibility: " + (err?.response?.data?.message || err.message));
    }
  };

  // Quick In-Stock Toggle
  const handleToggleStock = async (product: ProductItem) => {
    try {
      const updatedStockStatus = !product.inStock;
      await apiClient.put(`/ecommerce/products/${encodeURIComponent(product.id)}`, {
        inStock: updatedStockStatus,
      });
      setProducts((prev) =>
        prev.map((p) =>
          p.id === product.id ? { ...p, inStock: updatedStockStatus } : p
        )
      );
    } catch (err: any) {
      alert("Failed to toggle stock status: " + err.message);
    }
  };

  // Delete product
  const handleDeleteProduct = async () => {
    if (!productToDelete) return;
    setIsDeleting(true);
    try {
      await apiClient.delete(`/ecommerce/products/${encodeURIComponent(productToDelete.id)}`);
      setProducts((prev) => prev.filter((p) => p.id !== productToDelete.id));
      setProductToDelete(null);
    } catch (err: any) {
      alert(err.message || "Failed to delete product.");
    } finally {
      setIsDeleting(false);
    }
  };

  // Variant Helpers
  const handleAddVariantGroup = () => {
    setFormData((prev) => ({
      ...prev,
      variants: [...prev.variants, { name: "Color", options: ["Pink", "Blue", "Black"] }],
    }));
  };

  const handleUpdateVariant = (index: number, updated: ProductVariant) => {
    setFormData((prev) => {
      const next = [...prev.variants];
      next[index] = updated;
      return { ...prev, variants: next };
    });
  };

  const handleRemoveVariant = (index: number) => {
    setFormData((prev) => ({
      ...prev,
      variants: prev.variants.filter((_, idx) => idx !== index),
    }));
  };

  // Specifications Helpers
  const handleAddSpecification = () => {
    setFormData((prev) => ({
      ...prev,
      specifications: [...prev.specifications, { label: "", value: "" }],
    }));
  };

  const handleUpdateSpecification = (index: number, label: string, value: string) => {
    setFormData((prev) => {
      const next = [...prev.specifications];
      next[index] = { label, value };
      return { ...prev, specifications: next };
    });
  };

  const handleRemoveSpecification = (index: number) => {
    setFormData((prev) => ({
      ...prev,
      specifications: prev.specifications.filter((_, idx) => idx !== index),
    }));
  };

  const calculatedDiscount = useMemo(() => {
    if (formData.mrp > formData.price && formData.mrp > 0) {
      return Math.round(((formData.mrp - formData.price) / formData.mrp) * 100);
    }
    return 0;
  }, [formData.price, formData.mrp]);

  return (
    <>
      <Head>
        <title>Products & Inventory Management | Inisha Admin</title>
      </Head>

      <div className="space-y-6">
        {/* Top Header Card */}
        <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center shadow-inner">
              <Package size={26} />
            </div>
            <div>
              <h1 className="text-xl font-black text-slate-900 tracking-tight">
                Products & Multi-Image Inventory
              </h1>
              <p className="text-xs text-slate-500 font-medium">
                Manage e-commerce products, Flipkart-style multi-image galleries, variants & live stock
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={fetchProducts}
              disabled={loading}
              className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs flex items-center gap-2 transition"
            >
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
              Refresh
            </button>

            <button
              onClick={handleOpenCreateModal}
              className="px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl text-xs flex items-center gap-2 transition shadow-md shadow-red-600/20"
            >
              <Plus size={16} />
              Add New Product
            </button>
          </div>
        </div>

        {/* Stats Row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
            <span className="text-[11px] font-black text-slate-400 uppercase tracking-wider">
              Total Products
            </span>
            <div className="text-2xl font-black text-slate-900 mt-1">
              {products.length}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
            <span className="text-[11px] font-black text-slate-400 uppercase tracking-wider">
              In Stock Items
            </span>
            <div className="text-2xl font-black text-emerald-600 mt-1">
              {products.filter((p) => p.inStock).length}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
            <span className="text-[11px] font-black text-slate-400 uppercase tracking-wider">
              Out of Stock
            </span>
            <div className="text-2xl font-black text-red-600 mt-1">
              {products.filter((p) => !p.inStock).length}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
            <span className="text-[11px] font-black text-slate-400 uppercase tracking-wider">
              Categories Active
            </span>
            <div className="text-2xl font-black text-indigo-600 mt-1">
              {new Set(products.map((p) => p.categoryName || p.category)).size}
            </div>
          </div>
        </div>

        {/* Search & Category Filter Bar */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="relative flex-1 w-full">
            <Search
              size={16}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              placeholder="Search by product name, brand, SKU or description..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 font-medium focus:outline-none focus:border-red-500 transition"
            />
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <Filter size={16} className="text-slate-400 shrink-0" />
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 font-bold focus:outline-none focus:border-red-500 transition w-full sm:w-auto"
            >
              <option value="ALL">All Categories ({products.length})</option>
              {CATEGORY_OPTIONS.map((cat) => (
                <option key={cat.value} value={cat.value}>
                  {cat.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Bulk Selection Toolbar */}
        {selectedIds.length > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="bg-amber-600 text-white text-xs font-black px-2.5 py-1 rounded-lg">
                {selectedIds.length} Selected
              </span>
              <span className="text-xs font-bold text-slate-700">
                Choose a bulk action (preview shown before confirming):
              </span>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="text-xs font-bold text-slate-500 hover:text-slate-800 underline"
              >
                Clear selection
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={bulkShopId}
                onChange={(e) => setBulkShopId(e.target.value)}
                className="bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 min-w-[210px]"
              >
                <option value="">-- Select Approved Shop --</option>
                {approvedShops.map((s) => (
                  <option key={s.shopId} value={s.shopId}>
                    {s.name} ({s.shopId})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  if (!bulkShopId) {
                    alert("Please choose a real approved shop first.");
                    return;
                  }
                  setBulkPreviewAction("ASSIGN_SHOP");
                }}
                className="px-3.5 py-2 bg-slate-900 hover:bg-black text-white font-bold rounded-xl text-xs transition"
              >
                Assign to shop (Preview)
              </button>
              <button
                type="button"
                onClick={() => setBulkPreviewAction("HIDE")}
                className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl text-xs transition"
              >
                Hide selected
              </button>
            </div>
          </div>
        )}

        {/* Products Table */}
        <div className="bg-white border border-slate-200 rounded-3xl shadow-sm overflow-hidden">
          {loading ? (
            <div className="p-12 text-center text-slate-500 font-bold text-sm">
              <RefreshCw className="animate-spin inline mr-2 text-red-600" size={18} />
              Loading products inventory...
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <Package size={40} className="mx-auto text-slate-300" />
              <h3 className="text-base font-black text-slate-800">No Products Found</h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                No items match your search filters. Click Add New Product to create your first listing.
              </p>
              <button
                onClick={handleOpenCreateModal}
                className="px-4 py-2 bg-red-600 text-white text-xs font-bold rounded-xl hover:bg-red-700 transition inline-flex items-center gap-1.5"
              >
                <Plus size={14} /> Add Product
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-600">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-black uppercase text-[10px] tracking-wider">
                  <tr>
                    <th className="py-3.5 px-3 w-10">
                      <input
                        type="checkbox"
                        aria-label="Select all visible products"
                        checked={
                          filteredProducts.length > 0 &&
                          filteredProducts.every((p) => selectedIds.includes(p.id))
                        }
                        onChange={toggleSelectAllFiltered}
                        className="w-4 h-4 accent-red-600 rounded cursor-pointer"
                      />
                    </th>
                    <th className="py-3.5 px-4">Product & Gallery</th>
                    <th className="py-3.5 px-4">Category</th>
                    <th className="py-3.5 px-4">Price & MRP</th>
                    <th className="py-3.5 px-4">Stock & Status</th>
                    <th className="py-3.5 px-4">Variants</th>
                    <th className="py-3.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProducts.map((product) => {
                    const gallery = Array.isArray(product.images) && product.images.length > 0
                      ? product.images
                      : product.imageUrl ? [product.imageUrl] : [];
                    const primaryThumb = gallery[0] || "/brand-logo.png";
                    const extraCount = gallery.length > 1 ? gallery.length - 1 : 0;

                    return (
                      <tr key={product.id} className={`hover:bg-slate-50/70 transition ${selectedIds.includes(product.id) ? "bg-amber-50/40" : ""}`}>
                        <td className="py-3.5 px-3">
                          <input
                            type="checkbox"
                            aria-label={`Select ${product.name}`}
                            checked={selectedIds.includes(product.id)}
                            onChange={() => toggleSelectProduct(product.id)}
                            className="w-4 h-4 accent-red-600 rounded cursor-pointer"
                          />
                        </td>
                        {/* Product Photo & Name */}
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <div className="relative w-14 h-14 rounded-xl border border-slate-200 bg-white overflow-hidden shrink-0 shadow-sm">
                              <img
                                src={primaryThumb}
                                alt={product.name}
                                className="w-full h-full object-contain p-1"
                                onError={(e) => {
                                  e.currentTarget.src = "/brand-logo.png";
                                }}
                              />
                              {extraCount > 0 && (
                                <span className="absolute bottom-0 right-0 bg-slate-900/80 text-white text-[8px] font-black px-1 rounded-tl-md">
                                  +{extraCount}
                                </span>
                              )}
                            </div>

                            <div className="min-w-0 max-w-xs">
                              <span className="font-bold text-slate-900 text-xs line-clamp-1">
                                {product.name}
                              </span>
                              <div className="flex items-center gap-2 mt-0.5 text-[10px] text-slate-400">
                                {product.brand && (
                                  <span className="font-bold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded">
                                    {product.brand}
                                  </span>
                                )}
                                <span>{product.unit}</span>
                                <span>• ID: {product.id}</span>
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Category */}
                        <td className="py-3.5 px-4">
                          <span className="bg-slate-100 text-slate-700 px-2 py-1 rounded-lg font-bold text-[10px] whitespace-nowrap block w-fit">
                            {product.categoryName || product.category}
                          </span>
                          {(product as any).shopName || product.sellerName ? (
                            <span className="text-[10px] text-slate-400 font-semibold mt-1 block truncate max-w-[140px]">
                              {(product as any).shopName || product.sellerName}
                            </span>
                          ) : null}
                        </td>

                        {/* Price & MRP */}
                        <td className="py-3.5 px-4">
                          <div className="font-black text-slate-900 text-sm">
                            ₹{product.price}
                          </div>
                          {product.originalPrice > product.price && (
                            <div className="flex items-center gap-1.5 text-[10px]">
                              <span className="text-slate-400 line-through">
                                ₹{product.originalPrice}
                              </span>
                              <span className="text-emerald-600 font-bold">
                                {product.discountPercentage}% OFF
                              </span>
                            </div>
                          )}
                        </td>

                        {/* Stock, Active/Hidden & App Visibility Status */}
                        <td className="py-3.5 px-4">
                          {(() => {
                            const linkedShop = product.shopId ? shopsById.get(product.shopId) : undefined;
                            const isLegacyOrMissingShop =
                              !product.shopId ||
                              ["inisha_official", "inisha_retail", "default"].includes(product.shopId) ||
                              !linkedShop;
                            const hiddenReason = isLegacyOrMissingShop
                              ? "No shop linked"
                              : linkedShop.isBlocked
                              ? "Shop blocked"
                              : linkedShop.kycStatus !== "APPROVED"
                              ? "Shop KYC not approved"
                              : linkedShop.isApproved === false
                              ? "Shop not approved"
                              : !linkedShop.isActive
                              ? "Shop hidden"
                              : product.isActive === false
                              ? "Hidden by Admin"
                              : !product.inStock
                              ? "Out of stock"
                              : "";
                            return (
                              <div className="flex flex-col gap-1.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={() => handleToggleProductActive(product)}
                                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-black transition flex items-center gap-1 ${
                                      product.isActive !== false
                                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                        : "bg-slate-200 text-slate-700 border border-slate-300"
                                    }`}
                                  >
                                    {product.isActive !== false ? "Active" : "Hidden"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleToggleStock(product)}
                                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-black transition flex items-center gap-1 ${
                                      product.inStock
                                        ? "bg-blue-50 text-blue-700 border border-blue-200"
                                        : "bg-red-50 text-red-700 border border-red-200"
                                    }`}
                                  >
                                    {product.inStock ? (
                                      <>
                                        <CheckCircle2 size={11} /> In Stock
                                      </>
                                    ) : (
                                      <>
                                        <XCircle size={11} /> Out of Stock
                                      </>
                                    )}
                                  </button>
                                  <span className="text-[10px] text-slate-400 font-mono">
                                    ({product.stock ?? 100})
                                  </span>
                                </div>
                                {hiddenReason ? (
                                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 w-fit">
                                    Hidden: {hiddenReason}
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 w-fit">
                                    Live in App
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </td>

                        {/* Variants Count */}
                        <td className="py-3.5 px-4">
                          {product.variants && product.variants.length > 0 ? (
                            <div className="space-y-1">
                              {product.variants.map((v, idx) => (
                                <span
                                  key={idx}
                                  className="inline-block bg-purple-50 text-purple-700 border border-purple-200 px-2 py-0.5 rounded text-[9px] font-bold mr-1"
                                >
                                  {v.name}: {v.options?.length || 0} options
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-slate-400 text-[10px]">Standard</span>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => handleOpenEditModal(product)}
                              className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition"
                              title="Edit Product"
                            >
                              <Edit2 size={14} />
                            </button>
                            <button
                              onClick={() => setProductToDelete(product)}
                              className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 transition"
                              title="Delete Product"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit Product Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-200">
            {/* Modal Header */}
            <div className="shrink-0 flex justify-between items-center border-b border-slate-100 px-6 py-4 bg-white">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-red-100 text-red-600 flex items-center justify-center">
                  <Package size={18} />
                </div>
                <div>
                  <h3 className="font-black text-base text-slate-900">
                    {editingId ? "Edit Product Listing" : "Add New Product"}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Configure multi-image carousel, dynamic variants & specifications
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 hover:text-slate-900"
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSaveProduct} className="flex-1 overflow-y-auto px-6 py-4 space-y-4 custom-scrollbar">
              {/* Basic Details */}
              <div className="space-y-3">
                <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <Tag size={14} className="text-red-600" /> Basic Details
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider block mb-1">
                      Product Name / Title *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. 65W SuperVOOC Fast Charger Type-C Cable"
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-bold focus:outline-none focus:border-red-500"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider block mb-1">
                      Category *
                    </label>
                    <select
                      value={formData.category}
                      onChange={(e) => {
                        const sel = CATEGORY_OPTIONS.find((c) => c.value === e.target.value);
                        setFormData({
                          ...formData,
                          category: e.target.value,
                          categoryName: sel ? sel.label : e.target.value,
                        });
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-bold focus:outline-none focus:border-red-500"
                    >
                      {CATEGORY_OPTIONS.map((cat) => (
                        <option key={cat.value} value={cat.value}>
                          {cat.label}
                        </option>
                      ))}
                    </select>
                    {formData.category === "CUSTOM" && (
                      <input
                        type="text"
                        required
                        placeholder="Type custom category name (e.g. Toys, Books)"
                        value={customCategoryName}
                        onChange={(e) => setCustomCategoryName(e.target.value)}
                        className="mt-2 w-full bg-slate-50 border border-red-300 rounded-xl px-3 py-2 text-xs text-slate-900 font-bold focus:outline-none focus:border-red-500"
                      />
                    )}
                  </div>

                  <div>
                    <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider block mb-1">
                      Brand (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Apple, Samsung, Fortune"
                      value={formData.brand}
                      onChange={(e) => setFormData({ ...formData, brand: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-medium focus:outline-none focus:border-red-500"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider block mb-1">
                      Unit / Pack Size
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. 1 Pc, 500ml, 1 Kg"
                      value={formData.unit}
                      onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-medium focus:outline-none focus:border-red-500"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider block mb-1">
                      Linked Shop / Store *
                    </label>
                    <select
                      required
                      value={formData.shopId}
                      onChange={(e) => {
                        const chosen = shopsById.get(e.target.value);
                        setFormData({
                          ...formData,
                          shopId: e.target.value,
                          sellerName: chosen?.name || "",
                        });
                      }}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-bold focus:outline-none focus:border-red-500"
                    >
                      <option value="">-- Select Verified Shop --</option>
                      {shopsList.map((s) => (
                        <option key={s.shopId} value={s.shopId}>
                          {s.name} ({s.kycStatus === "APPROVED" && s.isActive ? "Live" : "Hidden/Unapproved"})
                        </option>
                      ))}
                    </select>
                    {!formData.shopId && editingId && (
                      <p className="text-[10px] text-amber-700 font-semibold mt-1">
                        No shop linked yet — select a shop to make this item live in Customer App.
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Pricing & Stock */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <Boxes size={14} className="text-emerald-600" /> Pricing & Inventory
                </h4>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider block mb-1">
                      Selling Price (₹) *
                    </label>
                    <input
                      type="number"
                      required
                      min={1}
                      placeholder="e.g. 499"
                      value={formData.price || ""}
                      onChange={(e) => setFormData({ ...formData, price: Number(e.target.value) })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-black focus:outline-none focus:border-red-500"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider block mb-1">
                      Original MRP (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      placeholder="e.g. 999"
                      value={formData.mrp || ""}
                      onChange={(e) => setFormData({ ...formData, mrp: Number(e.target.value) })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-medium focus:outline-none focus:border-red-500"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider block mb-1">
                      Discount %
                    </label>
                    <div className="w-full bg-emerald-50 border border-emerald-200 text-emerald-700 font-black px-3 py-2 rounded-xl text-xs flex items-center justify-between">
                      <span>{calculatedDiscount}% OFF</span>
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider block mb-1">
                      Stock Count
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={formData.stock}
                      onChange={(e) => setFormData({ ...formData, stock: Number(e.target.value) })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-bold focus:outline-none focus:border-red-500"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-3 bg-slate-50 p-3 rounded-2xl border border-slate-200">
                  <input
                    type="checkbox"
                    id="inStockCheck"
                    checked={formData.inStock}
                    onChange={(e) => setFormData({ ...formData, inStock: e.target.checked })}
                    className="w-4 h-4 text-red-600 rounded border-slate-300 focus:ring-red-500"
                  />
                  <label htmlFor="inStockCheck" className="text-xs font-bold text-slate-800 cursor-pointer">
                    Mark Available / In Stock for Instant Fast Delivery
                  </label>
                </div>
              </div>

              {/* Multi-Image Upload Gallery */}
              <div className="pt-2 border-t border-slate-100">
                <MultiImageUploadPicker
                  images={formData.images}
                  onChange={(images) => setFormData({ ...formData, images })}
                  maxImages={6}
                />
              </div>

              {/* Dynamic Product Variants */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div className="flex justify-between items-center">
                  <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                    <Layers size={14} className="text-purple-600" /> Product Variants (e.g. Color, Size)
                  </h4>
                  <button
                    type="button"
                    onClick={handleAddVariantGroup}
                    className="text-xs font-bold text-purple-600 hover:text-purple-800 flex items-center gap-1"
                  >
                    <Plus size={14} /> Add Variant Group
                  </button>
                </div>

                {formData.variants.length === 0 ? (
                  <p className="text-[11px] text-slate-400 italic">
                    No variants added. Click Add Variant Group to configure options like Colors (Pink, Blue) or Sizes (Small, Large).
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {formData.variants.map((v, vIdx) => (
                      <div
                        key={vIdx}
                        className="bg-purple-50/50 border border-purple-200 p-3 rounded-2xl flex flex-col sm:flex-row gap-2 items-start sm:items-center justify-between"
                      >
                        <div className="flex-1 w-full sm:w-auto grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            placeholder="Variant Name (e.g. Color, Size)"
                            value={v.name}
                            onChange={(e) =>
                              handleUpdateVariant(vIdx, { ...v, name: e.target.value })
                            }
                            className="bg-white border border-purple-200 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-800 focus:outline-none focus:border-purple-500"
                          />
                          <input
                            type="text"
                            placeholder="Comma-separated options (e.g. Pink, Blue, Black)"
                            value={v.options.join(", ")}
                            onChange={(e) =>
                              handleUpdateVariant(vIdx, {
                                ...v,
                                options: e.target.value.split(",").map((s) => s.trim()).filter(Boolean),
                              })
                            }
                            className="bg-white border border-purple-200 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:outline-none focus:border-purple-500"
                          />
                        </div>

                        <button
                          type="button"
                          onClick={() => handleRemoveVariant(vIdx)}
                          className="p-1.5 text-red-600 hover:bg-red-100 rounded-lg transition self-end sm:self-center"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Offers, Badges & Customer App Preview */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <Tag size={14} className="text-rose-600" /> Offers, Badges & App Card Preview
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider block mb-1">
                      Offer Title (e.g. % Off up to ₹150)
                    </label>
                    <input
                      type="text"
                      placeholder="% Off up to ₹150"
                      value={formData.offerTitle}
                      onChange={(e) => setFormData({ ...formData, offerTitle: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-medium focus:outline-none focus:border-red-500"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider block mb-1">
                      Coupon Code (e.g. PREPAID_12)
                    </label>
                    <input
                      type="text"
                      placeholder="PREPAID_12"
                      value={formData.couponCode}
                      onChange={(e) => setFormData({ ...formData, couponCode: e.target.value.toUpperCase() })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-bold uppercase focus:outline-none focus:border-red-500"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider block mb-1">
                      Offer Subtitle
                    </label>
                    <input
                      type="text"
                      placeholder="Valid on prepaid orders • Tap for details"
                      value={formData.offerDescription}
                      onChange={(e) => setFormData({ ...formData, offerDescription: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-medium focus:outline-none focus:border-red-500"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider block mb-1">
                      Custom Discount Badge Text (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder={formData.mrp > formData.price ? `₹${formData.mrp - formData.price} OFF` : "₹303 OFF"}
                      value={formData.badgeText}
                      onChange={(e) => setFormData({ ...formData, badgeText: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-bold focus:outline-none focus:border-red-500"
                    />
                  </div>
                </div>

                {/* Live Card Preview Box Matching Client Reference Image */}
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 mt-2">
                  <div className="text-[10px] font-black text-slate-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                    <Eye size={12} className="text-red-600" /> Customer App Card Live Preview (Exact App Design)
                  </div>
                  <div className="max-w-[200px] bg-white border border-slate-200 rounded-2xl p-2.5 shadow-sm space-y-2">
                    <div className="relative w-full h-28 bg-slate-100 rounded-xl overflow-hidden flex items-center justify-center">
                      {formData.images.length > 0 ? (
                        <img
                          src={formData.images[0]}
                          alt="Preview"
                          className="w-full h-full object-cover"
                          onError={(e) => {
                            e.currentTarget.src = "/brand-logo.png";
                          }}
                        />
                      ) : (
                        <Package size={28} className="text-slate-300" />
                      )}
                      <div className="absolute top-1.5 right-1.5 bg-emerald-600 text-white text-[9px] font-black px-1.5 py-0.5 rounded-full shadow-sm">
                        {formData.badgeText || (formData.mrp > formData.price ? `₹${formData.mrp - formData.price} OFF` : "SALE")}
                      </div>
                    </div>

                    {/* Iconic Split Price Bar */}
                    <div className="flex items-stretch rounded-lg border border-red-600 overflow-hidden shadow-xs">
                      <div className="bg-red-600 text-white font-black text-xs px-2 py-0.5 flex items-center justify-center">
                        ₹{formData.price || 0}
                      </div>
                      <div className="bg-white text-slate-500 text-[10px] font-bold px-2 py-0.5 flex items-center justify-center line-through flex-1">
                        MRP ₹{formData.mrp || formData.price || 0}
                      </div>
                    </div>

                    <div className="text-[10px] text-slate-400 font-bold">{formData.unit || "1 Pcs"}</div>
                    <div className="text-xs font-bold text-slate-900 line-clamp-2 leading-tight">
                      {formData.name || "Product Name"}
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[9px] text-emerald-600 font-bold">⚡ 20 mins</span>
                      <div className="border border-red-600 text-red-600 font-black text-[10px] px-2.5 py-0.5 rounded-md">
                        ADD
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Dynamic Specifications */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div className="flex justify-between items-center">
                  <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                    <Sparkles size={14} className="text-blue-600" /> Specifications & Highlights
                  </h4>
                  <button
                    type="button"
                    onClick={handleAddSpecification}
                    className="text-xs font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1"
                  >
                    <Plus size={14} /> Add Row
                  </button>
                </div>

                <div className="space-y-2">
                  {formData.specifications.map((spec, sIdx) => (
                    <div key={sIdx} className="flex gap-2 items-center">
                      <input
                        type="text"
                        placeholder="Label (e.g. Material, Warranty)"
                        value={spec.label}
                        onChange={(e) =>
                          handleUpdateSpecification(sIdx, e.target.value, spec.value)
                        }
                        className="w-1/3 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-800 focus:outline-none focus:border-blue-500"
                      />
                      <input
                        type="text"
                        placeholder="Value (e.g. Polycarbonate, 1 Year)"
                        value={spec.value}
                        onChange={(e) =>
                          handleUpdateSpecification(sIdx, spec.label, e.target.value)
                        }
                        className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:outline-none focus:border-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveSpecification(sIdx)}
                        className="p-1.5 text-red-600 hover:bg-red-100 rounded-lg transition"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Description */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <label className="text-[10px] font-black text-slate-600 uppercase tracking-wider block">
                  Product Description
                </label>
                <textarea
                  rows={3}
                  placeholder="Detailed product features, highlights, and bullet points..."
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-medium focus:outline-none focus:border-red-500"
                />
              </div>

              {/* Action Buttons */}
              <div className="flex justify-end gap-2.5 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl text-xs transition flex items-center gap-2 shadow-md shadow-red-600/20"
                >
                  {saving ? (
                    <>
                      <RefreshCw size={14} className="animate-spin" /> Saving...
                    </>
                  ) : (
                    "Save & Broadcast Changes"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Action Preview Modal */}
      {bulkPreviewAction && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full max-h-[85vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="font-black text-base text-slate-900">
                  {bulkPreviewAction === "ASSIGN_SHOP"
                    ? "Preview: Assign Products to Shop"
                    : "Preview: Hide Selected Products"}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {bulkPreviewAction === "ASSIGN_SHOP"
                    ? `Linking ${selectedProductsList.length} product(s) to "${shopsById.get(bulkShopId)?.name || bulkShopId}"`
                    : `${selectedProductsList.length} product(s) will be set Hidden (isActive: false). No products will be deleted.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkPreviewAction(null)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 hover:text-slate-800"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-4 divide-y divide-slate-100">
              {selectedProductsList.map((prod) => (
                <div key={prod.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-slate-900 truncate">{prod.name}</div>
                    <div className="text-[11px] text-slate-500">
                      Current:{" "}
                      {bulkPreviewAction === "ASSIGN_SHOP"
                        ? prod.shopName || prod.shopId || "No shop linked"
                        : prod.isActive !== false
                        ? "Active"
                        : "Already Hidden"}
                    </div>
                  </div>
                  <div className="text-[11px] font-bold text-emerald-700 shrink-0">
                    →{" "}
                    {bulkPreviewAction === "ASSIGN_SHOP"
                      ? shopsById.get(bulkShopId)?.name || bulkShopId
                      : "Hidden (isActive: false)"}
                  </div>
                </div>
              ))}
            </div>

            <div className="px-6 py-4 border-t border-slate-100 flex justify-end gap-2.5 bg-slate-50">
              <button
                type="button"
                onClick={() => setBulkPreviewAction(null)}
                disabled={bulkExecuting}
                className="px-4 py-2 bg-white border border-slate-200 text-slate-700 font-bold rounded-xl text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmBulkAction}
                disabled={bulkExecuting}
                className="px-5 py-2 bg-red-600 hover:bg-red-700 text-white font-black rounded-xl text-xs shadow-md shadow-red-600/20"
              >
                {bulkExecuting
                  ? "Applying..."
                  : bulkPreviewAction === "ASSIGN_SHOP"
                  ? `Confirm Assign (${selectedProductsList.length})`
                  : `Confirm Hide (${selectedProductsList.length})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {productToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95 duration-200 text-center">
            <div className="w-12 h-12 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center mx-auto">
              <AlertTriangle size={24} />
            </div>

            <div>
              <h3 className="font-black text-base text-slate-900">Delete Product?</h3>
              <p className="text-xs text-slate-500 mt-1">
                Are you sure you want to delete <span className="font-bold text-slate-800">{productToDelete.name}</span>? This action is permanent.
              </p>
            </div>

            <div className="flex gap-2 justify-center pt-2">
              <button
                onClick={() => setProductToDelete(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition flex-1"
              >
                Cancel
              </button>
              <button
                onClick={handleDeleteProduct}
                disabled={isDeleting}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl text-xs transition flex-1 flex items-center justify-center gap-1.5"
              >
                {isDeleting ? "Deleting..." : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
