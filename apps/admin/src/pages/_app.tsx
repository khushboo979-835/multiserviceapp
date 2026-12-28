import "@/styles/globals.css";
import type { AppProps } from "next/app";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { useState, useEffect, useRef } from "react";
import {
  LayoutDashboard,
  Users,
  UserCheck,
  Briefcase,
  Percent,
  Tag,
  Wallet,
  Image as ImageIcon,
  Layers,
  Package,
  Bell,
  BarChart3,
  ShieldAlert,
  CreditCard,
  Settings,
  LogOut,
  Menu,
  X,
  Shield,
  Smartphone,
  DownloadCloud,
  QrCode,
  ExternalLink,
  Store,
  ShoppingBag,
  Bike,
  Volume2,
  VolumeX,
  ArrowRight,
  Sparkles,
  Search,
  Navigation,
  TrendingUp,
  MapPin,
} from "lucide-react";
import Logo from "../components/Logo";
import { io, Socket } from "socket.io-client";
import apiClient from "../api/apiClient";

export interface LiveAdminAlert {
  id: string;
  type: "BOOKING" | "ORDER";
  title: string;
  bookingOrOrderId: string;
  customerName: string;
  customerPhone?: string;
  serviceOrItems: string;
  amount: number;
  paymentMethod: string;
  time: string;
  link: string;
  timestamp: number;
}

// Web Audio API Synthesizer Chime
function playNotificationChime() {
  try {
    const AudioContextClass =
      typeof window !== "undefined"
        ? window.AudioContext || (window as any).webkitAudioContext
        : null;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const now = ctx.currentTime;

    // First Tone: E5 (659.25 Hz)
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(659.25, now);
    gain1.gain.setValueAtTime(0.2, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.28);

    // Second Tone: B5 (987.77 Hz)
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(987.77, now + 0.12);
    gain2.gain.setValueAtTime(0.25, now + 0.12);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.12);
    osc2.stop(now + 0.5);
  } catch (err) {
    console.warn("Audio chime notice:", err);
  }
}

