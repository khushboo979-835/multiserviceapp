import React, { useState, useEffect } from "react";
import {
  Sparkles,
  Plus,
  Trash2,
  RefreshCw,
  CheckCircle2,
  XCircle,
  X,
  Pencil,
  ExternalLink,
  Megaphone,
  ArrowUpDown,
} from "lucide-react";
import ImageUploadPicker from "../components/ImageUploadPicker";
import apiClient from "../api/apiClient";

type TargetType = "category" | "shop" | "product" | "external_url";
type AdPlacement = "home_middle" | "home_bottom" | "explore_top";

interface AdBannerItem {
  id: string;
  title: string;
  subtitle?: string;
  imageUrl: string;
  ctaText: string;
  targetType: TargetType;
  targetValue: string;
  placement: AdPlacement;
  isActive: boolean;
  priority: number;
  createdAt?: string;
}

const PLACEMENT_LABELS: Record<AdPlacement, string> = {
  home_middle: "Home Screen (Middle)",
  home_bottom: "Home Screen (Bottom)",
  explore_top: "Explore / Store (Top)",
};

const TARGET_LABELS: Record<TargetType, string> = {
  category: "Service Category (e.g. Beauty Parlour, Mobile Repair, AC Repair)",
  shop: "Local Shop / Vendor Filter (e.g. RESTAURANT, GROCERY, or Shop ID)",
  product: "Store Product ID (opens product page)",
  external_url: "External Website / WhatsApp URL (https://...)",
};

