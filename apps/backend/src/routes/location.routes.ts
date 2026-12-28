import { Router, Response } from "express";
import { requireAuth, AuthenticatedRequest } from "../middleware/auth.middleware";
import { Booking } from "../models/Booking";
import Order from "../models/Order";
import Shop from "../models/Shop";
import { Partner } from "../models/Partner";
import {
  DirectionsRateLimitError,
  DirectionsValidationError,
  getDirectionsRoute,
} from "../services/directions.service";
import {
  getValidPartnerLocation,
  isFakeOrDefaultCoordinate,
  isRecentLocation,
} from "../services/partnerDispatch.service";
import { normalizePhoneLast10 } from "../utils/bookingLifecycle";

const router = Router();

/**
 * GET /api/location/cities
 * Returns active operational cities aggregated from MongoDB shops and verified partners.
 */
router.get("/cities", async (_req, res: Response) => {
  try {
    const [shopCities, partnerCities] = await Promise.all([
      Shop.aggregate([
        { $match: { isActive: true, isApproved: true, isBlocked: { $ne: true }, "address.city": { $exists: true, $ne: "" } } },
        { $group: { _id: { city: "$address.city", state: "$address.state" }, shopsCount: { $sum: 1 } } },
      ]),
      Partner.aggregate([
        { $match: { isDeleted: { $ne: true }, isVerified: true, isBlocked: { $ne: true }, city: { $exists: true, $ne: "" } } },
        { $group: { _id: "$city", partnersCount: { $sum: 1 } } },
      ]),
    ]);

    const cityMap = new Map<string, { id: string; cityName: string; state: string; shopsCount: number; partnersCount: number }>();
    for (const s of shopCities) {
      const cityName = String(s._id?.city || "").trim();
      if (!cityName) continue;
      const key = cityName.toLowerCase();
      cityMap.set(key, {
        id: `city_${key.replace(/[^a-z0-9]+/g, "_")}`,
        cityName,
        state: String(s._id?.state || "Bihar").trim() || "Bihar",
        shopsCount: Number(s.shopsCount || 0),
        partnersCount: 0,
      });
    }
    for (const p of partnerCities) {
      const cityName = String(p._id || "").trim();
      if (!cityName) continue;
      const key = cityName.toLowerCase();
      const existing = cityMap.get(key);
      if (existing) {
        existing.partnersCount = Number(p.partnersCount || 0);
      } else {
        cityMap.set(key, {
          id: `city_${key.replace(/[^a-z0-9]+/g, "_")}`,
          cityName,
          state: "Bihar",
          shopsCount: 0,
          partnersCount: Number(p.partnersCount || 0),
        });
      }
    }

    const cities = Array.from(cityMap.values()).sort((a, b) => a.cityName.localeCompare(b.cityName));
    return res.status(200).json({ success: true, cities });
  } catch (error: any) {
    return res.status(503).json({ success: false, message: error?.message || "Failed to load operational cities." });
  }
});

/**
 * GET /api/location/directions
 * Protected backend proxy for Google Directions API (never exposes API key to clients).
 * Supports either:
 *   1) ?kind=BOOKING|ORDER&referenceId=<id> (resolves partner's fresh GPS, shop coords, customer coords from DB)
 *   2) ?originLat=...&originLng=...&destLat=...&destLng=...[&waypointLat=...&waypointLng=...]
 */
