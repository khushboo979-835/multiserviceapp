import React, { useState, useEffect } from "react";
import { useRouter } from "next/router";
import {
  Briefcase,
  Search,
  RefreshCw,
  Clock,
  CheckCircle2,
  AlertCircle,
  XCircle,
  Phone,
  MapPin,
  UserCheck,
  Calendar,
  IndianRupee,
  FileText,
  X,
  ChevronRight,
  Filter,
  Inbox,
  User,
  ShieldCheck,
  Send,
  CreditCard,
  History,
  Download,
} from "lucide-react";
import { apiClient } from "../api/apiClient";
import { io } from "socket.io-client";
import { haversineKm, estimateEtaMins } from "../utils/geo";
import { downloadAdminInvoicePdf } from "../utils/invoiceDownload";

function formatReadableCategory(raw?: string): string {
  if (!raw) return "Home Service";
  const cleaned = String(raw)
    .replace(/^cat_+/i, "")
    .replace(/__[a-z0-9]+$/i, "")
    .replace(/[_-]+/g, " ")
    .trim();
  if (!cleaned) return "Home Service";
  return cleaned.replace(/\b\w/g, (c) => c.toUpperCase());
}

interface TimelineEntry {
  status: string;
  timestamp?: string | number;
  note?: string;
  by?: string | { role?: string; id?: string; name?: string };
}

interface BookingItem {
  id: string;
  bookingId: string;
  customerName: string;
  customerPhone?: string;
  customerAddress?: string;
  customerLatitude?: number;
  customerLongitude?: number;
  serviceTitle: string;
  category?: string;
  scheduledDate?: string;
  scheduledTime?: string;
  partnerName?: string | null;
  partnerPhone?: string;
  partnerId?: string | null;
  amount: number;
  convenienceFee: number;
  discount?: number;
  pricing?: {
    basePrice?: number;
    addOnPrice?: number;
    tax?: number;
    finalAmount?: number;
    providerEarnings?: number;
    commission?: number;
  };
  paymentMethod?: string;
  paymentStatus?: string;
  status: string;
  otp?: string;
  createdAt: any;
  notes?: string;
  categoryId?: string;
  repairShop?: {
    shopId: string;
    name: string;
    phone?: string;
    address?: string;
  } | null;
  repairLogistics?: {
    mode?: string;
    stage?: string;
  } | null;
  timeline?: TimelineEntry[];
}

interface DispatchPartner {
  id: string;
  partnerId: string;
  type: "TECHNICIAN" | "DELIVERY_RIDER";
  name: string;
  phone: string;
  serviceCategories: string[];
  skills: string[];
  isOnline: boolean;
  isVerified: boolean;
  isBlocked?: boolean;
  activeJobCount: number;
  maxActiveJobs: number;
  atCapacity: boolean;
  hasRecentLocation?: boolean;
  distanceKm?: number | null;
  etaMins?: number | null;
  currentLocation?: { coordinates?: number[]; updatedAt?: string } | null;
}