export default function AdsManagementPage() {
  const [ads, setAds] = useState<AdBannerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [placementFilter, setPlacementFilter] = useState<string>("ALL");

  const [formData, setFormData] = useState({
    title: "",
    subtitle: "",
    imageUrl: "",
    ctaText: "Explore Now",
    targetType: "category" as TargetType,
    targetValue: "Beauty Parlour",
    placement: "home_middle" as AdPlacement,
    priority: 1,
    isActive: true,
  });

  const fetchAds = async () => {
    setLoading(true);
    try {
      const response = await apiClient.get("/ads/admin");
      const list = Array.isArray(response.data?.ads) ? response.data.ads : [];
      setAds(
        list
          .map((ad: any) => ({
            ...ad,
            id: String(ad._id || ad.id || ""),
            title: ad.title || "Sponsored Promotion",
            subtitle: ad.subtitle || "",
            imageUrl: ad.imageUrl || "",
            ctaText: ad.ctaText || "Explore Now",
            targetType: (ad.targetType as TargetType) || "category",
            targetValue: ad.targetValue || "",
            placement: (ad.placement as AdPlacement) || "home_middle",
            isActive: ad.isActive !== false,
            priority: Number(ad.priority) || 1,
          }))
          .filter((ad: AdBannerItem) => ad.id)
      );
    } catch (error: any) {
      alert(error?.response?.data?.message || error?.message || "Failed to load ads");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAds();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setFormData({
      title: "",
      subtitle: "",
      imageUrl: "",
      ctaText: "Explore Now",
      targetType: "category",
      targetValue: "Beauty Parlour",
      placement: "home_middle",
      priority: 1,
      isActive: true,
    });
  };

  const openCreateModal = () => {
    resetForm();
    setModalOpen(true);
  };

  const openEditModal = (ad: AdBannerItem) => {
    setEditingId(ad.id);
    setFormData({
      title: ad.title,
      subtitle: ad.subtitle || "",
      imageUrl: ad.imageUrl,
      ctaText: ad.ctaText || "Explore Now",
      targetType: ad.targetType || "category",
      targetValue: ad.targetValue || "",
      placement: ad.placement || "home_middle",
      priority: ad.priority || 1,
      isActive: ad.isActive !== false,
    });
    setModalOpen(true);
  };

  const handleSaveAd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim()) {
      alert("Please enter an Ad Title.");
      return;
    }
    if (!formData.imageUrl.trim()) {
      alert("Please upload an Ad Banner image from your device.");
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        title: formData.title.trim(),
        subtitle: formData.subtitle.trim(),
        imageUrl: formData.imageUrl.trim(),
        ctaText: formData.ctaText.trim() || "Explore Now",
        targetType: formData.targetType,
        targetValue: formData.targetValue.trim(),
        placement: formData.placement,
        priority: Number(formData.priority) || 1,
        isActive: formData.isActive,
      };

      const res = editingId
        ? await apiClient.put(`/ads/${editingId}`, payload)
        : await apiClient.post("/ads", payload);

      const saved = res.data?.ad;
      if (!saved) throw new Error("Server did not return saved ad banner");

      const normalized: AdBannerItem = {
        ...saved,
        id: String(saved._id || saved.id),
      };

      setAds((prev) =>
        editingId
          ? prev.map((item) => (item.id === editingId ? normalized : item))
          : [normalized, ...prev]
      );
      setModalOpen(false);
      resetForm();
    } catch (error: any) {
      alert(error?.response?.data?.message || error?.message || "Failed to save ad banner");
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleActive = async (ad: AdBannerItem) => {
    const nextVal = !ad.isActive;
    try {
      await apiClient.put(`/ads/${ad.id}`, { isActive: nextVal });
      setAds((prev) => prev.map((a) => (a.id === ad.id ? { ...a, isActive: nextVal } : a)));
    } catch (error: any) {
      alert(error?.response?.data?.message || error?.message || "Unable to update status");
    }
  };

  const handleDeleteAd = async (id: string) => {
    if (!confirm("Delete this sponsored ad banner permanently?")) return;
    try {
      await apiClient.delete(`/ads/${id}`);
      setAds((prev) => prev.filter((a) => a.id !== id));
    } catch (error: any) {
      alert(error?.response?.data?.message || error?.message || "Unable to delete ad banner");
    }
  };

  const displayedAds =
    placementFilter === "ALL"
      ? ads
      : ads.filter((a) => a.placement === placementFilter);

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center border border-red-100">
            <Megaphone className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900">
              Ads & Sponsored Promotions
            </h1>
            <p className="text-sm text-slate-500">
              Upload rich ad creatives from your device and route clicks to categories, shops, products, or URLs.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={fetchAds}
            className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs flex items-center gap-2 transition"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            onClick={openCreateModal}
            className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs flex items-center gap-2 shadow-md shadow-red-600/20 transition"
          >
            <Plus className="w-4 h-4" />
            Create Sponsored Ad
          </button>
        </div>
      </div>

      {/* Placement Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: "ALL", label: `All Placements (${ads.length})` },
          { key: "home_middle", label: "Home Middle" },
          { key: "home_bottom", label: "Home Bottom" },
          { key: "explore_top", label: "Explore / Store Top" },
        ].map((tab) => (
          <button
            key={tab.key}
            onClick={() => setPlacementFilter(tab.key)}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition border ${
              placementFilter === tab.key
                ? "bg-slate-900 text-white border-slate-900"
                : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Ads Grid */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500 text-sm font-semibold">
          Loading sponsored promotions...
        </div>
      ) : displayedAds.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3">
          <Sparkles className="w-10 h-10 text-slate-300 mx-auto" />
          <h3 className="text-base font-bold text-slate-800">No Sponsored Ads Yet</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Create an ad banner to promote featured shops, seasonal offers, or external campaigns directly inside the mobile app.
          </p>
          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 transition"
          >
            <Plus className="w-4 h-4" /> Add First Ad Banner
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {displayedAds.map((ad) => (
            <div
              key={ad.id}
              className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col"
            >
              <div className="relative h-44 bg-slate-100">
                <img
                  src={ad.imageUrl}
                  alt={ad.title}
                  className="w-full h-full object-cover"
                />
                <span className="absolute top-3 left-3 bg-slate-900/80 text-white text-[10px] font-bold px-2.5 py-1 rounded-full uppercase">
                  {PLACEMENT_LABELS[ad.placement] || ad.placement}
                </span>
                <span
                  className={`absolute top-3 right-3 text-[10px] font-bold px-2.5 py-1 rounded-full ${
                    ad.isActive
                      ? "bg-emerald-500 text-white"
                      : "bg-slate-600 text-white"
                  }`}
                >
                  {ad.isActive ? "ACTIVE" : "PAUSED"}
                </span>
              </div>

              <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-extrabold text-slate-900 text-sm line-clamp-1">
                      {ad.title}
                    </h3>
                    <span className="text-[10px] font-mono bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md font-bold">
                      P{ad.priority}
                    </span>
                  </div>
                  {ad.subtitle && (
                    <p className="text-xs text-slate-500 mt-1 line-clamp-2">
                      {ad.subtitle}
                    </p>
                  )}
                  <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px]">
                    <span className="bg-red-50 text-red-700 px-2 py-0.5 rounded-md font-semibold">
                      CTA: {ad.ctaText}
                    </span>
                    <span className="bg-blue-50 text-blue-700 px-2 py-0.5 rounded-md font-semibold flex items-center gap-1">
                      <ExternalLink className="w-3 h-3" />
                      {ad.targetType}: {ad.targetValue || "Default"}
                    </span>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <button
                    onClick={() => handleToggleActive(ad)}
                    className={`flex-1 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                      ad.isActive
                        ? "bg-amber-50 text-amber-700 hover:bg-amber-100"
                        : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                    }`}
                  >
                    {ad.isActive ? (
                      <>
                        <XCircle className="w-3.5 h-3.5" /> Pause
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" /> Activate
                      </>
                    )}
                  </button>

                  <button
                    onClick={() => openEditModal(ad)}
                    className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition"
                    title="Edit Ad"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>

                  <button
                    onClick={() => handleDeleteAd(ad.id)}
                    className="p-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 transition"
                    title="Delete Ad"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200">
            <div className="shrink-0 flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-white">
              <div className="flex items-center gap-2.5">
                <Megaphone className="w-5 h-5 text-red-600" />
                <h2 className="text-lg font-extrabold text-slate-900">
                  {editingId ? "Edit Sponsored Ad" : "Create Sponsored Ad Banner"}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAd} className="flex-1 overflow-y-auto space-y-4 px-6 py-4">
              <ImageUploadPicker
                value={formData.imageUrl}
                onChange={(url) => setFormData({ ...formData, imageUrl: url })}
                label="Ad Banner Creative (Upload from Gallery / Device) *"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Ad Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.title}
                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                    placeholder="e.g. Summer AC Servicing @ ₹399"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-red-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Button CTA Text
                  </label>
                  <input
                    type="text"
                    value={formData.ctaText}
                    onChange={(e) => setFormData({ ...formData, ctaText: e.target.value })}
                    placeholder="e.g. Book Now / Shop Deal"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-red-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                  Subtitle / Promo Details
                </label>
                <input
                  type="text"
                  value={formData.subtitle}
                  onChange={(e) => setFormData({ ...formData, subtitle: e.target.value })}
                  placeholder="e.g. Certified technicians within 45 mins across Patna & Sultanganj"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-red-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Placement Slot
                  </label>
                  <select
                    value={formData.placement}
                    onChange={(e) =>
                      setFormData({ ...formData, placement: e.target.value as AdPlacement })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white focus:outline-none focus:border-red-500"
                  >
                    <option value="home_middle">Home Screen (Middle)</option>
                    <option value="home_bottom">Home Screen (Bottom)</option>
                    <option value="explore_top">Explore / Store (Top)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Priority Order (1 = First)
                  </label>
                  <div className="relative">
                    <ArrowUpDown className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={formData.priority}
                      onChange={(e) =>
                        setFormData({ ...formData, priority: Number(e.target.value) || 1 })
                      }
                      className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-red-500"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Click Target Action
                  </label>
                  <select
                    value={formData.targetType}
                    onChange={(e) =>
                      setFormData({ ...formData, targetType: e.target.value as TargetType })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white focus:outline-none focus:border-red-500"
                  >
                    <option value="category">Open Service Category</option>
                    <option value="shop">Open Shop / Store</option>
                    <option value="product">Open Product Page</option>
                    <option value="external_url">Open External URL</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Target Value
                  </label>
                  <input
                    type="text"
                    value={formData.targetValue}
                    onChange={(e) =>
                      setFormData({ ...formData, targetValue: e.target.value })
                    }
                    placeholder="Category name, ID, or https://..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-red-500"
                  />
                </div>
              </div>

              <p className="text-[11px] text-slate-500 bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                Tip: {TARGET_LABELS[formData.targetType]}
              </p>

              <label className="flex items-center gap-2.5 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formData.isActive}
                  onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                  className="w-4 h-4 accent-red-600 rounded"
                />
                <span className="text-xs font-bold text-slate-700">
                  Publish immediately as Active Ad
                </span>
              </label>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-6 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold shadow-md shadow-red-600/20 disabled:opacity-60 transition"
                >
                  {isSaving ? "Saving..." : editingId ? "Update Ad Banner" : "Publish Sponsored Ad"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
