import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  DollarSign,
  Briefcase,
  Users,
  Hammer,
  TrendingUp,
  RefreshCw,
  Clock,
  CheckCircle2,
  AlertCircle,
  XCircle,
  Inbox,
  ShoppingBag,
  Utensils,
  ShoppingCart,
  Scissors,
  Smartphone,
  Wrench,
  Store,
  Package,
  Layers,
  Tag,
  ChevronRight,
  Star,
} from "lucide-react";
import { apiClient } from "../api/apiClient";

interface LiveBooking {
  id: string;
  bookingId: string;
  customerName: string;
  customerPhone?: string;
  serviceTitle: string;
  partnerName?: string | null;
  partnerId?: string | null;
  amount: number;
  status: string;
  createdAt: string | number;
}

interface ShopSummaryItem {
  shopId: string;
  name: string;
  category: string;
  vertical: string;
  city?: string;
  isOpen: boolean;
  isActive: boolean;
  isApproved: boolean;
  isBlocked: boolean;
  kycStatus: string;
  totalOrders: number;
  rating: number;
}

interface AnalyticsData {
  totalUsers: number;
  totalCustomers: number;
  verifiedUsers: number;
  totalGMV: number;
  platformEarnings: number;
  activePartnersCount: number;
  totalPartnersCount: number;
  shopsBreakdown?: {
    totalShops: number;
    approvedShops: number;
    openShops: number;
    pendingKycShops: number;
    blockedShops: number;
    foodShops: number;
    groceryShops: number;
    storeShops: number;
  };
  catalogBreakdown?: {
    totalProducts: number;
    inStockProducts: number;
    totalCategories: number;
    totalServices: number;
    activeCoupons: number;
    activeBanners: number;
    activeAds: number;
    openDisputes: number;
    pendingPayouts: number;
  };
  shopsSummary?: ShopSummaryItem[];
  ordersBreakdown: {
    total: number;
    storeTotal: number;
    bookingsTotal: number;
    awaitingApproval: number;
    approvedActive: number;
    delivered: number;
    cancelled: number;
  };
  categoryBreakdown: {
    foodOrders: number;
    groceryOrders: number;
    storeOrders: number;
    beautyParlourBookings: number;
    mobileRepairBookings: number;
    homeServiceBookings: number;
  };
}