export default function App({ Component, pageProps }: AppProps) {
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [apkModalOpen, setApkModalOpen] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);

  // Real-time notification states
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [socketStatus, setSocketStatus] = useState<"CONNECTED" | "RECONNECTING" | "POLLING">("POLLING");
  const [activeToast, setActiveToast] = useState<LiveAdminAlert | null>(null);
  const [unreadBookings, setUnreadBookings] = useState(0);
  const [unreadOrders, setUnreadOrders] = useState(0);
  const [noActiveServiceArea, setNoActiveServiceArea] = useState(false);

  const checkActiveServiceAreas = async () => {
    try {
      const res = await apiClient.get("/serviceability/admin/areas");
      if (res.data?.success && Array.isArray(res.data.areas)) {
        const activeCount = res.data.areas.filter((a: any) => a.isActive !== false).length;
        setNoActiveServiceArea(activeCount === 0);
      }
    } catch {
      // ignore if request fails or unauthorized
    }
  };
  const [globalSearch, setGlobalSearch] = useState("");
  const [notifDropdownOpen, setNotifDropdownOpen] = useState(false);
  const [notificationsList, setNotificationsList] = useState<any[]>([]);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);
  const lastProcessedBookingIdRef = useRef<string>("");
  const lastProcessedOrderIdRef = useRef<string>("");
  const seenNotificationIdsRef = useRef<Set<string>>(new Set());
  const initializedNotificationsRef = useRef<boolean>(false);

  const fetchLiveNotifications = async () => {
    try {
      const res = await apiClient.get("/admin/notifications").catch(() => null);
      if (res?.data?.success && Array.isArray(res.data.notifications)) {
        const list = res.data.notifications;
        setNotificationsList(list);
        const totalUnread =
          typeof res.data.unreadCount === "number"
            ? res.data.unreadCount
            : list.filter((n: any) => !n.isRead).length;
        const bkUnread =
          typeof res.data.bookingUnreadCount === "number"
            ? res.data.bookingUnreadCount
            : list.filter((n: any) => !n.isRead && (n.kind === "BOOKING" || (!n.kind && n.type !== "NEW_ORDER" && !String(n.type || "").includes("ORDER")))).length;
        const ordUnread =
          typeof res.data.orderUnreadCount === "number"
            ? res.data.orderUnreadCount
            : list.filter((n: any) => !n.isRead && (n.kind === "ORDER" || String(n.type || "").includes("ORDER"))).length;
        setUnreadNotifCount(totalUnread);
        setUnreadBookings(bkUnread);
        setUnreadOrders(ordUnread);

        if (!initializedNotificationsRef.current) {
          list.forEach((n: any) => {
            if (n?._id) seenNotificationIdsRef.current.add(String(n._id));
          });
          initializedNotificationsRef.current = true;
        } else {
          const newestUnseen = list.find(
            (n: any) => !n?.isRead && n?._id && !seenNotificationIdsRef.current.has(String(n._id))
          );
          list.forEach((n: any) => {
            if (n?._id) seenNotificationIdsRef.current.add(String(n._id));
          });
          if (newestUnseen) {
            const isOrderNotif =
              newestUnseen.kind === "ORDER" || String(newestUnseen.type || "").includes("ORDER");
            const refKey = `${newestUnseen.type || ""}:${newestUnseen.referenceId || newestUnseen._id}`;
            if (
              refKey !== lastProcessedBookingIdRef.current &&
              refKey !== lastProcessedOrderIdRef.current
            ) {
              if (isOrderNotif) lastProcessedOrderIdRef.current = refKey;
              else lastProcessedBookingIdRef.current = refKey;
              triggerLiveAlert(
                {
                  id: `alert_poll_${newestUnseen._id}`,
                  type: isOrderNotif ? "ORDER" : "BOOKING",
                  title: newestUnseen.title || (isOrderNotif ? "Order Update" : "Booking Update"),
                  bookingOrOrderId: newestUnseen.referenceId || newestUnseen.entityId || "",
                  customerName: newestUnseen.customerName || "Customer",
                  customerPhone: newestUnseen.customerPhone,
                  serviceOrItems: newestUnseen.message || newestUnseen.title || "Update",
                  amount: Number(newestUnseen.amount || 0),
                  paymentMethod: isOrderNotif ? "ORDER" : "SERVICE",
                  time: newestUnseen.createdAt
                    ? new Date(newestUnseen.createdAt).toLocaleTimeString("en-IN", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
                  link: newestUnseen.link || (isOrderNotif ? "/orders" : "/bookings"),
                  timestamp: Date.now(),
                },
                true
              );
            }
          }
        }
      }
    } catch {}
  };

  const handleMarkAllRead = async () => {
    try {
      await apiClient.put("/admin/notifications/mark-all-read").catch(() => null);
      setUnreadNotifCount(0);
      setUnreadBookings(0);
      setUnreadOrders(0);
      setNotificationsList((prev) => prev.map((n) => ({ ...n, isRead: true })));
    } catch {}
  };

  const handleNotificationClick = async (notif: any) => {
    const isOrder = notif.kind === "ORDER" || String(notif.type || "").includes("ORDER");
    try {
      if (!notif.isRead) {
        await apiClient.put(`/admin/notifications/${notif._id}/read`).catch(() => null);
        setNotificationsList((prev) =>
          prev.map((n) => (n._id === notif._id ? { ...n, isRead: true } : n))
        );
        setUnreadNotifCount((prev) => Math.max(0, prev - 1));
        if (isOrder) setUnreadOrders((prev) => Math.max(0, prev - 1));
        else setUnreadBookings((prev) => Math.max(0, prev - 1));
      }
      setNotifDropdownOpen(false);
      router.push(notif.link || (isOrder ? "/orders" : "/bookings"));
    } catch {
      setNotifDropdownOpen(false);
    }
  };

  useEffect(() => {
    if (authChecked) {
      fetchLiveNotifications();
      void checkActiveServiceAreas();
      const interval = setInterval(fetchLiveNotifications, 10000);
      return () => clearInterval(interval);
    }
  }, [authChecked, router.pathname]);

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = globalSearch.trim();
    if (!q) return;

    if (q.toUpperCase().startsWith("BK-")) {
      router.push(`/bookings?search=${encodeURIComponent(q)}`);
    } else if (q.toUpperCase().startsWith("ORD-") || q.toUpperCase().startsWith("IN-")) {
      router.push(`/orders?search=${encodeURIComponent(q)}`);
    } else {
      router.push(`/users?search=${encodeURIComponent(q)}&phone=${encodeURIComponent(q)}`);
    }
  };

  const triggerLiveAlert = (alert: LiveAdminAlert, skipRefetch = false) => {
    setActiveToast(alert);
    if (soundEnabled) {
      playNotificationChime();
    }

    if (!skipRefetch) {
      if (alert.type === "BOOKING") {
        setUnreadBookings((prev) => prev + 1);
      } else {
        setUnreadOrders((prev) => prev + 1);
      }
      fetchLiveNotifications();
    }

    // Persist to local alerts storage for the Notifications page
    if (typeof window !== "undefined") {
      try {
        const stored = localStorage.getItem("admin_incoming_alerts");
        const list: LiveAdminAlert[] = stored ? JSON.parse(stored) : [];
        const updated = [alert, ...list.filter((x) => x.id !== alert.id)].slice(0, 50);
        localStorage.setItem("admin_incoming_alerts", JSON.stringify(updated));
      } catch {}
    }
  };

  // Clear unread counts when navigating to corresponding pages
  useEffect(() => {
    if (router.pathname.startsWith("/bookings")) {
      setUnreadBookings(0);
    }
    if (router.pathname.startsWith("/orders")) {
      setUnreadOrders(0);
    }
  }, [router.pathname]);

  // Auto-dismiss toast after 8 seconds
  useEffect(() => {
    if (!activeToast) return;
    const timer = setTimeout(() => {
      setActiveToast(null);
    }, 8000);
    return () => clearTimeout(timer);
  }, [activeToast]);

  // Realtime Socket.io Listeners with Admin JWT Auth (MongoDB single source of truth)
  useEffect(() => {
    if (!authChecked) return;

    let socket: Socket | null = null;
    try {
      const socketUrl =
        process.env.NEXT_PUBLIC_SOCKET_URL || "https://multiserviceapp-4pdw.onrender.com";
      const adminToken =
        typeof window !== "undefined" ? localStorage.getItem("admin_token") || "" : "";
      socket = io(socketUrl, {
        auth: { token: adminToken },
        transports: ["websocket", "polling"],
        reconnection: true,
        reconnectionDelay: 3000,
      });

      socket.on("connect", () => setSocketStatus("CONNECTED"));
      socket.on("disconnect", () => setSocketStatus("RECONNECTING"));
      socket.on("connect_error", () => setSocketStatus("POLLING"));

      socket.on("admin:booking:new", (data: any) => {
        if (!data) return;
        const refId = data.bookingId || data.id || "";
        const dedupKey = `NEW_BOOKING:${refId}`;
        if (dedupKey === lastProcessedBookingIdRef.current) return;
        lastProcessedBookingIdRef.current = dedupKey;
        triggerLiveAlert({
          id: `alert_bk_${Date.now()}`,
          type: "BOOKING",
          title: "New Doorstep Service Booking",
          bookingOrOrderId: refId,
          customerName: data.customerName || "Customer",
          customerPhone: data.customerPhone,
          serviceOrItems: data.serviceTitle || data.serviceName || data.service || "Service Booking",
          amount: Number(data.amount || 0),
          paymentMethod: data.paymentMethod || "CASH_AFTER_SERVICE",
          time: data.time || new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
          link: refId ? `/bookings?search=${encodeURIComponent(refId)}` : "/bookings",
          timestamp: Date.now(),
        });
      });

      socket.on("admin:booking:status", (data: any) => {
        const st = String(data?.status || "").toUpperCase();
        const refId = data?.bookingId || data?.referenceId || "";
        if (st === "COMPLETED" || st === "CANCELLED") {
          const typeKey = st === "COMPLETED" ? "BOOKING_COMPLETED" : "BOOKING_CANCELLED";
          const dedupKey = `${typeKey}:${refId}`;
          if (dedupKey !== lastProcessedBookingIdRef.current) {
            lastProcessedBookingIdRef.current = dedupKey;
            triggerLiveAlert({
              id: `alert_bkst_${Date.now()}`,
              type: "BOOKING",
              title: st === "COMPLETED" ? "Work Done • Service Completed" : "Booking Cancelled",
              bookingOrOrderId: refId,
              customerName: data?.customerName || "Customer",
              customerPhone: data?.customerPhone,
              serviceOrItems:
                data?.message || data?.serviceTitle || `Booking #${refId} (${st})`,
              amount: Number(data?.amount || 0),
              paymentMethod: data?.paymentMethod || "SERVICE",
              time: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
              link: refId ? `/bookings?search=${encodeURIComponent(refId)}` : "/bookings",
              timestamp: Date.now(),
            });
            return;
          }
        }
        fetchLiveNotifications();
      });

      socket.on("admin:order:new", (data: any) => {
        if (!data) return;
        const refId = data.orderNumber || data.orderId || data.id || "";
        const dedupKey = `NEW_ORDER:${refId}`;
        if (dedupKey === lastProcessedOrderIdRef.current) return;
        lastProcessedOrderIdRef.current = dedupKey;
        triggerLiveAlert({
          id: `alert_ord_${Date.now()}`,
          type: "ORDER",
          title: "New Marketplace Store Order",
          bookingOrOrderId: refId,
          customerName: data.customerName || "Customer",
          customerPhone: data.customerPhone,
          serviceOrItems: data.service || "Store Purchase",
          amount: Number(data.amount || 0),
          paymentMethod: data.paymentMethod || "COD",
          time: data.time || new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
          link: refId ? `/orders?search=${encodeURIComponent(refId)}` : "/orders",
          timestamp: Date.now(),
        });
      });

      socket.on("admin:order:status", (data: any) => {
        const st = String(data?.status || "").toUpperCase();
        const refId = data?.orderNumber || data?.referenceId || data?.orderId || "";
        if (st === "DELIVERED" || st === "CANCELLED") {
          const typeKey = st === "DELIVERED" ? "ORDER_DELIVERED" : "ORDER_CANCELLED";
          const dedupKey = `${typeKey}:${refId}`;
          if (dedupKey !== lastProcessedOrderIdRef.current) {
            lastProcessedOrderIdRef.current = dedupKey;
            triggerLiveAlert({
              id: `alert_ordst_${Date.now()}`,
              type: "ORDER",
              title: st === "DELIVERED" ? "Work Done • Order Delivered" : "Order Cancelled",
              bookingOrOrderId: refId,
              customerName: data?.customerName || "Customer",
              customerPhone: data?.customerPhone,
              serviceOrItems:
                data?.message || data?.service || `Order #${refId} (${st})`,
              amount: Number(data?.amount || 0),
              paymentMethod: data?.paymentMethod || "COD",
              time: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
              link: refId ? `/orders?search=${encodeURIComponent(refId)}` : "/orders",
              timestamp: Date.now(),
            });
            return;
          }
        }
        fetchLiveNotifications();
      });
    } catch (e) {
      console.warn("Socket client setup notice:", e);
    }

    return () => {
      if (socket) socket.disconnect();
    };
  }, [authChecked, soundEnabled]);

  const isPublicLegalRoute =
    router.pathname === "/terms" || router.pathname === "/privacy-policy";

  useEffect(() => {
    if (!router.isReady) return;

    if (isPublicLegalRoute) {
      return;
    }

    if (router.pathname === "/login") {
      const existingToken = localStorage.getItem("admin_token");
      if (existingToken) {
        router.replace("/dashboard");
      }
      setAuthChecked(true);
      return;
    }

    const token = localStorage.getItem("admin_token");
    if (!token) {
      setAuthChecked(false);
      router.replace("/login");
      return;
    }

    // Reject locally corrupted or already-expired JWT before rendering authenticated views
    try {
      const payloadB64 = token.split(".")[1] || "";
      const normB64 = payloadB64.replace(/-/g, "+").replace(/_/g, "/");
      const claims = JSON.parse(atob(normB64));
      if (Number.isFinite(claims?.exp) && claims.exp <= Math.floor(Date.now() / 1000)) {
        throw new Error("Expired admin session");
      }
    } catch {
      localStorage.removeItem("admin_token");
      setAuthChecked(false);
      router.replace("/login");
      return;
    }

    setAuthChecked(true);
  }, [router.isReady, router.pathname]);

  // Auto-close mobile drawer on route change
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [router.pathname]);

  if (router.pathname === "/login" || isPublicLegalRoute) {
    return <Component {...pageProps} />;
  }

  if (!authChecked) return null;

  const menuItems = [
    { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
    { name: "Local Shops & Vendors", href: "/shops", icon: Store },
    { name: "Service Areas", href: "/service-areas", icon: MapPin },
    { name: "Marketplace Orders", href: "/orders", icon: ShoppingBag },
    { name: "Live Dispatch Board", href: "/dispatch-board", icon: TrendingUp },
    { name: "Live Orders Map", href: "/live-orders", icon: Navigation },
    { name: "Fleet & Partners", href: "/fleet", icon: Bike },
    { name: "Products & Inventory", href: "/products", icon: Package },
    { name: "Categories & Services", href: "/categories", icon: Layers },
    { name: "Mobile Repairs Catalog", href: "/mobile-repairs", icon: Smartphone },
    { name: "User Management", href: "/users", icon: Users },
    { name: "Provider & KYC", href: "/providers", icon: UserCheck },
    { name: "Booking Management", href: "/bookings", icon: Briefcase },
    { name: "Commission Rates", href: "/commissions", icon: Percent },
    { name: "Coupon Management", href: "/coupons", icon: Tag },
    { name: "Wallet & Payouts", href: "/wallets", icon: Wallet },
    { name: "Banner Management", href: "/banners", icon: ImageIcon },
    { name: "Ads & Promotions", href: "/ads", icon: Sparkles },
    { name: "Push Notifications", href: "/notifications", icon: Bell },
    { name: "Reports & Analytics", href: "/analytics", icon: BarChart3 },
    { name: "Dispute & Refunds", href: "/disputes", icon: ShieldAlert },
    { name: "UPI Ledger", href: "/payments", icon: CreditCard },
    { name: "System Settings", href: "/settings", icon: Settings },
  ];

  return (
    <>
      <Head>
        <title>Inisha City Service | Super Admin Portal</title>
        <meta name="description" content="Inisha City Service Super Admin Management Portal" />
        <link rel="icon" type="image/png" href="/brand-logo.png" />
        <link rel="shortcut icon" href="/brand-logo.png" />
        <link rel="apple-touch-icon" href="/brand-logo.png" />
      </Head>
      <div className="flex h-screen bg-slate-50 overflow-hidden text-slate-900 antialiased font-sans">
      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-40 md:hidden transition-opacity"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar Navigation (Desktop Fixed + Mobile Slide-out Drawer) */}
      <aside
        className={`fixed md:static inset-y-0 left-0 z-50 w-72 md:w-64 bg-white border-r border-slate-200 flex flex-col justify-between shadow-lg md:shadow-none transform transition-transform duration-300 ease-in-out ${
          mobileMenuOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"
        }`}
      >
        <div className="flex flex-col h-full overflow-hidden">
          {/* Logo Branding & Mobile Close Button */}
          <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between shrink-0">
            <Logo size="md" showText={true} />

            {/* Mobile Close Button */}
            <button
              onClick={() => setMobileMenuOpen(false)}
              className="md:hidden w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-200 transition"
              aria-label="Close menu"
            >
              <X size={16} />
            </button>
          </div>

          {/* Scrollable Nav Links */}
          <nav className="p-3 space-y-1 overflow-y-auto flex-1 custom-scrollbar">
            {menuItems.map((item) => {
              const Icon = item.icon;
              const isActive =
                router.pathname === item.href ||
                (item.href !== "/dashboard" && router.pathname.startsWith(item.href));

              let badgeCount = 0;
              if (item.href === "/bookings") badgeCount = unreadBookings;
              if (item.href === "/orders") badgeCount = unreadOrders;
              if (item.href === "/notifications") badgeCount = unreadBookings + unreadOrders;

              return (
                <Link
                  key={item.name}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl font-bold text-xs transition-all duration-200 ${
                    isActive
                      ? "bg-red-600 text-white shadow-md shadow-red-600/25"
                      : "text-slate-600 hover:text-red-600 hover:bg-red-50/60"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Icon
                      size={16}
                      className={isActive ? "text-white" : "text-slate-500 group-hover:text-red-600"}
                    />
                    <span>{item.name}</span>
                  </div>
                  {badgeCount > 0 && (
                    <span className="bg-red-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full shadow-sm animate-pulse">
                      +{badgeCount}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          {/* Footer info & Logout */}
          <div className="p-3 border-t border-slate-100 shrink-0">
            <div
              onClick={() => {
                if (typeof window !== "undefined") {
                  localStorage.removeItem("admin_token");
                  router.push("/login");
                }
              }}
              className="flex items-center gap-2.5 px-3.5 py-2.5 text-slate-600 hover:text-red-600 cursor-pointer rounded-xl hover:bg-red-50 transition-all duration-200"
            >
              <LogOut size={16} />
              <span className="font-bold text-xs">Sign Out</span>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Panel Content Container */}
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Responsive Header Bar */}
        <header className="h-16 border-b border-slate-200 flex items-center justify-between px-4 sm:px-6 lg:px-8 bg-white shrink-0 shadow-sm">
          <div className="flex items-center gap-3">
            {/* Mobile Hamburger Toggle Button */}
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="md:hidden p-2 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 hover:text-red-600 hover:bg-red-50 transition"
              aria-label="Toggle Navigation Menu"
            >
              <Menu size={18} />
            </button>

            <div className="flex items-center gap-2">
              <Shield size={16} className="text-red-600 hidden sm:block" />
              <span className="text-xs font-bold text-slate-700 truncate max-w-[140px] sm:max-w-none">
                Inisha Super Admin
              </span>
            </div>
          </div>

          {/* Global Search Bar (Customer 360, Phone, Booking, Order) */}
          <form
            onSubmit={handleGlobalSearch}
            className="hidden md:flex items-center flex-1 max-w-md mx-4 bg-slate-100 hover:bg-slate-200/80 focus-within:bg-white focus-within:ring-2 focus-within:ring-red-500/20 focus-within:border-red-500 border border-slate-200 rounded-xl px-3 py-1.5 transition text-xs shadow-2xs"
          >
            <Search size={14} className="text-slate-400 shrink-0 mr-2" />
            <input
              type="text"
              placeholder="Search Customer by Phone / Name, or Booking / Order ID..."
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              className="bg-transparent border-none text-xs text-slate-900 placeholder-slate-400 focus:outline-none w-full font-medium"
            />
            {globalSearch && (
              <button
                type="button"
                onClick={() => setGlobalSearch("")}
                className="text-slate-400 hover:text-slate-600 ml-1"
              >
                <X size={12} />
              </button>
            )}
          </form>

          <div className="flex items-center gap-2 sm:gap-4">
            {/* Realtime Audio Chime Toggle */}
            <button
              onClick={() => setSoundEnabled(!soundEnabled)}
              className={`p-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition ${
                soundEnabled
                  ? "bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200"
                  : "bg-red-50 text-red-600 border-red-200"
              }`}
              title={soundEnabled ? "Mute notification sounds" : "Enable notification sounds"}
            >
              {soundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
              <span className="hidden md:inline text-[11px]">
                {soundEnabled ? "Sound ON" : "Sound Muted"}
              </span>
            </button>

            {/* Realtime Engine Status Indicator */}
            <div
              className={`hidden sm:flex items-center gap-1.5 border px-2.5 py-1 rounded-xl text-[11px] font-bold ${
                socketStatus === "CONNECTED"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                  : socketStatus === "RECONNECTING"
                  ? "bg-amber-50 border-amber-200 text-amber-700"
                  : "bg-slate-100 border-slate-200 text-slate-600"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  socketStatus === "CONNECTED"
                    ? "bg-emerald-500 animate-pulse"
                    : socketStatus === "RECONNECTING"
                    ? "bg-amber-500 animate-ping"
                    : "bg-slate-400"
                }`}
              />
              <span>
                {socketStatus === "CONNECTED"
                  ? "Socket Live"
                  : socketStatus === "RECONNECTING"
                  ? "Reconnecting..."
                  : "Polling 10s"}
              </span>
            </div>

            {/* Realtime Notification Bell with Red Badge & Dropdown */}
            <div className="relative">
              <button
                onClick={() => setNotifDropdownOpen(!notifDropdownOpen)}
                className={`relative p-2 rounded-xl border text-slate-700 transition ${
                  notifDropdownOpen
                    ? "bg-red-50 text-red-600 border-red-200"
                    : "bg-slate-100 hover:bg-slate-200 border-slate-200"
                }`}
                title="Notifications"
                aria-label="View Notifications"
              >
                <Bell size={16} />
                {unreadNotifCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] bg-red-600 text-white text-[10px] font-black rounded-full flex items-center justify-center px-1 shadow-sm animate-pulse">
                    {unreadNotifCount > 99 ? "99+" : unreadNotifCount}
                  </span>
                )}
              </button>

              {/* Notification Dropdown Panel */}
              {notifDropdownOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-2xl shadow-2xl z-50 overflow-hidden">
                  <div className="p-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Bell size={16} className="text-red-600" />
                      <span className="text-xs font-black text-slate-900">Notifications</span>
                      {unreadNotifCount > 0 && (
                        <span className="bg-red-100 text-red-700 text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                          {unreadNotifCount} New
                        </span>
                      )}
                    </div>
                    {unreadNotifCount > 0 && (
                      <button
                        onClick={handleMarkAllRead}
                        className="text-[11px] font-bold text-red-600 hover:text-red-700 hover:underline cursor-pointer"
                      >
                        Mark all as read
                      </button>
                    )}
                  </div>

                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {notificationsList.length === 0 ? (
                      <div className="p-6 text-center text-slate-400 text-xs font-medium">
                        No notifications yet. New orders and bookings will appear here.
                      </div>
                    ) : (
                      notificationsList.slice(0, 15).map((n) => {
                        const isOrderNotif =
                          n.kind === "ORDER" || String(n.type || "").includes("ORDER");
                        return (
                        <div
                          key={n._id}
                          onClick={() => handleNotificationClick(n)}
                          className={`p-3 hover:bg-slate-50 cursor-pointer transition flex items-start gap-2.5 ${
                            !n.isRead ? "bg-red-50/40" : ""
                          }`}
                        >
                          <div
                            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 text-xs font-bold ${
                              isOrderNotif
                                ? "bg-emerald-100 text-emerald-700"
                                : "bg-blue-100 text-blue-700"
                            }`}
                          >
                            {isOrderNotif ? <ShoppingBag size={14} /> : <Briefcase size={14} />}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-bold text-slate-900 truncate">
                              {n.message || `${n.customerName || "Customer"}${n.amount ? ` - ₹${n.amount}` : ""}`}
                            </div>
                            <div className="text-[10px] text-slate-500 flex items-center gap-2 mt-0.5">
                              {n.referenceId && <span>Ref: #{n.referenceId}</span>}
                              {n.createdAt && (
                                <span>{new Date(n.createdAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</span>
                              )}
                            </div>
                          </div>
                          {!n.isRead && (
                            <span className="w-2 h-2 rounded-full bg-red-600 shrink-0 mt-1.5" />
                          )}
                        </div>
                        );
                      })
                    )}
                  </div>

                  <div className="p-2.5 bg-slate-50 border-t border-slate-200 text-center">
                    <Link
                      href="/notifications"
                      onClick={() => setNotifDropdownOpen(false)}
                      className="text-xs font-bold text-slate-700 hover:text-red-600 transition block py-1"
                    >
                      View All Alerts & Logs →
                    </Link>
                  </div>
                </div>
              )}
            </div>

            <div className="w-8 h-8 rounded-full bg-red-50 border border-red-200 flex items-center justify-center text-xs font-black text-red-600">
              AD
            </div>
            <span className="text-xs sm:text-sm font-black text-slate-900 hidden sm:inline">
              Super Admin
            </span>
          </div>
        </header>

        {/* Dynamic Responsive Page Content */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden bg-slate-50 p-4 sm:p-6 lg:p-8">
          {noActiveServiceArea && (
            <div className="mb-5 bg-red-600 text-white rounded-2xl px-4 py-3 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 text-xs font-bold">
                <ShieldAlert size={18} className="shrink-0" />
                <span>
                  No service area configured — all orders &amp; bookings are blocked until an active Service Area is enabled.
                </span>
              </div>
              <Link
                href="/service-areas"
                className="bg-white text-red-700 hover:bg-red-50 font-black text-xs px-3.5 py-1.5 rounded-xl shrink-0 text-center"
              >
                Configure Service Areas →
              </Link>
            </div>
          )}
          <Component {...pageProps} />
        </div>

        {/* Real-Time Floating Toast Notification */}
        {activeToast && (
          <div className="fixed top-20 right-4 sm:right-6 z-50 max-w-sm w-full bg-white border border-slate-200 rounded-3xl p-4 shadow-2xl animate-in slide-in-from-top-4 duration-300">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 border ${
                    activeToast.type === "BOOKING"
                      ? "bg-red-50 border-red-200 text-red-600"
                      : "bg-emerald-50 border-emerald-200 text-emerald-600"
                  }`}
                >
                  {activeToast.type === "BOOKING" ? (
                    <Briefcase size={20} />
                  ) : (
                    <ShoppingBag size={20} />
                  )}
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                        activeToast.type === "BOOKING"
                          ? "bg-red-100 text-red-800"
                          : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {activeToast.title || (activeToast.type === "BOOKING" ? "New Service Booking" : "New Store Order")}
                    </span>
                    <span className="text-[10px] text-slate-400 font-bold">{activeToast.time}</span>
                  </div>
                  <h4 className="text-xs font-black text-slate-900 mt-1">
                    {activeToast.customerName}
                  </h4>
                </div>
              </div>

              <button
                onClick={() => setActiveToast(null)}
                className="w-6 h-6 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 hover:text-slate-700"
              >
                <X size={12} />
              </button>
            </div>

            <div className="mt-2.5 pt-2.5 border-t border-slate-100 space-y-1 text-xs">
              <div className="flex justify-between items-center text-slate-600">
                <span className="font-bold text-slate-800 truncate max-w-[200px]">
                  {activeToast.serviceOrItems}
                </span>
                <span className="font-black text-slate-900">₹{activeToast.amount}</span>
              </div>
              <div className="flex justify-between items-center text-[11px] text-slate-500">
                <span>{activeToast.bookingOrOrderId}</span>
                <span className="bg-slate-100 px-1.5 py-0.5 rounded text-[10px] font-bold text-slate-700">
                  {activeToast.paymentMethod}
                </span>
              </div>
            </div>

            <button
              onClick={() => {
                setActiveToast(null);
                router.push(activeToast.link);
              }}
              className="mt-3 w-full bg-slate-900 hover:bg-black text-white py-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition"
            >
              <span>View Details & Dispatch</span>
              <ArrowRight size={13} />
            </button>
          </div>
        )}
      </main>

      {/* Mobile App & APK Download Hub Modal */}
      {apkModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center">
                  <Smartphone size={20} />
                </div>
                <div>
                  <h3 className="font-black text-base text-slate-900">
                    Inisha City Service Mobile App & APK
                  </h3>
                  <p className="text-xs text-slate-500">Android APK Build & Expo Testing Hub</p>
                </div>
              </div>
              <button
                onClick={() => setApkModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 hover:text-slate-900"
              >
                <X size={16} />
              </button>
            </div>

            {/* Content Cards */}
            <div className="space-y-3">
              {/* Option 1: EAS Cloud Build Dashboard */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-2">
                    <DownloadCloud size={16} className="text-red-600" />
                    <span className="font-black text-xs text-slate-900">Expo EAS Cloud APK Dashboard</span>
                  </div>
                  <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-md">
                    Android APK
                  </span>
                </div>
                <p className="text-xs text-slate-600">
                  Directly download the latest compiled Android <code className="bg-white px-1.5 py-0.5 rounded font-bold">.apk</code> installable file from Expo Cloud.
                </p>
                <a
                  href="https://expo.dev/projects/237a6fd9-ca52-4cbf-ac0f-8813a528723b"
                  target="_blank"
                  rel="noreferrer"
                  className="w-full bg-red-600 hover:bg-red-700 text-white font-bold py-2 px-3 rounded-xl text-xs flex items-center justify-center gap-1.5 transition shadow-sm"
                >
                  <ExternalLink size={14} />
                  Open Expo Cloud APK Dashboard
                </a>
              </div>

              {/* Option 2: Live Testing via Expo Go QR Code */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2">
                <div className="flex items-center gap-2">
                  <QrCode size={16} className="text-indigo-600" />
                  <span className="font-black text-xs text-slate-900">Instant Phone Testing (Expo Go)</span>
                </div>
                <p className="text-xs text-slate-600">
                  1. Download <b>Expo Go</b> app on your Android/iPhone from Play Store.<br />
                  2. Run <code className="bg-white px-1.5 py-0.5 rounded font-mono font-bold">npx expo start --tunnel</code> in <code className="bg-white px-1.5 py-0.5 rounded font-bold">apps/mobile</code>.<br />
                  3. Scan the QR code to open the full app live on your phone!
                </p>
              </div>

              {/* Technical Details */}
              <div className="bg-slate-100/70 rounded-xl p-3 text-[11px] text-slate-600 space-y-1 font-mono">
                <div><b>App Name:</b> Inisha</div>
                <div><b>Package:</b> com.inishacityservice.app</div>
                <div><b>Official Helpline:</b> +91 95078 60048</div>
              </div>
            </div>

            <button
              onClick={() => setApkModalOpen(false)}
              className="w-full bg-slate-900 hover:bg-black text-white font-bold py-2.5 rounded-xl text-xs transition"
            >
              Close Hub
            </button>
          </div>
        </div>
      )}
    </div>
    </>
  );
}
