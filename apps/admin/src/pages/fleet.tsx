import React, { useState, useEffect, useMemo } from "react";
import Head from "next/head";
import {
  Bike,
  Wrench,
  Plus,
  Search,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Phone,
  X,
  Award,
  Wallet,
  KeyRound,
  ShieldBan,
  Edit3,
  Trash2,
  MapPin,
  Power,
} from "lucide-react";
import apiClient from "../api/apiClient";
import ImageUploadPicker from "../components/ImageUploadPicker";

interface UnifiedPartner {
  _id?: string;
  partnerId: string;
  type: "TECHNICIAN" | "DELIVERY_RIDER";
  deliveryModel?: "INISHA_DELIVERY" | "SHOP_DELIVERY";
  name: string;
  phone: string;
  email?: string;
  serviceCategories: string[];
  skills: string[];
  vehicleType?: string;
  vehicleNumber?: string;
  licenseNumber?: string;
  aadhaarNumber?: string;
  documents?: string[];
  profilePhoto?: string;
  isOnline: boolean;
  isVerified: boolean;
  isBlocked: boolean;
  activeJobCount: number;
  maxActiveJobs: number;
  locationUpdatedAt?: string | null;
  hasRecentLocation?: boolean;
  walletBalance: number;
  totalTrips: number;
  rating: number;
  reviewCount: number;
  createdAt?: string;
}