export default function BookingsManagementPage() {
  const router = useRouter();
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [providers, setProviders] = useState<DispatchPartner[]>([]);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [selectedBooking, setSelectedBooking] = useState<BookingItem | null>(null);
  const [assignPartnerModalOpen, setAssignPartnerModalOpen] = useState(false);
  const [selectedPartnerId, setSelectedPartnerId] = useState("");
  const [dispatchReason, setDispatchReason] = useState("");
  const [allowDispatchOverride, setAllowDispatchOverride] = useState(false);
  const [promisedServiceTime, setPromisedServiceTime] = useState("");
  const [categoryMatchOnly, setCategoryMatchOnly] = useState(true);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [repairShops, setRepairShops] = useState<Array<{ shopId: string; name: string; category?: string }>>([]);
  const [selectedRepairShopId, setSelectedRepairShopId] = useState("");
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Force Override Reason Modal state
  const [overrideModal, setOverrideModal] = useState<{
    bookingId: string;
    targetStatus: string;
  } | null>(null);
  const [overrideReason, setOverrideReason] = useState("");
  const [overrideCashCollected, setOverrideCashCollected] = useState(true);

  const showToast = (type: "success" | "error", text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4500);
  };

  useEffect(() => {
    if (router.isReady && typeof router.query.search === "string" && router.query.search.trim()) {
      setSearchQuery(router.query.search.trim());
    }
  }, [router.isReady, router.query.search]);

  // 1. Primary Single Source of Truth Loader (MongoDB)
  const fetchBookings = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const res = await apiClient.get("/admin/bookings");
      if (res.data?.bookings && Array.isArray(res.data.bookings)) {
        const backendList: BookingItem[] = res.data.bookings
          .filter((b: any) => {
            const title = b.serviceTitle || b.serviceName || "";
            return !title.includes("Quick Delivery") && b.categoryId !== "INSHA_STORE";
          })
          .map((b: any) => {
            const rawTitle = b.serviceTitle || b.serviceName || b.categoryName;
            return {
              id: b._id || b.id,
              bookingId: b.bookingId || `BK-${String(b._id || b.id).slice(-6).toUpperCase()}`,
              customerName: b.customerName || "Customer",
              customerPhone: b.customerPhone || "",
              customerAddress:
                b.selectedAddress?.formattedAddress || b.address || "Address not provided",
              customerLatitude: Number(b.selectedAddress?.latitude) || undefined,
              customerLongitude: Number(b.selectedAddress?.longitude) || undefined,
              serviceTitle:
                rawTitle && !rawTitle.startsWith("cat_")
                  ? rawTitle
                  : formatReadableCategory(b.categoryName || b.categoryId || b.category),
              category: formatReadableCategory(b.categoryName || b.categoryId || b.category),
              scheduledDate: b.scheduledDate || b.date || "",
              scheduledTime: b.scheduledTime || b.timeSlot || b.slot || "",
              partnerName: b.assignedPartner?.name || b.providerName || b.partnerName || null,
              partnerPhone: b.assignedPartner?.phone || b.providerPhone || b.partnerPhone || null,
              partnerId: b.assignedPartner?.id || b.providerId || b.partnerId || null,
              amount: Number(b.pricing?.finalAmount ?? b.amount ?? 0),
              convenienceFee: Number(b.convenienceFee ?? b.pricing?.convenienceFee ?? 0),
              discount: Number(b.discount || 0),
              pricing: b.pricing || undefined,
              paymentMethod: b.paymentMethod || "CASH_AFTER_SERVICE",
              paymentStatus: b.paymentStatus || "PENDING",
              status: (b.status || "PENDING_ADMIN_APPROVAL").toUpperCase(),
              otp: b.startServiceOtp || b.otp || "",
              createdAt:
                typeof b.createdAt === "string"
                  ? new Date(b.createdAt).getTime()
                  : b.createdAt || Date.now(),
              notes: b.notes || "",
              categoryId: b.categoryId || "",
              repairShop: b.repairShop || null,
              repairLogistics: b.repairLogistics || null,
              timeline: Array.isArray(b.timeline) ? b.timeline : [],
            };
          });
        setBookings(backendList);
        if (selectedBooking) {
          const refreshed = backendList.find(
            (x) => x.id === selectedBooking.id || x.bookingId === selectedBooking.bookingId
          );
          if (refreshed) setSelectedBooking(refreshed);
        }
        return;
      }
      throw new Error(res.data?.message || "Failed to load bookings.");
    } catch (err: any) {
      if (!silent) {
        showToast("error", err?.response?.data?.message || err?.message || "Failed to load bookings.");
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const fetchProviders = async (destLat?: number, destLng?: number, includeDeliveryRiders = false) => {
    try {
      const fetchByType = async (partnerType: "TECHNICIAN" | "DELIVERY_RIDER") => {
        const params = new URLSearchParams({ type: partnerType });
        if (destLat && destLng) {
          params.set("lat", String(destLat));
          params.set("lng", String(destLng));
        }
        const res = await apiClient.get(`/admin/partners?${params.toString()}`).catch(() => null);
        return Array.isArray(res?.data?.partners) ? res.data.partners : [];
      };

      const techList = await fetchByType("TECHNICIAN");
      const riderList = includeDeliveryRiders ? await fetchByType("DELIVERY_RIDER") : [];
      const combined = [...riderList, ...techList];

      setProviders(
        combined
          .filter((p: any) => p.isVerified !== false && !p.isBlocked)
          .map((p: any) => ({
            id: p.partnerId || p.id || p._id,
            partnerId: p.partnerId || p.id || p._id,
            type: p.type === "DELIVERY_RIDER" ? "DELIVERY_RIDER" : "TECHNICIAN",
            name: `${p.name || "Partner"}${p.type === "DELIVERY_RIDER" ? " (Delivery Boy)" : ""}`,
            phone: p.phone || "",
            serviceCategories: Array.isArray(p.serviceCategories) ? p.serviceCategories : [],
            skills: Array.isArray(p.skills) ? p.skills : [],
            isOnline: Boolean(p.isOnline),
            isVerified: Boolean(p.isVerified),
            isBlocked: Boolean(p.isBlocked),
            activeJobCount: Number(p.activeJobCount || 0),
            maxActiveJobs: Number(p.maxActiveJobs || 1),
            atCapacity: Boolean(p.atCapacity || Number(p.activeJobCount || 0) >= Number(p.maxActiveJobs || 1)),
            hasRecentLocation: Boolean(p.hasRecentLocation),
            distanceKm: p.distanceKm ?? null,
            etaMins: p.etaMins ?? null,
            currentLocation: p.currentLocation || null,
          }))
      );
    } catch {
      setProviders([]);
    }
  };

  const fetchRepairShops = async () => {
    try {
      const res = await apiClient.get("/catalog/shops").catch(() => null);
      const list = Array.isArray(res?.data?.shops) ? res.data.shops : [];
      setRepairShops(list.map((s: any) => ({ shopId: s.shopId, name: s.name, category: s.category })));
    } catch {}
  };

  const handleAssignRepairShop = async () => {
    if (!selectedBooking || !selectedRepairShopId) return;
    try {
      setIsUpdatingStatus(true);
      await apiClient.put(`/bookings/${selectedBooking.id}/repair-shop`, {
        shopId: selectedRepairShopId,
      });
      showToast("success", "Connected partner repair shop linked.");
      await fetchBookings(true);
    } catch (err: any) {
      showToast("error", err?.response?.data?.message || "Failed to link repair shop.");
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleAdvanceRepairStage = async (stage: string) => {
    if (!selectedBooking) return;
    try {
      setIsUpdatingStatus(true);
      await apiClient.put(`/bookings/${selectedBooking.id}/repair-stage`, {
        stage,
        cashCollected: stage === "DELIVERED" ? true : undefined,
      });
      showToast("success", `Repair stage updated to ${stage.replace(/_/g, " ")}.`);
      await fetchBookings(true);
    } catch (err: any) {
      showToast("error", err?.response?.data?.message || "Failed to update repair stage.");
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleApproveBooking = async (bookingId: string) => {
    try {
      setIsUpdatingStatus(true);
      await apiClient.put(`/admin/bookings/${bookingId}/approve`, { action: "APPROVE" });
      showToast("success", "Booking approved and ready for dispatch.");
      await fetchBookings(true);
    } catch (err: any) {
      showToast("error", err.response?.data?.message || "Failed to approve booking");
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleRejectBooking = async (bookingId: string) => {
    if (!window.confirm("Are you sure you want to reject this booking?")) return;
    try {
      setIsUpdatingStatus(true);
      await apiClient.put(`/admin/bookings/${bookingId}/approve`, { action: "REJECT" });
      showToast("success", "Booking cancelled.");
      await fetchBookings(true);
    } catch (err: any) {
      showToast("error", err.response?.data?.message || "Failed to reject booking");
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  useEffect(() => {
    fetchBookings(false);
    fetchProviders();
    fetchRepairShops();

    const interval = setInterval(() => {
      fetchBookings(true);
    }, 8000);

    let socket: any = null;
    try {
      const socketUrl = process.env.NEXT_PUBLIC_SOCKET_URL || "https://multiserviceapp-4pdw.onrender.com";
      const token = typeof window !== "undefined" ? localStorage.getItem("admin_token") || "" : "";
      socket = io(socketUrl, {
        auth: { token },
        transports: ["websocket", "polling"],
      });
      socket.on("admin:booking:new", () => fetchBookings(true));
      socket.on("admin:booking:status", () => fetchBookings(true));
      socket.on("booking:status_update", () => fetchBookings(true));
      socket.on("booking:status-changed", () => fetchBookings(true));
    } catch {}

    return () => {
      clearInterval(interval);
      socket?.disconnect();
    };
  }, []);

  // Force Override Status with mandatory Admin reason & backend state validation
  const handleConfirmForceOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideModal) return;
    if (overrideReason.trim().length < 3) {
      showToast("error", "Please enter an override reason (min 3 characters).");
      return;
    }

    setIsUpdatingStatus(true);
    try {
      await apiClient.put(`/bookings/${overrideModal.bookingId}/status`, {
        status: overrideModal.targetStatus,
        force: true,
        reason: overrideReason.trim(),
        note: `Admin force override: ${overrideReason.trim()}`,
        cashCollected:
          overrideModal.targetStatus === "COMPLETED" ? overrideCashCollected : undefined,
      });

      showToast("success", `Status forced to ${overrideModal.targetStatus}.`);
      setOverrideModal(null);
      setOverrideReason("");
      await fetchBookings(true);
    } catch (apiErr: any) {
      showToast("error", apiErr.response?.data?.message || "Force update rejected by backend.");
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  // Assign / Reassign Partner Flow (Atomic & Concurrency-safe)
  const handleAssignPartner = async () => {
    if (!selectedBooking || !selectedPartnerId) return;
    const partner = providers.find((p) => p.id === selectedPartnerId);
    if (!partner) return;

    const isReassign = Boolean(selectedBooking.partnerName);
    const needsOverride = !partner.isOnline || partner.atCapacity;
    if (needsOverride && (!allowDispatchOverride || dispatchReason.trim().length < 3)) {
      showToast("error", "Offline/at-capacity override requires explicit confirmation checkbox and reason (min 3 chars).");
      return;
    }
    if (isReassign && dispatchReason.trim().length < 3) {
      showToast("error", "Please enter a reassignment reason (min 3 chars).");
      return;
    }

    try {
      setIsUpdatingStatus(true);
      await apiClient.post(`/bookings/${selectedBooking.id}/assign-partner`, {
        partnerId: partner.partnerId || partner.id,
        partnerPhone: partner.phone,
        reassign: isReassign,
        allowOverride: needsOverride && allowDispatchOverride,
        reason: dispatchReason.trim() || undefined,
        promisedServiceTime: promisedServiceTime.trim() || undefined,
      });

      showToast("success", `Dispatched ${partner.name} to ${selectedBooking.bookingId}.`);
      setAssignPartnerModalOpen(false);
      setSelectedPartnerId("");
      setDispatchReason("");
      setAllowDispatchOverride(false);
      setPromisedServiceTime("");
      await fetchBookings(true);
      await fetchProviders();
    } catch (err: any) {
      showToast("error", err.response?.data?.message || "Failed to assign partner.");
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleUnassignBookingPartner = async (bookingId: string) => {
    const reason = window.prompt("Enter reason to unassign this partner (min 3 chars):");
    if (!reason || reason.trim().length < 3) return;
    try {
      setIsUpdatingStatus(true);
      await apiClient.post(`/bookings/${bookingId}/unassign-partner`, { reason: reason.trim() });
      showToast("success", `Partner unassigned from ${bookingId} and returned to queue.`);
      await fetchBookings(true);
      await fetchProviders();
    } catch (err: any) {
      showToast("error", err.response?.data?.message || "Failed to unassign partner.");
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const getStatusBadge = (status: string) => {
    const s = (status || "").toUpperCase();
    switch (s) {
      case "AWAITING_APPROVAL":
      case "PENDING_ADMIN_APPROVAL":
      case "PENDING":
      case "PLACED":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-300">
            <Clock size={10} />
            AWAITING APPROVAL
          </span>
        );
      case "APPROVED":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-sky-100 text-sky-800 border border-sky-300">
            <CheckCircle2 size={10} />
            APPROVED
          </span>
        );
      case "SUCCESS":
      case "COMPLETED":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200">
            <CheckCircle2 size={10} />
            COMPLETED
          </span>
        );
      case "ASSIGNED":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-blue-100 text-blue-800 border border-blue-200">
            <UserCheck size={10} />
            ASSIGNED
          </span>
        );
      case "ON_THE_WAY":
      case "STARTED":
      case "IN_PROGRESS":
      case "ARRIVED":
      case "EN_ROUTE":
      case "ACCEPTED":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-indigo-100 text-indigo-800 border border-indigo-200">
            <Clock size={10} />
            {s.replace(/_/g, " ")}
          </span>
        );
      case "CANCELLED":
      case "REJECTED":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-red-100 text-red-800 border border-red-200">
            <XCircle size={10} />
            CANCELLED
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-200">
            <AlertCircle size={10} />
            PENDING DISPATCH
          </span>
        );
    }
  };

  const ACTIVE_STATUSES = [
    "PLACED",
    "PENDING",
    "PENDING_PROVIDER",
    "ASSIGNED",
    "ACCEPTED",
    "ON_THE_WAY",
    "EN_ROUTE",
    "ARRIVED",
    "STARTED",
    "IN_PROGRESS",
  ];
  const COMPLETED_STATUSES = ["COMPLETED", "SUCCESS", "DELIVERED"];
  const CANCELLED_STATUSES = ["CANCELLED", "REJECTED"];

  const filteredBookings = bookings.filter((b) => {
    const s = (b.status || "").toUpperCase();
    const matchesStatus =
      statusFilter === "ALL" ||
      (statusFilter === "ACTIVE" && ACTIVE_STATUSES.includes(s)) ||
      (statusFilter === "COMPLETED" && COMPLETED_STATUSES.includes(s)) ||
      (statusFilter === "CANCELLED" && CANCELLED_STATUSES.includes(s));

    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      b.bookingId.toLowerCase().includes(q) ||
      b.customerName.toLowerCase().includes(q) ||
      (b.customerPhone || "").includes(q) ||
      b.serviceTitle.toLowerCase().includes(q) ||
      (b.partnerName || "").toLowerCase().includes(q) ||
      (b.customerAddress || "").toLowerCase().includes(q) ||
      (b.scheduledDate || "").toLowerCase().includes(q) ||
      (b.scheduledTime || "").toLowerCase().includes(q);

    return matchesStatus && matchesSearch;
  });

      return (
    <div className="w-full max-w-7xl mx-auto space-y-6">
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-[70] px-4 py-3 rounded-2xl shadow-xl border text-xs font-black flex items-center gap-2 ${
            toast.type === "success"
              ? "bg-emerald-600 text-white border-emerald-500"
              : "bg-red-600 text-white border-red-500"
          }`}
        >
          {toast.type === "success" ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          <span>{toast.text}</span>
        </div>
      )}
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 flex items-center gap-2.5">
            <Briefcase className="text-red-600" size={24} />
            Booking & Dispatch Operations
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            Real-time control over doorstep service orders, technician dispatch & live fulfilment
          </p>
        </div>

        <div className="flex items-center gap-2.5 self-stretch sm:self-auto">
          <button
            onClick={() => {
              setLoading(true);
              fetchBookings();
            }}
            className="flex items-center justify-center gap-2 bg-white hover:bg-slate-50 border border-slate-200 px-3.5 py-2.5 rounded-xl text-xs font-bold text-slate-700 shadow-sm transition"
          >
            <RefreshCw size={14} className={loading ? "animate-spin text-red-600" : "text-slate-500"} />
            Refresh Feed
          </button>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {[
          { key: "ALL", label: "All Bookings", count: bookings.length },
          {
            key: "ACTIVE",
            label: "Active & In-Progress",
            count: bookings.filter((b) =>
              ACTIVE_STATUSES.includes((b.status || "").toUpperCase())
            ).length,
          },
          {
            key: "COMPLETED",
            label: "Completed",
            count: bookings.filter((b) =>
              COMPLETED_STATUSES.includes((b.status || "").toUpperCase())
            ).length,
          },
          {
            key: "CANCELLED",
            label: "Cancelled",
            count: bookings.filter((b) =>
              CANCELLED_STATUSES.includes((b.status || "").toUpperCase())
            ).length,
          },
        ].map((tab) => (
          <button
            key={tab.key}
            onClick={() => setStatusFilter(tab.key)}
            className={`px-3.5 py-2 rounded-xl text-xs font-black transition flex items-center gap-2 ${
              statusFilter === tab.key
                ? "bg-red-600 text-white shadow-md shadow-red-600/20"
                : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
            }`}
          >
            {tab.label}
            <span
              className={`px-2 py-0.5 rounded-md text-[10px] font-mono ${
                statusFilter === tab.key ? "bg-white/20 text-white" : "bg-slate-100 text-slate-700"
              }`}
            >
              {tab.count}
            </span>
          </button>
        ))}
      </div>

      {/* Search Input */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 flex items-center gap-3 shadow-sm">
        <Search size={18} className="text-slate-400 shrink-0" />
        <input
          type="text"
          placeholder="Search by Booking ID (e.g. BK-882910), Customer, Phone, Service or Partner..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="bg-transparent border-none text-xs sm:text-sm text-slate-900 placeholder-slate-400 focus:outline-none w-full font-medium"
        />
        {searchQuery && (
          <button onClick={() => setSearchQuery("")} className="text-slate-400 hover:text-slate-700">
            <X size={16} />
          </button>
        )}
      </div>

      {/* Bookings Table */}
      <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm sm:text-base font-black text-slate-900">
            Dispatches ({filteredBookings.length})
          </h3>
        </div>

        {loading ? (
          <div className="space-y-3 py-4">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="h-14 bg-slate-100 rounded-xl animate-pulse" />
            ))}
          </div>
        ) : filteredBookings.length === 0 ? (
          <div className="text-center py-12 px-4 border border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
            <div className="w-12 h-12 bg-slate-100 text-slate-400 rounded-2xl flex items-center justify-center mx-auto mb-3">
              <Inbox size={24} />
            </div>
            <h4 className="text-slate-900 font-bold text-sm">No Bookings Match Filter</h4>
            <p className="text-xs text-slate-500 mt-1">Adjust your status filter or search keywords.</p>
          </div>
        ) : (
          <div className="overflow-x-auto -mx-4 sm:mx-0">
            <div className="inline-block min-w-full align-middle px-4 sm:px-0">
              <table className="min-w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-[10px] uppercase tracking-wider font-black text-slate-500 bg-slate-50">
                    <th className="py-3.5 px-3 rounded-l-xl">Order ID</th>
                    <th className="py-3.5 px-3">Customer & Location</th>
                    <th className="py-3.5 px-3">Service</th>
                    <th className="py-3.5 px-3">Date & Slot</th>
                    <th className="py-3.5 px-3">Payment</th>
                    <th className="py-3.5 px-3">Assigned Partner</th>
                    <th className="py-3.5 px-3">Total Amount</th>
                    <th className="py-3.5 px-3">Status</th>
                    <th className="py-3.5 px-3 text-right rounded-r-xl">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs font-semibold text-slate-700">
                  {filteredBookings.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-3.5 px-3">
                        <span className="font-mono text-red-600 font-black bg-red-50 px-2 py-1 rounded-lg border border-red-200 whitespace-nowrap">
                          {b.bookingId}
                        </span>
                        {b.otp ? (
                          <div className="text-[10px] text-slate-400 font-mono mt-1">
                            OTP: <span className="font-bold text-slate-700">{b.otp}</span>
                          </div>
                        ) : null}
                      </td>
                      <td className="py-3.5 px-3 max-w-xs">
                        <div className="text-slate-900 font-bold">{b.customerName}</div>
                        <button
                          type="button"
                          onClick={() => {
                            if (b.customerPhone) {
                              router.push(`/users?phone=${encodeURIComponent(b.customerPhone)}`);
                            }
                          }}
                          className="text-[10px] text-red-600 hover:underline font-mono font-bold text-left"
                          title="View full booking & order history for this number"
                        >
                          {b.customerPhone}
                        </button>
                        <div className="text-[10px] text-slate-400 truncate flex items-center gap-1 mt-0.5">
                          <MapPin size={10} className="shrink-0 text-slate-400" />
                          <span className="truncate">{b.customerAddress}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <div className="text-slate-800 font-bold">{b.serviceTitle}</div>
                        <div className="text-[10px] text-slate-400">{b.category}</div>
                      </td>
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <div className="text-slate-900 font-bold flex items-center gap-1">
                          <Calendar size={11} className="text-slate-400" />
                          <span>{b.scheduledDate || "Immediate"}</span>
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono mt-0.5 flex items-center gap-1">
                          <Clock size={10} className="text-slate-400" />
                          <span>{b.scheduledTime || "Flexible Slot"}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <div className="font-bold text-slate-900 text-[11px] flex items-center gap-1">
                          <CreditCard size={11} className="text-slate-400" />
                          <span>{b.paymentMethod || "COD"}</span>
                        </div>
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-black uppercase mt-0.5 ${
                            ["SUCCESS", "PAID", "COMPLETED"].includes((b.paymentStatus || "").toUpperCase())
                              ? "bg-emerald-100 text-emerald-800"
                              : (b.paymentStatus || "").toUpperCase() === "UNDER_REVIEW"
                              ? "bg-blue-100 text-blue-800"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {b.paymentStatus || "PENDING"}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        {b.partnerName ? (
                          <div>
                            <div className="text-slate-900 font-bold">{b.partnerName}</div>
                            <div className="text-[10px] text-slate-500 font-mono">{b.partnerPhone}</div>
                          </div>
                        ) : (
                          <div className="flex flex-col items-start gap-1">
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-bold">
                              Unassigned
                            </span>
                            <button
                              onClick={() => {
                                setSelectedBooking(b);
                                setAssignPartnerModalOpen(true);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold transition flex items-center gap-1"
                            >
                              <UserCheck size={11} />
                              Assign Partner
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <div className="font-mono text-slate-900 font-black text-sm">
                          ₹{b.amount.toLocaleString("en-IN")}
                        </div>
                      </td>
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        {getStatusBadge(b.status)}
                        {["AWAITING_APPROVAL", "PENDING_ADMIN_APPROVAL", "PENDING", "PLACED"].includes((b.status || "").toUpperCase()) && (
                          <div className="flex gap-1.5 mt-1.5">
                            <button
                              onClick={() => handleApproveBooking(b.id || b.bookingId)}
                              className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10px] shadow-sm transition"
                            >
                              Approve
                            </button>
                            <button
                              onClick={() => handleRejectBooking(b.id || b.bookingId)}
                              className="px-2 py-0.5 rounded bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 font-bold text-[10px] transition"
                            >
                              Reject
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-right whitespace-nowrap">
                        <button
                          onClick={() => setSelectedBooking(b)}
                          className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs transition inline-flex items-center gap-1"
                        >
                          View Details
                          <ChevronRight size={12} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Booking Details Modal */}
      {selectedBooking && !assignPartnerModalOpen && (
        <div
          onClick={() => setSelectedBooking(null)}
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-3xl max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="shrink-0 flex justify-between items-center border-b border-slate-100 px-5 sm:px-6 py-4 bg-white">
              <div className="min-w-0 pr-3">
                <span className="font-mono text-xs font-black text-red-600 bg-red-50 px-2.5 py-1 rounded-lg border border-red-200">
                  {selectedBooking.bookingId}
                </span>
                <h3 className="font-black text-base text-slate-900 mt-1.5 truncate">
                  {selectedBooking.serviceTitle}
                </h3>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() =>
                    downloadAdminInvoicePdf(
                      "BOOKING",
                      selectedBooking.id,
                      selectedBooking.bookingId
                    ).catch((err) => alert(err?.message || "Failed to download PDF invoice"))
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors"
                >
                  <Download size={14} />
                  PDF Invoice
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedBooking(null)}
                  title="Close"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 hover:text-slate-900 text-xs font-bold transition-colors"
                >
                  <X size={15} />
                  Close
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-4 space-y-4">

            {/* Admin Approval Decision Box */}
            {["AWAITING_APPROVAL", "PENDING_ADMIN_APPROVAL", "PENDING", "PLACED"].includes((selectedBooking.status || "").toUpperCase()) && (
              <div className="p-4 bg-amber-50 rounded-2xl border border-amber-200 space-y-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600" />
                  <span className="font-bold text-amber-900">Awaiting Super Admin Approval</span>
                </div>
                <p className="text-amber-800">
                  Customer placed this doorstep service request. Confirm to dispatch to verified specialists.
                </p>
                <div className="flex gap-2 pt-1">
                  <button
                    onClick={() => handleApproveBooking(selectedBooking.id || selectedBooking.bookingId)}
                    disabled={isUpdatingStatus}
                    className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs transition shadow-sm"
                  >
                    ✓ Approve Booking
                  </button>
                  <button
                    onClick={() => handleRejectBooking(selectedBooking.id || selectedBooking.bookingId)}
                    disabled={isUpdatingStatus}
                    className="px-3 py-2 bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 font-bold rounded-xl text-xs transition"
                  >
                    ✕ Reject
                  </button>
                </div>
              </div>
            )}

            {/* Customer & Location */}
            <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-2xl space-y-2 text-xs">
              <div className="font-bold text-slate-500 uppercase tracking-wider text-[10px]">
                Customer & Address Details
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Customer Name:</span>
                <span className="font-bold text-slate-900">{selectedBooking.customerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Phone:</span>
                <span className="font-mono font-bold text-slate-900">{selectedBooking.customerPhone}</span>
              </div>
              <div className="flex justify-between items-start gap-2">
                <span className="text-slate-600 shrink-0">Service Address:</span>
                <span className="font-medium text-slate-800 text-right">{selectedBooking.customerAddress}</span>
              </div>
            </div>

            {/* Partner Details */}
            <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-2xl space-y-2 text-xs">
              <div className="flex justify-between items-center">
                <span className="font-bold text-slate-500 uppercase tracking-wider text-[10px]">
                  Assigned Service Technician
                </span>
                <div className="flex items-center gap-2">
                  {selectedBooking.partnerName && (
                    <button
                      onClick={() => handleUnassignBookingPartner(selectedBooking.id || selectedBooking.bookingId)}
                      className="text-rose-600 font-bold text-[10px] hover:underline"
                    >
                      Unassign
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setSelectedPartnerId("");
                      setDispatchReason("");
                      setAllowDispatchOverride(false);
                      const isMobileBooking =
                        selectedBooking.categoryId === "cat_mobile" ||
                        selectedBooking.repairLogistics?.mode === "PICKUP_SHOP_RETURN" ||
                        /mobile/i.test(String(selectedBooking.category || selectedBooking.serviceTitle || ""));
                      fetchProviders(
                        selectedBooking.customerLatitude,
                        selectedBooking.customerLongitude,
                        isMobileBooking
                      );
                      setAssignPartnerModalOpen(true);
                    }}
                    className="text-red-600 font-bold text-[10px] hover:underline"
                  >
                    {selectedBooking.partnerName ? "Re-assign" : "+ Assign"}
                  </button>
                </div>
              </div>
              {selectedBooking.partnerName ? (
                <>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Assigned Partner:</span>
                    <span className="font-bold text-slate-900">{selectedBooking.partnerName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Contact:</span>
                    <span className="font-mono font-bold text-slate-900">
                      {selectedBooking.partnerPhone || "N/A"}
                    </span>
                  </div>
                </>
              ) : (
                <p className="text-amber-700 font-medium text-xs">No partner/rider currently assigned.</p>
              )}
            </div>

            {/* Mobile Repair Pickup -> Shop -> Return Logistics Box */}
            {(selectedBooking.repairLogistics?.mode === "PICKUP_SHOP_RETURN" ||
              selectedBooking.categoryId === "cat_mobile" ||
              /mobile\s*repair/i.test(String(selectedBooking.category || ""))) && (
              <div className="bg-blue-50/70 border border-blue-200 p-3.5 rounded-2xl space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-blue-900 uppercase tracking-wider text-[10px]">
                    Mobile Repair Shop & Pickup Flow
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-blue-600 text-white text-[10px] font-black">
                    {(selectedBooking.repairLogistics?.stage || "AWAITING_PICKUP").replace(/_/g, " ")}
                  </span>
                </div>
                <div className="text-slate-700">
                  Connected Shop:{" "}
                  <b>{selectedBooking.repairShop?.name || "Not linked yet (select below)"}</b>
                </div>
                <div className="flex gap-2">
                  <select
                    value={selectedRepairShopId || selectedBooking.repairShop?.shopId || ""}
                    onChange={(e) => setSelectedRepairShopId(e.target.value)}
                    className="flex-1 bg-white border border-blue-200 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-900"
                  >
                    <option value="">-- Choose Connected Repair Shop --</option>
                    {repairShops.map((s) => (
                      <option key={s.shopId} value={s.shopId}>
                        {s.name} ({s.category || "Shop"})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={isUpdatingStatus || !(selectedRepairShopId || selectedBooking.repairShop?.shopId)}
                    onClick={handleAssignRepairShop}
                    className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold"
                  >
                    Link Shop
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {[
                    { id: "PICKED_UP_FROM_CUSTOMER", label: "Phone Picked Up" },
                    { id: "AT_REPAIR_SHOP", label: "At Repair Shop" },
                    { id: "REPAIRED_READY", label: "Repair Done" },
                    { id: "OUT_FOR_RETURN", label: "Out for Return" },
                    { id: "DELIVERED", label: "Delivered to Customer" },
                  ].map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      disabled={isUpdatingStatus}
                      onClick={() => handleAdvanceRepairStage(st.id)}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition ${
                        selectedBooking.repairLogistics?.stage === st.id
                          ? "bg-blue-600 text-white border-blue-600"
                          : "bg-white text-slate-700 border-blue-200 hover:bg-blue-100"
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Financials Breakdown */}
            <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-2xl space-y-1.5 text-xs font-mono">
              <div className="font-bold text-slate-500 uppercase tracking-wider text-[10px] font-sans">
                Billing & Payment
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600 font-sans">Base Service Charge:</span>
                <span>
                  ₹{selectedBooking.pricing?.basePrice ?? Math.max(0, selectedBooking.amount - Number(selectedBooking.pricing?.tax ?? selectedBooking.convenienceFee ?? 0))}
                </span>
              </div>
              {Number(selectedBooking.pricing?.addOnPrice || 0) > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-600 font-sans">Add-on Services:</span>
                  <span>₹{selectedBooking.pricing?.addOnPrice || 0}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-600 font-sans">GST (18%):</span>
                <span>₹{selectedBooking.pricing?.tax ?? 0}</span>
              </div>
              {selectedBooking.pricing?.providerEarnings != null && (
                <div className="flex justify-between text-emerald-700">
                  <span className="font-sans">Technician Payout / Commission:</span>
                  <span>₹{selectedBooking.pricing.providerEarnings} / ₹{selectedBooking.pricing.commission ?? 0}</span>
                </div>
              )}
              <div className="border-t border-slate-200 pt-1.5 flex justify-between font-black text-sm text-slate-900 font-sans">
                <span>Total Amount:</span>
                <span className="text-red-600 font-mono">₹{selectedBooking.pricing?.finalAmount ?? selectedBooking.amount}</span>
              </div>
              <div className="flex justify-between text-[11px] pt-1">
                <span className="text-slate-500 font-sans">Payment Method / Status:</span>
                <span className="text-emerald-700 font-bold font-sans">
                  {selectedBooking.paymentMethod} ({selectedBooking.paymentStatus || "PENDING"})
                </span>
              </div>
            </div>

            {/* Stored Audit Timeline */}
            <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-2xl space-y-2.5 text-xs">
              <div className="font-bold text-slate-500 uppercase tracking-wider text-[10px] flex items-center gap-1.5">
                <History size={12} className="text-red-600" />
                <span>Booking Timeline</span>
              </div>
              {selectedBooking.timeline && selectedBooking.timeline.length > 0 ? (
                <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                  {selectedBooking.timeline.map((step, idx) => (
                    <div key={idx} className="bg-white border border-slate-200 rounded-xl p-2.5 flex justify-between items-start gap-2">
                      <div>
                        <span className="font-black text-[11px] text-slate-900 uppercase">{step.status}</span>
                        {step.note && <p className="text-[11px] text-slate-600 mt-0.5">{step.note}</p>}
                        {step.by && (
                          <div className="text-[10px] text-slate-400 mt-0.5 font-mono">
                            by {typeof step.by === "string" ? step.by : step.by.name || step.by.role || "System"}
                          </div>
                        )}
                      </div>
                      <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap">
                        {step.timestamp
                          ? new Date(step.timestamp).toLocaleString("en-IN", {
                              day: "2-digit",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : ""}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400 italic">No timeline events recorded yet.</p>
              )}
            </div>

            {/* Action Buttons to Force Override Status (requires mandatory reason) */}
            <div className="space-y-2 pt-2">
              <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                Admin Force Override (Requires Reason)
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  disabled={isUpdatingStatus}
                  onClick={() => {
                    setOverrideReason("");
                    setOverrideCashCollected(true);
                    setOverrideModal({ bookingId: selectedBooking.id, targetStatus: "COMPLETED" });
                  }}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2 rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-sm"
                >
                  <CheckCircle2 size={14} />
                  Force Complete
                </button>
                <button
                  disabled={isUpdatingStatus}
                  onClick={() => {
                    setOverrideReason("");
                    setOverrideModal({ bookingId: selectedBooking.id, targetStatus: "CANCELLED" });
                  }}
                  className="bg-red-600 hover:bg-red-700 text-white font-bold py-2 rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-sm"
                >
                  <XCircle size={14} />
                  Force Cancel
                </button>
              </div>
            </div>
            </div>

            <div className="shrink-0 border-t border-slate-100 bg-slate-50 px-5 sm:px-6 py-3 flex items-center justify-between gap-3">
              <span className="text-[11px] font-semibold text-slate-500">
                Scroll above to view full details
              </span>
              <button
                type="button"
                onClick={() => setSelectedBooking(null)}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors"
              >
                ← Back / Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Force Override Reason Modal */}
      {overrideModal && (
        <div className="fixed inset-0 z-[60] bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmForceOverride}
            className="bg-white border border-slate-200 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4"
          >
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-black text-base text-slate-900">
                  Confirm Force Status: {overrideModal.targetStatus}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Overrides are saved to the booking audit timeline.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOverrideModal(null)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 hover:text-slate-900"
              >
                <X size={16} />
              </button>
            </div>

            <div>
              <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block mb-1">
                Mandatory Audit Reason *
              </label>
              <textarea
                required
                rows={3}
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder="Explain why status is being forced (e.g., Partner offline after job completed on call)"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-900 focus:outline-none focus:border-red-500"
              />
            </div>

            {overrideModal.targetStatus === "COMPLETED" && (
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 bg-slate-50 p-3 rounded-xl border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={overrideCashCollected}
                  onChange={(e) => setOverrideCashCollected(e.target.checked)}
                />
                <span>Confirm Cash / Settlement Collected (marks COD paid)</span>
              </label>
            )}

            <div className="flex gap-3 pt-1">
              <button
                type="button"
                onClick={() => setOverrideModal(null)}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2.5 rounded-xl text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isUpdatingStatus || overrideReason.trim().length < 3}
                className="flex-1 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-black py-2.5 rounded-xl text-xs shadow-md shadow-red-600/20"
              >
                {isUpdatingStatus ? "Updating..." : "Apply Override"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Assign Technician Modal */}
      {assignPartnerModalOpen && selectedBooking && (() => {
        const bCatTokens = `${selectedBooking.category || ""} ${selectedBooking.serviceTitle || ""}`
          .toLowerCase()
          .split(/[\s,_\-&/]+/)
          .filter((t) => t.length >= 2);
        const isMobileModalBooking =
          selectedBooking.categoryId === "cat_mobile" ||
          selectedBooking.repairLogistics?.mode === "PICKUP_SHOP_RETURN" ||
          /mobile\s*repair/i.test(String(selectedBooking.category || selectedBooking.serviceTitle || ""));
        const doesMatch = (p: DispatchPartner) => {
          if (isMobileModalBooking && p.type === "DELIVERY_RIDER") return true;
          const allSkills = [...(p.serviceCategories || []), ...(p.skills || [])].map((s) => s.toLowerCase());
          if (allSkills.includes("all")) return true;
          return allSkills.some((sk) => bCatTokens.some((tok) => sk.includes(tok) || tok.includes(sk)));
        };
        const displayedTechs = providers.filter((p) => (categoryMatchOnly ? doesMatch(p) : true));
        const pickedPartner = providers.find((p) => p.id === selectedPartnerId) || null;
        const pickedNeedsOverride = Boolean(pickedPartner && (!pickedPartner.isOnline || pickedPartner.atCapacity));
        const isReassign = Boolean(selectedBooking.partnerName);

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
              <div className="flex justify-between items-center border-b border-slate-100 pb-3">
                <div>
                  <h3 className="font-black text-base text-slate-900 flex items-center gap-2">
                    <UserCheck className="text-red-600" size={18} />
                    {isReassign ? "Reassign Technician" : "Dispatch Service Technician"}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {selectedBooking.bookingId} • Category: <strong>{selectedBooking.category || selectedBooking.serviceTitle}</strong>
                  </p>
                </div>
                <button
                  onClick={() => setAssignPartnerModalOpen(false)}
                  className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 hover:text-slate-900"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="flex items-center justify-between text-xs">
                <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={categoryMatchOnly}
                    onChange={(e) => setCategoryMatchOnly(e.target.checked)}
                  />
                  Show only matching category Technicians
                </label>
                <a href="/fleet" className="text-red-600 font-bold hover:underline">
                  + Onboard
                </a>
              </div>

              {displayedTechs.length === 0 ? (
                <div className="p-5 rounded-2xl border border-dashed border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold text-center space-y-2">
                  <div>No partner of this type/category yet — onboard one</div>
                  <a
                    href="/fleet"
                    className="inline-block px-3 py-1.5 bg-red-600 text-white rounded-lg font-bold text-[11px]"
                  >
                    Go to Fleet & Partners
                  </a>
                </div>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {displayedTechs.map((p) => {
                    const pCoords = p.currentLocation?.coordinates;
                    const distKm =
                      p.distanceKm !== null && p.distanceKm !== undefined
                        ? p.distanceKm
                        : p.hasRecentLocation &&
                          selectedBooking.customerLatitude &&
                          selectedBooking.customerLongitude &&
                          Array.isArray(pCoords) &&
                          pCoords.length === 2
                        ? haversineKm(
                            Number(pCoords[1]),
                            Number(pCoords[0]),
                            selectedBooking.customerLatitude,
                            selectedBooking.customerLongitude
                          )
                        : null;
                    const eta = estimateEtaMins(distKm);
                    const disabledByRule = (!p.isOnline || p.atCapacity) && !allowDispatchOverride;
                    const selected = selectedPartnerId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => !disabledByRule && setSelectedPartnerId(p.id)}
                        disabled={disabledByRule}
                        className={`w-full text-left p-3 rounded-xl border transition text-xs space-y-1.5 ${
                          selected
                            ? "border-red-500 bg-red-50/50 ring-2 ring-red-500/20"
                            : disabledByRule
                            ? "border-slate-200 bg-slate-100/80 opacity-60 cursor-not-allowed"
                            : "border-slate-200 bg-white hover:border-slate-300"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div className="font-bold text-slate-900 flex items-center gap-2">
                            <span>{p.name}</span>
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-black">
                              TECHNICIAN
                            </span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                              !p.isOnline
                                ? "bg-slate-200 text-slate-600"
                                : p.atCapacity
                                ? "bg-rose-100 text-rose-700"
                                : "bg-emerald-100 text-emerald-700"
                            }`}
                          >
                            {!p.isOnline ? "OFFLINE" : p.atCapacity ? "AT CAPACITY" : "ONLINE"}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-600">
                          <span className="font-mono">{p.phone}</span>
                          <span>
                            Load: <strong>{p.activeJobCount}/{p.maxActiveJobs}</strong> •{" "}
                            {distKm !== null ? `${distKm} km (~${eta} min)` : "GPS unavailable"}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {(p.serviceCategories.length > 0 ? p.serviceCategories : p.skills).map((c, idx) => (
                            <span
                              key={idx}
                              className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] text-slate-700"
                            >
                              {c}
                            </span>
                          ))}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="space-y-2 border-t border-slate-100 pt-3 text-xs">
                <label className="flex items-center gap-2 text-amber-800 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowDispatchOverride}
                    onChange={(e) => setAllowDispatchOverride(e.target.checked)}
                  />
                  Allow override for Offline or At-Capacity Technician (requires reason)
                </label>

                {(isReassign || allowDispatchOverride || pickedNeedsOverride) && (
                  <input
                    type="text"
                    value={dispatchReason}
                    onChange={(e) => setDispatchReason(e.target.value)}
                    placeholder="Required reason for override / reassign (min 3 chars)"
                    className="w-full px-3 py-2 border border-amber-300 bg-amber-50/40 rounded-xl text-xs"
                  />
                )}

                <input
                  type="text"
                  value={promisedServiceTime}
                  onChange={(e) => setPromisedServiceTime(e.target.value)}
                  placeholder="Optional promised arrival ETA (e.g. 30-45 mins)"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs"
                />
              </div>

              <div className="flex gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setAssignPartnerModalOpen(false)}
                  className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2.5 rounded-xl text-xs"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleAssignPartner}
                  disabled={!selectedPartnerId || isUpdatingStatus}
                  className="flex-1 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-black py-2.5 rounded-xl text-xs shadow-md shadow-red-600/20"
                >
                  {isUpdatingStatus ? "Dispatching..." : isReassign ? "Confirm Reassign" : "Confirm Dispatch"}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
