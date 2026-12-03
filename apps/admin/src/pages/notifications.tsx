import React, { useState, useEffect, useRef } from "react";
import { useRouter } from "next/router";
import {
  Bell,
  Send,
  Users,
  UserCheck,
  Smartphone,
  RefreshCw,
  CheckCircle2,
  Inbox,
  Clock,
  Trash2,
  Briefcase,
  ShoppingBag,
  ArrowRight,
  CreditCard,
  Banknote,
  MapPin,
  Sparkles,
} from "lucide-react";
import { apiClient } from "../api/apiClient";

interface PersistedAdminNotification {
  _id: string;
  kind?: "BOOKING" | "ORDER" | "SYSTEM";
  type?: string;
  title?: string;
  message?: string;
  referenceId?: string;
  entityId?: string;
  link?: string;
  customerName?: string;
  amount?: number;
  isRead?: boolean;
  createdAt?: string;
}

interface NotificationBroadcast {
  id: string;
  title: string;
  body: string;
  recipientGroup: "ALL_CUSTOMERS" | "ALL_PROVIDERS" | "ALL_USERS" | "INDIVIDUAL";
  targetPhone?: string;
  category?: string;
  sentAt: any;
  status: "SENT" | "SCHEDULED";
  reachCount?: number;
}

export default function NotificationDispatcherPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"BOOKING" | "ORDER" | "BROADCAST">("BOOKING");
  const [bookingAlerts, setBookingAlerts] = useState<PersistedAdminNotification[]>([]);
  const [orderAlerts, setOrderAlerts] = useState<PersistedAdminNotification[]>([]);
  const [bookingUnreadCount, setBookingUnreadCount] = useState(0);
  const [orderUnreadCount, setOrderUnreadCount] = useState(0);
  const [alertsLoading, setAlertsLoading] = useState(true);

  const [broadcasts, setBroadcasts] = useState<NotificationBroadcast[]>([]);
  const [loading, setLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [successNotice, setSuccessNotice] = useState(false);

  const [formData, setFormData] = useState({
    title: "",
    body: "",
    recipientGroup: "ALL_CUSTOMERS" as NotificationBroadcast["recipientGroup"],
    targetPhone: "",
    category: "OFFER",
  });

  // Fetch separated persisted Service Booking & Store Order alerts from backend Notification model
  const fetchIncomingAlerts = async () => {
    setAlertsLoading(true);
    try {
      const [bkRes, ordRes] = await Promise.all([
        apiClient.get("/admin/notifications?kind=BOOKING&limit=60").catch(() => null),
        apiClient.get("/admin/notifications?kind=ORDER&limit=60").catch(() => null),
      ]);

      if (bkRes?.data?.success && Array.isArray(bkRes.data.notifications)) {
        const strictlyBookings = bkRes.data.notifications.filter(
          (n: PersistedAdminNotification) =>
            n.kind === "BOOKING" || (!n.kind && !String(n.type || "").includes("ORDER"))
        );
        setBookingAlerts(strictlyBookings);
        setBookingUnreadCount(
          typeof bkRes.data.bookingUnreadCount === "number"
            ? bkRes.data.bookingUnreadCount
            : strictlyBookings.filter((n: PersistedAdminNotification) => !n.isRead).length
        );
      }

      if (ordRes?.data?.success && Array.isArray(ordRes.data.notifications)) {
        const strictlyOrders = ordRes.data.notifications.filter(
          (n: PersistedAdminNotification) =>
            n.kind === "ORDER" || String(n.type || "").includes("ORDER")
        );
        setOrderAlerts(strictlyOrders);
        setOrderUnreadCount(
          typeof ordRes.data.orderUnreadCount === "number"
            ? ordRes.data.orderUnreadCount
            : strictlyOrders.filter((n: PersistedAdminNotification) => !n.isRead).length
        );
      }
    } catch (e) {
      console.warn("Incoming alerts fetch notice:", e);
    } finally {
      setAlertsLoading(false);
    }
  };

  useEffect(() => {
    fetchIncomingAlerts();
  }, []);

  const handleMarkOneRead = async (notif: PersistedAdminNotification, navigateAfter = false) => {
    const isOrder = notif.kind === "ORDER" || String(notif.type || "").includes("ORDER");
    if (!notif.isRead) {
      try {
        await apiClient.put(`/admin/notifications/${notif._id}/read`);
        if (isOrder) {
          setOrderAlerts((prev) =>
            prev.map((n) => (n._id === notif._id ? { ...n, isRead: true } : n))
          );
          setOrderUnreadCount((prev) => Math.max(0, prev - 1));
        } else {
          setBookingAlerts((prev) =>
            prev.map((n) => (n._id === notif._id ? { ...n, isRead: true } : n))
          );
          setBookingUnreadCount((prev) => Math.max(0, prev - 1));
        }
      } catch {}
    }

    if (navigateAfter) {
      const fallback = isOrder
        ? notif.referenceId
          ? `/orders?search=${encodeURIComponent(notif.referenceId)}`
          : "/orders"
        : notif.referenceId
        ? `/bookings?search=${encodeURIComponent(notif.referenceId)}`
        : "/bookings";
      router.push(notif.link || fallback);
    }
  };

  const handleMarkKindAllRead = async (kind: "BOOKING" | "ORDER") => {
    try {
      await apiClient.put(`/admin/notifications/mark-all-read?kind=${kind}`);
      if (kind === "BOOKING") {
        setBookingAlerts((prev) => prev.map((n) => ({ ...n, isRead: true })));
        setBookingUnreadCount(0);
      } else {
        setOrderAlerts((prev) => prev.map((n) => ({ ...n, isRead: true })));
        setOrderUnreadCount(0);
      }
    } catch {}
  };

  const loadBroadcastHistory = async () => {
    try {
      const res = await apiClient.get("/admin/notifications?limit=60");
      if (res.data?.success && Array.isArray(res.data.notifications)) {
        const list = res.data.notifications
          .filter((n: any) => n.kind === "SYSTEM" || String(n.type || "").includes("BROADCAST"))
          .map((n: any) => ({
            id: n._id,
            title: n.title || "Broadcast",
            body: n.message || "",
            recipientGroup: "ALL_CUSTOMERS" as const,
            category: n.type || "GENERAL",
            sentAt: n.createdAt || Date.now(),
            status: "SENT" as const,
          }));
        setBroadcasts(list);
      }
    } catch {
      setBroadcasts([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBroadcastHistory();
    const poll = setInterval(() => {
      fetchIncomingAlerts();
    }, 10000);
    return () => clearInterval(poll);
  }, []);

  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim() || !formData.body.trim()) {
      alert("Please fill in title and message body");
      return;
    }

    setIsSending(true);
    try {
      const notifData = {
        title: formData.title.trim(),
        body: formData.body.trim(),
        recipientGroup: formData.recipientGroup,
        targetPhone: formData.targetPhone.trim(),
        category: formData.category,
      };
      await apiClient.post("/admin/notifications/broadcast", notifData);
      setSuccessNotice(true);
      setTimeout(() => setSuccessNotice(false), 4000);
      setFormData({
        title: "",
        body: "",
        recipientGroup: "ALL_CUSTOMERS",
        targetPhone: "",
        category: "OFFER",
      });
      await loadBroadcastHistory();
    } catch (err: any) {
      alert("Error sending notification: " + (err.response?.data?.message || err.message));
    } finally {
      setIsSending(false);
    }
  };

  const handleDeleteBroadcast = async (id: string) => {
    setBroadcasts((prev) => prev.filter((b) => b.id !== id));
  };

  return (
    <div className="w-full max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 flex items-center gap-2.5">
            <Bell className="text-red-600" size={24} />
            Notifications & Live Dispatch Center
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            Real-time customer booking alerts, marketplace order notifications & push announcements
          </p>
        </div>

        <button
          onClick={() => {
            if (activeTab === "BOOKING" || activeTab === "ORDER") {
              fetchIncomingAlerts();
            } else {
              setLoading(true);
              loadBroadcastHistory();
            }
          }}
          className="flex items-center justify-center gap-2 bg-white hover:bg-slate-50 border border-slate-200 px-3.5 py-2.5 rounded-xl text-xs font-bold text-slate-700 shadow-sm transition self-stretch sm:self-auto"
        >
          <RefreshCw
            size={14}
            className={
              (activeTab === "BOOKING" || activeTab === "ORDER" ? alertsLoading : loading)
                ? "animate-spin text-red-600"
                : "text-slate-500"
            }
          />
          Refresh Feed
        </button>
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          onClick={() => setActiveTab("BOOKING")}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition ${
            activeTab === "BOOKING"
              ? "bg-red-600 text-white shadow-md shadow-red-600/20"
              : "bg-white text-slate-700 hover:bg-slate-100 border border-slate-200"
          }`}
        >
          <Briefcase size={14} />
          <span>Service Bookings</span>
          {bookingUnreadCount > 0 && (
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                activeTab === "BOOKING" ? "bg-white text-red-600" : "bg-red-100 text-red-700"
              }`}
            >
              {bookingUnreadCount}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab("ORDER")}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition ${
            activeTab === "ORDER"
              ? "bg-emerald-600 text-white shadow-md shadow-emerald-600/20"
              : "bg-white text-slate-700 hover:bg-slate-100 border border-slate-200"
          }`}
        >
          <ShoppingBag size={14} />
          <span>Store Orders</span>
          {orderUnreadCount > 0 && (
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                activeTab === "ORDER" ? "bg-white text-emerald-700" : "bg-emerald-100 text-emerald-800"
              }`}
            >
              {orderUnreadCount}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab("BROADCAST")}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition ${
            activeTab === "BROADCAST"
              ? "bg-slate-900 text-white shadow-md"
              : "bg-white text-slate-700 hover:bg-slate-100 border border-slate-200"
          }`}
        >
          <Send size={14} />
          <span>Outbound Push Broadcast</span>
        </button>
      </div>

      {(activeTab === "BOOKING" || activeTab === "ORDER") && (() => {
        const isOrderTab = activeTab === "ORDER";
        const visibleList = isOrderTab ? orderAlerts : bookingAlerts;
        const unreadInTab = isOrderTab ? orderUnreadCount : bookingUnreadCount;

        return (
        <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-5 sm:p-6 shadow-sm space-y-4">
          <div className="border-b border-slate-100 pb-3 flex flex-wrap justify-between items-center gap-3">
            <div>
              <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                {isOrderTab ? (
                  <ShoppingBag size={16} className="text-emerald-600" />
                ) : (
                  <Briefcase size={16} className="text-red-600" />
                )}
                {isOrderTab ? "Marketplace Store Order Alerts" : "Doorstep Service Booking Alerts"}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {isOrderTab
                  ? "Persisted order placements, cancellations & dispatch alerts"
                  : "Persisted service bookings, partner acceptances & completions"}
              </p>
            </div>
            <div className="flex items-center gap-3">
              {unreadInTab > 0 && (
                <button
                  onClick={() => handleMarkKindAllRead(isOrderTab ? "ORDER" : "BOOKING")}
                  className="text-xs font-bold text-red-600 hover:text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 px-3 py-1.5 rounded-xl transition"
                >
                  Mark All Read ({unreadInTab})
                </button>
              )}
              <span className="text-xs font-mono font-bold text-slate-400">
                {visibleList.length} Alerts
              </span>
            </div>
          </div>

          {alertsLoading ? (
            <div className="space-y-3 py-4">
              {Array.from({ length: 3 }).map((_, idx) => (
                <div key={idx} className="h-20 bg-slate-100 rounded-xl animate-pulse" />
              ))}
            </div>
          ) : visibleList.length === 0 ? (
            <div className="text-center py-12 px-4 border border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
              <Inbox size={24} className="mx-auto text-slate-400 mb-2" />
              <h4 className="text-slate-900 font-bold text-sm">
                No {isOrderTab ? "Store Order" : "Service Booking"} Alerts Yet
              </h4>
              <p className="text-xs text-slate-500 mt-1">
                New persisted alerts will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {visibleList.map((notif) => (
                <div
                  key={notif._id}
                  className={`border rounded-2xl p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 transition ${
                    notif.isRead
                      ? "bg-slate-50 border-slate-200"
                      : "bg-red-50/40 border-red-200 shadow-xs"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 border ${
                        isOrderTab
                          ? "bg-emerald-50 border-emerald-200 text-emerald-600"
                          : "bg-red-50 border-red-200 text-red-600"
                      }`}
                    >
                      {isOrderTab ? <ShoppingBag size={20} /> : <Briefcase size={20} />}
                    </div>

                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                            isOrderTab
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-red-100 text-red-800"
                          }`}
                        >
                          {notif.type || (isOrderTab ? "ORDER" : "BOOKING")}
                        </span>
                        {notif.referenceId && (
                          <span className="text-[11px] font-mono font-bold text-slate-700 bg-white border border-slate-200 px-2 py-0.5 rounded">
                            {notif.referenceId}
                          </span>
                        )}
                        {!notif.isRead && (
                          <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-[9px] font-black uppercase">
                            Unread
                          </span>
                        )}
                        {notif.createdAt && (
                          <span className="text-[10px] text-slate-400 font-mono flex items-center gap-1">
                            <Clock size={10} />
                            {new Date(notif.createdAt).toLocaleString("en-IN", {
                              day: "2-digit",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        )}
                      </div>

                      {notif.title && (
                        <div className="text-xs font-black text-slate-900">{notif.title}</div>
                      )}
                      <div className="text-xs text-slate-700 font-medium">
                        {notif.message || notif.customerName || "System alert"}
                        {typeof notif.amount === "number" && notif.amount > 0 && (
                          <span className="font-black text-slate-900 ml-2">• ₹{notif.amount}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-stretch sm:self-auto">
                    {!notif.isRead && (
                      <button
                        onClick={() => handleMarkOneRead(notif, false)}
                        className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 transition"
                      >
                        Mark Read
                      </button>
                    )}
                    <button
                      onClick={() => handleMarkOneRead(notif, true)}
                      className="flex-1 sm:flex-none bg-slate-900 hover:bg-black text-white px-4 py-2 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition shadow-sm"
                    >
                      <span>{isOrderTab ? "Open Order" : "Open Booking"}</span>
                      <ArrowRight size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        );
      })()}

      {activeTab === "BROADCAST" && (
        <>
          {successNotice && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-4 rounded-2xl flex items-center gap-2 text-xs font-bold shadow-sm">
              <CheckCircle2 size={18} className="text-emerald-600" />
              Push notification successfully broadcasted to target audience!
            </div>
          )}

          {/* Main Split: Dispatch Form + Broadcast History */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Dispatch Form (1 col) */}
        <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-5 sm:p-6 shadow-sm space-y-4 h-fit">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
              <Send className="text-red-600" size={18} />
              Compose Broadcast
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">Send alert to mobile apps</p>
          </div>

          <form onSubmit={handleSendNotification} className="space-y-3.5">
            <div>
              <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block mb-1">
                Audience Group *
              </label>
              <select
                value={formData.recipientGroup}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    recipientGroup: e.target.value as NotificationBroadcast["recipientGroup"],
                  })
                }
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-900"
              >
                <option value="ALL_CUSTOMERS">All Customers (User App)</option>
                <option value="ALL_PROVIDERS">All Partners / Technicians</option>
                <option value="ALL_USERS">All Users & Partners</option>
                <option value="INDIVIDUAL">Specific Customer by Phone</option>
              </select>
            </div>

            {formData.recipientGroup === "INDIVIDUAL" && (
              <div>
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block mb-1">
                  Recipient 10-Digit Mobile *
                </label>
                <input
                  type="tel"
                  required
                  placeholder="9876543210"
                  value={formData.targetPhone}
                  onChange={(e) => setFormData({ ...formData, targetPhone: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-mono"
                />
              </div>
            )}

            <div>
              <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block mb-1">
                Notification Headline *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. 🔥 Weekend Special: Flat ₹150 OFF!"
                value={formData.title}
                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-bold focus:outline-none focus:border-red-500"
              />
            </div>

            <div>
              <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block mb-1">
                Notification Body *
              </label>
              <textarea
                required
                rows={3}
                placeholder="Type your alert message here..."
                value={formData.body}
                onChange={(e) => setFormData({ ...formData, body: e.target.value })}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-red-500"
              />
            </div>

            <button
              type="submit"
              disabled={isSending}
              className="w-full bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-black py-2.5 rounded-xl text-xs shadow-md shadow-red-600/20 transition flex items-center justify-center gap-2"
            >
              {isSending ? (
                <>
                  <RefreshCw size={14} className="animate-spin" />
                  Broadcasting...
                </>
              ) : (
                <>
                  <Send size={14} />
                  Send Broadcast Push Alert
                </>
              )}
            </button>
          </form>
        </div>

        {/* Right: Broadcast History (2 cols) */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-5 sm:p-6 shadow-sm space-y-4">
          <div className="border-b border-slate-100 pb-3 flex justify-between items-center">
            <div>
              <h3 className="text-base font-black text-slate-900">Broadcast History</h3>
              <p className="text-xs text-slate-500 mt-0.5">Recent notifications sent to devices</p>
            </div>
            <span className="text-xs font-mono font-bold text-slate-400">
              {broadcasts.length} Dispatched
            </span>
          </div>

          {loading ? (
            <div className="space-y-3 py-4">
              {Array.from({ length: 3 }).map((_, idx) => (
                <div key={idx} className="h-20 bg-slate-100 rounded-xl animate-pulse" />
              ))}
            </div>
          ) : broadcasts.length === 0 ? (
            <div className="text-center py-12 px-4 border border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
              <Inbox size={24} className="mx-auto text-slate-400 mb-2" />
              <h4 className="text-slate-900 font-bold text-sm">No Broadcasts Dispatched</h4>
              <p className="text-xs text-slate-500 mt-1">Compose your first alert using the left form.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {broadcasts.map((b) => (
                <div
                  key={b.id}
                  className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex justify-between items-start gap-3 hover:border-slate-300 transition"
                >
                  <div className="space-y-1.5 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-red-100 text-red-700 text-[10px] font-black uppercase">
                        {b.recipientGroup.replace("_", " ")}
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono flex items-center gap-1">
                        <Clock size={10} />
                        {new Date(b.sentAt).toLocaleString("en-IN")}
                      </span>
                    </div>

                    <h4 className="font-bold text-slate-900 text-xs">{b.title}</h4>
                    <p className="text-xs text-slate-600">{b.body}</p>

                    {b.reachCount !== undefined && (
                      <div className="text-[10px] text-emerald-700 font-bold pt-1">
                        ✓ Delivered to {b.reachCount} devices
                      </div>
                    )}
                  </div>

                  <button
                    onClick={() => handleDeleteBroadcast(b.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
                    title="Delete log"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
        </>
      )}
    </div>
  );
}
