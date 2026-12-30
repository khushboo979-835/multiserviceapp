import mongoose from "mongoose";
import crypto from "crypto";
import { Server } from "socket.io";
import {
  Partner,
  IPartner,
  PartnerType,
  normalizePartnerPhone,
  hashPartnerPassword,
} from "../models/Partner";
import { ProviderProfile } from "../models/ProviderProfile";
import { DeliveryPartner } from "../models/DeliveryPartner";
import { Booking } from "../models/Booking";
import Order from "../models/Order";
import Shop from "../models/Shop";
import { buildExactPhoneVariants } from "../utils/bookingLifecycle";
import { dispatchNotification, sendExpoPushToRecipient } from "./notification.service";

export const DEFAULT_OFFER_TIMEOUT_SECONDS = Math.max(
  60,
  Number(process.env.PARTNER_OFFER_TIMEOUT_SECONDS || 900)
);
export const LOCATION_FRESHNESS_MS = 15 * 60 * 1000; // 15 minutes

const ACTIVE_BOOKING_STATUSES = ["ASSIGNED", "ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"];
const ACTIVE_ORDER_STATUSES = ["RIDER_ASSIGNED", "RIDER_ACCEPTED", "REACHED_SHOP", "PICKED_UP", "OUT_FOR_DELIVERY"];

export const isFakeOrDefaultCoordinate = (lat?: number | null, lng?: number | null): boolean => {
  if (lat == null || lng == null || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) {
    return true;
  }
  const nLat = Number(lat);
  const nLng = Number(lng);
  return Math.abs(nLat) < 0.001 && Math.abs(nLng) < 0.001 ||
    nLat < -90 || nLat > 90 || nLng < -180 || nLng > 180;
};

export const isRecentLocation = (updatedAt?: Date | string | number | null, maxAgeMs = LOCATION_FRESHNESS_MS): boolean => {
  if (!updatedAt) return false;
  const ts = typeof updatedAt === "number" ? updatedAt : new Date(updatedAt).getTime();
  if (!Number.isFinite(ts) || ts <= 0) return false;
  return Date.now() - ts <= maxAgeMs;
};

export const getValidPartnerLocation = (
  partner: Partial<IPartner> | any,
  requireRecent = true
): { latitude: number; longitude: number; updatedAt: Date } | null => {
  const coords = partner?.currentLocation?.coordinates;
  if (!Array.isArray(coords) || coords.length !== 2) return null;
  const lng = Number(coords[0]);
  const lat = Number(coords[1]);
  if (isFakeOrDefaultCoordinate(lat, lng)) return null;
  const updatedAt = partner?.currentLocation?.updatedAt;
  if (!updatedAt) return null;
  if (requireRecent && !isRecentLocation(updatedAt)) return null;
  return { latitude: lat, longitude: lng, updatedAt: new Date(updatedAt) };
};

export const haversineDistanceKm = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return Number((R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(2));
};

export const estimateEtaMinutes = (distanceKm: number): number => {
  return Math.max(2, Math.round((distanceKm / 24) * 60 + 2));
};

/**
 * Normalizes a catalog/skill string into clean matching tokens so
 * e.g. "cat_ac_repair__abc123" matches "AC Repair & Service".
 */
const tokenizeCategory = (val: string): string[] => {
  return String(val || "")
    .toLowerCase()
    .replace(/^(cat|sub|svc)_/g, "")
    .replace(/__[a-z0-9]+$/gi, "")
    .split(/[\s,_\-&/]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && t !== "and" && t !== "service" && t !== "services");
};

export const doesTechnicianMatchCategory = (
  partner: Pick<IPartner, "serviceCategories" | "skills">,
  booking: { categoryId?: string; subcategoryId?: string; categoryName?: string; serviceTitle?: string; serviceName?: string }
): boolean => {
  const partnerCats = [
    ...(Array.isArray(partner.serviceCategories) ? partner.serviceCategories : []),
    ...(Array.isArray(partner.skills) ? partner.skills : []),
  ]
    .map((s) => String(s).trim())
    .filter(Boolean);

  if (partnerCats.length === 0) return false;
  if (partnerCats.some((c) => c.toUpperCase() === "ALL")) return true;

  const targetRaw = [
    booking.categoryId,
    booking.subcategoryId,
    booking.categoryName,
    booking.serviceTitle,
    booking.serviceName,
  ]
    .filter(Boolean)
    .map((v) => String(v).toLowerCase());

  // Exact ID / slug match first
  const bookingCatLower = String(booking.categoryId || "").toLowerCase();
  const bookingSubLower = String(booking.subcategoryId || "").toLowerCase();
  if (
    partnerCats.some((pc) => {
      const pcl = pc.toLowerCase();
      return (bookingCatLower && pcl === bookingCatLower) || (bookingSubLower && pcl === bookingSubLower);
    })
  ) {
    return true;
  }

  const targetTokens = Array.from(new Set(targetRaw.flatMap((v) => tokenizeCategory(v))));
  if (targetTokens.length === 0) return true;

  const partnerTokens = Array.from(new Set(partnerCats.flatMap((c) => tokenizeCategory(c))));
  return partnerTokens.some((pt) => targetTokens.some((tt) => pt === tt || pt.includes(tt) || tt.includes(pt)));
};

/**
 * Backward-compatible resolver: looks up in unified `Partner` first;
 * if missing locally, hydrates from legacy `ProviderProfile` or `DeliveryPartner` collections.
 */
