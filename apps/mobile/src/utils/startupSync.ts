import AsyncStorage from "@react-native-async-storage/async-storage";
import { apiClient } from "../api/apiClient";
import { StoreOrder, Booking } from "../types";

export const LEGACY_ORDER_STORAGE_KEYS = ["@user_orders", "@booking_history", "@active_booking"];

export interface ReconcileStoresInput {
  orders: StoreOrder[];
  setOrders: (orders: StoreOrder[]) => void;
  bookingHistory: Booking[];
  activeBooking: Booking | null;
  setBookingHistory: (bookings: Booking[]) => void;
  setActiveBooking: (booking: Booking | null) => void;
}

/**
 * Purges any legacy local cache keys and discards locally held orders/bookings
 * that cannot be confirmed against the authoritative MongoDB backend.
 */
export async function reconcileLocalOrdersAndBookings(
  stores: ReconcileStoresInput,
  fetchFn: (path: string) => Promise<any> = async (path) => {
    const res = await apiClient.get(path);
    return res.data;
  }
): Promise<{ removedOrders: number; removedBookings: number }> {
  await AsyncStorage.multiRemove(LEGACY_ORDER_STORAGE_KEYS).catch(() => {});

  const prevOrders = Array.isArray(stores.orders) ? stores.orders : [];
  const prevHistory = Array.isArray(stores.bookingHistory) ? stores.bookingHistory : [];
  const prevActive = stores.activeBooking;

  let serverOrderIds: Set<string> | null = null;
  try {
    const ordersPayload = await fetchFn("/orders/my-orders");
    if (ordersPayload?.success && Array.isArray(ordersPayload.orders)) {
      serverOrderIds = new Set<string>();
      for (const o of ordersPayload.orders) {
        if (o.orderId) serverOrderIds.add(String(o.orderId));
        if (o.orderNumber) serverOrderIds.add(String(o.orderNumber));
        if (o._id) serverOrderIds.add(String(o._id));
      }
    }
  } catch {
    serverOrderIds = null;
  }

  let serverBookingIds: Set<string> | null = null;
  try {
    const bookingsPayload = await fetchFn("/bookings/my-bookings");
    if (bookingsPayload?.success && Array.isArray(bookingsPayload.bookings)) {
      serverBookingIds = new Set<string>();
      for (const b of bookingsPayload.bookings) {
        if (String(b.recordType || b.type || "").toUpperCase() === "PRODUCT_ORDER") continue;
        if (b.bookingId) serverBookingIds.add(String(b.bookingId));
        if (b._id) serverBookingIds.add(String(b._id));
      }
    }
  } catch {
    serverBookingIds = null;
  }

  let removedOrders = 0;
  if (serverOrderIds === null) {
    removedOrders = prevOrders.length;
    stores.setOrders([]);
  } else {
    const validOrders = prevOrders.filter(
      (o) =>
        serverOrderIds!.has(String(o.id || "")) ||
        serverOrderIds!.has(String(o.orderNumber || ""))
    );
    removedOrders = prevOrders.length - validOrders.length;
    if (removedOrders > 0) stores.setOrders(validOrders);
  }

  let removedBookings = 0;
  if (serverBookingIds === null) {
    removedBookings = prevHistory.length + (prevActive ? 1 : 0);
    stores.setBookingHistory([]);
    stores.setActiveBooking(null);
  } else {
    const validHistory = prevHistory.filter(
      (b: any) =>
        serverBookingIds!.has(String(b.id || "")) ||
        serverBookingIds!.has(String(b.bookingId || ""))
    );
    removedBookings += prevHistory.length - validHistory.length;
    if (validHistory.length !== prevHistory.length) {
      stores.setBookingHistory(validHistory);
    }
    if (prevActive) {
      const aId = String((prevActive as any).bookingId || prevActive.id || "");
      if (!serverBookingIds.has(aId)) {
        stores.setActiveBooking(null);
        removedBookings += 1;
      }
    }
  }

  return { removedOrders, removedBookings };
}
