import React, { useState, useEffect, useCallback } from "react";
import { Settings as SettingsIcon, QrCode, ShieldCheck, Check, Save, RefreshCw, AlertTriangle } from "lucide-react";
import { apiClient } from "../api/apiClient";

interface PlatformSettings {
  companyUpiId: string;
  merchantName: string;
  commissionRate: number;
  supportContact: string;
  supportEmail: string;
}

export default function AdminSettingsPage() {
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [loadingData, setLoadingData] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const fetchSettings = useCallback(async () => {
    setLoadingData(true);
    setLoadError(null);
    try {
      const res = await apiClient.get("/admin/settings");
      if (res.data?.success && res.data?.settings) {
        setSettings({
          companyUpiId: String(res.data.settings.companyUpiId || ""),
          merchantName: String(res.data.settings.merchantName || ""),
          commissionRate: Number(res.data.settings.commissionRate ?? 0),
          supportContact: String(res.data.settings.supportContact || ""),
          supportEmail: String(res.data.settings.supportEmail || ""),
        });
      } else {
        throw new Error(res.data?.message || "Platform settings not returned by server.");
      }
    } catch (err: any) {
      setLoadError(err?.response?.data?.message || err?.message || "Failed to load platform settings.");
      setSettings(null);
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const res = await apiClient.put("/admin/settings", settings);
      if (!res.data?.success) throw new Error(res.data?.message || "Failed to save settings");
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err: any) {
      alert("Failed to save settings: " + (err?.response?.data?.message || err?.message || "Server error"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-full max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 flex items-center gap-2.5">
            <SettingsIcon className="text-red-600" size={24} />
            Platform Settings & UPI Gateway
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            Configure live UPI collection parameters, platform commission, and support contacts from MongoDB
          </p>
        </div>

        <button
          type="button"
          onClick={fetchSettings}
          disabled={loadingData}
          className="px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl text-xs font-bold text-slate-700 flex items-center gap-1.5"
        >
          <RefreshCw size={14} className={loadingData ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>

      {loadingData ? (
        <div className="bg-white border border-slate-200 rounded-3xl p-8 space-y-4">
          <div className="h-8 bg-slate-100 rounded-xl animate-pulse w-1/3" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="h-14 bg-slate-100 rounded-xl animate-pulse" />
            <div className="h-14 bg-slate-100 rounded-xl animate-pulse" />
          </div>
        </div>
      ) : loadError || !settings ? (
        <div className="bg-red-50 border border-red-200 rounded-3xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <AlertTriangle className="text-red-600 shrink-0" size={22} />
            <div>
              <h3 className="font-black text-sm text-red-900">Could not load platform settings</h3>
              <p className="text-xs text-red-700 mt-0.5">{loadError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={fetchSettings}
            className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl text-xs shrink-0"
          >
            Retry
          </button>
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-5 sm:p-6 shadow-sm">
            <div className="flex items-center gap-3 mb-6 pb-4 border-b border-slate-100">
              <div className="w-10 h-10 bg-red-50 text-red-600 border border-red-200 rounded-xl flex items-center justify-center">
                <QrCode size={20} />
              </div>
              <div>
                <h3 className="font-black text-slate-900 text-base">Direct UPI Collection Gateway</h3>
                <p className="text-xs text-slate-500">Customer UPI QR codes route payments to this live VPA</p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block mb-1.5">
                  Company Master UPI ID / VPA
                </label>
                <input
                  type="text"
                  required
                  value={settings.companyUpiId}
                  onChange={(e) => setSettings({ ...settings, companyUpiId: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-900 font-mono focus:outline-none focus:border-red-500 focus:bg-white font-bold transition"
                />
              </div>

              <div>
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block mb-1.5">
                  Registered Merchant Display Name
                </label>
                <input
                  type="text"
                  required
                  value={settings.merchantName}
                  onChange={(e) => setSettings({ ...settings, merchantName: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-900 font-bold focus:outline-none focus:border-red-500 focus:bg-white transition"
                />
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-5 sm:p-6 shadow-sm">
            <div className="flex items-center gap-3 mb-6 pb-4 border-b border-slate-100">
              <div className="w-10 h-10 bg-indigo-50 text-indigo-600 border border-indigo-200 rounded-xl flex items-center justify-center">
                <SettingsIcon size={20} />
              </div>
              <div>
                <h3 className="font-black text-slate-900 text-base">Economics & Support Contacts</h3>
                <p className="text-xs text-slate-500">Platform commission rate and live support contact details</p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div>
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block mb-1.5">
                  Platform Commission Fee (%)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min={0}
                    max={50}
                    required
                    value={settings.commissionRate}
                    onChange={(e) => setSettings({ ...settings, commissionRate: Number(e.target.value) })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-900 font-mono font-bold focus:outline-none focus:border-red-500 focus:bg-white transition"
                  />
                  <span className="absolute right-3.5 top-3.5 text-slate-400 text-xs font-bold">%</span>
                </div>
              </div>

              <div>
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block mb-1.5">
                  Support Helpline Number
                </label>
                <input
                  type="text"
                  required
                  value={settings.supportContact}
                  onChange={(e) => setSettings({ ...settings, supportContact: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-900 font-mono font-bold focus:outline-none focus:border-red-500 focus:bg-white transition"
                />
              </div>

              <div>
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block mb-1.5">
                  Official Support Email
                </label>
                <input
                  type="email"
                  required
                  value={settings.supportEmail}
                  onChange={(e) => setSettings({ ...settings, supportEmail: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-900 font-bold focus:outline-none focus:border-red-500 focus:bg-white transition"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-500">
              <ShieldCheck size={16} className="text-emerald-600" />
              Changes persist directly in MongoDB
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full sm:w-auto bg-red-600 hover:bg-red-700 text-white font-black px-6 py-3 rounded-xl text-xs flex items-center justify-center gap-2 shadow-md shadow-red-600/20 transition"
            >
              {saved ? (
                <>
                  <Check size={16} className="text-white" />
                  Settings Saved!
                </>
              ) : (
                <>
                  <Save size={16} />
                  {saving ? "Saving..." : "Save Platform Config"}
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
