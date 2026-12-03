import { Server, Socket } from "socket.io";
import { User } from "../models/User";
import { Booking } from "../models/Booking";
import Order from "../models/Order";
import { DeliveryPartner } from "../models/DeliveryPartner";
import { verifyJwtToken } from "../middleware/auth.middleware";
import { normalizePhoneLast10 } from "../utils/bookingLifecycle";

const extractSocketToken = (socket: Socket): string => {
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === "string" && authToken.trim()) {
    return authToken.replace(/^Bearer\s+/i, "").trim();
  }
  const authHeader = socket.handshake.headers?.authorization;
  if (typeof authHeader === "string" && authHeader.trim()) {
    return authHeader.replace(/^Bearer\s+/i, "").trim();
  }
  const queryToken = socket.handshake.query?.token;
  if (typeof queryToken === "string" && queryToken.trim()) {
    return queryToken.replace(/^Bearer\s+/i, "").trim();
  }
  return "";
};

export const initTrackingSocket = (io: Server) => {
  io.use((socket, next) => {
    const token = extractSocketToken(socket);
    if (!token) {
      socket.data.user = null;
      return next();
    }

    const decoded = verifyJwtToken(token);
    if (!decoded) {
      return next(new Error("Unauthorized: invalid or expired socket token"));
    }

    const isAdminToken =
      decoded.role === "ADMIN" ||
      decoded.role === "admin" ||
      decoded.sub === "admin" ||
      decoded.iss === "inisha-admin";

    socket.data.user = {
      id: String(decoded.userId || decoded.id || (isAdminToken ? "admin" : "")),
      role: isAdminToken ? "ADMIN" : String(decoded.role || "CUSTOMER").toUpperCase(),
      phoneNumber: String(decoded.phoneNumber || decoded.phone || ""),
      assignedPartnerId: String(decoded.assignedPartnerId || decoded.providerId || ""),
      shopId: String(decoded.shopId || ""),
    };

    return next();
  });

  io.on("connection", (socket: Socket) => {
    const user = socket.data.user as
      | { id: string; role: string; phoneNumber: string; assignedPartnerId: string; shopId: string }
      | null;

    if (user) {
      if (user.role === "ADMIN") {
        socket.join("admins");
      }
      if (user.id) {
        socket.join(`user:${user.id}`);
      }
      const cleanPhone = normalizePhoneLast10(user.phoneNumber);
      if (cleanPhone) {
        socket.join(`user:${cleanPhone}`);
      }
      if (["PROVIDER", "TECHNICIAN", "INISHA_DELIVERY", "SHOP_DELIVERY"].includes(user.role)) {
        if (user.id) socket.join(`partner:${user.id}`);
        if (user.assignedPartnerId) socket.join(`partner:${user.assignedPartnerId}`);
        if (cleanPhone) socket.join(`partner:${cleanPhone}`);
      }
      if (user.role === "SHOP_OWNER" && user.shopId) {
        socket.join(`shop:${user.shopId}`);
      }
    }

    socket.on("booking:join-room", async (data: { bookingId?: string }) => {
      const bookingId = data?.bookingId;
      if (!bookingId || !user) return;

      if (user.role === "ADMIN") {
        socket.join(`booking_${bookingId}`);
        return;
      }

      const booking = await Booking.findOne(
        bookingId.match(/^[0-9a-fA-F]{24}$/) ? { $or: [{ _id: bookingId }, { bookingId }] } : { bookingId }
      )
        .select("userId customerId customerPhone providerId providerProfileId deliveryPartnerId providerPhone assignedPartner")
        .lean<any>()
        .catch(() => null);
      if (!booking) return;

      const userPhone = normalizePhoneLast10(user.phoneNumber);
      const custPhone = normalizePhoneLast10(booking.customerPhone || "");
      const partPhone = normalizePhoneLast10(booking.providerPhone || booking.assignedPartner?.phone || "");
      const isParticipant =
        String(booking.userId) === user.id ||
        booking.customerId === user.id ||
        (userPhone && custPhone === userPhone) ||
        booking.providerId === user.id ||
        booking.providerId === user.assignedPartnerId ||
        booking.providerProfileId === user.id ||
        booking.deliveryPartnerId === user.id ||
        booking.assignedPartner?.partnerId === user.assignedPartnerId ||
        (userPhone && partPhone === userPhone);

      if (isParticipant) {
        socket.join(`booking_${bookingId}`);
        if (booking.bookingId) socket.join(`booking_${booking.bookingId}`);
        if (booking._id) socket.join(`booking_${booking._id}`);
      }
    });

    socket.on("order:join-room", async (data: { orderId?: string }) => {
      const orderId = data?.orderId;
      if (!orderId || !user) return;

      if (user.role === "ADMIN") {
        socket.join(`order_${orderId}`);
        return;
      }

      const order = await Order.findOne(
        orderId.match(/^[0-9a-fA-F]{24}$/)
          ? { $or: [{ _id: orderId }, { orderId }, { orderNumber: orderId }] }
          : { $or: [{ orderId }, { orderNumber: orderId }] }
      )
        .select("orderId orderNumber userId customerId customerPhone shopId deliveryInfo assignedPartner")
        .lean<any>()
        .catch(() => null);
      if (!order) return;

      const userPhone = normalizePhoneLast10(user.phoneNumber);
      const custPhone = normalizePhoneLast10(order.customerPhone || "");
      const isParticipant =
        String(order.userId) === user.id ||
        order.customerId === user.id ||
        (userPhone && custPhone === userPhone) ||
        (user.role === "SHOP_OWNER" && user.shopId === order.shopId) ||
        order.assignedPartner?.id === user.id ||
        order.assignedPartner?.partnerId === user.assignedPartnerId ||
        order.deliveryInfo?.partnerId === user.assignedPartnerId;

      if (isParticipant) {
        socket.join(`order_${orderId}`);
        if (order.orderId) socket.join(`order_${order.orderId}`);
        if (order.orderNumber) socket.join(`order_${order.orderNumber}`);
        if (order._id) socket.join(`order_${order._id}`);
      }
    });

    const handleLocationUpdate = async (data: {
      bookingId?: string;
      orderId?: string;
      location: { latitude: number; longitude: number; heading?: number; timestamp?: number };
    }) => {
      if (!user || !data?.location) return;
      const { bookingId, orderId, location } = data;
      const lat = Number(location.latitude);
      const lng = Number(location.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

      try {
        if (user.id.match(/^[0-9a-fA-F]{24}$/)) {
          await User.findByIdAndUpdate(user.id, {
            currentLocation: { type: "Point", coordinates: [lng, lat] },
          }).catch(() => {});
        }
        if (user.assignedPartnerId) {
          await DeliveryPartner.updateOne(
            { partnerId: user.assignedPartnerId },
            { $set: { currentLocation: { type: "Point", coordinates: [lng, lat] } } }
          ).catch(() => {});
        }

        if (bookingId) {
          const booking = await Booking.findOne(
            bookingId.match(/^[0-9a-fA-F]{24}$/) ? { $or: [{ _id: bookingId }, { bookingId }] } : { bookingId }
          )
            .select("bookingId userId customerId providerId providerProfileId deliveryPartnerId assignedPartner")
            .lean<any>()
            .catch(() => null);
          if (!booking) return;

          const isAssigned =
            user.role === "ADMIN" ||
            booking.providerId === user.id ||
            booking.providerId === user.assignedPartnerId ||
            booking.assignedPartner?.partnerId === user.assignedPartnerId;
          if (!isAssigned) return;

          const payload = {
            providerId: booking.providerId || user.id,
            bookingId: booking.bookingId || bookingId,
            location: { latitude: lat, longitude: lng, heading: Number(location.heading || 0), timestamp: Date.now() },
          };
          const rooms = new Set<string>([
            "admins",
            `booking_${bookingId}`,
            ...(booking.bookingId ? [`booking_${booking.bookingId}`] : []),
            `booking_${booking._id}`,
            ...(booking.userId ? [`user:${String(booking.userId)}`] : []),
            ...(booking.customerId ? [`user:${booking.customerId}`] : []),
          ]);
          rooms.forEach((r) => io.to(r).emit("provider:location-changed", payload));
        }

        if (orderId) {
          const order = await Order.findOne(
            orderId.match(/^[0-9a-fA-F]{24}$/)
              ? { $or: [{ _id: orderId }, { orderId }, { orderNumber: orderId }] }
              : { $or: [{ orderId }, { orderNumber: orderId }] }
          )
            .select("orderId orderNumber userId customerId assignedPartner deliveryInfo")
            .lean<any>()
            .catch(() => null);
          if (!order) return;

          const isAssigned =
            user.role === "ADMIN" ||
            order.assignedPartner?.id === user.id ||
            order.assignedPartner?.id === user.assignedPartnerId ||
            order.assignedPartner?.partnerId === user.assignedPartnerId ||
            order.deliveryInfo?.partnerId === user.assignedPartnerId;
          if (!isAssigned) return;

          const payload = {
            orderId: order.orderId,
            orderNumber: order.orderNumber,
            partnerId: order.deliveryInfo?.partnerId || user.assignedPartnerId || user.id,
            location: { latitude: lat, longitude: lng, heading: Number(location.heading || 0), timestamp: Date.now() },
          };
          const rooms = new Set<string>([
            "admins",
            `order_${orderId}`,
            `order_${order.orderId}`,
            ...(order.orderNumber ? [`order_${order.orderNumber}`] : []),
            `order_${order._id}`,
            ...(order.userId ? [`user:${String(order.userId)}`] : []),
            ...(order.customerId ? [`user:${order.customerId}`] : []),
          ]);
          rooms.forEach((r) => {
            io.to(r).emit("order:location-changed", payload);
            io.to(r).emit("provider:location-changed", payload);
          });
        }
      } catch (error) {
        console.warn("Socket telemetry update notice:", error);
      }
    };

    socket.on("provider:update-location", handleLocationUpdate);
    socket.on("order:update-location", handleLocationUpdate);

    socket.on(
      "chat:send-message",
      async (data: { bookingId: string; text: string; timestamp?: string }) => {
        if (!user || !data?.bookingId || !data?.text) return;
        const { bookingId, text, timestamp } = data;
        const booking = await Booking.findOne(
          bookingId.match(/^[0-9a-fA-F]{24}$/) ? { $or: [{ _id: bookingId }, { bookingId }] } : { bookingId }
        )
          .select("userId customerId customerPhone providerId providerPhone assignedPartner")
          .lean<any>()
          .catch(() => null);
        if (!booking) return;

        const userPhone = normalizePhoneLast10(user.phoneNumber);
        const custPhone = normalizePhoneLast10(booking.customerPhone || "");
        const partPhone = normalizePhoneLast10(booking.providerPhone || booking.assignedPartner?.phone || "");
        const allowed =
          user.role === "ADMIN" ||
          String(booking.userId) === user.id ||
          booking.customerId === user.id ||
          (userPhone && custPhone === userPhone) ||
          booking.providerId === user.id ||
          booking.providerId === user.assignedPartnerId ||
          (userPhone && partPhone === userPhone);
        if (!allowed) return;

        io.to(`booking_${bookingId}`).emit("chat:message-received", {
          bookingId,
          senderId: user.id,
          senderRole: user.role,
          text: String(text).slice(0, 1000),
          timestamp: timestamp || new Date().toISOString(),
        });
      }
    );
  });
};
