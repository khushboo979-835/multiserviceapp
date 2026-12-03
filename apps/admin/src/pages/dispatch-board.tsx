import React, { useEffect, useState, useMemo } from "react";
import Head from "next/head";
import Link from "next/link";
import {
  Activity,
  Clock,
  CheckCircle2,
  RefreshCw,
  Wrench,
  Bike,
  AlertTriangle,
  Users,
  MapPin,
  ArrowRight,
  RotateCcw,
} from "lucide-react";
import { io } from "socket.io-client";
import apiClient from "../api/apiClient";

export default function LiveDispatchBoardPage() {
  const [board, setBoard] = useState<any>({
    unassignedBookings: [],
    offeredBookings: [],
    activeBookings: [],
    completedBookings: [],
    unassignedOrders: [],
    offeredOrders: [],
    activeOrders: [],
    completedOrders: [],
    partners: [],
  });
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(Date.now());
  const [partnerFilter, setPartnerFilter] = useState<"ALL" | "TECHNICIAN" | "DELIVERY_RIDER">("ALL");

  const fetchBoard = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const res = await apiClient.get("/admin/dispatch-board");
      if (res.data?.success) {
        setBoard(res.data);
      }
    } catch (err) {
      console.warn("Dispatch board load notice:", err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchBoard(false);
    const poll = setInterval(() => fetchBoard(true), 8000);
    const tick = setInterval(() => setNowMs(Date.now()), 1000);

    let socket: any = null;
    try {
      const socketUrl = process.env.NEXT_PUBLIC_SOCKET_URL || "https://multiserviceapp-4pdw.onrender.com";
      const token = typeof window !== "undefined" ? localStorage.getItem("admin_token") || "" : "";
      socket = io(socketUrl, { auth: { token }, transports: ["websocket", "polling"] });
      ["admin:booking:new", "admin:booking:assigned", "admin:booking:status", "admin:order:new", "admin:order:status", "order:status-changed", "booking:status-changed"].forEach(
        (evt) => socket.on(evt, () => fetchBoard(true))
      );
    } catch {}

    return () => {
      clearInterval(poll);
      clearInterval(tick);
      socket?.disconnect();
    };
  }, []);

  const handleUnassign = async (kind: "BOOKING" | "ORDER", id: string) => {
    const reason = window.prompt("Enter reason for unassigning (minimum 3 chars):");
    if (!reason || reason.trim().length < 3) return;
    try {
      const endpoint =
        kind === "BOOKING"
          ? `/bookings/${encodeURIComponent(id)}/unassign-partner`
          : `/orders/${encodeURIComponent(id)}/unassign-partner`;
      await apiClient.post(endpoint, { reason: reason.trim() });
      await fetchBoard(true);
    } catch (err: any) {
      alert(err?.response?.data?.message || "Failed to unassign job");
    }
  };

  const remainingCountdown = (expiresAt?: string) => {
    if (!expiresAt) return "—";
    const diffSec = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - nowMs) / 1000));
    return `${diffSec}s`;
  };

  const formatGpsTime = (ts?: string | null) => {
    if (!ts) return "No GPS yet";
    const mins = Math.floor((nowMs - new Date(ts).getTime()) / 60000);
    if (mins < 1) return "Just now";
    if (mins < 60) return `${mins}m ago`;
    return `${Math.floor(mins / 60)}h ago`;
  };

  const unassignedQueue = useMemo(
    () => [
      ...(board.unassignedBookings || []).map((b: any) => ({ ...b, kind: "BOOKING" })),
      ...(board.unassignedOrders || []).map((o: any) => ({ ...o, kind: "ORDER" })),
    ],
    [board]
  );

  const offeredQueue = useMemo(
    () => [
      ...(board.offeredBookings || []).map((b: any) => ({ ...b, kind: "BOOKING" })),
      ...(board.offeredOrders || []).map((o: any) => ({ ...o, kind: "ORDER" })),
    ],
    [board]
  );

  const activeQueue = useMemo(
    () => [
      ...(board.activeBookings || []).map((b: any) => ({ ...b, kind: "BOOKING" })),
      ...(board.activeOrders || []).map((o: any) => ({ ...o, kind: "ORDER" })),
    ],
    [board]
  );

  const completedToday = useMemo(
    () => [
      ...(board.completedBookings || []).map((b: any) => ({ ...b, kind: "BOOKING" })),
      ...(board.completedOrders || []).map((o: any) => ({ ...o, kind: "ORDER" })),
    ],
    [board]
  );

  const filteredPartners = useMemo(() => {
    const list = board.partners || [];
    if (partnerFilter === "ALL") return list;
    return list.filter((p: any) => p.type === partnerFilter);
  }, [board.partners, partnerFilter]);

  return (
    <div className="w-full max-w-7xl mx-auto space-y-6">
      <Head>
        <title>Live Dispatch Board | Inisha Admin</title>
      </Head>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <Activity className="text-red-600" size={22} />
            Live Dispatch Board
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Real-time overview of Unassigned queue, 90s Partner Offers, Active jobs, Completed today, and Per-Partner capacity.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/bookings"
            className="px-3 py-2 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold text-slate-700"
          >
            Bookings
          </Link>
          <Link
            href="/orders"
            className="px-3 py-2 bg-slate-100 hover:bg-slate-200 rounded-xl text-xs font-bold text-slate-700"
          >
            Orders
          </Link>
          <button
            onClick={() => fetchBoard(false)}
            className="px-3 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
        </div>
      </div>

      {/* 4 Dispatch Columns */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Column 1: Unassigned */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <span className="text-xs font-black text-amber-700 uppercase">Unassigned Queue</span>
            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-black">
              {unassignedQueue.length}
            </span>
          </div>
          {unassignedQueue.length === 0 ? (
            <div className="text-xs text-slate-400 py-6 text-center">No unassigned jobs waiting</div>
          ) : (
            <div className="space-y-2.5 max-h-96 overflow-y-auto">
              {unassignedQueue.map((item: any) => (
                <div key={item.bookingId || item.orderId} className="p-3 rounded-xl border border-amber-200 bg-amber-50/40 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-slate-900">
                      {item.bookingId || item.orderNumber}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-bold">
                      {item.kind === "BOOKING" ? "SERVICE" : "DELIVERY"}
                    </span>
                  </div>
                  <div className="font-semibold text-slate-800 truncate">
                    {item.kind === "BOOKING" ? item.serviceTitle : item.shopName}
                  </div>
                  <div className="text-slate-500 flex items-center justify-between">
                    <span>{item.customerName}</span>
                    <Link
                      href={item.kind === "BOOKING" ? `/bookings?search=${item.bookingId}` : `/orders?search=${item.orderNumber}`}
                      className="text-red-600 font-bold flex items-center gap-0.5 hover:underline"
                    >
                      Assign <ArrowRight size={11} />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Column 2: Assigned Waiting Accept */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <span className="text-xs font-black text-blue-700 uppercase flex items-center gap-1">
              <Clock size={13} /> Waiting Accept
            </span>
            <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[11px] font-black">
              {offeredQueue.length}
            </span>
          </div>
          {offeredQueue.length === 0 ? (
            <div className="text-xs text-slate-400 py-6 text-center">No pending partner offers</div>
          ) : (
            <div className="space-y-2.5 max-h-96 overflow-y-auto">
              {offeredQueue.map((item: any) => {
                const refId = item.bookingId || item.orderNumber || item.orderId;
                return (
                  <div key={refId} className="p-3 rounded-xl border border-blue-200 bg-blue-50/40 text-xs space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-slate-900">{refId}</span>
                      <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-black">
                        {remainingCountdown(item.offerExpiresAt)}
                      </span>
                    </div>
                    <div className="font-semibold text-slate-800">
                      Partner: {item.providerName || item.deliveryInfo?.partnerName || item.assignedPartner?.name || "Partner"}
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[10px] text-slate-500">{item.kind}</span>
                      <button
                        onClick={() => handleUnassign(item.kind, refId)}
                        className="text-[11px] font-bold text-rose-600 hover:underline flex items-center gap-1"
                      >
                        <RotateCcw size={11} /> Unassign
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Column 3: Active Jobs */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <span className="text-xs font-black text-indigo-700 uppercase">Active Jobs</span>
            <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[11px] font-black">
              {activeQueue.length}
            </span>
          </div>
          {activeQueue.length === 0 ? (
            <div className="text-xs text-slate-400 py-6 text-center">No active jobs right now</div>
          ) : (
            <div className="space-y-2.5 max-h-96 overflow-y-auto">
              {activeQueue.map((item: any) => (
                <div key={item.bookingId || item.orderId} className="p-3 rounded-xl border border-indigo-200 bg-indigo-50/40 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-slate-900">{item.bookingId || item.orderNumber}</span>
                    <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-bold">{item.status}</span>
                  </div>
                  <div className="font-semibold text-slate-800">
                    {item.providerName || item.deliveryInfo?.partnerName || item.assignedPartner?.name}
                  </div>
                  <div className="text-slate-500 truncate">{item.customerName}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Column 4: Completed Today */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
            <span className="text-xs font-black text-emerald-700 uppercase flex items-center gap-1">
              <CheckCircle2 size={13} /> Completed Today
            </span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-black">
              {completedToday.length}
            </span>
          </div>
          {completedToday.length === 0 ? (
            <div className="text-xs text-slate-400 py-6 text-center">No completed jobs today</div>
          ) : (
            <div className="space-y-2.5 max-h-96 overflow-y-auto">
              {completedToday.map((item: any) => (
                <div key={item.bookingId || item.orderId} className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/40 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-slate-900">{item.bookingId || item.orderNumber}</span>
                    <span className="font-bold text-emerald-700">₹{item.pricing?.finalAmount || item.pricing?.total || 0}</span>
                  </div>
                  <div className="text-slate-700">
                    {item.providerName || item.deliveryInfo?.partnerName || "Partner"} • {item.paymentStatus}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Per-Partner Capacity Overview */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
            <Users size={16} className="text-red-600" />
            Per-Partner Capacity & GPS Status ({filteredPartners.length})
          </h2>
          <div className="flex items-center gap-2">
            {(["ALL", "TECHNICIAN", "DELIVERY_RIDER"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setPartnerFilter(t)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
                  partnerFilter === t ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600"
                }`}
              >
                {t === "ALL" ? "All Types" : t === "TECHNICIAN" ? "Technicians" : "Delivery Riders"}
              </button>
            ))}
          </div>
        </div>

        {filteredPartners.length === 0 ? (
          <div className="text-center py-8 text-xs text-slate-400">
            No onboarded partners yet. <Link href="/fleet" className="text-red-600 font-bold underline">Onboard one</Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredPartners.map((p: any) => (
              <div key={p.partnerId} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className={`p-1.5 rounded-lg ${p.type === "TECHNICIAN" ? "bg-amber-100 text-amber-700" : "bg-blue-100 text-blue-700"}`}>
                      {p.type === "TECHNICIAN" ? <Wrench size={14} /> : <Bike size={14} />}
                    </span>
                    <div>
                      <div className="font-bold text-slate-900">{p.name}</div>
                      <div className="text-[10px] font-mono text-slate-500">{p.partnerId} • {p.phone}</div>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                      p.isBlocked
                        ? "bg-rose-100 text-rose-700"
                        : p.isOnline
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-slate-200 text-slate-600"
                    }`}
                  >
                    {p.isBlocked ? "BLOCKED" : p.isOnline ? "ONLINE" : "OFFLINE"}
                  </span>
                </div>

                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-600">
                    Load:{" "}
                    <strong className={p.atCapacity ? "text-rose-600" : "text-slate-900"}>
                      {p.activeJobCount}/{p.maxActiveJobs}
                    </strong>{" "}
                    jobs
                  </span>
                  <span className="text-slate-500 flex items-center gap-1">
                    <MapPin size={11} /> {formatGpsTime(p.locationUpdatedAt)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
