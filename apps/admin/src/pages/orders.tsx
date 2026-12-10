import React, { useState, useEffect, useMemo } from "react";
import Head from "next/head";
import { useRouter } from "next/router";
import {
  ShoppingBag,
  Search,
  Filter,
  RefreshCw,
  CheckCircle2,
  Clock,
  Truck,
  MapPin,
  Phone,
  AlertCircle,
  XCircle,
  Eye,
  Key,
  DollarSign,
  User,
  Store,
  ChevronRight,
  History,
  X,
  Download,
} from "lucide-react";
import apiClient from "../api/apiClient";
import { io } from "socket.io-client";
import { haversineKm, estimateEtaMins } from "../utils/geo";
import { downloadAdminInvoicePdf } from "../utils/invoiceDownload";

interface OrderItem {
  productId: string;
  name: string;
  price: number;
  quantity: number;
  variant?: string;
  imageUrl?: string;
  foodType?: "VEG" | "NON_VEG";
}

interface OrderData {
  _id?: string;
  orderId: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  shopId: string;
  shopName: string;
  items: OrderItem[];
  pricing: {
    subtotal: number;
    deliveryFee: number;
    packagingFee: number;
    discount?: number;
    tax: number;
    total: number;
  };
  deliveryAddress: {
    street: string;
    landmark?: string;
    city: string;
    pincode: string;
    coordinates?: number[];
    phone: string;
  };
  status: string;
  deliveryInfo: {
    deliveryModel: "SHOP_DELIVERY" | "INISHA_DELIVERY";
    partnerName?: string;
    partnerPhone?: string;
    partnerVehicle?: string;
    pickupOtp?: string;
    deliveryOtp?: string;
  };
  paymentMethod: "COD" | "ONLINE" | "UPI" | "WALLET";
  paymentStatus: "PENDING" | "UNDER_REVIEW" | "COMPLETED" | "SUCCESS" | "FAILED" | "REFUNDED";
  orderNotes?: string;
  cancelledReason?: string;
  statusHistory?: {
    status: string;
    timestamp?: string;
    by?: { role?: string; id?: string; name?: string };
    note?: string;
  }[];
  createdAt: string;
}

const STATUS_TABS = [
  { id: "ALL", label: "All Orders", group: [] as string[] },
  { id: "PLACED", label: "Placed", group: ["PLACED", "AWAITING_APPROVAL", "PENDING_ADMIN_APPROVAL", "PENDING"] },
  { id: "SHOP_ACCEPTED", label: "Shop Accepted", group: ["SHOP_ACCEPTED", "ACCEPTED"] },
  { id: "PREPARING", label: "Preparing", group: ["PREPARING"] },
  { id: "READY_FOR_PICKUP", label: "Ready", group: ["READY_FOR_PICKUP", "PACKED"] },
  { id: "ADMIN_APPROVED", label: "Admin Approved", group: ["ADMIN_APPROVED", "APPROVED"] },
  { id: "RIDER_ASSIGNED", label: "Rider Assigned", group: ["RIDER_ASSIGNED", "ASSIGNED", "RIDER_ACCEPTED"] },
  { id: "OUT_FOR_DELIVERY", label: "Out For Delivery", group: ["PICKED_UP", "OUT_FOR_DELIVERY"] },
  { id: "DELIVERED", label: "Delivered", group: ["DELIVERED"] },
  { id: "CANCELLED", label: "Cancelled", group: ["CANCELLED", "REJECTED"] },
];

