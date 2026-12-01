import React, { useState, useEffect, useRef } from "react";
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
} from "lucide-react";
import {
  collection,
  query,
  orderBy,
  limit,
  onSnapshot,
  doc,
  updateDoc,
  Unsubscribe,
  getDocs,
} from "firebase/firestore";
import { db } from "../config/firebase";
import { apiClient } from "../api/apiClient";

interface BookingItem {
  id: string;
  bookingId: string;
  customerName: string;
  customerPhone?: string;
  customerAddress?: string;
  serviceTitle: string;
  category?: string;
  scheduledDate?: string;
  scheduledTime?: string;
  partnerName?: string | null;
  partnerPhone?: string;
  partnerId?: string | null;
  amount: number;
  convenienceFee?: number;
  discount?: number;
  paymentMethod?: string;
  paymentStatus?: string;
  status: string;
  otp?: string;
  createdAt: any;
  notes?: string;
}

export default function BookingsManagementPage() {
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [providers, setProviders] = useState<{ id: string; name: string; phone: string }[]>([]);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [selectedBooking, setSelectedBooking] = useState<BookingItem | null>(null);
  const [assignPartnerModalOpen, setAssignPartnerModalOpen] = useState(false);
  const [selectedPartnerId, setSelectedPartnerId] = useState("");
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  const unsubRef = useRef<Unsubscribe | null>(null);

  // 1. Primary Single Source of Truth Loader (MongoDB + Firestore fallback)
  const fetchBookings = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const res = await apiClient.get("/admin/bookings").catch(() => apiClient.get("/bookings/admin/all"));
      if (res.data?.bookings && Array.isArray(res.data.bookings)) {
        const backendList: BookingItem[] = res.data.bookings
          .filter((b: any) => {
            const title = b.serviceTitle || b.serviceName || "";
            return !title.includes("Quick Delivery") && b.categoryId !== "INSHA_STORE";
          })
          .map((b: any) => ({
            id: b._id || b.id,
            bookingId: b.bookingId || `BK-${String(b._id || b.id).slice(-6).toUpperCase()}`,
            customerName: b.customerName || "Customer",
            customerPhone: b.customerPhone || "",
            customerAddress: b.selectedAddress?.formattedAddress || b.address || "Bhagalpur",
            serviceTitle: b.serviceTitle || b.serviceName || "Doorstep Service",
            category: b.categoryId || b.category || "Home Services",
            scheduledDate: b.scheduledDate || b.date || "",
            scheduledTime: b.scheduledTime || b.timeSlot || b.slot || "",
            partnerName: b.assignedPartner?.name || b.providerName || b.partnerName || null,
            partnerPhone: b.assignedPartner?.phone || b.providerPhone || b.partnerPhone || null,
            partnerId: b.assignedPartner?.id || b.providerId || b.partnerId || null,
            amount: Number(b.amount || b.pricing?.finalAmount || 499),
            convenienceFee: Number(b.convenienceFee || 29),
            discount: Number(b.discount || 0),
            paymentMethod: b.paymentMethod || "CASH_AFTER_SERVICE",
            paymentStatus: b.paymentStatus || "PENDING",
            status: (b.status || "AWAITING_APPROVAL").toUpperCase(),
            otp: b.startServiceOtp || b.otp || "",
            createdAt: typeof b.createdAt === "string" ? new Date(b.createdAt).getTime() : b.createdAt || Date.now(),
            notes: b.notes || "",
          }));
        setBookings(backendList);
        return;
      }

      const snap = await getDocs(query(collection(db, "bookings"), orderBy("createdAt", "desc"), limit(50)));
      const list: BookingItem[] = [];
      snap.forEach((docSnap) => {
        const data = docSnap.data();
        const svcTitle = data.serviceName || data.serviceTitle || data.category || "Doorstep Service";
        if (svcTitle.includes("Quick Delivery") || data.categoryId === "INSHA_STORE" || data.shopId) {
          return;
        }
        const resolvedAddr =
          data.selectedAddress?.formattedAddress ||
          data.address ||
          data.serviceAddress ||
          data.location?.address ||
          "Bhagalpur";

        list.push({
          id: docSnap.id,
          bookingId: data.bookingId || `BK-${docSnap.id.slice(-6).toUpperCase()}`,
          customerName: data.customerName || data.user?.name || "Customer",
          customerPhone: data.customerPhone || data.user?.phone || "",
          customerAddress: resolvedAddr,
          serviceTitle: svcTitle,
          category: data.category || "Home Services",
          scheduledDate: data.scheduledDate || data.date || "",
          scheduledTime: data.scheduledTime || data.timeSlot || data.slot || "",
          partnerName: data.assignedPartner?.name || data.providerName || data.partnerName || null,
          partnerPhone: data.assignedPartner?.phone || data.providerPhone || data.partnerPhone || null,
          partnerId: data.assignedPartner?.id || data.providerId || data.partnerId || null,
          amount: Number(data.pricing?.finalAmount || data.amount || 499),
          convenienceFee: Number(data.convenienceFee || 29),
          discount: Number(data.discount || 0),
          paymentMethod: data.paymentMethod || "CASH_AFTER_SERVICE",
          paymentStatus: data.paymentStatus || "PENDING",
          status: (data.status || "AWAITING_APPROVAL").toUpperCase(),
          otp: data.otp || data.startServiceOtp || "",
          createdAt: data.createdAt?.toMillis ? data.createdAt.toMillis() : data.createdAt || Date.now(),
          notes: data.notes || data.specialInstructions || "",
        });
      });
      setBookings(list);
    } catch (err) {
      console.warn("Bookings fetch notice:", err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const fetchProviders = async () => {
    try {
      const [dpRes, provRes] = await Promise.all([
        apiClient.get("/admin/delivery-partners").catch(() => null),
        apiClient.get("/admin/providers").catch(() => null),
      ]);
      const dpList = dpRes?.data?.deliveryPartners || dpRes?.data?.partners || [];
      const provList = provRes?.data?.providers || [];

      const combined = [
        ...(Array.isArray(provList)
          ? provList.map((p: any) => ({
              id: p.partnerId || p._id || p.id,
              name: p.name || "Technician",
              phone: p.phone || "",
            }))
          : []),
        ...(Array.isArray(dpList)
          ? dpList.map((p: any) => ({
              id: p.partnerId || p._id || p.id,
              name: `${p.name} (${p.vehicleType || "Rider"})`,
              phone: p.phone || "",
            }))
          : []),
      ];

      // Deduplicate by id
      const uniqueMap = new Map<string, { id: string; name: string; phone: string }>();
      combined.forEach((item) => {
        if (item.id && !uniqueMap.has(item.id)) uniqueMap.set(item.id, item);
      });
      setProviders(Array.from(uniqueMap.values()));
    } catch {
      setProviders([]);
    }
  };

  const handleApproveBooking = async (bookingId: string) => {
    try {
      setIsUpdatingStatus(true);
      await apiClient.put(`/admin/bookings/${bookingId}/approve`, { action: "APPROVE" });
      setBookings((prev) =>
        prev.map((b) => (b.id === bookingId || b.bookingId === bookingId ? { ...b, status: "APPROVED" } : b))
      );
      if (selectedBooking && (selectedBooking.id === bookingId || selectedBooking.bookingId === bookingId)) {
        setSelectedBooking((prev) => (prev ? { ...prev, status: "APPROVED" } : null));
      }
    } catch (err: any) {
      alert("Failed to approve booking: " + (err.response?.data?.message || err.message));
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleRejectBooking = async (bookingId: string) => {
    if (!window.confirm("Are you sure you want to reject this booking?")) return;
    try {
      setIsUpdatingStatus(true);
      await apiClient.put(`/admin/bookings/${bookingId}/approve`, { action: "REJECT" });
      setBookings((prev) =>
        prev.map((b) => (b.id === bookingId || b.bookingId === bookingId ? { ...b, status: "CANCELLED" } : b))
      );
      if (selectedBooking && (selectedBooking.id === bookingId || selectedBooking.bookingId === bookingId)) {
        setSelectedBooking((prev) => (prev ? { ...prev, status: "CANCELLED" } : null));
      }
    } catch (err: any) {
      alert("Failed to reject booking: " + (err.response?.data?.message || err.message));
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  useEffect(() => {
    fetchBookings(false);
    fetchProviders();

    const interval = setInterval(() => {
      fetchBookings(true);
    }, 5000);

    let socket: any = null;
    try {
      const ioClient = require("socket.io-client");
      const socketUrl = process.env.NEXT_PUBLIC_SOCKET_URL || "https://multiserviceapp-4pdw.onrender.com";
      socket = ioClient.io(socketUrl, { transports: ["websocket", "polling"] });
      socket.on("admin:booking:new", () => fetchBookings(true));
      socket.on("booking:status_update", () => fetchBookings(true));
      socket.on("booking:status-changed", () => fetchBookings(true));
    } catch {}

    return () => {
      clearInterval(interval);
      socket?.disconnect();
    };
  }, []);

  // Update Status with full backend audit & timeline persistence
  const handleUpdateStatus = async (bookingId: string, newStatus: string) => {
    setIsUpdatingStatus(true);
    try {
      // 1. Call Backend REST API
      try {
        await apiClient.put(`/bookings/${bookingId}/status`, {
          status: newStatus,
          note: `Super admin updated status to ${newStatus}`,
        });
      } catch (apiErr) {
        console.warn("Backend status update notice:", apiErr);
      }

      // 2. Double-write sync to Firestore
      try {
        await updateDoc(doc(db, "bookings", bookingId), {
          status: newStatus,
          updatedAt: Date.now(),
        });
      } catch (fsErr) {
        console.warn("Firestore status update notice:", fsErr);
      }

      setBookings((prev) =>
        prev.map((b) => (b.id === bookingId ? { ...b, status: newStatus } : b))
      );
      if (selectedBooking && selectedBooking.id === bookingId) {
        setSelectedBooking((prev) => (prev ? { ...prev, status: newStatus } : null));
      }
    } catch (e) {
      console.warn("Status update error:", e);
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  // Assign Partner Flow
  const handleAssignPartner = async () => {
    if (!selectedBooking || !selectedPartnerId) return;
    const partner = providers.find((p) => p.id === selectedPartnerId);
    if (!partner) return;

    try {
      // 1. Call Backend REST API for dispatch & OTP generation
      let assignedOtp = selectedBooking.otp || "";
      try {
        const res = await apiClient.post(`/bookings/${selectedBooking.id}/assign-partner`, {
          partnerId: partner.id,
          partnerName: partner.name,
          partnerPhone: partner.phone,
        });
        if (res.data?.otp || res.data?.booking?.startServiceOtp) {
          assignedOtp = res.data.otp || res.data.booking.startServiceOtp;
        }
      } catch (apiErr) {
        console.warn("Backend assign notice:", apiErr);
      }

      // 2. Double-write sync to Firestore
      try {
        await updateDoc(doc(db, "bookings", selectedBooking.id), {
          providerId: partner.id,
          providerName: partner.name,
          providerPhone: partner.phone,
          partnerId: partner.id,
          partnerName: partner.name,
          partnerPhone: partner.phone,
          otp: assignedOtp,
          status: "ASSIGNED",
          assignedAt: Date.now(),
        });
      } catch (fsErr) {
        console.warn("Firestore assign notice:", fsErr);
      }

      setBookings((prev) =>
        prev.map((b) =>
          b.id === selectedBooking.id
            ? {
                ...b,
                partnerId: partner.id,
                partnerName: partner.name,
                partnerPhone: partner.phone,
                otp: assignedOtp,
                status: "ASSIGNED",
              }
            : b
        )
      );

      if (selectedBooking) {
        setSelectedBooking((prev) =>
          prev
            ? {
                ...prev,
                partnerId: partner.id,
                partnerName: partner.name,
                partnerPhone: partner.phone,
                otp: assignedOtp,
                status: "ASSIGNED",
              }
            : null
        );
      }

      setAssignPartnerModalOpen(false);
      setSelectedPartnerId("");
    } catch (err: any) {
      alert("Error assigning partner: " + err.message);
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
                        <div className="text-[10px] text-slate-500 font-mono">{b.customerPhone}</div>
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
                            (b.paymentStatus || "").toUpperCase() === "PAID" || (b.paymentStatus || "").toUpperCase() === "COMPLETED"
                              ? "bg-emerald-100 text-emerald-800"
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
                          <button
                            onClick={() => {
                              setSelectedBooking(b);
                              setAssignPartnerModalOpen(true);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold transition flex items-center gap-1"
                          >
                            <UserCheck size={11} />
                            + Assign Partner
                          </button>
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
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-lg w-full p-6 shadow-2xl my-8 space-y-4">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div>
                <span className="font-mono text-xs font-black text-red-600 bg-red-50 px-2.5 py-1 rounded-lg border border-red-200">
                  {selectedBooking.bookingId}
                </span>
                <h3 className="font-black text-base text-slate-900 mt-2">
                  {selectedBooking.serviceTitle}
                </h3>
              </div>
              <button
                onClick={() => setSelectedBooking(null)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 hover:text-slate-900"
              >
                <X size={16} />
              </button>
            </div>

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
                <button
                  onClick={() => setAssignPartnerModalOpen(true)}
                  className="text-red-600 font-bold text-[10px] hover:underline"
                >
                  {selectedBooking.partnerName ? "Re-assign" : "+ Assign"}
                </button>
              </div>
              {selectedBooking.partnerName ? (
                <>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Technician:</span>
                    <span className="font-bold text-slate-900">{selectedBooking.partnerName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Technician Contact:</span>
                    <span className="font-mono font-bold text-slate-900">
                      {selectedBooking.partnerPhone || "N/A"}
                    </span>
                  </div>
                </>
              ) : (
                <p className="text-amber-700 font-medium text-xs">No technician currently assigned.</p>
              )}
            </div>

            {/* Financials Breakdown */}
            <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-2xl space-y-1.5 text-xs font-mono">
              <div className="font-bold text-slate-500 uppercase tracking-wider text-[10px] font-sans">
                Billing & Payment
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600 font-sans">Base Service Charge:</span>
                <span>₹{selectedBooking.amount - (selectedBooking.convenienceFee || 29)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600 font-sans">Platform & Convenience Fee:</span>
                <span>₹{selectedBooking.convenienceFee || 29}</span>
              </div>
              <div className="border-t border-slate-200 pt-1.5 flex justify-between font-black text-sm text-slate-900 font-sans">
                <span>Total Amount:</span>
                <span className="text-red-600 font-mono">₹{selectedBooking.amount}</span>
              </div>
              <div className="flex justify-between text-[11px] pt-1">
                <span className="text-slate-500 font-sans">Payment Method:</span>
                <span className="text-emerald-700 font-bold font-sans">{selectedBooking.paymentMethod}</span>
              </div>
            </div>

            {/* Action Buttons to Force Status */}
            <div className="space-y-2 pt-2">
              <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                Force Update Status
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  disabled={isUpdatingStatus}
                  onClick={() => handleUpdateStatus(selectedBooking.id, "COMPLETED")}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2 rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-sm"
                >
                  <CheckCircle2 size={14} />
                  Mark Completed
                </button>
                <button
                  disabled={isUpdatingStatus}
                  onClick={() => handleUpdateStatus(selectedBooking.id, "CANCELLED")}
                  className="bg-red-600 hover:bg-red-700 text-white font-bold py-2 rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-sm"
                >
                  <XCircle size={14} />
                  Cancel Order
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Assign Partner Modal */}
      {assignPartnerModalOpen && selectedBooking && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-black text-base text-slate-900 flex items-center gap-2">
                  <UserCheck className="text-red-600" size={18} />
                  Dispatch Partner
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">Assign partner to {selectedBooking.bookingId}</p>
              </div>
              <button
                onClick={() => setAssignPartnerModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 hover:text-slate-900"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3">
              <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                Select Technician
              </label>
              <select
                value={selectedPartnerId}
                onChange={(e) => setSelectedPartnerId(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-900 font-bold focus:outline-none focus:border-red-500"
              >
                <option value="">-- Choose Active Partner --</option>
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.phone})
                  </option>
                ))}
              </select>

              <div className="flex gap-3 pt-3">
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
                  disabled={!selectedPartnerId}
                  className="flex-1 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-black py-2.5 rounded-xl text-xs shadow-md shadow-red-600/20"
                >
                  Confirm Dispatch
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