export const resolveOrHydratePartner = async (
  identifier: string,
  phoneHint?: string
): Promise<IPartner | null> => {
  const cleanId = String(identifier || "").trim();
  const phone10 = normalizePartnerPhone(phoneHint || cleanId);
  const phoneVariants = buildExactPhoneVariants(phone10);

  const orClauses: any[] = [];
  if (cleanId) {
    orClauses.push({ partnerId: cleanId }, { partnerId: cleanId.toUpperCase() });
    if (mongoose.Types.ObjectId.isValid(cleanId)) {
      orClauses.push({ _id: new mongoose.Types.ObjectId(cleanId) });
    }
  }
  if (phone10.length === 10) {
    orClauses.push({ phone: phone10 });
  }
  if (orClauses.length === 0) return null;

  const existing = await Partner.findOne({ isDeleted: { $ne: true }, $or: orClauses });
  if (existing) return existing;

  // Backward compatibility: hydrate legacy DeliveryPartner or ProviderProfile if live DB has not run migration yet
  const legacyOr: any[] = [];
  if (cleanId) {
    legacyOr.push({ partnerId: cleanId }, { partnerId: cleanId.toUpperCase() });
    if (mongoose.Types.ObjectId.isValid(cleanId)) legacyOr.push({ _id: new mongoose.Types.ObjectId(cleanId) });
  }
  if (phoneVariants.length > 0) legacyOr.push({ phone: { $in: phoneVariants } });

  const [legacyProv, legacyDp] = await Promise.all([
    ProviderProfile.findOne({ isDeleted: { $ne: true }, $or: legacyOr }).lean<any>().catch(() => null),
    DeliveryPartner.findOne({ isDeleted: { $ne: true }, $or: legacyOr }).lean<any>().catch(() => null),
  ]);

  if (legacyDp) {
    const p10 = normalizePartnerPhone(legacyDp.phone);
    if (!/^[6-9]\d{9}$/.test(p10)) return null;
    const coords = legacyDp.currentLocation?.coordinates;
    const realLoc =
      Array.isArray(coords) &&
      coords.length === 2 &&
      !isFakeOrDefaultCoordinate(Number(coords[1]), Number(coords[0]))
        ? { type: "Point" as const, coordinates: [Number(coords[0]), Number(coords[1])] as [number, number], updatedAt: legacyDp.updatedAt || new Date() }
        : undefined;
    try {
      return await Partner.create({
        partnerId: legacyDp.partnerId,
        type: "DELIVERY_RIDER",
        deliveryModel: legacyDp.role === "SHOP_DELIVERY" ? "SHOP_DELIVERY" : "INISHA_DELIVERY",
        name: legacyDp.name,
        phone: p10,
        formattedPhone: `+91${p10}`,
        email: legacyDp.email || "",
        passwordHash: legacyDp.password || hashPartnerPassword(crypto.randomBytes(8).toString("hex")),
        mustChangePassword: legacyDp.mustChangePassword !== false,
        vehicleType: legacyDp.vehicleType || "Bike",
        vehicleNumber: legacyDp.vehicleNumber || "",
        licenseNumber: legacyDp.licenseNumber || "",
        aadhaarNumber: legacyDp.aadhaarNumber || "",
        profilePhoto: legacyDp.profilePhoto || "",
        kycStatus: legacyDp.isVerified === false ? "PENDING" : "APPROVED",
        isVerified: legacyDp.isVerified !== false,
        isBlocked: Boolean(legacyDp.isBlocked),
        isOnline: Boolean(legacyDp.isAvailable),
        isDeleted: false,
        ...(realLoc ? { currentLocation: realLoc } : {}),
        activeJobCount: 0,
        maxActiveJobs: 3,
        rating: Number(legacyDp.rating || 0),
        completedJobs: Number(legacyDp.totalDeliveries || 0),
        walletBalance: Number(legacyDp.walletBalance || 0),
        legacyDeliveryPartnerId: String(legacyDp._id),
      });
    } catch (err: any) {
      const existingByPhone = await Partner.findOne({ phone: p10, isDeleted: { $ne: true } });
      if (existingByPhone) return existingByPhone;
      console.warn("[PartnerHydrate DP] failed:", err?.message || err);
      return null;
    }
  }

  if (legacyProv) {
    const p10 = normalizePartnerPhone(legacyProv.phone);
    if (!/^[6-9]\d{9}$/.test(p10)) return null;
    const lat = Number(legacyProv.currentCoords?.latitude);
    const lng = Number(legacyProv.currentCoords?.longitude);
    const realLoc =
      !isFakeOrDefaultCoordinate(lat, lng)
        ? { type: "Point" as const, coordinates: [lng, lat] as [number, number], updatedAt: legacyProv.updatedAt || new Date() }
        : undefined;
    const skills = Array.isArray(legacyProv.skills) ? legacyProv.skills : [];
    try {
      return await Partner.create({
        partnerId: legacyProv.partnerId,
        userId: String(legacyProv.userId || ""),
        type: "TECHNICIAN",
        name: legacyProv.name,
        phone: p10,
        formattedPhone: `+91${p10}`,
        email: legacyProv.email || "",
        passwordHash: legacyProv.passwordHash || hashPartnerPassword(crypto.randomBytes(8).toString("hex")),
        mustChangePassword: legacyProv.mustChangePassword !== false,
        serviceCategories: skills,
        skills,
        documents: Array.isArray(legacyProv.documents) ? legacyProv.documents : [],
        kycStatus: legacyProv.isApproved === false ? "PENDING" : "APPROVED",
        isVerified: legacyProv.isApproved !== false,
        isBlocked: Boolean(legacyProv.isBlocked),
        isOnline: Boolean(legacyProv.isOnline),
        isDeleted: false,
        ...(realLoc ? { currentLocation: realLoc } : {}),
        activeJobCount: 0,
        maxActiveJobs: 1,
        rating: Number(legacyProv.rating || 0),
        reviewCount: Number(legacyProv.reviewCount || 0),
        completedJobs: Number(legacyProv.completedJobs || 0),
        walletBalance: Number(legacyProv.walletBalance || 0),
        legacyProviderProfileId: String(legacyProv._id),
      });
    } catch (err: any) {
      const existingByPhone = await Partner.findOne({ phone: p10, isDeleted: { $ne: true } });
      if (existingByPhone) return existingByPhone;
      console.warn("[PartnerHydrate Prov] failed:", err?.message || err);
      return null;
    }
  }

  return null;
};

/**
 * Reconciles Partner.activeJobCount from authoritative Booking & Order states so counters never drift.
 */
export const reconcilePartnerActiveJobs = async (partnerIdFilter?: string): Promise<void> => {
  const partnerQuery: any = { isDeleted: { $ne: true } };
  if (partnerIdFilter) partnerQuery.partnerId = partnerIdFilter;

  const [partners, activeBookings, activeOrders] = await Promise.all([
    Partner.find(partnerQuery).select("partnerId activeJobCount").lean<any[]>(),
    Booking.find({
      status: { $in: ACTIVE_BOOKING_STATUSES },
      ...(partnerIdFilter
        ? { $or: [{ providerId: partnerIdFilter }, { "assignedPartner.partnerId": partnerIdFilter }] }
        : {}),
    })
      .select("providerId assignedPartner.partnerId")
      .lean<any[]>(),
    Order.find({
      status: { $in: ACTIVE_ORDER_STATUSES },
      ...(partnerIdFilter
        ? { $or: [{ "deliveryInfo.partnerId": partnerIdFilter }, { "assignedPartner.partnerId": partnerIdFilter }] }
        : {}),
    })
      .select("deliveryInfo.partnerId assignedPartner.partnerId")
      .lean<any[]>(),
  ]);

  const counts = new Map<string, number>();
  for (const b of activeBookings) {
    const pid = String(b.assignedPartner?.partnerId || b.providerId || "").trim();
    if (pid) counts.set(pid, (counts.get(pid) || 0) + 1);
  }
  for (const o of activeOrders) {
    const pid = String(o.deliveryInfo?.partnerId || o.assignedPartner?.partnerId || "").trim();
    if (pid) counts.set(pid, (counts.get(pid) || 0) + 1);
  }

  const bulkOps: any[] = [];
  for (const p of partners) {
    const actual = counts.get(p.partnerId) || 0;
    if (Number(p.activeJobCount || 0) !== actual) {
      bulkOps.push({
        updateOne: {
          filter: { _id: p._id },
          update: { $set: { activeJobCount: actual } },
        },
      });
    }
  }
  if (bulkOps.length > 0) {
    await Partner.bulkWrite(bulkOps).catch(() => {});
  }
};

