import React, { useState, useEffect, useRef } from "react";
import Head from "next/head";
import Link from "next/link";
import { io } from "socket.io-client";
import {
  MapPin,
  RefreshCw,
  Truck,
  Briefcase,
  Phone,
  Navigation,
  Clock,
  CheckCircle2,
  Radio,
  Route,
  X,
} from "lucide-react";
import apiClient from "../api/apiClient";

declare global {
  interface Window {
    L?: any;
  }
}

function decodePolylinePoints(encoded: string): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    let shift = 0;
    let res = 0;
    let byte = 0;
    do {
      if (index >= encoded.length) return pts;
      byte = encoded.charCodeAt(index++) - 63;
      res |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += res & 1 ? ~(res >> 1) : res >> 1;

    shift = 0;
    res = 0;
    do {
      if (index >= encoded.length) return pts;
      byte = encoded.charCodeAt(index++) - 63;
      res |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lng += res & 1 ? ~(res >> 1) : res >> 1;
    pts.push([lat / 1e5, lng / 1e5]);
  }
  return pts;
}

export default function LiveOrdersMapPage() {
  const [activeOrders, setActiveOrders] = useState<any[]>([]);
  const [activeBookings, setActiveBookings] = useState<any[]>([]);
  const [onlineRiders, setOnlineRiders] = useState<any[]>([]);
  const [onlineProviders, setOnlineProviders] = useState<any[]>([]);
  const [recentCompleted, setRecentCompleted] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPin, setSelectedPin] = useState<{ label: string; lat: number; lng: number } | null>(null);
  const [activeRouteOverlay, setActiveRouteOverlay] = useState<{
    referenceId: string;
    kind: "ORDER" | "BOOKING";
    points: Array<[number, number]>;
    distanceText?: string;
    durationText?: string;
    legs?: Array<{ label: string; distanceText: string; durationText: string }>;
  } | null>(null);
  const [timelineDrawerItem, setTimelineDrawerItem] = useState<{
    id: string;
    title: string;
    status: string;
    partnerName?: string;
    partnerPhone?: string;
    timeline: any[];
  } | null>(null);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<any>(null);
  const markersLayerRef = useRef<any>(null);

  const loadLiveSnapshot = async () => {
    try {
      const res = await apiClient.get("/admin/live-tracking");
      if (res.data?.success) {
        setActiveOrders(res.data.activeOrders || []);
        setActiveBookings(res.data.activeBookings || []);
        setOnlineRiders(res.data.onlineRiders || []);
        setOnlineProviders(res.data.onlineProviders || []);
        setRecentCompleted(res.data.recentCompleted || []);
      }
    } catch (err) {
      console.error("Failed to fetch live tracking snapshot:", err);
    } finally {
      setLoading(false);
    }
  };

  const loadRouteForDispatch = async (kind: "ORDER" | "BOOKING", referenceId: string) => {
    try {
      const res = await apiClient.get(
        `/location/directions?kind=${kind}&referenceId=${encodeURIComponent(referenceId)}`
      );
      const d = res.data;
      if (!d?.routeAvailable) {
        setActiveRouteOverlay(null);
        alert(d?.message || "Partner location not available yet.");
        return;
      }
      const points: Array<[number, number]> =
        typeof d.encodedPolyline === "string" && d.encodedPolyline.length > 0
          ? decodePolylinePoints(d.encodedPolyline)
          : [
              ...(d.origin ? [[Number(d.origin.latitude), Number(d.origin.longitude)] as [number, number]] : []),
              ...(d.waypoint ? [[Number(d.waypoint.latitude), Number(d.waypoint.longitude)] as [number, number]] : []),
              ...(d.destination ? [[Number(d.destination.latitude), Number(d.destination.longitude)] as [number, number]] : []),
            ];
      setActiveRouteOverlay({
        referenceId,
        kind,
        points,
        distanceText: d.distanceText,
        durationText: d.durationText,
        legs: Array.isArray(d.legs) ? d.legs : [],
      });
      if (d.origin) {
        setSelectedPin({ label: referenceId, lat: Number(d.origin.latitude), lng: Number(d.origin.longitude) });
      }
    } catch (err: any) {
      alert(err?.response?.data?.message || "Could not load route right now.");
    }
  };

  useEffect(() => {
    loadLiveSnapshot();
    const interval = setInterval(loadLiveSnapshot, 12000);
    return () => clearInterval(interval);
  }, []);

  // Realtime socket updates for live driver / technician GPS telemetry
  useEffect(() => {
    const socketUrl = process.env.NEXT_PUBLIC_SOCKET_URL || "https://multiserviceapp-4pdw.onrender.com";
    const token = typeof window !== "undefined" ? localStorage.getItem("admin_token") || "" : "";
    const socket = io(socketUrl, {
      auth: token ? { token } : undefined,
      transports: ["websocket", "polling"],
    });

    socket.on("order:location-changed", (data: any) => {
      if (!data?.location) return;
      setActiveOrders((prev) =>
        prev.map((o) =>
          o.orderId === data.orderId || o.orderNumber === data.orderNumber
            ? { ...o, driverCoords: data.location }
            : o
        )
      );
    });

    socket.on("provider:location-changed", (data: any) => {
      if (!data?.location) return;
      if (data.bookingId) {
        setActiveBookings((prev) =>
          prev.map((b) => (b.bookingId === data.bookingId ? { ...b, providerCoords: data.location } : b))
        );
      }
    });

    socket.on("order:status-changed", loadLiveSnapshot);
    socket.on("booking:status-changed", loadLiveSnapshot);

    return () => {
      socket.disconnect();
    };
  }, []);

  // Load Leaflet dynamically on client side cleanly without SSR crash
  useEffect(() => {
    if (typeof window === "undefined" || !mapContainerRef.current) return;

    const initLeaflet = () => {
      const L = window.L;
      if (!L || !mapContainerRef.current) return;
      if (!mapInstanceRef.current) {
        const points: Array<[number, number]> = [];
        activeOrders.forEach((order) => {
          const drop = order.deliveryAddress?.coordinates;
          if (Array.isArray(drop) && drop.length === 2) points.push([Number(drop[1]), Number(drop[0])]);
          const rider = order.driverCoords;
          if (rider?.latitude && rider?.longitude) points.push([Number(rider.latitude), Number(rider.longitude)]);
        });
        activeBookings.forEach((booking) => {
          const customer = booking.selectedAddress;
          if (customer?.latitude && customer?.longitude) points.push([Number(customer.latitude), Number(customer.longitude)]);
          const partner = booking.providerCoords;
          if (partner?.latitude && partner?.longitude) points.push([Number(partner.latitude), Number(partner.longitude)]);
        });
        [onlineRiders, onlineProviders].forEach((partners) =>
          partners.forEach((partner) => {
            const coords = partner.currentLocation?.coordinates;
            if (Array.isArray(coords) && coords.length === 2) points.push([Number(coords[1]), Number(coords[0])]);
          })
        );
        const firstPoint = points.find(([lat, lng]) =>
          Number.isFinite(lat) &&
          Number.isFinite(lng) &&
          Math.abs(lat) <= 90 &&
          Math.abs(lng) <= 180 &&
          !(lat === 0 && lng === 0)
        );
        if (!firstPoint) return;
        mapInstanceRef.current = L.map(mapContainerRef.current).setView(firstPoint, 12);
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: "&copy; OpenStreetMap contributors",
        }).addTo(mapInstanceRef.current);
        markersLayerRef.current = L.layerGroup().addTo(mapInstanceRef.current);
      }
      renderMarkers();
    };

    if (window.L) {
      initLeaflet();
      return;
    }

    const cssId = "leaflet-css-cdn";
    if (!document.getElementById(cssId)) {
      const link = document.createElement("link");
      link.id = cssId;
      link.rel = "stylesheet";
      link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
      document.head.appendChild(link);
    }

    const scriptId = "leaflet-js-cdn";
    const existing = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener("load", initLeaflet);
      return;
    }

    const script = document.createElement("script");
    script.id = scriptId;
    script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    script.async = true;
    script.onload = initLeaflet;
    document.body.appendChild(script);
  }, [activeOrders, activeBookings, onlineRiders, onlineProviders]);

  const renderMarkers = () => {
    const L = window.L;
    const map = mapInstanceRef.current;
    const layer = markersLayerRef.current;
    if (!L || !map || !layer) return;

    layer.clearLayers();
    const bounds: [number, number][] = [];

    activeOrders.forEach((o) => {
      if (o.pickupShopLocation?.latitude && o.pickupShopLocation?.longitude) {
        const sLatLng: [number, number] = [Number(o.pickupShopLocation.latitude), Number(o.pickupShopLocation.longitude)];
        bounds.push(sLatLng);
        L.circleMarker(sLatLng, { radius: 7, color: "#ea580c", fillColor: "#f97316", fillOpacity: 0.9 })
          .bindPopup(`<b>Pickup Shop: ${o.pickupShopLocation.name || o.shopName}</b><br/>Order ${o.orderNumber}`)
          .addTo(layer);
      }
      const coords = o.deliveryAddress?.coordinates;
      if (Array.isArray(coords) && coords.length === 2 && Number(coords[1]) && Number(coords[0])) {
        const latlng: [number, number] = [Number(coords[1]), Number(coords[0])];
        bounds.push(latlng);
        L.circleMarker(latlng, { radius: 8, color: "#dc2626", fillColor: "#ef4444", fillOpacity: 0.85 })
          .bindPopup(`<b>Order ${o.orderNumber}</b><br/>Customer: ${o.customerName}<br/>Status: ${o.status}`)
          .addTo(layer);
      }
      if (o.driverCoords?.latitude && o.driverCoords?.longitude) {
        const dLatLng: [number, number] = [Number(o.driverCoords.latitude), Number(o.driverCoords.longitude)];
        bounds.push(dLatLng);
        L.circleMarker(dLatLng, { radius: 9, color: "#1d4ed8", fillColor: "#2563eb", fillOpacity: 0.95 })
          .bindPopup(`<b>Rider on ${o.orderNumber}</b><br/>${o.assignedPartner?.name || o.deliveryInfo?.partnerName || "Rider"}`)
          .addTo(layer);
      }
    });

    activeBookings.forEach((b) => {
      if (b.selectedAddress?.latitude && b.selectedAddress?.longitude) {
        const latlng: [number, number] = [Number(b.selectedAddress.latitude), Number(b.selectedAddress.longitude)];
        bounds.push(latlng);
        L.circleMarker(latlng, { radius: 8, color: "#d97706", fillColor: "#f59e0b", fillOpacity: 0.85 })
          .bindPopup(`<b>Booking ${b.bookingId}</b><br/>${b.serviceTitle}<br/>Status: ${b.status}`)
          .addTo(layer);
      }
      if (b.providerCoords?.latitude && b.providerCoords?.longitude) {
        const pLatLng: [number, number] = [Number(b.providerCoords.latitude), Number(b.providerCoords.longitude)];
        bounds.push(pLatLng);
        L.circleMarker(pLatLng, { radius: 9, color: "#047857", fillColor: "#10b981", fillOpacity: 0.95 })
          .bindPopup(`<b>Tech on ${b.bookingId}</b><br/>${b.assignedPartner?.name || b.providerName || "Partner"}`)
          .addTo(layer);
      }
    });

    onlineRiders.forEach((r) => {
      const c = r.currentLocation?.coordinates;
      if (Array.isArray(c) && c.length === 2 && Number(c[1]) && Number(c[0])) {
        const latlng: [number, number] = [Number(c[1]), Number(c[0])];
        bounds.push(latlng);
        L.circleMarker(latlng, { radius: 6, color: "#0284c7", fillColor: "#38bdf8", fillOpacity: 0.85 })
          .bindPopup(`<b>Online Rider: ${r.name}</b><br/>${r.phone}<br/>Active Jobs: ${r.activeJobCount ?? 0}/${r.maxActiveJobs ?? 3}`)
          .addTo(layer);
      }
    });

    onlineProviders.forEach((p) => {
      const c = p.currentLocation?.coordinates;
      if (Array.isArray(c) && c.length === 2 && Number(c[1]) && Number(c[0])) {
        const latlng: [number, number] = [Number(c[1]), Number(c[0])];
        bounds.push(latlng);
        L.circleMarker(latlng, { radius: 6, color: "#059669", fillColor: "#34d399", fillOpacity: 0.85 })
          .bindPopup(`<b>Online Technician: ${p.name}</b><br/>${p.phone}<br/>Active Jobs: ${p.activeJobCount ?? 0}/${p.maxActiveJobs ?? 1}`)
          .addTo(layer);
      }
    });

    if (activeRouteOverlay && activeRouteOverlay.points.length >= 2) {
      L.polyline(activeRouteOverlay.points, {
        color: activeRouteOverlay.kind === "ORDER" ? "#2563eb" : "#059669",
        weight: 4,
        opacity: 0.85,
      }).addTo(layer);
      activeRouteOverlay.points.forEach((p) => bounds.push(p));
    }

    if (selectedPin) {
      map.setView([selectedPin.lat, selectedPin.lng], 14);
    } else if (bounds.length > 0) {
      try {
        map.fitBounds(bounds, { padding: [30, 30], maxZoom: 14 });
      } catch {}
    }
  };

  useEffect(() => {
    renderMarkers();
  }, [activeOrders, activeBookings, onlineRiders, onlineProviders, selectedPin, activeRouteOverlay]);

  return (
    <>
      <Head>
        <title>Live Orders & Drivers Map | Inisha Super Admin</title>
      </Head>
      <div className="w-full max-w-7xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-2xl font-black text-slate-900 flex items-center gap-2">
              <Navigation className="text-red-600 w-6 h-6" />
              Live Dispatch & Tracking Map
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Real-time GPS radar for active orders, doorstep service jobs, and online riders.
            </p>
          </div>
          <button
            onClick={loadLiveSnapshot}
            className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-50 shadow-sm"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            Refresh Radar
          </button>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white p-4 rounded-2xl border border-slate-200">
            <div className="text-[11px] font-bold text-slate-500 uppercase">Active Store Orders</div>
            <div className="text-2xl font-black text-red-600 mt-1">{activeOrders.length}</div>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200">
            <div className="text-[11px] font-bold text-slate-500 uppercase">Active Service Bookings</div>
            <div className="text-2xl font-black text-amber-600 mt-1">{activeBookings.length}</div>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200">
            <div className="text-[11px] font-bold text-slate-500 uppercase">Online Delivery Riders</div>
            <div className="text-2xl font-black text-blue-600 mt-1">{onlineRiders.length}</div>
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200">
            <div className="text-[11px] font-bold text-slate-500 uppercase">Online Technicians</div>
            <div className="text-2xl font-black text-emerald-600 mt-1">{onlineProviders.length}</div>
          </div>
        </div>

        {/* Interactive Leaflet Map */}
        <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm">
          <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-3 font-bold text-slate-700">
              <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-orange-500" /> Shop Pickup</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-red-500" /> Order Drop</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-blue-600" /> Live Rider</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Service Site</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Live Tech</span>
            </div>
            {activeRouteOverlay ? (
              <div className="flex items-center gap-2 text-[11px] font-bold text-blue-700">
                <span>
                  Route {activeRouteOverlay.referenceId}: {activeRouteOverlay.distanceText || ""} • {activeRouteOverlay.durationText || ""}
                  {activeRouteOverlay.legs && activeRouteOverlay.legs.length > 1
                    ? ` (${activeRouteOverlay.legs.map((l) => `${l.label}: ${l.distanceText}`).join(" | ")})`
                    : ""}
                </span>
                <button
                  onClick={() => setActiveRouteOverlay(null)}
                  className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded-md hover:bg-slate-200"
                >
                  Clear
                </button>
              </div>
            ) : selectedPin ? (
              <span className="text-[11px] font-mono text-slate-500">
                Focused: {selectedPin.label} ({selectedPin.lat.toFixed(4)}, {selectedPin.lng.toFixed(4)})
              </span>
            ) : null}
          </div>
          <div ref={mapContainerRef} className="w-full h-[380px] bg-slate-100 z-0" />
        </div>

        {/* Active Dispatches Lists */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h2 className="font-black text-sm text-slate-900 flex items-center gap-2">
              <Truck className="w-4 h-4 text-blue-600" />
              Active Store / Food / Grocery Orders ({activeOrders.length})
            </h2>
            {activeOrders.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">No active marketplace orders right now.</p>
            ) : (
              activeOrders.map((o) => (
                <div key={o.orderId} className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs flex justify-between items-center gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 flex items-center gap-2">
                      <span>{o.orderNumber}</span>
                      <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 text-[10px]">{o.status}</span>
                    </div>
                    <div className="text-slate-600 truncate">
                      {o.shopName} → {o.customerName} ({o.customerPhone})
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Rider: {o.assignedPartner?.name || o.deliveryInfo?.partnerName || "Unassigned"}
                      {o.liveDistanceKm != null && o.etaMinutes != null
                        ? ` • ${o.liveDistanceKm} km (${o.etaMinutes} min)`
                        : o.assignedPartner?.name || o.deliveryInfo?.partnerName
                        ? " • GPS updating"
                        : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {o.driverCoords?.latitude ? (
                      <button
                        onClick={() => loadRouteForDispatch("ORDER", o.orderNumber || o.orderId)}
                        className="px-2.5 py-1.5 bg-blue-600 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <Route size={12} /> Route
                      </button>
                    ) : null}
                    <button
                      onClick={() =>
                        setTimelineDrawerItem({
                          id: o.orderNumber,
                          title: `${o.shopName} -> ${o.customerName}`,
                          status: o.status,
                          partnerName: o.assignedPartner?.name || o.deliveryInfo?.partnerName,
                          partnerPhone: o.assignedPartner?.phone || o.deliveryInfo?.partnerPhone,
                          timeline: Array.isArray(o.statusHistory) ? o.statusHistory : [],
                        })
                      }
                      className="px-2.5 py-1.5 bg-slate-200 text-slate-800 rounded-lg text-[11px] font-bold"
                    >
                      Timeline
                    </button>
                    <Link
                      href={`/orders?search=${encodeURIComponent(o.orderNumber)}`}
                      className="px-2.5 py-1.5 bg-white border border-slate-200 text-slate-700 rounded-lg text-[11px] font-bold"
                    >
                      Manage
                    </Link>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h2 className="font-black text-sm text-slate-900 flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-amber-600" />
              Active Service Bookings ({activeBookings.length})
            </h2>
            {activeBookings.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">No active doorstep service bookings right now.</p>
            ) : (
              activeBookings.map((b) => (
                <div key={b.bookingId} className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs flex justify-between items-center gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 flex items-center gap-2">
                      <span>{b.bookingId}</span>
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px]">{b.status}</span>
                    </div>
                    <div className="text-slate-600 truncate">
                      {b.serviceTitle} • {b.customerName}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Partner: {b.assignedPartner?.name || b.providerName || "Unassigned"}
                      {b.liveDistanceKm != null && b.etaMinutes != null
                        ? ` • ${b.liveDistanceKm} km (${b.etaMinutes} min)`
                        : b.assignedPartner?.name || b.providerName
                        ? " • GPS updating"
                        : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {b.providerCoords?.latitude ? (
                      <button
                        onClick={() => loadRouteForDispatch("BOOKING", b.bookingId)}
                        className="px-2.5 py-1.5 bg-emerald-600 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <Route size={12} /> Route
                      </button>
                    ) : null}
                    <button
                      onClick={() =>
                        setTimelineDrawerItem({
                          id: b.bookingId,
                          title: `${b.serviceTitle} (${b.customerName})`,
                          status: b.status,
                          partnerName: b.assignedPartner?.name || b.providerName,
                          partnerPhone: b.assignedPartner?.phone || b.providerPhone,
                          timeline: Array.isArray(b.timeline) ? b.timeline : [],
                        })
                      }
                      className="px-2.5 py-1.5 bg-slate-200 text-slate-800 rounded-lg text-[11px] font-bold"
                    >
                      Timeline
                    </button>
                    <Link
                      href={`/bookings?search=${encodeURIComponent(b.bookingId)}`}
                      className="px-2.5 py-1.5 bg-white border border-slate-200 text-slate-700 rounded-lg text-[11px] font-bold"
                    >
                      Manage
                    </Link>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Recently Completed Work / Delivered Feed (Past 12 Hours) */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="font-black text-sm text-slate-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            Recent Work Completed & Delivered (Last 12 Hours: {recentCompleted.length})
          </h2>
          {recentCompleted.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center">No completed jobs or deliveries in the last 12 hours.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {recentCompleted.map((item, idx) => (
                <div key={`${item.referenceId}-${idx}`} className="p-3 bg-emerald-50/50 rounded-xl border border-emerald-200 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-black text-slate-900">{item.referenceId}</span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                      {item.status}
                    </span>
                  </div>
                  <div className="font-bold text-slate-800 truncate">{item.title}</div>
                  <div className="text-slate-600">
                    Customer: {item.customerName} ({item.customerPhone})
                  </div>
                  <div className="text-emerald-800 font-bold">
                    Completed by: {item.partnerName} {item.partnerPhone ? `(${item.partnerPhone})` : ""}
                  </div>
                  <div className="flex justify-between text-[10px] text-slate-500 pt-1">
                    <span className="font-mono font-bold text-slate-800">₹{item.amount}</span>
                    <span>{item.completedAt ? new Date(item.completedAt).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : ""}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {timelineDrawerItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <div className="flex justify-between items-start gap-2">
              <div>
                <span className="font-mono text-xs font-black text-red-600">{timelineDrawerItem.id}</span>
                <h3 className="font-black text-base text-slate-900">{timelineDrawerItem.title}</h3>
                {timelineDrawerItem.partnerName && (
                  <p className="text-xs text-slate-600 mt-0.5">
                    Partner: {timelineDrawerItem.partnerName} {timelineDrawerItem.partnerPhone ? `(${timelineDrawerItem.partnerPhone})` : ""}
                  </p>
                )}
              </div>
              <button
                onClick={() => setTimelineDrawerItem(null)}
                className="p-1.5 rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200"
              >
                <X size={16} />
              </button>
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {timelineDrawerItem.timeline.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center">No timeline events recorded yet.</p>
              ) : (
                timelineDrawerItem.timeline.map((step: any, idx: number) => (
                  <div key={idx} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                    <div className="flex justify-between font-bold text-slate-900">
                      <span>{step.status}</span>
                      <span className="text-[10px] font-mono text-slate-500">
                        {step.timestamp ? new Date(step.timestamp).toLocaleString("en-IN") : ""}
                      </span>
                    </div>
                    {step.note && <div className="text-slate-600 mt-0.5">{step.note}</div>}
                    {step.by && (
                      <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                        Actor: {typeof step.by === "string" ? step.by : `${step.by.name || step.by.role || "System"} (${step.by.role || ""})`}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
