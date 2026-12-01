import React, { useState, useEffect } from "react";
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

interface AnalyticsData {
  totalUsers: number;
  totalCustomers: number;
  verifiedUsers: number;
  totalGMV: number;
  platformEarnings: number;
  activePartnersCount: number;
  totalPartnersCount: number;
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
  const [lastSyncTime, setLastSyncTime] = useState<string>("Live Telemetry Active");

  // Real-Time MongoDB Aggregations & Live Dispatch Feed Loader
  const fetchDashboardData = async (silent = false) => {
    try {
      if (!silent) setLoading(true);

      const [analyticsRes, bookingsRes, ordersRes] = await Promise.allSettled([
        apiClient.get("/admin/analytics"),
        apiClient.get("/admin/bookings"),
        apiClient.get("/admin/orders"),
      ]);

      if (analyticsRes.status === "fulfilled" && analyticsRes.value?.data?.analytics) {
        setAnalytics(analyticsRes.value.data.analytics);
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
            status: (o.status || "AWAITING_APPROVAL").toUpperCase(),
            createdAt: o.createdAt || Date.now(),
          });
        });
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
              status: (b.status || "AWAITING_APPROVAL").toUpperCase(),
              createdAt: b.createdAt || Date.now(),
            });
          });
      }

      combinedFeed.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      setBookings(combinedFeed.slice(0, 30));
    } catch (err: any) {
      console.warn("Dashboard stats fetch error:", err?.message);
    } finally {
      setLoading(false);
      setIsRefreshing(false);
      setLastSyncTime(new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
    }
  };

  useEffect(() => {
    fetchDashboardData(false);

    // 5-second live polling + Socket.io sync
    const interval = setInterval(() => {
      fetchDashboardData(true);
    }, 5000);

    let socket: any = null;
    try {
      const ioClient = require("socket.io-client");
      const socketUrl = process.env.NEXT_PUBLIC_SOCKET_URL || "https://multiserviceapp-4pdw.onrender.com";
      socket = ioClient.io(socketUrl, { transports: ["websocket", "polling"] });
      socket.on("admin:order:new", () => fetchDashboardData(true));
      socket.on("admin:booking:new", () => fetchDashboardData(true));
      socket.on("order:status_update", () => fetchDashboardData(true));
      socket.on("booking:status_update", () => fetchDashboardData(true));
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
            <span>Live production telemetry from Firestore & MongoDB</span>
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
          <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 rounded-xl text-xs font-black text-emerald-700 shadow-sm">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="hidden xs:inline">Real-time</span> Live
          </div>
        </div>
      </div>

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
              Real-time incoming customer bookings across Delhi NCR & India ({bookings.length} orders)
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
              Incoming bookings from customer app will stream here automatically in real-time via Firestore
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