router.get("/directions", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const kind = String(req.query.kind || "").toUpperCase();
    const referenceId = String(req.query.referenceId || "").trim();
    const callerKey = String(req.user?.userId || req.user?.id || req.ip || "anonymous");

    if (referenceId && (kind === "BOOKING" || kind === "ORDER")) {
      if (kind === "BOOKING") {
        const query = referenceId.match(/^[0-9a-fA-F]{24}$/)
          ? { $or: [{ _id: referenceId }, { bookingId: referenceId }] }
          : { bookingId: referenceId };
        const booking = await Booking.findOne(query).lean<any>();
        if (!booking) {
          return res.status(404).json({ success: false, message: "Booking not found." });
        }

        const rawUserId = String(req.user?.id || req.user?.userId || "");
        const partnerIdClaim = String(req.user?.assignedPartnerId || req.user?.providerId || "");
        const callerPhone = normalizePhoneLast10(req.user?.phoneNumber || req.user?.phone || "");
        const isAdmin = String(req.user?.role || "").toUpperCase() === "ADMIN";
        const isCustomer =
          (rawUserId && (String(booking.userId) === rawUserId || booking.customerId === rawUserId)) ||
          (callerPhone && normalizePhoneLast10(booking.customerPhone) === callerPhone);
        const isPartner =
          (partnerIdClaim && (booking.providerId === partnerIdClaim || booking.assignedPartner?.partnerId === partnerIdClaim)) ||
          (callerPhone && normalizePhoneLast10(booking.providerPhone || booking.assignedPartner?.phone) === callerPhone);

        if (!isAdmin && !isCustomer && !isPartner) {
          return res.status(403).json({ success: false, message: "Forbidden: unauthorized route lookup." });
        }

        const assignedPid = booking.assignedPartner?.partnerId || booking.providerId || "";
        if (!assignedPid) {
          return res.status(200).json({
            success: true,
            assigned: false,
            routeAvailable: false,
            message: "Awaiting partner assignment",
            distanceKm: null,
            etaMinutes: null,
            encodedPolyline: null,
            legs: [],
          });
        }

        let partnerOrigin: { latitude: number; longitude: number } | null = null;
        if (
          booking.providerCoords?.latitude &&
          booking.providerCoords?.longitude &&
          isRecentLocation(booking.providerCoords.updatedAt) &&
          !isFakeOrDefaultCoordinate(booking.providerCoords.latitude, booking.providerCoords.longitude)
        ) {
          partnerOrigin = {
            latitude: Number(booking.providerCoords.latitude),
            longitude: Number(booking.providerCoords.longitude),
          };
        } else {
          const partnerDoc = await Partner.findOne({ partnerId: assignedPid }).lean<any>().catch(() => null);
          const fresh = getValidPartnerLocation(partnerDoc, true);
          if (fresh) {
            partnerOrigin = { latitude: fresh.latitude, longitude: fresh.longitude };
          }
        }

        const destLat = Number(booking.selectedAddress?.latitude);
        const destLng = Number(booking.selectedAddress?.longitude);
        if (!partnerOrigin || isFakeOrDefaultCoordinate(destLat, destLng)) {
          return res.status(200).json({
            success: true,
            assigned: true,
            routeAvailable: false,
            message: "Partner location not available yet",
            distanceKm: null,
            etaMinutes: null,
            encodedPolyline: null,
            legs: [],
          });
        }

        const route = await getDirectionsRoute({
          origin: partnerOrigin,
          destination: { latitude: destLat, longitude: destLng, label: booking.selectedAddress?.formattedAddress },
          callerKey,
        });

        return res.status(200).json({
          success: true,
          assigned: true,
          routeAvailable: true,
          origin: partnerOrigin,
          destination: { latitude: destLat, longitude: destLng },
          distanceKm: route.totalDistanceKm,
          etaMinutes: route.totalDurationMinutes,
          ...route,
        });
      }

      // ORDER (2-leg partner -> shop -> customer when pre-pickup, or 1-leg partner -> customer if already picked up)
      const orderQuery = referenceId.match(/^[0-9a-fA-F]{24}$/)
        ? { $or: [{ _id: referenceId }, { orderId: referenceId }, { orderNumber: referenceId }] }
        : { $or: [{ orderId: referenceId }, { orderNumber: referenceId }] };
      const order = await Order.findOne(orderQuery).lean<any>();
      if (!order) {
        return res.status(404).json({ success: false, message: "Order not found." });
      }

      const rawUserId = String(req.user?.id || req.user?.userId || "");
      const partnerIdClaim = String(req.user?.assignedPartnerId || req.user?.providerId || "");
      const callerPhone = normalizePhoneLast10(req.user?.phoneNumber || req.user?.phone || "");
      const isAdmin = String(req.user?.role || "").toUpperCase() === "ADMIN";
      const isShopOwner = String(req.user?.role || "").toUpperCase() === "SHOP_OWNER" && req.user?.shopId === order.shopId;
      const isCustomer =
        (rawUserId && (String(order.userId) === rawUserId || order.customerId === rawUserId)) ||
        (callerPhone && normalizePhoneLast10(order.customerPhone || order.deliveryAddress?.phone) === callerPhone);
      const isRider =
        (partnerIdClaim &&
          (order.deliveryInfo?.partnerId === partnerIdClaim || order.assignedPartner?.partnerId === partnerIdClaim)) ||
        (callerPhone &&
          normalizePhoneLast10(order.deliveryInfo?.partnerPhone || order.assignedPartner?.phone) === callerPhone);

      if (!isAdmin && !isShopOwner && !isCustomer && !isRider) {
        return res.status(403).json({ success: false, message: "Forbidden: unauthorized route lookup." });
      }

      const assignedPid = order.deliveryInfo?.partnerId || order.assignedPartner?.partnerId || "";
      if (!assignedPid) {
        return res.status(200).json({
          success: true,
          assigned: false,
          routeAvailable: false,
          message: "Awaiting delivery rider assignment",
          distanceKm: null,
          etaMinutes: null,
          encodedPolyline: null,
          legs: [],
        });
      }

      let riderOrigin: { latitude: number; longitude: number } | null = null;
      if (
        order.driverCoords?.latitude &&
        order.driverCoords?.longitude &&
        isRecentLocation(order.driverCoords.updatedAt) &&
        !isFakeOrDefaultCoordinate(order.driverCoords.latitude, order.driverCoords.longitude)
      ) {
        riderOrigin = {
          latitude: Number(order.driverCoords.latitude),
          longitude: Number(order.driverCoords.longitude),
        };
      } else {
        const partnerDoc = await Partner.findOne({ partnerId: assignedPid }).lean<any>().catch(() => null);
        const fresh = getValidPartnerLocation(partnerDoc, true);
        if (fresh) {
          riderOrigin = { latitude: fresh.latitude, longitude: fresh.longitude };
        }
      }

      const dropCoords = order.deliveryAddress?.coordinates;
      const destLat = Array.isArray(dropCoords) && dropCoords.length === 2 ? Number(dropCoords[1]) : NaN;
      const destLng = Array.isArray(dropCoords) && dropCoords.length === 2 ? Number(dropCoords[0]) : NaN;

      if (!riderOrigin || isFakeOrDefaultCoordinate(destLat, destLng)) {
        return res.status(200).json({
          success: true,
          assigned: true,
          routeAvailable: false,
          message: "Partner location not available yet",
          distanceKm: null,
          etaMinutes: null,
          encodedPolyline: null,
          legs: [],
        });
      }

      const shop = order.shopId ? await Shop.findOne({ shopId: order.shopId }).lean<any>().catch(() => null) : null;
      const shopCoords = shop?.location?.coordinates;
      const hasShopCoords =
        Array.isArray(shopCoords) &&
        shopCoords.length === 2 &&
        !isFakeOrDefaultCoordinate(Number(shopCoords[1]), Number(shopCoords[0]));
      const statusUpper = String(order.status || "").toUpperCase();
      const needsShopStop =
        hasShopCoords && !["PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED"].includes(statusUpper);

      const waypoint = needsShopStop
        ? { latitude: Number(shopCoords[1]), longitude: Number(shopCoords[0]), label: shop?.name || order.shopName }
        : null;

      const route = await getDirectionsRoute({
        origin: riderOrigin,
        waypoint,
        destination: {
          latitude: destLat,
          longitude: destLng,
          label: order.deliveryAddress?.street || "",
        },
        callerKey,
      });

      return res.status(200).json({
        success: true,
        assigned: true,
        routeAvailable: true,
        origin: riderOrigin,
        waypoint,
        destination: { latitude: destLat, longitude: destLng },
        distanceKm: route.totalDistanceKm,
        etaMinutes: route.totalDurationMinutes,
        ...route,
      });
    }

    // Raw coordinate mode
    const originLat = Number(req.query.originLat);
    const originLng = Number(req.query.originLng);
    const destLat = Number(req.query.destLat);
    const destLng = Number(req.query.destLng);
    const hasWaypoint = req.query.waypointLat !== undefined && req.query.waypointLng !== undefined;
    const waypoint = hasWaypoint
      ? {
          latitude: Number(req.query.waypointLat),
          longitude: Number(req.query.waypointLng),
        }
      : null;

    const route = await getDirectionsRoute({
      origin: { latitude: originLat, longitude: originLng },
      destination: { latitude: destLat, longitude: destLng },
      waypoint,
      callerKey,
    });

    return res.status(200).json({
      success: true,
      routeAvailable: true,
      distanceKm: route.totalDistanceKm,
      etaMinutes: route.totalDurationMinutes,
      ...route,
    });
  } catch (error: any) {
    if (error instanceof DirectionsValidationError || error instanceof DirectionsRateLimitError) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    return res.status(500).json({ success: false, message: error?.message || "Failed to compute directions." });
  }
});

export default router;