export const releasePartnerSlotAtomic = async (
  partnerId?: string | null,
  options?: { completed?: boolean; earningsToCredit?: number }
): Promise<void> => {
  const cleanId = String(partnerId || "").trim();
  if (!cleanId) return;

  const decremented = await Partner.findOneAndUpdate(
    { partnerId: cleanId, activeJobCount: { $gt: 0 } },
    {
      $inc: {
        activeJobCount: -1,
        ...(options?.completed ? { completedJobs: 1 } : {}),
        ...(options?.completed && options?.earningsToCredit && options.earningsToCredit > 0
          ? { walletBalance: options.earningsToCredit }
          : {}),
      },
    }
  ).catch(() => null);

  if (options?.completed && !decremented) {
    // Credit wallet / completed counter if activeJobCount was already 0 (e.g. legacy unassigned edge)
    await Partner.findOneAndUpdate(
      { partnerId: cleanId },
      {
        $inc: {
          completedJobs: 1,
          ...(options?.earningsToCredit && options.earningsToCredit > 0
            ? { walletBalance: options.earningsToCredit }
            : {}),
        },
      }
    ).catch(() => {});
  }
};

export const sendWithdrawalToPartner = async (params: {
  io?: Server;
  partnerId?: string | null;
  partnerPhone?: string;
  jobKind: "BOOKING" | "ORDER";
  referenceId: string;
  reason: string;
}): Promise<void> => {
  const pid = String(params.partnerId || "").trim();
  if (!pid) return;

  await dispatchNotification({
    io: params.io,
    kind: params.jobKind,
    recipientRole: "PARTNER",
    recipientId: pid,
    recipientPhone: params.partnerPhone,
    type: params.jobKind === "BOOKING" ? "BOOKING_CANCELLED" : "ORDER_CANCELLED",
    title: "Job Offer Withdrawn",
    message: `${params.jobKind === "BOOKING" ? "Service" : "Delivery"} #${params.referenceId} was withdrawn: ${params.reason}`,
    referenceId: params.referenceId,
    socketEvent: "partner:job-withdrawn",
    socketPayload: {
      kind: params.jobKind,
      referenceId: params.referenceId,
      reason: params.reason,
      timestamp: Date.now(),
    },
  });
};

/**
 * Concurrency-safe atomic service booking assignment.
 */