const createStrongPassword = () => {
  const groups = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghjkmnpqrstuvwxyz", "23456789", "!@#$%&*+-=?"];
  const all = groups.join("");
  const bytes = new Uint32Array(16);
  window.crypto.getRandomValues(bytes);
  const chars = groups.map((group, index) => group[bytes[index] % group.length]);
  for (let i = groups.length; i < bytes.length; i++) chars.push(all[bytes[i] % all.length]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = bytes[i % bytes.length] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
};

export default function UnifiedPartnersFleetPage() {
  const [partners, setPartners] = useState<UnifiedPartner[]>([]);
  const [catalogCategories, setCatalogCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(false);

  // Filters
  const [filterType, setFilterType] = useState<"ALL" | "TECHNICIAN" | "DELIVERY_RIDER">("ALL");
  const [filterCategory, setFilterCategory] = useState("ALL");
  const [filterOnline, setFilterOnline] = useState<"ALL" | "ONLINE" | "OFFLINE">("ALL");
  const [filterBusy, setFilterBusy] = useState<"ALL" | "BUSY" | "AVAILABLE">("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  // Modals
  const [isOnboardOpen, setIsOnboardOpen] = useState(false);
  const [editingPartner, setEditingPartner] = useState<UnifiedPartner | null>(null);
  const [saving, setSaving] = useState(false);
  const [toastMessage, setToastMessage] = useState("");
  const [credModal, setCredModal] = useState<{ title: string; loginId: string; temporaryPassword: string } | null>(null);

  const [formState, setFormState] = useState({
    type: "TECHNICIAN" as "TECHNICIAN" | "DELIVERY_RIDER",
    name: "",
    phone: "",
    email: "",
    loginId: "",
    password: "",
    selectedCategories: [] as string[],
    customSkill: "",
    documentsText: "",
    deliveryModel: "INISHA_DELIVERY" as "INISHA_DELIVERY" | "SHOP_DELIVERY",
    vehicleType: "Bike",
    vehicleNumber: "",
    licenseNumber: "",
    aadhaarNumber: "",
    profilePhoto: "",
    maxActiveJobs: "1",
  });

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(""), 4000);
  };

  useEffect(() => {
    fetchAll();
  }, []);

  useEffect(() => {
    if (!isOnboardOpen || editingPartner) return;
    let active = true;
    apiClient
      .get(`/admin/partners/next-id?type=${formState.type}`)
      .then((res) => {
        if (active && res.data?.success && typeof res.data.partnerId === "string") {
          setFormState((prev) => ({ ...prev, loginId: res.data.partnerId }));
        }
      })
      .catch((err) => {
        if (active) showToast(err?.response?.data?.message || "Could not generate Partner ID. Retry onboarding.");
      });
    return () => {
      active = false;
    };
  }, [isOnboardOpen, editingPartner, formState.type]);

  const fetchAll = async () => {
    try {
      setLoading(true);
      const [partnersRes, catsRes] = await Promise.all([
        apiClient.get("/admin/partners").catch(() => null),
        apiClient.get("/categories").catch(() => null),
      ]);

      if (partnersRes?.data?.success && Array.isArray(partnersRes.data.partners)) {
        setPartners(partnersRes.data.partners);
      } else {
        setPartners([]);
      }

      const rawCats = catsRes?.data?.categories || catsRes?.data?.data || [];
      if (Array.isArray(rawCats)) {
        setCatalogCategories(
          rawCats.map((c: any) => ({
            id: c.categoryId || c.slug || c.name || c._id,
            name: c.name || c.slug || c.categoryId,
          }))
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const resetForm = (nextType: "TECHNICIAN" | "DELIVERY_RIDER" = "TECHNICIAN") => {
    setFormState({
      type: nextType,
      name: "",
      phone: "",
      email: "",
      loginId: "",
      password: "",
      selectedCategories: [],
      customSkill: "",
      documentsText: "",
      deliveryModel: "INISHA_DELIVERY",
      vehicleType: "Bike",
      vehicleNumber: "",
      licenseNumber: "",
      aadhaarNumber: "",
      profilePhoto: "",
      maxActiveJobs: nextType === "DELIVERY_RIDER" ? "3" : "1",
    });
  };

  const openEditModal = (p: UnifiedPartner) => {
    setEditingPartner(p);
    setFormState({
      type: p.type,
      name: p.name,
      phone: String(p.phone || "").replace(/\D/g, "").slice(-10),
      email: p.email || "",
      loginId: p.partnerId,
      password: "",
      selectedCategories: Array.isArray(p.serviceCategories) && p.serviceCategories.length > 0 ? p.serviceCategories : p.skills || [],
      customSkill: "",
      documentsText: (p.documents || []).join(", "),
      deliveryModel: p.deliveryModel || "INISHA_DELIVERY",
      vehicleType: p.vehicleType || "Bike",
      vehicleNumber: p.vehicleNumber || "",
      licenseNumber: p.licenseNumber || "",
      aadhaarNumber: p.aadhaarNumber || "",
      profilePhoto: p.profilePhoto || "",
      maxActiveJobs: String(p.maxActiveJobs || (p.type === "DELIVERY_RIDER" ? 3 : 1)),
    });
    setIsOnboardOpen(true);
  };

  const toggleCategoryChip = (catName: string) => {
    setFormState((prev) => {
      const exists = prev.selectedCategories.includes(catName);
      return {
        ...prev,
        selectedCategories: exists
          ? prev.selectedCategories.filter((c) => c !== catName)
          : [...prev.selectedCategories, catName],
      };
    });
  };

  const handleSavePartner = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPhone = formState.phone.replace(/\D/g, "").slice(-10);
    if (!formState.name.trim() || !/^[6-9]\d{9}$/.test(cleanPhone)) {
      alert("Enter valid Partner Name and 10-digit Indian phone number.");
      return;
    }

    const extraSkills = formState.customSkill
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const allCats = Array.from(new Set([...formState.selectedCategories, ...extraSkills]));

    if (formState.type === "TECHNICIAN" && allCats.length === 0) {
      alert("Select or enter at least one Service Category / Skill for Technician.");
      return;
    }

    if (formState.type === "DELIVERY_RIDER") {
      const plate = formState.vehicleNumber.trim().toUpperCase();
      if (!plate || plate.length < 6 || plate.includes("XX-0000") || plate.includes("XX0000")) {
        alert("Enter a valid real Vehicle Number (e.g. BR-01-AB-1234). Placeholder XX-0000 is not allowed.");
        return;
      }
    }

    setSaving(true);
    try {
      const payload: any = {
        type: formState.type,
        name: formState.name.trim(),
        phone: cleanPhone,
        email: formState.email.trim(),
        maxActiveJobs: Math.max(1, Number(formState.maxActiveJobs || (formState.type === "DELIVERY_RIDER" ? 3 : 1))),
        profilePhoto: formState.profilePhoto,
        aadhaarNumber: formState.aadhaarNumber.trim(),
        documents: formState.documentsText
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      };

      if (formState.type === "TECHNICIAN") {
        payload.serviceCategories = allCats;
        payload.skills = allCats;
      } else {
        payload.deliveryModel = formState.deliveryModel;
        payload.vehicleType = formState.vehicleType;
        payload.vehicleNumber = formState.vehicleNumber.trim().toUpperCase();
        payload.licenseNumber = formState.licenseNumber.trim();
      }

      if (editingPartner) {
        await apiClient.put(`/admin/partners/${encodeURIComponent(editingPartner.partnerId)}`, payload);
        showToast(`Updated ${formState.name} cleanly.`);
        setIsOnboardOpen(false);
        setEditingPartner(null);
        await fetchAll();
      } else {
        if (!formState.loginId.trim() || !formState.password.trim()) {
          alert("Wait for a Partner ID and generate a strong password before creating the account.");
          return;
        }
        payload.loginId = formState.loginId.trim().toUpperCase();
        payload.password = formState.password.trim();

        const res = await apiClient.post("/admin/partners", payload);
        setIsOnboardOpen(false);
        resetForm("TECHNICIAN");
        if (res.data?.credentials) {
          setCredModal({
            title: `Credentials for ${formState.name}`,
            loginId: res.data.credentials.loginId,
            temporaryPassword: res.data.credentials.temporaryPassword,
          });
        }
        showToast(`${formState.type === "DELIVERY_RIDER" ? "Rider" : "Technician"} onboarded cleanly.`);
        await fetchAll();
      }
    } catch (err: any) {
      alert(err?.response?.data?.message || err?.message || "Failed to save partner.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleOnline = async (p: UnifiedPartner) => {
    try {
      const next = !p.isOnline;
      await apiClient.put(`/admin/partners/${encodeURIComponent(p.partnerId)}`, { isOnline: next });
      setPartners((prev) => prev.map((item) => (item.partnerId === p.partnerId ? { ...item, isOnline: next } : item)));
      showToast(`${p.name} marked ${next ? "ONLINE" : "OFFLINE"}.`);
    } catch (err: any) {
      alert(err?.response?.data?.message || "Failed to toggle duty status");
    }
  };

  const handleToggleBlock = async (p: UnifiedPartner) => {
    try {
      const nextBlocked = !p.isBlocked;
      await apiClient.put(`/admin/partners/${encodeURIComponent(p.partnerId)}/block`, { isBlocked: nextBlocked });
      setPartners((prev) =>
        prev.map((item) =>
          item.partnerId === p.partnerId ? { ...item, isBlocked: nextBlocked, ...(nextBlocked ? { isOnline: false } : {}) } : item
        )
      );
      showToast(`${p.name} ${nextBlocked ? "blocked" : "unblocked"}.`);
    } catch (err: any) {
      alert(err?.response?.data?.message || "Block update failed");
    }
  };

  const handleResetPassword = async (p: UnifiedPartner) => {
    try {
      const res = await apiClient.put(`/admin/partners/${encodeURIComponent(p.partnerId)}/reset-password`, {});
      if (res.data?.credentials) {
        setCredModal({
          title: `Password Reset: ${p.name}`,
          loginId: res.data.credentials.loginId,
          temporaryPassword: res.data.credentials.temporaryPassword,
        });
      }
    } catch (err: any) {
      alert(err?.response?.data?.message || "Password reset failed");
    }
  };

  const handleSoftDelete = async (p: UnifiedPartner) => {
    if (!window.confirm(`Deactivate & soft-delete ${p.name} (${p.partnerId})?`)) return;
    try {
      await apiClient.delete(`/admin/partners/${encodeURIComponent(p.partnerId)}`);
      setPartners((prev) => prev.filter((item) => item.partnerId !== p.partnerId));
      showToast(`${p.name} deactivated (soft-deleted).`);
    } catch (err: any) {
      alert(err?.response?.data?.message || "Cannot deactivate partner");
    }
  };

  const categoryFilterOptions = useMemo(() => {
    const set = new Set<string>(catalogCategories.map((c) => c.name));
    partners.forEach((p) => {
      (p.serviceCategories || []).forEach((c) => set.add(c));
      (p.skills || []).forEach((s) => set.add(s));
    });
    return Array.from(set).filter(Boolean).sort();
  }, [catalogCategories, partners]);

  const filteredPartners = useMemo(() => {
    return partners.filter((p) => {
      if (filterType !== "ALL" && p.type !== filterType) return false;
      if (filterOnline === "ONLINE" && !p.isOnline) return false;
      if (filterOnline === "OFFLINE" && p.isOnline) return false;
      if (filterBusy === "BUSY" && p.activeJobCount === 0) return false;
      if (filterBusy === "AVAILABLE" && p.activeJobCount >= p.maxActiveJobs) return false;
      if (filterCategory !== "ALL") {
        const cats = [...(p.serviceCategories || []), ...(p.skills || [])].map((s) => s.toLowerCase());
        if (!cats.some((c) => c.includes(filterCategory.toLowerCase()))) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const hay = `${p.name} ${p.partnerId} ${p.phone} ${p.vehicleNumber || ""} ${(p.skills || []).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [partners, filterType, filterOnline, filterBusy, filterCategory, searchQuery]);

  const formatGpsTime = (ts?: string | null) => {
    if (!ts) return "No GPS yet";
    const diffMin = Math.floor((Date.now() - new Date(ts).getTime()) / 60000);
    if (diffMin < 1) return "Just now";
    if (diffMin < 60) return `${diffMin}m ago`;
    return `${Math.floor(diffMin / 60)}h ago`;
  };

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-6">
      <Head>
        <title>Unified Fleet & Partners | Inisha Admin</title>
      </Head>

      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white px-5 py-3 rounded-xl shadow-xl font-bold text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          {toastMessage}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-red-50 rounded-xl text-red-600">
            <Bike className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-black text-slate-900">Unified Fleet & Service Partners</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Single Source of Truth for Technicians ({partners.filter((p) => p.type === "TECHNICIAN").length}) & Delivery Riders ({partners.filter((p) => p.type === "DELIVERY_RIDER").length})
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={fetchAll}
            className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold text-slate-700 flex items-center gap-1.5"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
          <button
            onClick={() => {
              setEditingPartner(null);
              resetForm("TECHNICIAN");
              setIsOnboardOpen(true);
            }}
            className="flex items-center gap-2 px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl font-bold text-xs shadow-sm"
          >
            <Plus className="w-4 h-4" />
            Onboard Partner / Rider
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {(["ALL", "TECHNICIAN", "DELIVERY_RIDER"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setFilterType(t)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                filterType === t ? "bg-red-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {t === "ALL" ? `All (${partners.length})` : t === "TECHNICIAN" ? "Technicians" : "Delivery Riders"}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="relative md:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search name, Partner ID, phone, vehicle, skill..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium"
            />
          </div>

          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold"
          >
            <option value="ALL">All Categories / Skills</option>
            {categoryFilterOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <div className="flex gap-2">
            <select
              value={filterOnline}
              onChange={(e) => setFilterOnline(e.target.value as any)}
              className="flex-1 px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold"
            >
              <option value="ALL">Duty: All</option>
              <option value="ONLINE">Online Only</option>
              <option value="OFFLINE">Offline Only</option>
            </select>
            <select
              value={filterBusy}
              onChange={(e) => setFilterBusy(e.target.value as any)}
              className="flex-1 px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold"
            >
              <option value="ALL">Load: All</option>
              <option value="AVAILABLE">Has Capacity</option>
              <option value="BUSY">Busy (&gt;0 jobs)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Unified Partners List */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
        {loading && partners.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-xs">Loading unified Partner directory...</div>
        ) : filteredPartners.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-xs">
            No partners match this filter. Click <strong>Onboard Partner / Rider</strong> to add one.
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-100 text-[10px] font-black text-slate-500 uppercase tracking-wider bg-slate-50">
                <th className="py-3.5 px-4">Partner & ID</th>
                <th className="py-3.5 px-4">Type & Skills / Vehicle</th>
                <th className="py-3.5 px-4">Load & GPS</th>
                <th className="py-3.5 px-4">Trips / Rating / Wallet</th>
                <th className="py-3.5 px-4">Duty & Access</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredPartners.map((p) => (
                <tr key={p.partnerId} className="hover:bg-slate-50/70">
                  <td className="py-3.5 px-4">
                    <div className="font-bold text-slate-900">{p.name}</div>
                    <div className="text-[11px] font-mono text-slate-500">{p.partnerId}</div>
                    <div className="text-[11px] text-slate-600 flex items-center gap-1 mt-0.5">
                      <Phone size={11} /> {p.phone}
                    </div>
                  </td>

                  <td className="py-3.5 px-4">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black mb-1 ${
                        p.type === "TECHNICIAN" ? "bg-amber-100 text-amber-800" : "bg-blue-100 text-blue-800"
                      }`}
                    >
                      {p.type === "TECHNICIAN" ? <Wrench size={10} /> : <Bike size={10} />}
                      {p.type === "TECHNICIAN" ? "TECHNICIAN" : "DELIVERY RIDER"}
                    </span>
                    {p.type === "TECHNICIAN" ? (
                      <div className="flex flex-wrap gap-1 max-w-xs">
                        {(p.serviceCategories || p.skills || []).map((cat, idx) => (
                          <span key={idx} className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] text-slate-700 font-semibold">
                            {cat}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-700 font-mono">
                        {p.vehicleType} • <strong>{p.vehicleNumber}</strong>
                      </div>
                    )}
                  </td>

                  <td className="py-3.5 px-4">
                    <div className={`font-black text-xs ${p.activeJobCount >= p.maxActiveJobs ? "text-rose-600" : "text-slate-800"}`}>
                      {p.activeJobCount} / {p.maxActiveJobs} active
                    </div>
                    <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                      <MapPin size={11} /> {formatGpsTime(p.locationUpdatedAt)}
                    </div>
                  </td>

                  <td className="py-3.5 px-4">
                    <div className="font-bold text-slate-800 flex items-center gap-1">
                      <Award size={12} className="text-amber-500" />
                      {p.reviewCount > 0 ? `${Number(p.rating || 0).toFixed(1)} ★ (${p.reviewCount} reviews)` : "No ratings yet"}
                    </div>
                    <div className="text-emerald-700 font-bold flex items-center gap-1 mt-0.5">
                      <Wallet size={12} /> ₹{Number(p.walletBalance || 0).toLocaleString()}
                    </div>
                  </td>

                  <td className="py-3.5 px-4 space-y-1.5">
                    <button
                      onClick={() => handleToggleOnline(p)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black transition ${
                        p.isOnline ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600"
                      }`}
                    >
                      <Power size={10} /> {p.isOnline ? "ONLINE" : "OFFLINE"}
                    </button>
                    {p.isBlocked && (
                      <div className="inline-flex ml-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-black">
                        BLOCKED
                      </div>
                    )}
                  </td>

                  <td className="py-3.5 px-4 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        onClick={() => openEditModal(p)}
                        title="Edit Partner"
                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
                      >
                        <Edit3 size={14} />
                      </button>
                      <button
                        onClick={() => handleResetPassword(p)}
                        title="Reset Password"
                        className="p-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700"
                      >
                        <KeyRound size={14} />
                      </button>
                      <button
                        onClick={() => handleToggleBlock(p)}
                        title={p.isBlocked ? "Unblock" : "Block"}
                        className={`p-1.5 rounded-lg ${
                          p.isBlocked ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                        }`}
                      >
                        <ShieldBan size={14} />
                      </button>
                      <button
                        onClick={() => handleSoftDelete(p)}
                        title="Soft Delete"
                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-100 text-slate-600 hover:text-rose-700"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Onboard / Edit Modal */}
      {isOnboardOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-4">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <h2 className="font-black text-base text-slate-900">
                {editingPartner ? `Edit ${editingPartner.name}` : "Onboard New Partner / Rider"}
              </h2>
              <button
                onClick={() => {
                  setIsOnboardOpen(false);
                  setEditingPartner(null);
                }}
                className="p-1.5 rounded-full bg-slate-100 text-slate-500"
              >
                <X size={16} />
              </button>
            </div>

            {!editingPartner && (
              <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() =>
                    setFormState((prev) => ({ ...prev, type: "TECHNICIAN", maxActiveJobs: "1" }))
                  }
                  className={`py-2 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 ${
                    formState.type === "TECHNICIAN" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
                  }`}
                >
                  <Wrench size={14} /> Service Technician
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setFormState((prev) => ({ ...prev, type: "DELIVERY_RIDER", maxActiveJobs: "3" }))
                  }
                  className={`py-2 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 ${
                    formState.type === "DELIVERY_RIDER" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
                  }`}
                >
                  <Bike size={14} /> Delivery Rider
                </button>
              </div>
            )}

            <form onSubmit={handleSavePartner} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Full Name *</label>
                  <input
                    required
                    value={formState.name}
                    onChange={(e) => setFormState({ ...formState, name: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                    placeholder="Full name"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-600 block mb-1">10-Digit Mobile *</label>
                  <input
                    required
                    value={formState.phone}
                    onChange={(e) => setFormState({ ...formState, phone: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                    placeholder="10-digit mobile"
                  />
                </div>
              </div>

              {!editingPartner && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-600 block mb-1">Partner ID (generated by server)</label>
                    <input
                      readOnly
                      value={formState.loginId}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl font-mono bg-slate-100"
                      placeholder="Generating unique ID..."
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-600 block mb-1">One-time Password</label>
                    <div className="flex gap-2">
                      <input
                        required
                        value={formState.password}
                        onChange={(e) => setFormState({ ...formState, password: e.target.value })}
                        className="min-w-0 flex-1 px-3 py-2 border border-slate-200 rounded-xl font-mono"
                        autoComplete="new-password"
                      />
                      <button
                        type="button"
                        onClick={() => setFormState((prev) => ({ ...prev, password: createStrongPassword() }))}
                        className="px-2.5 py-2 bg-slate-100 rounded-xl font-bold whitespace-nowrap"
                      >
                        Generate strong password
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {formState.type === "TECHNICIAN" ? (
                <div className="space-y-2 p-3 rounded-xl bg-amber-50/50 border border-amber-200">
                  <label className="font-bold text-slate-700 block">
                    Service Categories / Skills * (Pick one or many)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {catalogCategories.map((cat) => {
                      const active = formState.selectedCategories.includes(cat.name);
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => toggleCategoryChip(cat.name)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                            active
                              ? "bg-red-600 text-white border-red-600"
                              : "bg-white text-slate-700 border-slate-200"
                          }`}
                        >
                          {cat.name}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    value={formState.customSkill}
                    onChange={(e) => setFormState({ ...formState, customSkill: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl"
                    placeholder="Additional skills (comma-separated, e.g. AC Repair, Mobile Repair)"
                  />
                  <input
                    value={formState.documentsText}
                    onChange={(e) => setFormState({ ...formState, documentsText: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl"
                    placeholder="KYC Document refs/URLs (comma-separated)"
                  />
                </div>
              ) : (
                <div className="space-y-2 p-3 rounded-xl bg-blue-50/50 border border-blue-200">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Vehicle Type</label>
                      <select
                        value={formState.vehicleType}
                        onChange={(e) => setFormState({ ...formState, vehicleType: e.target.value })}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl"
                      >
                        <option value="Bike">Bike</option>
                        <option value="Scooter">Scooter</option>
                        <option value="Van">Van</option>
                        <option value="Auto">Auto</option>
                        <option value="Bicycle">Bicycle</option>
                      </select>
                    </div>
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Vehicle Number *</label>
                      <input
                        required
                        value={formState.vehicleNumber}
                        onChange={(e) => setFormState({ ...formState, vehicleNumber: e.target.value })}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl font-mono uppercase"
                        placeholder="e.g. BR-01-AB-1234"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      value={formState.licenseNumber}
                      onChange={(e) => setFormState({ ...formState, licenseNumber: e.target.value })}
                      className="px-3 py-2 bg-white border border-slate-200 rounded-xl"
                      placeholder="Driving License No."
                    />
                    <input
                      value={formState.aadhaarNumber}
                      onChange={(e) => setFormState({ ...formState, aadhaarNumber: e.target.value })}
                      className="px-3 py-2 bg-white border border-slate-200 rounded-xl"
                      placeholder="Aadhaar / ID No."
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Max Active Jobs</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={formState.maxActiveJobs}
                    onChange={(e) => setFormState({ ...formState, maxActiveJobs: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-600 block mb-1">Email (optional)</label>
                  <input
                    type="email"
                    value={formState.email}
                    onChange={(e) => setFormState({ ...formState, email: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <ImageUploadPicker
                label="Partner Profile Photo (Optional)"
                value={formState.profilePhoto}
                onChange={(url) => setFormState({ ...formState, profilePhoto: url })}
              />

              <button
                type="submit"
                disabled={saving}
                className="w-full py-3 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-xl font-black text-xs"
              >
                {saving ? "Saving..." : editingPartner ? "Save Changes" : "Create Partner & Generate Credentials"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Credentials Display Modal */}
      {credModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <h3 className="font-black text-base text-slate-900">{credModal.title}</h3>
            <p className="text-xs text-slate-500">
              Share these one-time credentials securely with the partner. They must change their password on first login.
            </p>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2 font-mono text-xs">
              <div>
                <span className="text-slate-400">Login ID:</span> <strong>{credModal.loginId}</strong>
              </div>
              <div>
                <span className="text-slate-400">Temporary Password:</span>{" "}
                <strong className="text-red-600">{credModal.temporaryPassword}</strong>
              </div>
            </div>
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(
                    `Partner ID: ${credModal.loginId}\nTemporary password: ${credModal.temporaryPassword}`
                  );
                  showToast("One-time credentials copied.");
                } catch {
                  alert("Clipboard access failed. Copy the credentials manually before closing this window.");
                }
              }}
              className="w-full py-2.5 bg-emerald-600 text-white rounded-xl font-bold text-xs"
            >
              Copy credentials
            </button>
            <button
              onClick={() => {
                const message = `Welcome to Inisha. Sign in with Partner ID ${credModal.loginId} and temporary password ${credModal.temporaryPassword}. Change the password at first login. Download the app: https://play.google.com/store/apps/details?id=com.inishacity.service`;
                window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
              }}
              className="w-full py-2.5 bg-green-700 text-white rounded-xl font-bold text-xs"
            >
              Send on WhatsApp
            </button>
            <button
              onClick={() => setCredModal(null)}
              className="w-full py-2.5 bg-slate-900 text-white rounded-xl font-bold text-xs"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
