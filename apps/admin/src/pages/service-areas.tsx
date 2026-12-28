import React, { useState, useEffect } from "react";
import Head from "next/head";
import {
  MapPin,
  Plus,
  Edit3,
  Trash2,
  RefreshCw,
  CheckCircle2,
  XCircle,
  X,
  Search,
  Globe,
  Navigation,
  Sparkles,
} from "lucide-react";
import apiClient from "../api/apiClient";

interface ServiceWardItem {
  number: number;
  name?: string;
  mohallas: string[];
}

interface ServiceAreaItem {
  areaId: string;
  state: string;
  district: string;
  block: string;
  city: string;
  pincodes: string[];
  wards: ServiceWardItem[];
  centerLat: number;
  centerLng: number;
  radiusKm: number;
  isActive: boolean;
  notes?: string;
}

export default function ServiceAreasPage() {
  const [areas, setAreas] = useState<ServiceAreaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [seeding, setSeeding] = useState(false);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAreaId, setEditingAreaId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formState, setFormState] = useState({
    state: "Bihar",
    district: "Bhagalpur",
    block: "Sultanganj",
    city: "Sultanganj",
    pincodesText: "813213",
    centerLat: "25.2412",
    centerLng: "86.7376",
    radiusKm: "12",
    isActive: true,
    notes: "",
    wards: [] as ServiceWardItem[],
  });

  // Ward draft editor inside modal
  const [draftWardNumber, setDraftWardNumber] = useState("");
  const [draftWardMohallas, setDraftWardMohallas] = useState("");

  // Quick tester state
  const [testInput, setTestInput] = useState({ lat: "25.2412", lng: "86.7376", pincode: "", city: "", wardNumber: "" });
  const [testResult, setTestResult] = useState<{ serviceable: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);

  const fetchAreas = async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const res = await apiClient.get("/serviceability/admin/areas");
      if (res.data?.success && Array.isArray(res.data.areas)) {
        setAreas(res.data.areas);
      } else {
        throw new Error(res.data?.message || "Invalid response loading service areas.");
      }
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || err?.message || "Failed to load service areas.");
      setAreas([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAreas();
  }, []);

  const handleSeedSultanganj = async () => {
    setSeeding(true);
    try {
      const res = await apiClient.post("/serviceability/admin/seed-sultanganj");
      if (!res.data?.success) {
        throw new Error(res.data?.message || "Failed to seed Sultanganj");
      }
      await fetchAreas();
    } catch (err: any) {
      alert(err?.response?.data?.message || err?.message || "Could not seed Sultanganj area.");
    } finally {
      setSeeding(false);
    }
  };

  const handleOpenCreate = () => {
    setEditingAreaId(null);
    setFormState({
      state: "Bihar",
      district: "Bhagalpur",
      block: "",
      city: "",
      pincodesText: "",
      centerLat: "",
      centerLng: "",
      radiusKm: "10",
      isActive: true,
      notes: "",
      wards: Array.from({ length: 10 }, (_, idx) => ({
        number: idx + 1,
        name: `Ward ${idx + 1}`,
        mohallas: [],
      })),
    });
    setDraftWardNumber("");
    setDraftWardMohallas("");
    setModalOpen(true);
  };

  const handleOpenEdit = (area: ServiceAreaItem) => {
    setEditingAreaId(area.areaId);
    setFormState({
      state: area.state,
      district: area.district,
      block: area.block,
      city: area.city,
      pincodesText: (area.pincodes || []).join(", "),
      centerLat: String(area.centerLat),
      centerLng: String(area.centerLng),
      radiusKm: String(area.radiusKm || 10),
      isActive: area.isActive !== false,
      notes: area.notes || "",
      wards: Array.isArray(area.wards) ? JSON.parse(JSON.stringify(area.wards)) : [],
    });
    setDraftWardNumber("");
    setDraftWardMohallas("");
    setModalOpen(true);
  };

  const handleAddOrUpdateWard = () => {
    const num = Number(draftWardNumber);
    if (!Number.isInteger(num) || num <= 0) {
      alert("Enter a valid positive ward number (e.g. 1 to 26).");
      return;
    }
    const mohallas = draftWardMohallas
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    setFormState((prev) => {
      const idx = prev.wards.findIndex((w) => Number(w.number) === num);
      const nextWards = [...prev.wards];
      if (idx >= 0) {
        nextWards[idx] = { ...nextWards[idx], mohallas };
      } else {
        nextWards.push({ number: num, name: `Ward ${num}`, mohallas });
      }
      nextWards.sort((a, b) => a.number - b.number);
      return { ...prev, wards: nextWards };
    });
    setDraftWardNumber("");
    setDraftWardMohallas("");
  };

  const handleRemoveWard = (num: number) => {
    setFormState((prev) => ({
      ...prev,
      wards: prev.wards.filter((w) => Number(w.number) !== num),
    }));
  };

  const handleSaveArea = async (e: React.FormEvent) => {
    e.preventDefault();
    const lat = Number(formState.centerLat);
    const lng = Number(formState.centerLng);
    const rad = Number(formState.radiusKm || 10);
    if (!formState.state.trim() || !formState.district.trim() || !formState.block.trim() || !formState.city.trim()) {
      alert("State, District, Block, and City are required.");
      return;
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
      alert("Valid Center Latitude and Longitude are required.");
      return;
    }

    const payload = {
      state: formState.state.trim(),
      district: formState.district.trim(),
      block: formState.block.trim(),
      city: formState.city.trim(),
      pincodes: formState.pincodesText
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean),
      centerLat: lat,
      centerLng: lng,
      radiusKm: Number.isFinite(rad) && rad > 0 ? rad : 10,
      isActive: formState.isActive,
      notes: formState.notes.trim(),
      wards: formState.wards,
    };

    setSaving(true);
    try {
      if (editingAreaId) {
        await apiClient.put(`/serviceability/admin/areas/${encodeURIComponent(editingAreaId)}`, payload);
      } else {
        await apiClient.post("/serviceability/admin/areas", payload);
      }
      setModalOpen(false);
      await fetchAreas();
    } catch (err: any) {
      alert(err?.response?.data?.message || err?.message || "Failed to save service area.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (area: ServiceAreaItem) => {
    try {
      const nextActive = !area.isActive;
      await apiClient.put(`/serviceability/admin/areas/${encodeURIComponent(area.areaId)}`, {
        isActive: nextActive,
      });
      setAreas((prev) =>
        prev.map((a) => (a.areaId === area.areaId ? { ...a, isActive: nextActive } : a))
      );
    } catch (err: any) {
      alert(err?.response?.data?.message || err?.message || "Failed to update area status.");
    }
  };

  const handleDeleteArea = async (area: ServiceAreaItem) => {
    if (!window.confirm(`Delete serviceable area "${area.city}, ${area.district}"?`)) return;
    try {
      await apiClient.delete(`/serviceability/admin/areas/${encodeURIComponent(area.areaId)}`);
      setAreas((prev) => prev.filter((a) => a.areaId !== area.areaId));
    } catch (err: any) {
      alert(err?.response?.data?.message || err?.message || "Failed to delete service area.");
    }
  };

  const handleRunTestCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    setTesting(true);
    setTestResult(null);
    try {
      const res = await apiClient.post("/serviceability/check", {
        ...(testInput.lat ? { lat: Number(testInput.lat) } : {}),
        ...(testInput.lng ? { lng: Number(testInput.lng) } : {}),
        ...(testInput.pincode ? { pincode: testInput.pincode.trim() } : {}),
        ...(testInput.city ? { city: testInput.city.trim() } : {}),
        ...(testInput.wardNumber ? { wardNumber: Number(testInput.wardNumber) } : {}),
      });
      setTestResult({
        serviceable: Boolean(res.data?.serviceable),
        message: res.data?.message || "",
      });
    } catch (err: any) {
      setTestResult({
        serviceable: false,
        message: err?.response?.data?.message || err?.message || "Check failed",
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <>
      <Head>
        <title>Service Areas & Geofences | Inisha Admin</title>
      </Head>

      <div className="space-y-6">
        {/* Header */}
        <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <MapPin size={24} />
            </div>
            <div>
              <h1 className="text-xl font-black text-slate-900 tracking-tight">
                Serviceable Areas & Wards Control
              </h1>
              <p className="text-xs text-slate-500 font-medium">
                Control which cities, PIN codes, and Municipal Wards accept orders & bookings in the live app
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={fetchAreas}
              disabled={loading}
              className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs flex items-center gap-1.5"
            >
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
              Refresh
            </button>
            <button
              onClick={handleSeedSultanganj}
              disabled={seeding}
              className="px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs flex items-center gap-1.5"
            >
              <Sparkles size={14} />
              {seeding ? "Seeding..." : "Seed Sultanganj Wards 1-26"}
            </button>
            <button
              onClick={handleOpenCreate}
              className="px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-md shadow-red-600/20"
            >
              <Plus size={15} />
              Add Service Area
            </button>
          </div>
        </div>

        {/* Live Serviceability Simulator */}
        <form
          onSubmit={handleRunTestCheck}
          className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-wrap items-end gap-3"
        >
          <div className="flex-1 min-w-[120px]">
            <label className="text-[10px] font-black text-slate-500 uppercase block mb-1">Latitude</label>
            <input
              type="text"
              value={testInput.lat}
              onChange={(e) => setTestInput({ ...testInput, lat: e.target.value })}
              placeholder="25.2412"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
            />
          </div>
          <div className="flex-1 min-w-[120px]">
            <label className="text-[10px] font-black text-slate-500 uppercase block mb-1">Longitude</label>
            <input
              type="text"
              value={testInput.lng}
              onChange={(e) => setTestInput({ ...testInput, lng: e.target.value })}
              placeholder="86.7376"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
            />
          </div>
          <div className="w-28">
            <label className="text-[10px] font-black text-slate-500 uppercase block mb-1">PIN Code</label>
            <input
              type="text"
              value={testInput.pincode}
              onChange={(e) => setTestInput({ ...testInput, pincode: e.target.value })}
              placeholder="813213"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
            />
          </div>
          <div className="w-36">
            <label className="text-[10px] font-black text-slate-500 uppercase block mb-1">City (Optional)</label>
            <input
              type="text"
              value={testInput.city}
              onChange={(e) => setTestInput({ ...testInput, city: e.target.value })}
              placeholder="Sultanganj"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs"
            />
          </div>
          <div className="w-24">
            <label className="text-[10px] font-black text-slate-500 uppercase block mb-1">Ward #</label>
            <input
              type="text"
              value={testInput.wardNumber}
              onChange={(e) => setTestInput({ ...testInput, wardNumber: e.target.value })}
              placeholder="1-26"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
            />
          </div>
          <button
            type="submit"
            disabled={testing}
            className="px-4 py-2 bg-slate-900 hover:bg-black text-white font-bold rounded-xl text-xs flex items-center gap-1.5"
          >
            <Navigation size={13} />
            {testing ? "Checking..." : "Test Point"}
          </button>

          {testResult && (
            <div
              className={`w-full mt-1 px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-2 ${
                testResult.serviceable
                  ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                  : "bg-red-50 text-red-800 border border-red-200"
              }`}
            >
              {testResult.serviceable ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
              <span>
                {testResult.serviceable ? "SERVICEABLE" : "UNSERVICEABLE"} — {testResult.message}
              </span>
            </div>
          )}
        </form>

        {/* Areas List */}
        {errorMsg ? (
          <div className="bg-red-50 border border-red-200 rounded-2xl p-6 flex items-center justify-between">
            <span className="text-xs font-bold text-red-700">{errorMsg}</span>
            <button onClick={fetchAreas} className="px-4 py-2 bg-red-600 text-white text-xs font-bold rounded-xl">
              Retry
            </button>
          </div>
        ) : loading ? (
          <div className="bg-white border border-slate-200 rounded-3xl p-12 text-center text-slate-500 text-sm font-bold">
            Loading service areas...
          </div>
        ) : areas.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-3xl p-12 text-center space-y-3">
            <Globe size={40} className="mx-auto text-slate-300" />
            <h3 className="font-black text-slate-800 text-base">No Service Areas Configured</h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Orders & bookings are blocked everywhere until at least one active service area exists. Click "Seed Sultanganj Wards 1-26" or "Add Service Area".
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {areas.map((area) => (
              <div
                key={area.areaId}
                className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-black text-base text-slate-900">
                          {area.city}, {area.district}
                        </h3>
                        <span
                          className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                            area.isActive
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : "bg-amber-50 text-amber-800 border border-amber-200"
                          }`}
                        >
                          {area.isActive ? "Active (Serviceable)" : "Disabled (Unserviceable)"}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 font-medium mt-0.5">
                        State: {area.state} • Block: {area.block} • ID: <span className="font-mono">{area.areaId}</span>
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => handleToggleActive(area)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                          area.isActive
                            ? "bg-emerald-600 text-white hover:bg-emerald-700"
                            : "bg-slate-200 text-slate-700 hover:bg-slate-300"
                        }`}
                      >
                        {area.isActive ? "Active" : "Disabled"}
                      </button>
                      <button
                        onClick={() => handleOpenEdit(area)}
                        className="p-1.5 bg-slate-100 hover:bg-slate-200 rounded-lg text-slate-700"
                        title="Edit Service Area"
                      >
                        <Edit3 size={14} />
                      </button>
                      <button
                        onClick={() => handleDeleteArea(area)}
                        className="p-1.5 bg-red-50 hover:bg-red-100 rounded-lg text-red-600"
                        title="Delete Service Area"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                      <div className="text-[10px] font-bold text-slate-400 uppercase">Center GPS</div>
                      <div className="font-mono font-bold text-slate-800 mt-0.5">
                        {Number(area.centerLat).toFixed(4)}, {Number(area.centerLng).toFixed(4)}
                      </div>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                      <div className="text-[10px] font-bold text-slate-400 uppercase">Radius</div>
                      <div className="font-mono font-bold text-slate-800 mt-0.5">{area.radiusKm} km</div>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                      <div className="text-[10px] font-bold text-slate-400 uppercase">Wards & PINs</div>
                      <div className="font-bold text-slate-800 mt-0.5">
                        {area.wards?.length || 0} Wards • PINs: {(area.pincodes || []).join(", ") || "—"}
                      </div>
                    </div>
                  </div>

                  {area.wards && area.wards.length > 0 && (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 max-h-36 overflow-y-auto space-y-1">
                      {area.wards.map((w) => (
                        <div key={w.number} className="text-[11px] flex items-start gap-2">
                          <span className="font-mono font-black text-slate-800 shrink-0">W{w.number}:</span>
                          <span className="text-slate-600">
                            {w.mohallas && w.mohallas.length > 0 ? w.mohallas.join(" • ") : "Free-text mohalla"}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add / Edit Service Area Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-black text-base text-slate-900">
                {editingAreaId ? "Edit Service Area" : "Add Service Area"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveArea} className="flex-1 overflow-y-auto p-6 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="text-[10px] font-black text-slate-500 uppercase block mb-1">State *</label>
                  <input
                    required
                    value={formState.state}
                    onChange={(e) => setFormState({ ...formState, state: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-slate-500 uppercase block mb-1">District *</label>
                  <input
                    required
                    value={formState.district}
                    onChange={(e) => setFormState({ ...formState, district: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-slate-500 uppercase block mb-1">Block *</label>
                  <input
                    required
                    value={formState.block}
                    onChange={(e) => setFormState({ ...formState, block: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-slate-500 uppercase block mb-1">City *</label>
                  <input
                    required
                    value={formState.city}
                    onChange={(e) => setFormState({ ...formState, city: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="text-[10px] font-black text-slate-500 uppercase block mb-1">Center Lat *</label>
                  <input
                    required
                    value={formState.centerLat}
                    onChange={(e) => setFormState({ ...formState, centerLat: e.target.value })}
                    placeholder="25.2412"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-slate-500 uppercase block mb-1">Center Lng *</label>
                  <input
                    required
                    value={formState.centerLng}
                    onChange={(e) => setFormState({ ...formState, centerLng: e.target.value })}
                    placeholder="86.7376"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-slate-500 uppercase block mb-1">Radius (km) *</label>
                  <input
                    required
                    value={formState.radiusKm}
                    onChange={(e) => setFormState({ ...formState, radiusKm: e.target.value })}
                    placeholder="12"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-slate-500 uppercase block mb-1">PIN Codes</label>
                  <input
                    value={formState.pincodesText}
                    onChange={(e) => setFormState({ ...formState, pincodesText: e.target.value })}
                    placeholder="813213, 813214"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                </div>
              </div>

              {/* Ward & Mohalla Editor */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-slate-800">
                    Wards & Mohalla Suggestions ({formState.wards.length} Wards)
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="number"
                    placeholder="Ward #"
                    value={draftWardNumber}
                    onChange={(e) => setDraftWardNumber(e.target.value)}
                    className="w-24 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono"
                  />
                  <input
                    type="text"
                    placeholder="Mohallas (comma separated, optional)"
                    value={draftWardMohallas}
                    onChange={(e) => setDraftWardMohallas(e.target.value)}
                    className="flex-1 min-w-[200px] bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleAddOrUpdateWard}
                    className="px-3.5 py-2 bg-slate-900 text-white font-bold rounded-xl text-xs"
                  >
                    Add / Update Ward
                  </button>
                </div>

                {formState.wards.length > 0 && (
                  <div className="max-h-44 overflow-y-auto divide-y divide-slate-200 bg-white border border-slate-200 rounded-xl px-3">
                    {formState.wards.map((w) => (
                      <div key={w.number} className="py-2 flex items-center justify-between gap-2 text-xs">
                        <div>
                          <span className="font-mono font-black text-slate-800 mr-2">Ward {w.number}:</span>
                          <span className="text-slate-600">
                            {w.mohallas.length > 0 ? w.mohallas.join(", ") : "Free-text mohalla"}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveWard(w.number)}
                          className="text-red-600 hover:underline text-[11px] font-bold shrink-0"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-2">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.isActive}
                    onChange={(e) => setFormState({ ...formState, isActive: e.target.checked })}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  Area is Active (Accepting Orders & Bookings)
                </label>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2 bg-slate-100 text-slate-700 font-bold rounded-xl text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-5 py-2 bg-red-600 hover:bg-red-700 text-white font-black rounded-xl text-xs"
                  >
                    {saving ? "Saving..." : "Save Service Area"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