export const assignBookingAtomic = async (params: {
  bookingIdParam: string;
  partnerIdInput: string;
  partnerPhone?: string;
  reassign?: boolean;
  reason?: string;
  allowOverride?: boolean;
  promisedServiceTime?: string;
  actor: { role: string; id: string; name: string };
  io?: Server;
}): Promise<{ ok: true; booking: any; partner: IPartner } | { ok: false; status: number; message: string }> => {
  const { bookingIdParam, partnerIdInput, partnerPhone, reassign, reason, allowOverride, promisedServiceTime, actor, io } =
    params;

  const query = bookingIdParam.match(/^[0-9a-fA-F]{24}$/)
    ? { $or: [{ _id: bookingIdParam }, { bookingId: bookingIdParam }] }
    : { bookingId: bookingIdParam };

  const currentBooking = await Booking.findOne(query).lean<any>();
  if (!currentBooking) {
    return { ok: false, status: 404, message: "Booking not found." };
  }

  const normalizedStatus = String(currentBooking.status || "").toUpperCase();
  if (["COMPLETED", "CANCELLED", "IN_PROGRESS"].includes(normalizedStatus)) {
    return {
      ok: false,
      status: 409,
      message: `Cannot assign partner when booking is ${normalizedStatus}.`,
    };
  }

  const isAlreadyAssigned = Boolean(currentBooking.providerId || currentBooking.assignedPartner?.partnerId);
  if (isAlreadyAssigned && !reassign) {
    return {
      ok: false,
      status: 409,
      message: `Booking is already assigned to ${currentBooking.providerName || currentBooking.providerId}. Use Reassign instead.`,
    };
  }

  if (reassign && (!reason || reason.trim().length < 3)) {
    return { ok: false, status: 400, message: "Reassignment requires a reason (minimum 3 characters)." };
  }

  const partner = await resolveOrHydratePartner(partnerIdInput, partnerPhone);
  if (!partner) {
    return { ok: false, status: 404, message: "Partner not found in unified Partner directory." };
  }

  const isMobilePickupJob =
    currentBooking.categoryId === "cat_mobile" ||
    currentBooking.repairLogistics?.mode === "PICKUP_SHOP_RETURN" ||
    /mobile\s*repair/i.test(String(currentBooking.categoryName || currentBooking.serviceTitle || ""));

  if (partner.type !== "TECHNICIAN" && !(isMobilePickupJob && partner.type === "DELIVERY_RIDER")) {
    return {
      ok: false,
      status: 400,
      message: `Role mismatch: ${partner.name} is a Delivery Rider, not a Service Technician.`,
    };
  }

  if (!partner.isVerified || partner.kycStatus === "REJECTED") {
    return { ok: false, status: 400, message: `Partner ${partner.name} is not KYC-verified.` };
  }
  if (partner.isBlocked) {
    return { ok: false, status: 403, message: `Partner ${partner.name} is blocked by Admin.` };
  }
  if (!partner.isOnline && !allowOverride) {
    return {
      ok: false,
      status: 400,
      message: `Partner ${partner.name} is currently Offline. Confirm explicit override with reason to dispatch anyway.`,
    };
  }
  if (allowOverride && (!reason || reason.trim().length < 3)) {
    return {
      ok: false,
      status: 400,
      message: "Dispatch override for offline/at-capacity partner requires a written reason (min 3 chars).",
    };
  }

  if (isAlreadyAssigned && currentBooking.providerId === partner.partnerId) {
    return {
      ok: false,
      status: 409,
      message: `Partner ${partner.name} already holds this booking.`,
    };
  }

  if (partner.type === "TECHNICIAN" && !doesTechnicianMatchCategory(partner, currentBooking)) {
    return {
      ok: false,
      status: 400,
      message: `Category mismatch: Partner ${partner.name} (${(partner.serviceCategories || partner.skills || []).join(", ") || "no skills"}) does not cover '${currentBooking.categoryName || currentBooking.serviceTitle || currentBooking.categoryId}'.`,
    };
  }

  // Atomic capacity check & increment on Partner
  const capacityFilter: any = {
    partnerId: partner.partnerId,
    type: isMobilePickupJob ? { $in: ["TECHNICIAN", "DELIVERY_RIDER"] } : "TECHNICIAN",
    isDeleted: { $ne: true },
    isBlocked: false,
    isVerified: true,
  };
  if (!allowOverride) {
    capacityFilter.$expr = { $lt: ["$activeJobCount", "$maxActiveJobs"] };
  }

  const acquiredPartner = await Partner.findOneAndUpdate(
    capacityFilter,
    { $inc: { activeJobCount: 1 } },
    { new: true }
  );

  if (!acquiredPartner) {
    return {
      ok: false,
      status: 409,
      message: `Partner ${partner.name} is at full capacity (${partner.activeJobCount}/${partner.maxActiveJobs} active jobs) or unavailable.`,
    };
  }

  const generatedOtp =
    (currentBooking.startServiceOtp && currentBooking.startServiceOtp.length === 4 ? currentBooking.startServiceOtp : "") ||
    (currentBooking.otp && currentBooking.otp.length === 4 ? currentBooking.otp : "") ||
    crypto.randomInt(1000, 10000).toString();

  const now = new Date();
  const offerExpiresAt = new Date(now.getTime() + DEFAULT_OFFER_TIMEOUT_SECONDS * 1000);
  const oldPartnerId = currentBooking.assignedPartner?.partnerId || currentBooking.providerId || "";
  const oldPartnerPhone = currentBooking.assignedPartner?.phone || currentBooking.providerPhone || "";

  const bookingCondition: any = {
    _id: currentBooking._id,
    status: { $nin: ["COMPLETED", "CANCELLED", "IN_PROGRESS"] },
  };
  if (!reassign) {
    bookingCondition.$or = [{ providerId: null }, { providerId: "" }, { providerId: { $exists: false } }];
  } else {
    // Ensure another admin didn't already change the assignee while we were validating
    bookingCondition.providerId = oldPartnerId;
  }

  const assignedPartnerPayload = {
    id: acquiredPartner.partnerId,
    partnerId: acquiredPartner.partnerId,
    providerProfileId: acquiredPartner.legacyProviderProfileId || String(acquiredPartner._id),
    name: acquiredPartner.name,
    phone: acquiredPartner.formattedPhone || `+91${acquiredPartner.phone}`,
    vehicleType: acquiredPartner.vehicleType || "Technician",
    vehicleNumber: acquiredPartner.vehicleNumber || "",
    photo: acquiredPartner.profilePhoto || "",
    photoUrl: acquiredPartner.profilePhoto || "",
    rating: Number(acquiredPartner.rating || 0),
  };

  const assignmentEntries: any[] = [];
  if (reassign && oldPartnerId) {
    assignmentEntries.push({
      partnerId: oldPartnerId,
      partnerName: currentBooking.providerName || "",
      action: "REASSIGNED",
      reason: reason || "Reassigned by Admin",
      by: actor,
      at: now,
    });
  }
  assignmentEntries.push({
    partnerId: acquiredPartner.partnerId,
    partnerName: acquiredPartner.name,
    action: "ASSIGNED",
    reason: reason || "Dispatched by Admin",
    by: actor,
    at: now,
  });

  const updatedBooking = await Booking.findOneAndUpdate(
    bookingCondition,
    {
      $set: {
        providerId: acquiredPartner.partnerId,
        providerProfileId: acquiredPartner.legacyProviderProfileId || String(acquiredPartner._id),
        providerName: acquiredPartner.name,
        providerPhone: acquiredPartner.formattedPhone || `+91${acquiredPartner.phone}`,
        providerVehicle: acquiredPartner.vehicleNumber || acquiredPartner.vehicleType || "",
        providerRating: Number(acquiredPartner.rating || 0),
        otp: generatedOtp,
        startServiceOtp: generatedOtp,
        status: "ASSIGNED",
        offerStatus: "OFFERED",
        offerSentAt: now,
        offerExpiresAt,
        ...(promisedServiceTime ? { promisedServiceTime } : {}),
        ...(allowOverride
          ? { dispatchOverride: { isOverride: true, reason: reason || "", by: actor.name, at: now } }
          : {}),
        assignedPartner: assignedPartnerPayload,
      },
      $push: {
        timeline: {
          status: "ASSIGNED",
          timestamp: now,
          by: actor,
          note: reassign
            ? `Reassigned from ${currentBooking.providerName || oldPartnerId} to ${acquiredPartner.name}. Reason: ${reason}`
            : `Technician ${acquiredPartner.name} assigned (offer expires in ${DEFAULT_OFFER_TIMEOUT_SECONDS}s).`,
        },
        assignmentHistory: { $each: assignmentEntries },
      },
    },
    { new: true }
  );

  if (!updatedBooking) {
    // Rollback Partner activeJobCount because another concurrent caller claimed or mutated the booking
    await releasePartnerSlotAtomic(acquiredPartner.partnerId);
    return {
      ok: false,
      status: 409,
      message: "Concurrent update detected: this booking was already assigned or modified by another request.",
    };
  }

  // If reassigned from a previous partner, release old slot and withdraw job from old partner ONLY
  const refId = updatedBooking.bookingId || String(updatedBooking._id);
  if (reassign && oldPartnerId && oldPartnerId !== acquiredPartner.partnerId) {
    await releasePartnerSlotAtomic(oldPartnerId);
    await sendWithdrawalToPartner({
      io,
      partnerId: oldPartnerId,
      partnerPhone: oldPartnerPhone,
      jobKind: "BOOKING",
      referenceId: refId,
      reason: reason || "Reassigned by Admin",
    });
  }

  // Notify ONLY the newly assigned partner (room partner:<partnerId> + high-priority Expo push)
  if (io) {
    const statusPayload = {
      bookingId: refId,
      status: "ASSIGNED",
      offerStatus: "OFFERED",
      offerExpiresAt,
      providerId: acquiredPartner.partnerId,
      providerName: acquiredPartner.name,
      providerPhone: assignedPartnerPayload.phone,
      providerVehicle: assignedPartnerPayload.vehicleNumber,
      assignedPartner: assignedPartnerPayload,
      timeline: updatedBooking.timeline,
    };
    const custRooms = new Set<string>([
      "admins",
      `booking_${refId}`,
      `booking_${updatedBooking._id}`,
      ...(updatedBooking.userId ? [`user:${String(updatedBooking.userId)}`] : []),
      ...(updatedBooking.customerId ? [`user:${updatedBooking.customerId}`] : []),
    ]);
    custRooms.forEach((r) => {
      io.to(r).emit("booking:status-changed", statusPayload);
      io.to(r).emit("booking:status", statusPayload);
    });

    // Send Job Offer exclusively to assigned partner rooms (io.to(array) deduplicates per socket!)
    const targetRooms = Array.from(
      new Set(
        [
          `partner:${acquiredPartner.partnerId}`,
          acquiredPartner.userId ? `partner:${acquiredPartner.userId}` : "",
          acquiredPartner.phone ? `partner:${normalizePartnerPhone(acquiredPartner.phone)}` : "",
        ].filter(Boolean)
      )
    );
    io.to(targetRooms).emit("partner:job-assigned", {
      kind: "BOOKING",
      bookingId: refId,
      serviceName: updatedBooking.serviceTitle || updatedBooking.serviceName,
      categoryName: updatedBooking.categoryName,
      scheduledDate: updatedBooking.scheduledDate,
      scheduledTime: updatedBooking.scheduledTime,
      amount: updatedBooking.pricing?.finalAmount,
      earnings: updatedBooking.pricing?.providerEarnings,
      paymentMethod: updatedBooking.paymentMethod,
      paymentStatus: updatedBooking.paymentStatus,
      customerName: updatedBooking.customerName,
      customerPhone: updatedBooking.customerPhone,
      address: updatedBooking.selectedAddress?.formattedAddress,
      landmark: updatedBooking.selectedAddress?.landmark,
      selectedAddress: updatedBooking.selectedAddress,
      offerExpiresAt,
      timeoutSeconds: DEFAULT_OFFER_TIMEOUT_SECONDS,
    });
    io.to("admins").emit("admin:booking:assigned", {
      bookingId: refId,
      partnerId: acquiredPartner.partnerId,
      partnerName: acquiredPartner.name,
      offerExpiresAt,
    });
  }

  const serviceLabel = updatedBooking.serviceTitle || updatedBooking.serviceName || "Service Job";
  const bookingCustName = updatedBooking.customerName || "Customer";
  const bookingTotalAmt = Number(updatedBooking.pricing?.finalAmount ?? 0);
  const bookingPartnerEarn = Number(updatedBooking.pricing?.providerEarnings ?? 0);

  await dispatchNotification({
    io,
    kind: "BOOKING",
    recipientRole: "PARTNER",
    recipientId: acquiredPartner.partnerId,
    recipientPhone: acquiredPartner.phone,
    type: "BOOKING_ASSIGNED",
    title: "New Service Job Offer!",
    message: `${serviceLabel} for ${bookingCustName} (#${refId}) • Price ₹${bookingTotalAmt} • Earning ₹${bookingPartnerEarn}. Tap to Accept.`,
    referenceId: refId,
    entityId: String(updatedBooking._id),
    customerName: bookingCustName,
    customerPhone: updatedBooking.customerPhone,
    amount: bookingPartnerEarn || bookingTotalAmt,
  });

  if (updatedBooking.customerId || updatedBooking.userId) {
    await sendExpoPushToRecipient({
      recipientId: String(updatedBooking.userId || updatedBooking.customerId),
      recipientPhone: updatedBooking.customerPhone,
      title: "Technician Assigned",
      body: `${acquiredPartner.name} has been assigned to booking #${refId}.`,
      data: { kind: "BOOKING", referenceId: refId },
    });
  }

  return { ok: true, booking: updatedBooking, partner: acquiredPartner };
};