export default function MarketplaceOrdersPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<OrderData[]>([]);
  const [deliveryPartners, setDeliveryPartners] = useState<any[]>([]);
  const [selectedDriverId, setSelectedDriverId] = useState("");
  const [promisedDeliveryTime, setPromisedDeliveryTime] = useState("");
  const [assigningDriver, setAssigningDriver] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedStatus, setSelectedStatus] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedOrder, setSelectedOrder] = useState<OrderData | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [toastMessage, setToastMessage] = useState("");
  const [errorToast, setErrorToast] = useState("");
  const [overrideModal, setOverrideModal] = useState<{ orderId: string; targetStatus: string } | null>(null);
  const [overrideReason, setOverrideReason] = useState("");
  const [overrideCashCollected, setOverrideCashCollected] = useState(true);

  useEffect(() => {
    if (router.isReady && typeof router.query.search === "string" && router.query.search.trim()) {
      setSearchQuery(router.query.search.trim());
    }
  }, [router.isReady, router.query.search]);

  const showToastMsg = (msg: string, isError = false) => {
    if (isError) {
      setErrorToast(msg);
      setTimeout(() => setErrorToast(""), 4500);
    } else {
      setToastMessage(msg);
      setTimeout(() => setToastMessage(""), 4500);
    }
  };

  const fetchOrders = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      // Fetch recent marketplace orders and delivery fleet
      const [res, fleetRes] = await Promise.all([
        apiClient.get("/admin/orders").catch(() => {
          return apiClient.get("/orders/shop/all?status=ALL").catch(() => ({ data: { success: true, orders: [] } }));
        }),
        apiClient.get("/admin/delivery-partners").catch(() => ({ data: { success: true, partners: [] } })),
      ]);

      if (res.data?.success && Array.isArray(res.data?.orders)) {
        setOrders(res.data.orders);
        if (selectedOrder) {
          const refreshed = res.data.orders.find(
            (o: any) => o.orderId === selectedOrder.orderId || o._id === selectedOrder._id
          );
          if (refreshed) setSelectedOrder(refreshed);
        }
      }
      const partnersList = fleetRes.data?.partners || fleetRes.data?.deliveryPartners || [];
      if (Array.isArray(partnersList)) {
        setDeliveryPartners(
          partnersList.filter((p: any) => p.isVerified !== false && !p.isBlocked)
        );
      }
    } catch (err: any) {
      console.error("Failed to fetch orders:", err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const handleApproveOrder = async (orderId: string) => {
    try {
      setUpdatingStatus(true);
      const res = await apiClient.put(`/orders/${orderId}/approve`);
      if (res.data?.success) {
        const nextStatus = res.data?.order?.status || "ADMIN_APPROVED";
        setOrders((prev) =>
          prev.map((o) =>
            o.orderId === orderId || o._id === orderId ? { ...o, status: nextStatus } : o
          )
        );
        if (selectedOrder && (selectedOrder.orderId === orderId || selectedOrder._id === orderId)) {
          setSelectedOrder((prev) => (prev ? { ...prev, status: nextStatus } : null));
        }
        setToastMessage(`Order approved (${nextStatus})! You can now assign a delivery rider.`);
      }
      setTimeout(() => setToastMessage(""), 4000);
    } catch (err: any) {
      alert("Failed to approve order: " + (err.response?.data?.message || err.message));
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleRejectOrder = async (orderId: string) => {
    if (!window.confirm("Are you sure you want to reject this order?")) return;
    try {
      setUpdatingStatus(true);
      await apiClient.put(`/orders/${orderId}/status`, {
        status: "CANCELLED",
        cancelledReason: "Rejected by Super Admin",
      });
      setOrders((prev) =>
        prev.map((o) =>
          o.orderId === orderId || o._id === orderId ? { ...o, status: "CANCELLED" } : o
        )
      );
      if (selectedOrder && (selectedOrder.orderId === orderId || selectedOrder._id === orderId)) {
        setSelectedOrder((prev) => (prev ? { ...prev, status: "CANCELLED" } : null));
      }
      setToastMessage(`Order cancelled.`);
      setTimeout(() => setToastMessage(""), 4000);
    } catch (err: any) {
      alert("Failed to cancel order: " + (err.response?.data?.message || err.message));
    } finally {
      setUpdatingStatus(false);
    }
  };

  const [riderDispatchReason, setRiderDispatchReason] = useState("");
  const [allowRiderOverride, setAllowRiderOverride] = useState(false);

  const handleAssignDriver = async (orderId: string) => {
    const partner = deliveryPartners.find((p) => (p.partnerId || p._id) === selectedDriverId);
    if (!partner) return;
    const isReassign = Boolean(selectedOrder?.deliveryInfo?.partnerName);
    const needsOverride = !partner.isOnline || Boolean(partner.atCapacity);
    if (needsOverride && (!allowRiderOverride || riderDispatchReason.trim().length < 3)) {
      alert("Override for offline/at-capacity rider requires checking override and entering a reason (min 3 chars).");
      return;
    }
    if (isReassign && riderDispatchReason.trim().length < 3) {
      alert("Reassigning requires a reason (min 3 chars).");
      return;
    }

    try {
      setAssigningDriver(true);
      const res = await apiClient.post(`/orders/${orderId}/assign-partner`, {
        partnerId: partner.partnerId || partner._id,
        partnerPhone: partner.phone,
        reassign: isReassign,
        allowOverride: needsOverride && allowRiderOverride,
        reason: riderDispatchReason.trim() || undefined,
        ...(promisedDeliveryTime.trim() ? { promisedDeliveryTime: promisedDeliveryTime.trim() } : {}),
      });
      setPromisedDeliveryTime("");
      setRiderDispatchReason("");
      setAllowRiderOverride(false);

      const updatedStatus = res.data?.order?.status || "RIDER_ASSIGNED";
      const updatedDeliveryInfo = res.data?.order?.deliveryInfo || {
        ...selectedOrder?.deliveryInfo,
        partnerId: partner.partnerId,
        partnerName: partner.name,
        partnerPhone: partner.phone,
        partnerVehicle: `${partner.vehicleType || "Bike"} (${partner.vehicleNumber || ""})`,
      };

      setOrders((prev) =>
        prev.map((o) =>
          o.orderId === orderId || o._id === orderId
            ? {
                ...o,
                status: updatedStatus,
                deliveryInfo: updatedDeliveryInfo as any,
              }
            : o
        )
      );

      if (selectedOrder && (selectedOrder.orderId === orderId || selectedOrder._id === orderId)) {
        setSelectedOrder((prev) =>
          prev
            ? {
                ...prev,
                status: updatedStatus,
                deliveryInfo: updatedDeliveryInfo as any,
              }
            : null
        );
      }
      setSelectedDriverId("");
      setToastMessage(`Assigned driver ${partner.name} to order #${orderId}`);
      setTimeout(() => setToastMessage(""), 4000);
      await fetchOrders(true);
    } catch (err: any) {
      alert("Failed to assign driver: " + (err.response?.data?.message || err.message));
    } finally {
      setAssigningDriver(false);
    }
  };

  const handleUnassignDriver = async (orderId: string) => {
    const reason = window.prompt("Enter reason to unassign rider (min 3 chars):");
    if (!reason || reason.trim().length < 3) return;
    try {
      setAssigningDriver(true);
      await apiClient.post(`/orders/${orderId}/unassign-partner`, { reason: reason.trim() });
      setToastMessage(`Rider unassigned from order #${orderId}.`);
      setTimeout(() => setToastMessage(""), 4000);
      await fetchOrders(true);
    } catch (err: any) {
      alert("Failed to unassign rider: " + (err.response?.data?.message || err.message));
    } finally {
      setAssigningDriver(false);
    }
  };

  useEffect(() => {
    fetchOrders(false);
    const interval = setInterval(() => fetchOrders(true), 5000);

    let socket: any = null;
    try {
      const socketUrl = process.env.NEXT_PUBLIC_SOCKET_URL || "https://multiserviceapp-4pdw.onrender.com";
      const token = typeof window !== "undefined" ? localStorage.getItem("admin_token") || "" : "";
      socket = io(socketUrl, {
        auth: { token },
        transports: ["websocket", "polling"],
      });
      socket.on("admin:order:new", () => fetchOrders(true));
      socket.on("admin:order:status", () => fetchOrders(true));
      socket.on("order:status_update", () => fetchOrders(true));
      socket.on("order:status-changed", () => fetchOrders(true));
    } catch {}

    return () => {
      clearInterval(interval);
      socket?.disconnect();
    };
  }, []);

  const handleStatusChange = async (orderId: string, newStatus: string) => {
    try {
      setUpdatingStatus(true);
      await apiClient.put(`/orders/${orderId}/status`, { status: newStatus });
      setOrders((prev) =>
        prev.map((o) => (o.orderId === orderId ? { ...o, status: newStatus as any } : o))
      );
      if (selectedOrder && selectedOrder.orderId === orderId) {
        setSelectedOrder((prev) => (prev ? { ...prev, status: newStatus as any } : null));
      }
      setToastMessage(`Order ${orderId} marked as ${newStatus}`);
      setTimeout(() => setToastMessage(""), 4000);
    } catch (err: any) {
      alert("Failed to update order status: " + (err.response?.data?.message || err.message));
    } finally {
      setUpdatingStatus(false);
    }
  };

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      const tabDef = STATUS_TABS.find((t) => t.id === selectedStatus);
      const matchesStatus =
        selectedStatus === "ALL"
          ? true
          : tabDef?.group.includes((o.status || "").toUpperCase()) ?? o.status === selectedStatus;

      const q = searchQuery.toLowerCase().trim();
      const itemNames = (o.items || []).map((it) => it.name || "").join(" ").toLowerCase();
      const matchesSearch =
        !q ||
        o.orderNumber?.toLowerCase().includes(q) ||
        o.orderId?.toLowerCase().includes(q) ||
        o.customerName?.toLowerCase().includes(q) ||
        o.customerPhone?.includes(q) ||
        o.shopName?.toLowerCase().includes(q) ||
        itemNames.includes(q) ||
        (o.deliveryInfo?.partnerName || "").toLowerCase().includes(q);

      return matchesStatus && matchesSearch;
    });
  }, [orders, selectedStatus, searchQuery]);

  const handleConfirmForceOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideModal) return;
    if (overrideReason.trim().length < 3) {
      showToastMsg("Please enter a reason (min 3 characters).", true);
      return;
    }
    try {
      setUpdatingStatus(true);
      await apiClient.put(`/orders/${overrideModal.orderId}/status`, {
        status: overrideModal.targetStatus,
        force: true,
        reason: overrideReason.trim(),
        cashCollected: overrideModal.targetStatus === "DELIVERED" ? overrideCashCollected : undefined,
      });
      showToastMsg(`Order status forced to ${overrideModal.targetStatus}.`);
      setOverrideModal(null);
      setOverrideReason("");
      await fetchOrders(true);
    } catch (err: any) {
      showToastMsg(err.response?.data?.message || "Override failed.", true);
    } finally {
      setUpdatingStatus(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "AWAITING_APPROVAL":
      case "PENDING_ADMIN_APPROVAL":
        return "bg-amber-100 text-amber-800 border-amber-300 font-bold";
      case "APPROVED":
        return "bg-blue-100 text-blue-800 border-blue-300 font-bold";
      case "ASSIGNED":
        return "bg-purple-100 text-purple-800 border-purple-300 font-bold";
      case "PENDING":
        return "bg-amber-50 text-amber-700 border-amber-200";
      case "ACCEPTED":
        return "bg-blue-50 text-blue-700 border-blue-200";
      case "PREPARING":
        return "bg-purple-50 text-purple-700 border-purple-200";
      case "READY_FOR_PICKUP":
        return "bg-indigo-50 text-indigo-700 border-indigo-200";
      case "OUT_FOR_DELIVERY":
        return "bg-cyan-50 text-cyan-700 border-cyan-200";
      case "DELIVERED":
        return "bg-emerald-50 text-emerald-700 border-emerald-200";
      case "CANCELLED":
        return "bg-rose-50 text-rose-700 border-rose-200";
      default:
        return "bg-slate-100 text-slate-700 border-slate-200";
    }
  };

  return (
    <>
      <Head>
        <title>Marketplace Orders | Inisha Super Admin</title>
      </Head>

      <div className="p-6 max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-red-50 text-red-600 rounded-xl">
              <ShoppingBag className="w-7 h-7" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-slate-900">
                Marketplace Orders & Live Tracking
              </h1>
              <p className="text-sm text-slate-500">
                Real-time tracking of food, grocery, electronics & retail shop orders with OTP audit.
              </p>
            </div>
          </div>

          <button
            onClick={() => fetchOrders(false)}
            disabled={loading}
            className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl flex items-center gap-2 transition w-fit"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            Refresh Orders
          </button>
        </div>

        {/* Toasts */}
        {toastMessage && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            <span className="font-medium">{toastMessage}</span>
          </div>
        )}
        {errorToast && (
          <div className="p-4 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl flex items-center gap-3">
            <AlertCircle className="w-5 h-5 text-rose-600" />
            <span className="font-medium">{errorToast}</span>
          </div>
        )}

        {/* Search & Status Bar */}
        <div className="space-y-4">
          <div className="relative">
            <Search className="w-5 h-5 absolute left-3.5 top-3.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search by Order ID, customer phone, name, item, rider, or shop name..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-3 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-500 shadow-sm"
            />
          </div>

          {/* Status Tabs with Real Counts */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
            {STATUS_TABS.map((tab) => {
              const count =
                tab.id === "ALL"
                  ? orders.length
                  : orders.filter((o) => tab.group.includes((o.status || "").toUpperCase())).length;
              return (
                <button
                  key={tab.id}
                  onClick={() => setSelectedStatus(tab.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 ${
                    selectedStatus === tab.id
                      ? "bg-red-600 text-white shadow-sm"
                      : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                      selectedStatus === tab.id ? "bg-white/20 text-white" : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Orders List & Detail View */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Orders Table */}
          <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-4 border-b border-slate-100 font-bold text-slate-800 flex items-center justify-between">
              <span>Orders ({filteredOrders.length})</span>
              <span className="text-xs font-normal text-slate-400">Tap order to inspect details</span>
            </div>

            <div className="divide-y divide-slate-100 max-h-[700px] overflow-y-auto">
              {loading ? (
                <div className="text-center py-12 text-slate-400">
                  <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-red-500" />
                  Loading customer orders...
                </div>
              ) : filteredOrders.length === 0 ? (
                <div className="text-center py-12 text-slate-500">
                  No orders found matching filters.
                </div>
              ) : (
                filteredOrders.map((order) => (
                  <div
                    key={order.orderId}
                    onClick={() => setSelectedOrder(order)}
                    className={`p-4 hover:bg-slate-50 transition cursor-pointer flex items-center justify-between ${
                      selectedOrder?.orderId === order.orderId ? "bg-red-50/40 border-l-4 border-red-600" : ""
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900 text-sm">
                          {order.orderNumber || order.orderId}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${getStatusBadge(
                            order.status
                          )}`}
                        >
                          {order.status}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <Store className="w-3.5 h-3.5 text-slate-400" />
                        <span className="font-medium text-slate-700">{order.shopName}</span>
                        <span>•</span>
                        <span>{order.items?.length || 1} items</span>
                      </div>

                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <User className="w-3.5 h-3.5 text-slate-400" />
                        <span>{order.customerName}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (order.customerPhone) {
                              router.push(`/users?phone=${encodeURIComponent(order.customerPhone)}`);
                            }
                          }}
                          className="text-red-600 font-bold hover:underline"
                          title="View full order history for this phone number"
                        >
                          ({order.customerPhone})
                        </button>
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="font-bold text-slate-900 text-sm">
                        ₹{order.pricing?.total || 0}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {order.paymentMethod} • {order.paymentStatus}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-1">
                        {order.createdAt ? new Date(order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : "Recently"}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Selected Order Detail Panel */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-6 h-fit sticky top-6">
            {selectedOrder ? (
              <>
                <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">
                      {selectedOrder.orderNumber || selectedOrder.orderId}
                    </h2>
                    <span className="text-xs text-slate-400">
                      ID: {selectedOrder.orderId}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() =>
                        downloadAdminInvoicePdf(
                          "ORDER",
                          selectedOrder._id || selectedOrder.orderId,
                          selectedOrder.orderNumber || selectedOrder.orderId
                        ).catch((err) => alert(err?.message || "Failed to download PDF invoice"))
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      PDF Invoice
                    </button>
                    <span
                      className={`px-3 py-1 rounded-full text-xs font-bold border ${getStatusBadge(
                        selectedOrder.status
                      )}`}
                    >
                      {selectedOrder.status}
                    </span>
                  </div>
                </div>

                {/* Admin Approval Decision Box */}
                {["PLACED", "AWAITING_APPROVAL", "PENDING_ADMIN_APPROVAL", "PENDING", "SHOP_ACCEPTED", "READY_FOR_PICKUP"].includes(selectedOrder.status) && (
                  <div className="p-4 bg-amber-50 rounded-xl border border-amber-200 space-y-3">
                    <div className="flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-600" />
                      <span className="text-xs font-bold text-amber-900">Admin Dispatch Confirmation</span>
                    </div>
                    <p className="text-xs text-amber-700">
                      Approve this order to release it for verified delivery rider assignment.
                    </p>
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleApproveOrder(selectedOrder.orderId)}
                        disabled={updatingStatus}
                        className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition shadow-sm"
                      >
                        ✓ Approve Order
                      </button>
                      <button
                        onClick={() => handleRejectOrder(selectedOrder.orderId)}
                        disabled={updatingStatus}
                        className="px-3 py-2 bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 rounded-lg text-xs font-bold transition"
                      >
                        ✕ Reject
                      </button>
                    </div>
                  </div>
                )}

                {/* Delivery Driver Assignment (Verified Online Riders ONLY) */}
                <div className="space-y-2 p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-700 uppercase flex items-center gap-1.5">
                      <Truck className="w-3.5 h-3.5 text-blue-600" />
                      Delivery Rider ({deliveryPartners.length} Online)
                    </label>
                    {selectedOrder.deliveryInfo?.partnerName ? (
                      <span className="text-[11px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                        Assigned
                      </span>
                    ) : (
                      <span className="text-[11px] font-bold text-slate-500 bg-slate-200/70 px-2 py-0.5 rounded-full">
                        Unassigned
                      </span>
                    )}
                  </div>

                  {selectedOrder.deliveryInfo?.partnerName ? (
                    <div className="text-xs bg-white p-2.5 rounded-lg border border-slate-200 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-800">{selectedOrder.deliveryInfo.partnerName}</div>
                        <div className="text-slate-500">{selectedOrder.deliveryInfo.partnerPhone} • {selectedOrder.deliveryInfo.partnerVehicle}</div>
                      </div>
                      <button
                        onClick={() => handleUnassignDriver(selectedOrder.orderId)}
                        disabled={assigningDriver}
                        className="px-2 py-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[10px]"
                      >
                        Unassign
                      </button>
                    </div>
                  ) : null}

                  {deliveryPartners.length === 0 ? (
                    <div className="text-xs text-amber-800 bg-amber-50 border border-dashed border-amber-300 rounded-lg p-3 text-center font-medium space-y-1.5">
                      <div>No partner of this type/category yet — onboard one</div>
                      <a href="/fleet" className="inline-block px-3 py-1 bg-red-600 text-white rounded font-bold text-[11px]">
                        Onboard Delivery Rider
                      </a>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex gap-2">
                        <select
                          value={selectedDriverId}
                          onChange={(e) => setSelectedDriverId(e.target.value)}
                          className="flex-1 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                        >
                          <option value="">-- Choose Delivery Rider --</option>
                          {deliveryPartners.map((p: any) => {
                            const dropCoords = selectedOrder.deliveryAddress?.coordinates;
                            const riderCoords = p.hasRecentLocation ? p.currentLocation?.coordinates : null;
                            const distKm =
                              Array.isArray(dropCoords) && dropCoords.length === 2 && Array.isArray(riderCoords) && riderCoords.length === 2
                                ? haversineKm(Number(riderCoords[1]), Number(riderCoords[0]), Number(dropCoords[1]), Number(dropCoords[0]))
                                : null;
                            const eta = estimateEtaMins(distKm);
                            const distSuffix = distKm !== null ? ` • ${distKm} km (~${eta} min)` : " • GPS unavailable";
                            const loadText = ` [${p.activeJobCount ?? 0}/${p.maxActiveJobs ?? 3}]`;
                            const stateTag = !p.isOnline ? " [OFFLINE]" : p.atCapacity ? " [AT CAPACITY]" : "";
                            const isDisabled = (!p.isOnline || Boolean(p.atCapacity)) && !allowRiderOverride;
                            return (
                              <option
                                key={p.partnerId || p._id}
                                value={p.partnerId || p._id}
                                disabled={isDisabled}
                              >
                                {p.name} ({p.vehicleType || "Bike"} - {p.phone}){loadText}{distSuffix}{stateTag}
                              </option>
                            );
                          })}
                        </select>
                        <button
                          disabled={!selectedDriverId || assigningDriver}
                          onClick={() => handleAssignDriver(selectedOrder.orderId)}
                          className="px-3 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-bold hover:bg-blue-700 disabled:opacity-50 transition"
                        >
                          {assigningDriver ? "..." : selectedOrder.deliveryInfo?.partnerName ? "Reassign" : "Assign"}
                        </button>
                      </div>
                      <label className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={allowRiderOverride}
                          onChange={(e) => setAllowRiderOverride(e.target.checked)}
                        />
                        Override offline / at-capacity check (requires reason)
                      </label>
                      {(allowRiderOverride || Boolean(selectedOrder.deliveryInfo?.partnerName)) && (
                        <input
                          type="text"
                          value={riderDispatchReason}
                          onChange={(e) => setRiderDispatchReason(e.target.value)}
                          placeholder="Reason for reassign / override (min 3 chars)"
                          className="w-full bg-amber-50/40 border border-amber-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-700"
                        />
                      )}
                      <input
                        type="text"
                        value={promisedDeliveryTime}
                        onChange={(e) => setPromisedDeliveryTime(e.target.value)}
                        placeholder="Optional promised delivery ETA (e.g. 25-30 mins)"
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700"
                      />
                    </div>
                  )}
                </div>

                {/* Status Transitions */}
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-600 uppercase">
                    Update / Override Order Status
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => handleStatusChange(selectedOrder.orderId, "SHOP_ACCEPTED")}
                      className="px-3 py-2 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-lg text-xs font-bold transition"
                    >
                      Shop Accepted
                    </button>
                    <button
                      onClick={() => handleStatusChange(selectedOrder.orderId, "PREPARING")}
                      className="px-3 py-2 bg-purple-50 text-purple-700 hover:bg-purple-100 rounded-lg text-xs font-bold transition"
                    >
                      Preparing
                    </button>
                    <button
                      onClick={() => handleStatusChange(selectedOrder.orderId, "READY_FOR_PICKUP")}
                      className="px-3 py-2 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg text-xs font-bold transition"
                    >
                      Ready for Pickup
                    </button>
                    <button
                      onClick={() => handleStatusChange(selectedOrder.orderId, "OUT_FOR_DELIVERY")}
                      className="px-3 py-2 bg-cyan-50 text-cyan-700 hover:bg-cyan-100 rounded-lg text-xs font-bold transition"
                    >
                      Out For Delivery
                    </button>
                    <button
                      onClick={() => {
                        setOverrideReason("");
                        setOverrideCashCollected(true);
                        setOverrideModal({ orderId: selectedOrder.orderId, targetStatus: "DELIVERED" });
                      }}
                      className="px-3 py-2 bg-emerald-600 text-white hover:bg-emerald-700 rounded-lg text-xs font-bold transition"
                    >
                      Force Delivered
                    </button>
                    <button
                      onClick={() => {
                        setOverrideReason("");
                        setOverrideModal({ orderId: selectedOrder.orderId, targetStatus: "CANCELLED" });
                      }}
                      className="px-3 py-2 bg-rose-600 text-white hover:bg-rose-700 rounded-lg text-xs font-bold transition"
                    >
                      Force Cancel
                    </button>
                  </div>
                </div>

                {/* Security OTP Audit Box */}
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                  <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5 uppercase">
                    <Key className="w-4 h-4 text-amber-500" />
                    Security OTP Verification Codes
                  </div>
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <div className="text-[10px] text-slate-400 uppercase font-semibold">Store Pickup OTP</div>
                      <div className="font-mono text-base font-bold text-slate-800">
                        {selectedOrder.deliveryInfo?.pickupOtp || "—"}
                      </div>
                    </div>
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200">
                      <div className="text-[10px] text-slate-400 uppercase font-semibold">Customer Delivery OTP</div>
                      <div className="font-mono text-base font-bold text-emerald-600">
                        {selectedOrder.deliveryInfo?.deliveryOtp || "—"}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Stored Order Audit Timeline */}
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                  <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5 uppercase">
                    <History className="w-4 h-4 text-red-600" />
                    Order Status Timeline
                  </div>
                  {selectedOrder.statusHistory && selectedOrder.statusHistory.length > 0 ? (
                    <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                      {selectedOrder.statusHistory.map((h, i) => (
                        <div key={i} className="bg-white border border-slate-200 rounded-lg p-2 text-xs">
                          <div className="flex justify-between items-center">
                            <span className="font-bold text-slate-900">{h.status}</span>
                            {h.timestamp && (
                              <span className="text-[10px] font-mono text-slate-400">
                                {new Date(h.timestamp).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                              </span>
                            )}
                          </div>
                          {h.note && <div className="text-[11px] text-slate-600 mt-0.5">{h.note}</div>}
                          {h.by && (
                            <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                              by {h.by.name || h.by.role || "System"}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-slate-400 italic">No status history recorded yet.</div>
                  )}
                </div>

                {/* Items Breakdown */}
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-600 uppercase">Ordered Items</div>
                  <div className="divide-y divide-slate-100 border border-slate-100 rounded-xl overflow-hidden">
                    {selectedOrder.items?.map((item, idx) => (
                      <div key={idx} className="p-2.5 flex items-center justify-between text-xs">
                        <div>
                          <div className="font-semibold text-slate-800">
                            {item.quantity}x {item.name}
                          </div>
                          {item.variant && <div className="text-slate-400 text-[11px]">{item.variant}</div>}
                        </div>
                        <div className="font-bold text-slate-700">₹{item.price * item.quantity}</div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Pricing Summary */}
                <div className="p-3 bg-slate-50 rounded-xl space-y-1 text-xs">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal</span>
                    <span>₹{selectedOrder.pricing?.subtotal || 0}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Delivery Fee</span>
                    <span>₹{selectedOrder.pricing?.deliveryFee || 0}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Packaging / Gift Fee</span>
                    <span>₹{selectedOrder.pricing?.packagingFee || 0}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>GST (5%)</span>
                    <span>₹{selectedOrder.pricing?.tax || 0}</span>
                  </div>
                  {Number(selectedOrder.pricing?.discount || 0) > 0 && (
                    <div className="flex justify-between text-emerald-700 font-semibold">
                      <span>Coupon Discount</span>
                      <span>-₹{selectedOrder.pricing?.discount || 0}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-bold text-slate-900 border-t border-slate-200 pt-1 text-sm">
                    <span>Total Amount</span>
                    <span>₹{selectedOrder.pricing?.total || 0}</span>
                  </div>
                </div>

                {/* Customer & Delivery Address */}
                <div className="space-y-1 text-xs text-slate-600">
                  <div className="font-bold text-slate-800 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-red-500" />
                    Delivery Destination
                  </div>
                  <div>{selectedOrder.deliveryAddress?.street}</div>
                  <div>
                    {selectedOrder.deliveryAddress?.city} - {selectedOrder.deliveryAddress?.pincode}
                  </div>
                  <div className="flex items-center gap-1 font-semibold text-slate-800 pt-1">
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    {selectedOrder.deliveryAddress?.phone || selectedOrder.customerPhone}
                  </div>
                </div>
              </>
            ) : (
              <div className="text-center py-16 text-slate-400 space-y-2">
                <ShoppingBag className="w-12 h-12 mx-auto text-slate-300 stroke-[1.5]" />
                <p className="font-medium text-sm">Select an order from the list</p>
                <p className="text-xs text-slate-400">View real-time item details, delivery OTPs, and status transitions</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Force Override Reason Modal */}
      {overrideModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmForceOverride}
            className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-bold text-base text-slate-900">
                  Force Order Status: {overrideModal.targetStatus}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Mandatory audit reason will be logged in Order Status Timeline.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOverrideModal(null)}
                className="p-1.5 rounded-lg bg-slate-100 text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {overrideModal.targetStatus === "DELIVERED" && !selectedOrder?.deliveryInfo?.partnerName && (
              <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-900 font-semibold">
                Warning: No Delivery Rider is assigned to this order yet. Prefer assigning a Rider first so the Rider completes delivery with Customer OTP, unless overriding manually.
              </div>
            )}

            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                Mandatory Audit Reason *
              </label>
              <textarea
                required
                rows={3}
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder="Reason for force override (min 3 characters)"
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-red-500"
              />
            </div>

            {overrideModal.targetStatus === "DELIVERED" && (
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 bg-slate-50 p-3 rounded-xl border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={overrideCashCollected}
                  onChange={(e) => setOverrideCashCollected(e.target.checked)}
                />
                <span>Confirm COD cash collected / payment settled</span>
              </label>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setOverrideModal(null)}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={updatingStatus || overrideReason.trim().length < 3}
                className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-bold rounded-xl text-xs"
              >
                {updatingStatus ? "Updating..." : "Apply Override"}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