export default function AdminDashboard() {
  const [analytics, setAnalytics] = useState<AnalyticsData>({
    totalUsers: 0,
    totalCustomers: 0,
    verifiedUsers: 0,
    totalGMV: 0,
    platformEarnings: 0,
    activePartnersCount: 0,
    totalPartnersCount: 0,
    shopsBreakdown: {
      totalShops: 0,
      approvedShops: 0,
      openShops: 0,
      pendingKycShops: 0,
      blockedShops: 0,
      foodShops: 0,
      groceryShops: 0,
      storeShops: 0,
    },
    catalogBreakdown: {
      totalProducts: 0,
      inStockProducts: 0,
      totalCategories: 0,
      totalServices: 0,
      activeCoupons: 0,
      activeBanners: 0,
      activeAds: 0,
      openDisputes: 0,
      pendingPayouts: 0,
    },
    shopsSummary: [],
    ordersBreakdown: {
      total: 0,
      storeTotal: 0,
      bookingsTotal: 0,
      awaitingApproval: 0,
      approvedActive: 0,
      delivered: 0,
      cancelled: 0,
    },
    categoryBreakdown: {
      foodOrders: 0,
      groceryOrders: 0,
      storeOrders: 0,
      beautyParlourBookings: 0,
      mobileRepairBookings: 0,
      homeServiceBookings: 0,
    },
  });

  const [bookings, setBookings] = useState<LiveBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState<string>("");
  const [fetchError, setFetchError] = useState<string>("");
  const [socketConnected, setSocketConnected] = useState<boolean>(false);

  // Real-Time MongoDB Aggregations & Live Dispatch Feed Loader
  const fetchDashboardData = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      setFetchError("");

      const [analyticsRes, bookingsRes, ordersRes] = await Promise.allSettled([
        apiClient.get("/admin/analytics"),
        apiClient.get("/admin/bookings"),
        apiClient.get("/admin/orders"),
      ]);

      const errors: string[] = [];
      if (analyticsRes.status === "fulfilled" && analyticsRes.value?.data?.analytics) {
        setAnalytics(analyticsRes.value.data.analytics);
      } else if (analyticsRes.status === "rejected") {
        errors.push(
          analyticsRes.reason?.response?.data?.message ||
            analyticsRes.reason?.message ||
            "Analytics API failed"
        );
      }

      const combinedFeed: LiveBooking[] = [];

      if (ordersRes.status === "fulfilled" && Array.isArray(ordersRes.value?.data?.orders)) {
        ordersRes.value.data.orders.forEach((o: any) => {
          combinedFeed.push({
            id: o._id || o.orderId,
            bookingId: o.orderNumber || o.orderId,
            customerName: o.customerName || "Customer",
            customerPhone: o.customerPhone,
            serviceTitle: `${o.items?.length || 1} Item(s) • ${o.shopName || "Inisha Store"}`,
            partnerName: o.assignedPartner?.name || o.deliveryInfo?.partnerName || null,
            partnerId: o.assignedPartner?.id || o.deliveryInfo?.partnerId || null,
            amount: Number(o.pricing?.total || 0),
            status: (o.status || "PENDING_ADMIN_APPROVAL").toUpperCase(),
            createdAt: o.createdAt || Date.now(),
          });
        });
      } else if (ordersRes.status === "rejected") {
        errors.push(ordersRes.reason?.response?.data?.message || ordersRes.reason?.message || "Orders API failed");
      }

      if (bookingsRes.status === "fulfilled" && Array.isArray(bookingsRes.value?.data?.bookings)) {
        bookingsRes.value.data.bookings
          .filter((b: any) => b.categoryId !== "INSHA_STORE")
          .forEach((b: any) => {
            combinedFeed.push({
              id: b._id || b.id,
              bookingId: b.bookingId || `BK-${String(b._id || b.id).slice(-6).toUpperCase()}`,
              customerName: b.customerName || "Customer",
              customerPhone: b.customerPhone,
              serviceTitle: b.serviceName || b.serviceTitle || "Doorstep Service",
              partnerName: b.assignedPartner?.name || b.providerName || b.partnerName || null,
              partnerId: b.assignedPartner?.id || b.providerId || b.partnerId,
              amount: Number(b.pricing?.finalAmount || b.amount || 0),
              status: (b.status || "PENDING_ADMIN_APPROVAL").toUpperCase(),
              createdAt: b.createdAt || Date.now(),
            });
          });
      } else if (bookingsRes.status === "rejected") {
        errors.push(bookingsRes.reason?.response?.data?.message || bookingsRes.reason?.message || "Bookings API failed");
      }

      combinedFeed.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      setBookings(combinedFeed.slice(0, 30));

      if (errors.length > 0) {
        setFetchError(errors[0]);
      } else {
        setLastSyncTime(new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
      }
    } catch (err: any) {
      setFetchError(err?.response?.data?.message || err?.message || "Failed to load dashboard data.");
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchDashboardData(false);

    // 5-second live polling fallback + authenticated Socket.io room "admins"
    const interval = setInterval(() => {
      fetchDashboardData(true);
    }, 5000);

    let socket: any = null;
    try {
      const ioClient = require("socket.io-client");
      const socketUrl = process.env.NEXT_PUBLIC_SOCKET_URL || "https://multiserviceapp-4pdw.onrender.com";
      const adminToken = typeof window !== "undefined" ? localStorage.getItem("admin_token") || "" : "";
      socket = ioClient.io(socketUrl, {
        auth: { token: adminToken },
        transports: ["websocket", "polling"],
      });
      socket.on("connect", () => setSocketConnected(true));
      socket.on("disconnect", () => setSocketConnected(false));
      socket.on("connect_error", () => setSocketConnected(false));
      socket.on("admin:order:new", () => fetchDashboardData(true));
      socket.on("admin:booking:new", () => fetchDashboardData(true));
      socket.on("admin:notification", () => fetchDashboardData(true));
      socket.on("order:status_update", () => fetchDashboardData(true));
      socket.on("booking:status_update", () => fetchDashboardData(true));
      socket.on("shop:updated", () => fetchDashboardData(true));
      socket.on("catalog_updated", () => fetchDashboardData(true));
      socket.on("coupon:updated", () => fetchDashboardData(true));
      socket.on("settings:updated", () => fetchDashboardData(true));
    } catch {}

    return () => {
      clearInterval(interval);
      socket?.disconnect();
    };
  }, []);

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    await fetchDashboardData(false);
  };

  const stats = [
    {
      name: "Total Revenue (GMV)",
      value: `₹${analytics.totalGMV.toLocaleString("en-IN")}`,
      change: `Platform earnings (15%): ₹${analytics.platformEarnings.toLocaleString("en-IN")}`,
      icon: DollarSign,
      color: "bg-red-50 text-red-600 border-red-200",
    },
    {
      name: "Total Orders & Bookings",
      value: `${analytics.ordersBreakdown.total}`,
      change: `${analytics.ordersBreakdown.awaitingApproval} Awaiting Approval • ${analytics.ordersBreakdown.approvedActive} Active`,
      icon: Briefcase,
      color: "bg-indigo-50 text-indigo-600 border-indigo-200",
    },
    {
      name: "Registered & OTP Users",
      value: `${analytics.totalUsers} Users`,
      change: `${analytics.verifiedUsers} OTP Verified • ${analytics.totalCustomers} Customers`,
      icon: Users,
      color: "bg-cyan-50 text-cyan-600 border-cyan-200",
    },
    {
      name: "Active Fleet & Providers",
      value: `${analytics.activePartnersCount} Online / ${analytics.totalPartnersCount}`,
      change: "Live riders & verified technicians",
      icon: Hammer,
      color: "bg-amber-50 text-amber-600 border-amber-200",
    },
  ];

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "SUCCESS":
      case "COMPLETED":
      case "DELIVERED":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200 whitespace-nowrap">
            <CheckCircle2 size={10} />
            {status}
          </span>
        );
      case "APPROVED":
      case "ASSIGNED":
      case "IN_PROGRESS":
      case "ARRIVED":
      case "EN_ROUTE":
      case "OUT_FOR_DELIVERY":
      case "ACCEPTED":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-indigo-100 text-indigo-800 border border-indigo-200 whitespace-nowrap">
            <Clock size={10} />
            {status.replace(/_/g, " ")}
          </span>
        );
      case "CANCELLED":
      case "REJECTED":
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-red-100 text-red-800 border border-red-200 whitespace-nowrap">
            <XCircle size={10} />
            CANCELLED
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-200 whitespace-nowrap">
            <AlertCircle size={10} />
            AWAITING APPROVAL
          </span>
        );
    }
  };

  return (
    <div className="w-full max-w-7xl mx-auto space-y-6">
      {/* Responsive Page Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 flex items-center gap-2.5">
            <TrendingUp className="text-red-600" size={24} />
            System Overview
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 mt-1 flex items-center gap-2">
            <span>Live real-time production telemetry from MongoDB Atlas</span>
            {lastSyncTime && (
              <span className="text-[11px] text-slate-400 font-mono hidden sm:inline">
                • Synced at {lastSyncTime}
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2.5 self-stretch sm:self-auto">
          <button
            onClick={handleManualRefresh}
            disabled={isRefreshing}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-2 bg-white hover:bg-slate-50 border border-slate-200 px-4 py-2.5 rounded-xl text-xs font-bold text-slate-700 shadow-sm transition"
          >
            <RefreshCw
              size={14}
              className={isRefreshing ? "animate-spin text-red-600" : "text-slate-500"}
            />
            {isRefreshing ? "Syncing..." : "Refresh"}
          </button>
          <div
            className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-black shadow-sm border ${
              fetchError
                ? "bg-red-50 border-red-200 text-red-700"
                : socketConnected
                ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                : "bg-amber-50 border-amber-200 text-amber-700"
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                fetchError
                  ? "bg-red-500"
                  : socketConnected
                  ? "bg-emerald-500 animate-pulse"
                  : "bg-amber-500"
              }`}
            />
            <span>
              {fetchError ? "API Error" : socketConnected ? "Socket Live" : "Polling 5s"}
            </span>
          </div>
        </div>
      </div>

      {fetchError && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
          <div className="flex items-center gap-3 text-red-800">
            <AlertCircle size={18} className="shrink-0 text-red-600" />
            <div>
              <p className="text-xs font-black uppercase tracking-wider">Dashboard Telemetry Failed</p>
              <p className="text-xs font-semibold mt-0.5">{fetchError}</p>
            </div>
          </div>
          <button
            onClick={handleManualRefresh}
            className="inline-flex items-center gap-1.5 bg-red-600 hover:bg-red-700 text-white text-xs font-black px-4 py-2 rounded-xl transition shrink-0"
          >
            <RefreshCw size={13} /> Retry
          </button>
        </div>
      )}

      {/* KPI Cards Grid with Skeleton Loader */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
        {loading
          ? Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-5 shadow-sm animate-pulse space-y-4"
              >
                <div className="flex justify-between items-center">
                  <div className="h-3 w-24 bg-slate-100 rounded" />
                  <div className="w-9 h-9 bg-slate-100 rounded-xl" />
                </div>
                <div className="h-7 w-32 bg-slate-100 rounded" />
                <div className="h-2.5 w-40 bg-slate-100 rounded" />
              </div>
            ))
          : stats.map((stat) => {
              const Icon = stat.icon;
              return (
                <div
                  key={stat.name}
                  className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-5 shadow-sm flex flex-col justify-between hover:border-slate-300 transition"
                >
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                      {stat.name}
                    </span>
                    <div className={`p-2.5 rounded-xl border ${stat.color}`}>
                      <Icon size={18} />
                    </div>
                  </div>
                  <div>
                    <div className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                      {stat.value}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 font-medium">{stat.change}</div>
                  </div>
                </div>
              );
            })}
      </div>

      {/* Live Stores, Catalog & Operations Pulse Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
        <Link
          href="/shops"
          className="bg-white border border-slate-200 hover:border-red-300 rounded-2xl p-4 shadow-sm transition group block"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black text-slate-500 uppercase tracking-wider">
              Live Stores & Shops
            </span>
            <Store size={18} className="text-red-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-2">
            {analytics.shopsBreakdown?.totalShops ?? 0} Stores
          </div>
          <div className="text-[11px] text-slate-500 mt-1 flex items-center justify-between">
            <span>
              {analytics.shopsBreakdown?.openShops ?? 0} Open • {analytics.shopsBreakdown?.pendingKycShops ?? 0} Pending KYC
            </span>
            <ChevronRight size={14} className="text-slate-400 group-hover:text-red-600" />
          </div>
        </Link>

        <Link
          href="/products"
          className="bg-white border border-slate-200 hover:border-red-300 rounded-2xl p-4 shadow-sm transition group block"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black text-slate-500 uppercase tracking-wider">
              Products & Inventory
            </span>
            <Package size={18} className="text-orange-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-2">
            {analytics.catalogBreakdown?.totalProducts ?? 0} Items
          </div>
          <div className="text-[11px] text-slate-500 mt-1 flex items-center justify-between">
            <span>{analytics.catalogBreakdown?.inStockProducts ?? 0} In Stock Live</span>
            <ChevronRight size={14} className="text-slate-400 group-hover:text-red-600" />
          </div>
        </Link>

        <Link
          href="/categories"
          className="bg-white border border-slate-200 hover:border-red-300 rounded-2xl p-4 shadow-sm transition group block"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black text-slate-500 uppercase tracking-wider">
              Categories & Services
            </span>
            <Layers size={18} className="text-indigo-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-2">
            {analytics.catalogBreakdown?.totalCategories ?? 0} Cats • {analytics.catalogBreakdown?.totalServices ?? 0} Svcs
          </div>
          <div className="text-[11px] text-slate-500 mt-1 flex items-center justify-between">
            <span>Synced with mobile catalog</span>
            <ChevronRight size={14} className="text-slate-400 group-hover:text-red-600" />
          </div>
        </Link>

        <Link
          href="/coupons"
          className="bg-white border border-slate-200 hover:border-red-300 rounded-2xl p-4 shadow-sm transition group block"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black text-slate-500 uppercase tracking-wider">
              Promos & Action Queue
            </span>
            <Tag size={18} className="text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-2">
            {analytics.catalogBreakdown?.activeCoupons ?? 0} Coupons • {(analytics.catalogBreakdown?.activeBanners ?? 0) + (analytics.catalogBreakdown?.activeAds ?? 0)} Ads
          </div>
          <div className="text-[11px] text-slate-500 mt-1 flex items-center justify-between">
            <span>
              {analytics.catalogBreakdown?.pendingPayouts ?? 0} Payouts • {analytics.catalogBreakdown?.openDisputes ?? 0} Disputes
            </span>
            <ChevronRight size={14} className="text-slate-400 group-hover:text-red-600" />
          </div>
        </Link>
      </div>

      {/* Live Local Shops & Vendors Directory Snapshot */}
      <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-base sm:text-lg font-black text-slate-900 flex items-center gap-2">
              <Store className="text-red-600" size={18} />
              Live Stores & Local Vendors ({analytics.shopsSummary?.length ?? 0})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Real-time MongoDB store roster — Food ({analytics.shopsBreakdown?.foodShops ?? 0}) • Grocery ({analytics.shopsBreakdown?.groceryShops ?? 0}) • Retail Store ({analytics.shopsBreakdown?.storeShops ?? 0})
            </p>
          </div>
          <Link
            href="/shops"
            className="text-xs font-black text-red-600 hover:text-red-700 inline-flex items-center gap-1"
          >
            Manage Stores <ChevronRight size={14} />
          </Link>
        </div>

        {(analytics.shopsSummary?.length ?? 0) === 0 ? (
          <div className="text-center py-8 px-4 border border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
            <p className="text-xs font-bold text-slate-600">No stores registered yet in live MongoDB.</p>
          </div>
        ) : (
          <div className="overflow-x-auto -mx-4 sm:mx-0">
            <div className="inline-block min-w-full align-middle px-4 sm:px-0">
              <table className="min-w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-[10px] uppercase tracking-wider font-black text-slate-500 bg-slate-50">
                    <th className="py-3 px-3 rounded-l-xl">Store Name</th>
                    <th className="py-3 px-3">Vertical</th>
                    <th className="py-3 px-3">City</th>
                    <th className="py-3 px-3">Storefront</th>
                    <th className="py-3 px-3">KYC Status</th>
                    <th className="py-3 px-3 text-right rounded-r-xl">Orders</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs font-semibold text-slate-700">
                  {analytics.shopsSummary?.slice(0, 12).map((shop) => (
                    <tr key={shop.shopId} className="hover:bg-slate-50/80 transition">
                      <td className="py-3 px-3 font-bold text-slate-900 whitespace-nowrap">
                        <div>{shop.name}</div>
                        <div className="text-[10px] text-slate-400 font-mono">{shop.shopId}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-700">
                          {shop.vertical || shop.category}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                        {shop.city || "Local Hub"}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                            shop.isBlocked
                              ? "bg-red-100 text-red-800"
                              : shop.isOpen && shop.isActive
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-200 text-slate-700"
                          }`}
                        >
                          {shop.isBlocked ? "BLOCKED" : shop.isOpen && shop.isActive ? "OPEN LIVE" : "CLOSED"}
                        </span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                            shop.kycStatus === "APPROVED"
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : shop.kycStatus === "REJECTED"
                              ? "bg-rose-50 text-rose-700 border border-rose-200"
                              : "bg-amber-50 text-amber-700 border border-amber-200"
                          }`}
                        >
                          {shop.kycStatus}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-black text-slate-900 whitespace-nowrap">
                        {shop.totalOrders} {shop.rating > 0 ? `• ★${shop.rating.toFixed(1)}` : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Orders Breakdown & Category-Wise Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Orders Status Breakdown */}
        <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black text-slate-900 uppercase tracking-wider">
              Orders & Bookings Breakdown
            </h3>
            <span className="text-xs font-bold text-slate-500">
              {analytics.ordersBreakdown.storeTotal} Store • {analytics.ordersBreakdown.bookingsTotal} Services
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 text-center">
              <div className="text-[10px] font-bold text-slate-500 uppercase">Total</div>
              <div className="text-xl font-black text-slate-900 mt-1">{analytics.ordersBreakdown.total}</div>
            </div>
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 text-center">
              <div className="text-[10px] font-bold text-amber-700 uppercase">Awaiting</div>
              <div className="text-xl font-black text-amber-800 mt-1">{analytics.ordersBreakdown.awaitingApproval}</div>
            </div>
            <div className="bg-blue-50 border border-blue-200 rounded-2xl p-3 text-center">
              <div className="text-[10px] font-bold text-blue-700 uppercase">Approved</div>
              <div className="text-xl font-black text-blue-800 mt-1">{analytics.ordersBreakdown.approvedActive}</div>
            </div>
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3 text-center">
              <div className="text-[10px] font-bold text-emerald-700 uppercase">Delivered</div>
              <div className="text-xl font-black text-emerald-800 mt-1">{analytics.ordersBreakdown.delivered}</div>
            </div>
            <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3 text-center col-span-2 sm:col-span-1">
              <div className="text-[10px] font-bold text-rose-700 uppercase">Cancelled</div>
              <div className="text-xl font-black text-rose-800 mt-1">{analytics.ordersBreakdown.cancelled}</div>
            </div>
          </div>
        </div>

        {/* Category-Wise Breakdown */}
        <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black text-slate-900 uppercase tracking-wider">
              Category-Wise Breakdown
            </h3>
            <span className="text-xs font-bold text-emerald-600">Live MongoDB Count</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
            <div className="flex items-center gap-2.5 bg-red-50/60 border border-red-100 rounded-2xl p-3">
              <Utensils size={16} className="text-red-600 shrink-0" />
              <div>
                <div className="font-black text-slate-900 text-base">{analytics.categoryBreakdown.foodOrders}</div>
                <div className="text-[10px] text-slate-500 font-bold">Food Orders</div>
              </div>
            </div>
            <div className="flex items-center gap-2.5 bg-emerald-50/60 border border-emerald-100 rounded-2xl p-3">
              <ShoppingCart size={16} className="text-emerald-600 shrink-0" />
              <div>
                <div className="font-black text-slate-900 text-base">{analytics.categoryBreakdown.groceryOrders}</div>
                <div className="text-[10px] text-slate-500 font-bold">Grocery Orders</div>
              </div>
            </div>
            <div className="flex items-center gap-2.5 bg-orange-50/60 border border-orange-100 rounded-2xl p-3">
              <ShoppingBag size={16} className="text-orange-600 shrink-0" />
              <div>
                <div className="font-black text-slate-900 text-base">{analytics.categoryBreakdown.storeOrders}</div>
                <div className="text-[10px] text-slate-500 font-bold">Store Orders</div>
              </div>
            </div>
            <div className="flex items-center gap-2.5 bg-pink-50/60 border border-pink-100 rounded-2xl p-3">
              <Scissors size={16} className="text-pink-600 shrink-0" />
              <div>
                <div className="font-black text-slate-900 text-base">{analytics.categoryBreakdown.beautyParlourBookings}</div>
                <div className="text-[10px] text-slate-500 font-bold">Beauty Parlour</div>
              </div>
            </div>
            <div className="flex items-center gap-2.5 bg-indigo-50/60 border border-indigo-100 rounded-2xl p-3">
              <Smartphone size={16} className="text-indigo-600 shrink-0" />
              <div>
                <div className="font-black text-slate-900 text-base">{analytics.categoryBreakdown.mobileRepairBookings}</div>
                <div className="text-[10px] text-slate-500 font-bold">Mobile Repair</div>
              </div>
            </div>
            <div className="flex items-center gap-2.5 bg-sky-50/60 border border-sky-100 rounded-2xl p-3">
              <Wrench size={16} className="text-sky-600 shrink-0" />
              <div>
                <div className="font-black text-slate-900 text-base">{analytics.categoryBreakdown.homeServiceBookings}</div>
                <div className="text-[10px] text-slate-500 font-bold">Home Services</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Live Operations & Dispatch Feed Table */}
      <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-sm">
        <div className="flex items-center justify-between mb-4 sm:mb-6">
          <div>
            <h3 className="text-base sm:text-lg font-black text-slate-900 flex items-center gap-2">
              <Briefcase className="text-red-600" size={18} />
              Live Operations & Dispatch Feed
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Real-time incoming customer orders & service bookings from MongoDB ({bookings.length} recent)
            </p>
          </div>
        </div>

        {loading ? (
          <div className="space-y-3 py-4">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="h-12 bg-slate-100 rounded-xl animate-pulse" />
            ))}
          </div>
        ) : bookings.length === 0 ? (
          <div className="text-center py-12 px-4 border border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
            <div className="w-12 h-12 bg-slate-100 text-slate-400 rounded-2xl flex items-center justify-center mx-auto mb-3">
              <Inbox size={24} />
            </div>
            <h4 className="text-slate-900 font-bold text-sm">No active orders right now</h4>
            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
              Incoming bookings and orders from customer app will stream here automatically in real-time via Socket.IO & MongoDB
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto -mx-4 sm:mx-0">
            <div className="inline-block min-w-full align-middle px-4 sm:px-0">
              <table className="min-w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-[10px] uppercase tracking-wider font-black text-slate-500 bg-slate-50">
                    <th className="py-3.5 px-3 rounded-l-xl">Booking ID</th>
                    <th className="py-3.5 px-3">Customer</th>
                    <th className="py-3.5 px-3">Service</th>
                    <th className="py-3.5 px-3">Assigned Partner</th>
                    <th className="py-3.5 px-3">Amount</th>
                    <th className="py-3.5 px-3 text-right rounded-r-xl">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs font-semibold text-slate-700">
                  {bookings.map((booking) => (
                    <tr key={booking.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-3.5 px-3 font-mono text-red-600 font-bold whitespace-nowrap">
                        {booking.bookingId}
                      </td>
                      <td className="py-3.5 px-3 text-slate-900 font-bold whitespace-nowrap">
                        <div>{booking.customerName}</div>
                        {booking.customerPhone && (
                          <div className="text-[10px] text-slate-500 font-mono font-normal">
                            {booking.customerPhone}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-slate-800 whitespace-nowrap">
                        {booking.serviceTitle}
                      </td>
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        {booking.partnerName ? (
                          <span className="text-slate-900 font-medium">{booking.partnerName}</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                            Unassigned
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-3 font-mono text-slate-900 font-black whitespace-nowrap">
                        ₹{booking.amount.toLocaleString("en-IN")}
                      </td>
                      <td className="py-3.5 px-3 text-right whitespace-nowrap">
                        {getStatusBadge(booking.status)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