/**
 * Concurrency-safe atomic delivery order rider assignment.
 */
export const assignOrderRiderAtomic = async (params: {
  orderIdParam: string;
  partnerIdInput: string;
  partnerPhone?: string;
  reassign?: boolean;
  reason?: string;
  allowOverride?: boolean;
  promisedDeliveryTime?: string;
  actor: { role: string; id: string; name: string };
  io?: Server;
}): Promise<{ ok: true; order: any; partner: IPartner } | { ok: false; status: number; message: string }> => {
  const { orderIdParam, partnerIdInput, partnerPhone, reassign, reason, allowOverride, promisedDeliveryTime, actor, io } =
    params;

  const query = orderIdParam.match(/^[0-9a-fA-F]{24}$/)
    ? { $or: [{ _id: orderIdParam }, { orderId: orderIdParam }, { orderNumber: orderIdParam }] }
    : { $or: [{ orderId: orderIdParam }, { orderNumber: orderIdParam }] };

  const currentOrder = await Order.findOne(query).lean<any>();
  if (!currentOrder) {
    return { ok: false, status: 404, message: "Order not found." };
  }

  const curStatus = String(currentOrder.status || "").toUpperCase();
  if (["DELIVERED", "CANCELLED", "PICKED_UP", "OUT_FOR_DELIVERY"].includes(curStatus)) {
    return {
      ok: false,
      status: 409,
      message: `Cannot assign rider when order is already ${curStatus}.`,
    };
  }

  const eligibleForAssign = ["PLACED", "SHOP_ACCEPTED", "PREPARING", "READY_FOR_PICKUP", "ADMIN_APPROVED", "APPROVED", "RIDER_ASSIGNED", "RIDER_ACCEPTED"];
  if (!eligibleForAssign.includes(curStatus)) {
    return { ok: false, status: 409, message: `Order status '${curStatus}' cannot be assigned.` };
  }

  const oldPartnerId = currentOrder.deliveryInfo?.partnerId || currentOrder.assignedPartner?.partnerId || "";
  const oldPartnerPhone = currentOrder.deliveryInfo?.partnerPhone || currentOrder.assignedPartner?.phone || "";
  if (oldPartnerId && !reassign) {
    return {
      ok: false,
      status: 409,
      message: `Order is already assigned to ${currentOrder.deliveryInfo?.partnerName || oldPartnerId}. Use Reassign instead.`,
    };
  }
  if (reassign && (!reason || reason.trim().length < 3)) {
    return { ok: false, status: 400, message: "Reassignment requires a reason (minimum 3 characters)." };
  }

  const partner = await resolveOrHydratePartner(partnerIdInput, partnerPhone);
  if (!partner) {
    return { ok: false, status: 404, message: "Delivery partner not found." };
  }

  if (partner.type !== "DELIVERY_RIDER") {
    return {
      ok: false,
      status: 400,
      message: `Role mismatch: ${partner.name} is a Service Technician, not a Delivery Rider.`,
    };
  }

  if (!partner.isVerified || partner.kycStatus === "REJECTED") {
    return { ok: false, status: 400, message: `Rider ${partner.name} is not verified.` };
  }
  if (partner.isBlocked) {
    return { ok: false, status: 403, message: `Rider ${partner.name} is blocked by Admin.` };
  }
  if (!partner.isOnline && !allowOverride) {
    return {
      ok: false,
      status: 400,
      message: `Rider ${partner.name} is currently Offline. Confirm explicit override with reason to assign anyway.`,
    };
  }
  if (allowOverride && (!reason || reason.trim().length < 3)) {
    return {
      ok: false,
      status: 400,
      message: "Dispatch override requires a written reason (min 3 chars).",
    };
  }
  if (oldPartnerId && oldPartnerId === partner.partnerId) {
    return { ok: false, status: 409, message: `Rider ${partner.name} already holds this order.` };
  }

  // Atomic capacity check & increment
  const capacityFilter: any = {
    partnerId: partner.partnerId,
    type: "DELIVERY_RIDER",
    isDeleted: { $ne: true },
    isBlocked: false,
    isVerified: true,
  };
  if (!allowOverride) {
    capacityFilter.$expr = { $lt: ["$activeJobCount", "$maxActiveJobs"] };
  }

  const acquiredRider = await Partner.findOneAndUpdate(
    capacityFilter,
    { $inc: { activeJobCount: 1 } },
    { new: true }
  );

  if (!acquiredRider) {
    return {
      ok: false,
      status: 409,
      message: `Rider ${partner.name} is at full capacity (${partner.activeJobCount}/${partner.maxActiveJobs} active deliveries) or unavailable.`,
    };
  }

  const now = new Date();
  const offerExpiresAt = new Date(now.getTime() + DEFAULT_OFFER_TIMEOUT_SECONDS * 1000);
  const pickupOtp = currentOrder.deliveryInfo?.pickupOtp || crypto.randomInt(1000, 10000).toString();
  const deliveryOtp = currentOrder.deliveryInfo?.deliveryOtp || crypto.randomInt(1000, 10000).toString();
  const formattedPhone = acquiredRider.formattedPhone || `+91${acquiredRider.phone}`;
  const vehicleDisplay = acquiredRider.vehicleNumber || acquiredRider.vehicleType || "Bike";

  const orderCondition: any = {
    _id: currentOrder._id,
    status: { $nin: ["DELIVERED", "CANCELLED", "PICKED_UP", "OUT_FOR_DELIVERY"] },
  };
  if (!reassign) {
    orderCondition["deliveryInfo.partnerId"] = { $in: ["", null] };
  } else {
    orderCondition["deliveryInfo.partnerId"] = oldPartnerId;
  }

  const assignedPartnerPayload = {
    id: acquiredRider.partnerId,
    partnerId: acquiredRider.partnerId,
    name: acquiredRider.name,
    phone: formattedPhone,
    vehicleType: acquiredRider.vehicleType || "Bike",
    vehicleNumber: vehicleDisplay,
    photo: acquiredRider.profilePhoto || "",
    photoUrl: acquiredRider.profilePhoto || "",
    rating: Number(acquiredRider.rating || 0),
  };

  const assignmentEntries: any[] = [];
  if (reassign && oldPartnerId) {
    assignmentEntries.push({
      partnerId: oldPartnerId,
      partnerName: currentOrder.deliveryInfo?.partnerName || "",
      action: "REASSIGNED",
      reason: reason || "Reassigned by Admin",
      by: actor,
      at: now,
    });
  }
  assignmentEntries.push({
    partnerId: acquiredRider.partnerId,
    partnerName: acquiredRider.name,
    action: "ASSIGNED",
    reason: reason || "Dispatched by Admin",
    by: actor,
    at: now,
  });

  const updatedOrder = await Order.findOneAndUpdate(
    orderCondition,
    {
      $set: {
        status: "RIDER_ASSIGNED",
        offerStatus: "OFFERED",
        offerSentAt: now,
        offerExpiresAt,
        ...(promisedDeliveryTime
          ? { promisedDeliveryTime, estimatedDeliveryTime: promisedDeliveryTime }
          : {}),
        ...(allowOverride
          ? { dispatchOverride: { isOverride: true, reason: reason || "", by: actor.name, at: now } }
          : {}),
        "deliveryInfo.deliveryModel": acquiredRider.deliveryModel || "INISHA_DELIVERY",
        "deliveryInfo.partnerId": acquiredRider.partnerId,
        "deliveryInfo.partnerName": acquiredRider.name,
        "deliveryInfo.partnerPhone": formattedPhone,
        "deliveryInfo.partnerVehicle": vehicleDisplay,
        "deliveryInfo.assignedAt": now,
        "deliveryInfo.pickupOtp": pickupOtp,
        "deliveryInfo.deliveryOtp": deliveryOtp,
        assignedPartner: assignedPartnerPayload,
      },
      $push: {
        statusHistory: {
          status: "RIDER_ASSIGNED",
          timestamp: now,
          by: actor,
          note: reassign
            ? `Reassigned from ${currentOrder.deliveryInfo?.partnerName || oldPartnerId} to ${acquiredRider.name}. Reason: ${reason}`
            : `Delivery rider ${acquiredRider.name} (${formattedPhone}) assigned (offer expires in ${DEFAULT_OFFER_TIMEOUT_SECONDS}s).`,
        },
        assignmentHistory: { $each: assignmentEntries },
      },
    },
    { new: true }
  );

  if (!updatedOrder) {
    await releasePartnerSlotAtomic(acquiredRider.partnerId);
    return {
      ok: false,
      status: 409,
      message: "Concurrent update detected: this order was already assigned or modified.",
    };
  }

  if (reassign && oldPartnerId && oldPartnerId !== acquiredRider.partnerId) {
    await releasePartnerSlotAtomic(oldPartnerId);
    await sendWithdrawalToPartner({
      io,
      partnerId: oldPartnerId,
      partnerPhone: oldPartnerPhone,
      jobKind: "ORDER",
      referenceId: updatedOrder.orderNumber,
      reason: reason || "Reassigned by Admin",
    });
  }

  if (io) {
    const orderRooms = new Set<string>([
      "admins",
      `order_${updatedOrder.orderNumber}`,
      `order_${updatedOrder.orderId}`,
      `order_${updatedOrder._id}`,
      ...(updatedOrder.shopId ? [`shop:${updatedOrder.shopId}`] : []),
      ...(updatedOrder.userId ? [`user:${String(updatedOrder.userId)}`] : []),
      ...(updatedOrder.customerId ? [`user:${updatedOrder.customerId}`] : []),
    ]);
    const statusEvt = {
      orderId: updatedOrder.orderId,
      orderNumber: updatedOrder.orderNumber,
      status: "RIDER_ASSIGNED",
      offerStatus: "OFFERED",
      offerExpiresAt,
      deliveryInfo: {
        ...updatedOrder.deliveryInfo,
        deliveryOtp: undefined, // Never leak customer delivery OTP to public rooms
      },
      assignedPartner: assignedPartnerPayload,
    };
    orderRooms.forEach((r) => io.to(r).emit("order:status-changed", statusEvt));

    // Emit offer ONLY to assigned rider rooms (io.to(array) deduplicates per socket!)
    const targetRiderRooms = Array.from(
      new Set(
        [
          `partner:${acquiredRider.partnerId}`,
          acquiredRider.userId ? `partner:${acquiredRider.userId}` : "",
          acquiredRider.phone ? `partner:${normalizePartnerPhone(acquiredRider.phone)}` : "",
        ].filter(Boolean)
      )
    );
    const orderShopDoc = updatedOrder.shopId
      ? await Shop.findOne({ shopId: updatedOrder.shopId }).lean<any>().catch(() => null)
      : null;
    const orderShopCoords =
      orderShopDoc?.location?.coordinates?.length === 2 ? orderShopDoc.location.coordinates : null;
    const orderDropCoords =
      updatedOrder.deliveryAddress?.coordinates?.length === 2
        ? updatedOrder.deliveryAddress.coordinates
        : null;
    const riderEarn = Number(updatedOrder.pricing?.deliveryFee ?? 35);
    const codCollect =
      String(updatedOrder.paymentMethod || "").toUpperCase() === "COD" &&
      String(updatedOrder.paymentStatus || "").toUpperCase() !== "COMPLETED"
        ? Number(updatedOrder.pricing?.total || 0)
        : 0;

    io.to(targetRiderRooms).emit("partner:job-assigned", {
      kind: "ORDER",
      orderId: updatedOrder.orderId,
      orderNumber: updatedOrder.orderNumber,
      shopId: updatedOrder.shopId,
      shopName: updatedOrder.shopName,
      pickupShop: orderShopDoc
        ? {
            shopId: orderShopDoc.shopId,
            name: orderShopDoc.name || updatedOrder.shopName,
            phone: orderShopDoc.phone || "",
            address: [orderShopDoc.address?.street, orderShopDoc.address?.city, orderShopDoc.address?.pincode]
              .filter(Boolean)
              .join(", "),
            latitude: orderShopCoords ? Number(orderShopCoords[1]) : null,
            longitude: orderShopCoords ? Number(orderShopCoords[0]) : null,
          }
        : {
            shopId: updatedOrder.shopId,
            name: updatedOrder.shopName || "Partner Shop",
            phone: "",
            address: "",
            latitude: null,
            longitude: null,
          },
      dropLocation: {
        customerName: updatedOrder.customerName || "Customer",
        customerPhone: updatedOrder.customerPhone || updatedOrder.deliveryAddress?.phone || "",
        address: [
          updatedOrder.deliveryAddress?.street,
          updatedOrder.deliveryAddress?.landmark,
          updatedOrder.deliveryAddress?.city,
          updatedOrder.deliveryAddress?.pincode,
        ]
          .filter(Boolean)
          .join(", "),
        latitude: orderDropCoords ? Number(orderDropCoords[1]) : null,
        longitude: orderDropCoords ? Number(orderDropCoords[0]) : null,
      },
      items: updatedOrder.items,
      customerName: updatedOrder.customerName,
      customerPhone: updatedOrder.customerPhone,
      deliveryAddress: updatedOrder.deliveryAddress,
      pricing: updatedOrder.pricing,
      riderEarning: riderEarn,
      partnerEarning: riderEarn,
      amountToCollect: codCollect,
      paymentMethod: updatedOrder.paymentMethod,
      paymentStatus: updatedOrder.paymentStatus,
      promisedDeliveryTime: updatedOrder.promisedDeliveryTime,
      offerExpiresAt,
      timeoutSeconds: DEFAULT_OFFER_TIMEOUT_SECONDS,
    });
  }

  const orderCustName = updatedOrder.customerName || "Customer";
  const orderItemsCount = Array.isArray(updatedOrder.items) ? updatedOrder.items.length : 0;
  const orderTotalAmt = Number(updatedOrder.pricing?.total ?? 0);
  const riderFeeAmt = Number(updatedOrder.pricing?.deliveryFee ?? 35);
  const orderPayLabel =
    String(updatedOrder.paymentMethod || "").toUpperCase() === "COD"
      ? `Collect ₹${orderTotalAmt}`
      : `Prepaid ₹${orderTotalAmt}`;

  await dispatchNotification({
    io,
    kind: "ORDER",
    recipientRole: "PARTNER",
    recipientId: acquiredRider.partnerId,
    recipientPhone: acquiredRider.phone,
    type: "ORDER_ASSIGNED",
    title: "New Delivery Order Offer!",
    message: `Order #${updatedOrder.orderNumber} (${updatedOrder.shopName}) for ${orderCustName} • ${orderItemsCount} item(s) • ${orderPayLabel} • Fee ₹${riderFeeAmt}. Tap to Accept.`,
    referenceId: updatedOrder.orderNumber,
    entityId: updatedOrder.orderId,
    customerName: orderCustName,
    customerPhone: updatedOrder.customerPhone,
    amount: riderFeeAmt,
  });

  return { ok: true, order: updatedOrder, partner: acquiredRider };
};

/**
 * Unassign partner/rider from Booking or Order (Admin action with reason).
 */
export const unassignJobAtomic = async (params: {
  kind: "BOOKING" | "ORDER";
  idParam: string;
  reason: string;
  actor: { role: string; id: string; name: string };
  io?: Server;
}): Promise<{ ok: true; doc: any } | { ok: false; status: number; message: string }> => {
  const { kind, idParam, reason, actor, io } = params;
  if (!reason || reason.trim().length < 3) {
    return { ok: false, status: 400, message: "Unassign requires a reason (minimum 3 characters)." };
  }
  const now = new Date();

  if (kind === "BOOKING") {
    const query = idParam.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: idParam }, { bookingId: idParam }] }
      : { bookingId: idParam };
    const booking = await Booking.findOne(query);
    if (!booking) return { ok: false, status: 404, message: "Booking not found." };
    const st = String(booking.status || "").toUpperCase();
    if (["IN_PROGRESS", "COMPLETED", "CANCELLED"].includes(st)) {
      return { ok: false, status: 409, message: `Cannot unassign booking in ${st} state.` };
    }
    const oldPid = booking.assignedPartner?.partnerId || booking.providerId || "";
    const oldPhone = booking.assignedPartner?.phone || booking.providerPhone || "";
    const oldName = booking.providerName || oldPid;
    if (!oldPid) {
      return { ok: false, status: 400, message: "Booking has no assigned partner." };
    }

    booking.providerId = undefined;
    booking.providerProfileId = undefined;
    booking.providerName = "";
    booking.providerPhone = "";
    booking.providerVehicle = "";
    booking.assignedPartner = undefined;
    booking.offerStatus = "NONE";
    booking.offerExpiresAt = undefined;
    booking.status = "APPROVED";
    booking.timeline.push({
      status: "APPROVED",
      timestamp: now,
      by: actor,
      note: `Unassigned ${oldName} by Admin. Reason: ${reason}`,
    });
    booking.assignmentHistory = booking.assignmentHistory || [];
    booking.assignmentHistory.push({
      partnerId: oldPid,
      partnerName: oldName,
      action: "UNASSIGNED",
      reason,
      by: actor,
      at: now,
    });
    await booking.save();

    await releasePartnerSlotAtomic(oldPid);
    const refId = booking.bookingId || String(booking._id);
    await sendWithdrawalToPartner({
      io,
      partnerId: oldPid,
      partnerPhone: oldPhone,
      jobKind: "BOOKING",
      referenceId: refId,
      reason,
    });
    if (io) {
      io.to(`booking_${refId}`).to(`booking_${booking._id}`).to("admins").emit("booking:status-changed", {
        bookingId: refId,
        status: "APPROVED",
        assignedPartner: null,
        timeline: booking.timeline,
      });
    }
    return { ok: true, doc: booking };
  }

  const orderQuery = idParam.match(/^[0-9a-fA-F]{24}$/)
    ? { $or: [{ _id: idParam }, { orderId: idParam }, { orderNumber: idParam }] }
    : { $or: [{ orderId: idParam }, { orderNumber: idParam }] };
  const order = await Order.findOne(orderQuery);
  if (!order) return { ok: false, status: 404, message: "Order not found." };
  const ost = String(order.status || "").toUpperCase();
  if (["PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"].includes(ost)) {
    return { ok: false, status: 409, message: `Cannot unassign rider in ${ost} state.` };
  }
  const oldPid = order.deliveryInfo?.partnerId || order.assignedPartner?.partnerId || "";
  const oldPhone = order.deliveryInfo?.partnerPhone || order.assignedPartner?.phone || "";
  const oldName = order.deliveryInfo?.partnerName || oldPid;
  if (!oldPid) return { ok: false, status: 400, message: "Order has no assigned rider." };

  order.deliveryInfo.partnerId = "";
  order.deliveryInfo.partnerName = "";
  order.deliveryInfo.partnerPhone = "";
  order.deliveryInfo.partnerVehicle = "";
  order.assignedPartner = undefined;
  order.offerStatus = "NONE";
  order.offerExpiresAt = undefined;
  order.status = "ADMIN_APPROVED";
  order.statusHistory = order.statusHistory || [];
  order.statusHistory.push({
    status: "ADMIN_APPROVED",
    timestamp: now,
    by: actor,
    note: `Rider ${oldName} unassigned by Admin. Reason: ${reason}`,
  });
  order.assignmentHistory = order.assignmentHistory || [];
  order.assignmentHistory.push({
    partnerId: oldPid,
    partnerName: oldName,
    action: "UNASSIGNED",
    reason,
    by: actor,
    at: now,
  });
  await order.save();

  await releasePartnerSlotAtomic(oldPid);
  await sendWithdrawalToPartner({
    io,
    partnerId: oldPid,
    partnerPhone: oldPhone,
    jobKind: "ORDER",
    referenceId: order.orderNumber,
    reason,
  });
  if (io) {
    io.to(`order_${order.orderNumber}`).to(`order_${order.orderId}`).to("admins").emit("order:status-changed", {
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      status: "ADMIN_APPROVED",
      assignedPartner: null,
    });
  }
  return { ok: true, doc: order };
};

/**
 * Sweeps expired partner offers (default >90s without Accept), returns jobs to Admin queue,
 * decrements partner activeJobCount, withdraws from old partner, and alerts admins.
 */
export const expireTimedOutOffers = async (
  io?: Server,
  cutoffDate: Date = new Date()
): Promise<{ expiredBookings: number; expiredOrders: number }> => {
  let expiredBookings = 0;
  let expiredOrders = 0;

  const timedOutBookings = await Booking.find({
    status: "ASSIGNED",
    offerStatus: "OFFERED",
    offerExpiresAt: { $lte: cutoffDate },
  }).limit(50);

  for (const booking of timedOutBookings) {
    const oldPid = booking.assignedPartner?.partnerId || booking.providerId || "";
    const oldPhone = booking.assignedPartner?.phone || booking.providerPhone || "";
    const oldName = booking.providerName || oldPid;
    const refId = booking.bookingId || String(booking._id);

    const updated = await Booking.findOneAndUpdate(
      { _id: booking._id, status: "ASSIGNED", offerStatus: "OFFERED" },
      {
        $set: {
          status: "APPROVED",
          offerStatus: "TIMEOUT",
          providerId: null,
          providerProfileId: null,
          providerName: "",
          providerPhone: "",
          providerVehicle: "",
          assignedPartner: null,
        },
        $push: {
          timeline: {
            status: "APPROVED",
            timestamp: new Date(),
            by: { role: "SYSTEM", id: "offer-timer", name: "Dispatch Timer" },
            note: `Offer to ${oldName} timed out (no response). Returned to Admin dispatch queue.`,
          },
          assignmentHistory: {
            partnerId: oldPid,
            partnerName: oldName,
            action: "TIMEOUT",
            reason: "Offer acceptance timer expired",
            by: { role: "SYSTEM", id: "offer-timer", name: "Dispatch Timer" },
            at: new Date(),
          },
        },
      },
      { new: true }
    );
    if (!updated) continue;

    expiredBookings++;
    if (oldPid) {
      await releasePartnerSlotAtomic(oldPid);
      await sendWithdrawalToPartner({
        io,
        partnerId: oldPid,
        partnerPhone: oldPhone,
        jobKind: "BOOKING",
        referenceId: refId,
        reason: "Offer expired due to no response",
      });
    }
    await dispatchNotification({
      io,
      kind: "BOOKING",
      recipientRole: "ADMIN",
      recipientId: "admins",
      type: "SYSTEM",
      title: "Booking Offer Timed Out",
      message: `${oldName} did not accept booking #${refId} in time. Returned to dispatch queue.`,
      referenceId: refId,
      entityId: String(updated._id),
      customerName: updated.customerName,
      customerPhone: updated.customerPhone,
    });
  }

  const timedOutOrders = await Order.find({
    status: "RIDER_ASSIGNED",
    offerStatus: "OFFERED",
    offerExpiresAt: { $lte: cutoffDate },
  }).limit(50);

  for (const order of timedOutOrders) {
    const oldPid = order.deliveryInfo?.partnerId || order.assignedPartner?.partnerId || "";
    const oldPhone = order.deliveryInfo?.partnerPhone || order.assignedPartner?.phone || "";
    const oldName = order.deliveryInfo?.partnerName || oldPid;

    const updated = await Order.findOneAndUpdate(
      { _id: order._id, status: "RIDER_ASSIGNED", offerStatus: "OFFERED" },
      {
        $set: {
          status: "ADMIN_APPROVED",
          offerStatus: "TIMEOUT",
          "deliveryInfo.partnerId": "",
          "deliveryInfo.partnerName": "",
          "deliveryInfo.partnerPhone": "",
          "deliveryInfo.partnerVehicle": "",
          assignedPartner: null,
        },
        $push: {
          statusHistory: {
            status: "ADMIN_APPROVED",
            timestamp: new Date(),
            by: { role: "SYSTEM", id: "offer-timer", name: "Dispatch Timer" },
            note: `Rider offer to ${oldName} timed out. Returned to Admin dispatch queue.`,
          },
          assignmentHistory: {
            partnerId: oldPid,
            partnerName: oldName,
            action: "TIMEOUT",
            reason: "Rider offer acceptance timer expired",
            by: { role: "SYSTEM", id: "offer-timer", name: "Dispatch Timer" },
            at: new Date(),
          },
        },
      },
      { new: true }
    );
    if (!updated) continue;

    expiredOrders++;
    if (oldPid) {
      await releasePartnerSlotAtomic(oldPid);
      await sendWithdrawalToPartner({
        io,
        partnerId: oldPid,
        partnerPhone: oldPhone,
        jobKind: "ORDER",
        referenceId: updated.orderNumber,
        reason: "Offer expired due to no response",
      });
    }
    await dispatchNotification({
      io,
      kind: "ORDER",
      recipientRole: "ADMIN",
      recipientId: "admins",
      type: "SYSTEM",
      title: "Rider Offer Timed Out",
      message: `${oldName} did not accept order #${updated.orderNumber} in time. Returned to dispatch queue.`,
      referenceId: updated.orderNumber,
      entityId: updated.orderId,
      customerName: updated.customerName,
      customerPhone: updated.customerPhone,
    });
  }

  return { expiredBookings, expiredOrders };
};
