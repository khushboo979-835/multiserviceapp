import { Router, Request, Response } from "express";
import crypto from "crypto";
import mongoose from "mongoose";
import {
  Partner,
  PartnerType,
  hashPartnerPassword,
  isStrongPartnerPassword,
  isPlaceholderVehicleNumber,
  normalizePartnerPhone,
  normalizeVehicleNumber,
} from "../models/Partner";
import { User } from "../models/User";
import { Booking } from "../models/Booking";
import Order from "../models/Order";
import { ProviderProfile } from "../models/ProviderProfile";
import { DeliveryPartner } from "../models/DeliveryPartner";
import cloudinary from "../services/cloudinary.service";
import { generateTemporaryPassword, hashPasswordSalted } from "../utils/password";
import { buildExactPhoneVariants, formatHumanServiceLabel } from "../utils/bookingLifecycle";
import {
  doesTechnicianMatchCategory,
  estimateEtaMinutes,
  expireTimedOutOffers,
  getValidPartnerLocation,
  haversineDistanceKm,
  reconcilePartnerActiveJobs,
  resolveOrHydratePartner,
} from "../services/partnerDispatch.service";

const router = Router();

const formatPartnerOut = (p: any, destLat?: number, destLng?: number) => {
  const validLoc = getValidPartnerLocation(p, false);
  const recentLoc = getValidPartnerLocation(p, true);
  let distanceKm: number | null = null;
  let etaMins: number | null = null;
  if (recentLoc && Number.isFinite(destLat) && Number.isFinite(destLng)) {
    distanceKm = haversineDistanceKm(recentLoc.latitude, recentLoc.longitude, Number(destLat), Number(destLng));
    etaMins = estimateEtaMinutes(distanceKm);
  }
  const activeJobCount = Number(p.activeJobCount || 0);
  const maxActiveJobs = Number(p.maxActiveJobs || (p.type === "DELIVERY_RIDER" ? 3 : 1));
  return {
    ...p,
    _id: p._id,
    id: p.partnerId,
    assignedPartnerId: p.partnerId,
    phoneNumber: p.formattedPhone || `+91${p.phone}`,
    phone: p.formattedPhone || `+91${p.phone}`,
    rawPhone: p.phone,
    isAvailable: Boolean(p.isOnline),
    isApproved: Boolean(p.isVerified),
    deliveryVehicleType: p.vehicleType || "",
    deliveryVehicleNumber: p.vehicleNumber || "",
    totalTrips: Number(p.completedJobs || 0),
    totalDeliveries: Number(p.completedJobs || 0),
    activeJobCount,
    maxActiveJobs,
    isBusy: activeJobCount > 0,
    atCapacity: activeJobCount >= maxActiveJobs,
    locationUpdatedAt: validLoc?.updatedAt || null,
    hasRecentLocation: Boolean(recentLoc),
    currentLocation: recentLoc
      ? { type: "Point", coordinates: [recentLoc.longitude, recentLoc.latitude], updatedAt: recentLoc.updatedAt }
      : validLoc
      ? { type: "Point", coordinates: [validLoc.longitude, validLoc.latitude], updatedAt: validLoc.updatedAt }
      : null,
    distanceKm,
    etaMins,
  };
};

async function findUnifiedPartner(idOrPartnerId: string) {
  const cleanId = String(idOrPartnerId || "").trim();
  const byPartner = await Partner.findOne({
    isDeleted: { $ne: true },
    $or: [
      { partnerId: cleanId },
      { partnerId: cleanId.toUpperCase() },
      ...(mongoose.Types.ObjectId.isValid(cleanId) ? [{ _id: new mongoose.Types.ObjectId(cleanId) }] : []),
    ],
  });
  if (byPartner) return byPartner;
  return resolveOrHydratePartner(cleanId);
}

async function handleOnboardUnifiedPartner(req: Request, res: Response, forcedType?: PartnerType) {
  try {
    const body = req.body || {};
    const type: PartnerType =
      forcedType ||
      (String(body.type || "").toUpperCase() === "DELIVERY_RIDER" ||
      ["INISHA_DELIVERY", "SHOP_DELIVERY", "DELIVERY"].includes(String(body.role || "").toUpperCase())
        ? "DELIVERY_RIDER"
        : "TECHNICIAN");

    const name = String(body.name || "").trim();
    const cleanPhone = normalizePartnerPhone(body.phone || body.phoneNumber || "");
    if (!name || !/^[6-9]\d{9}$/.test(cleanPhone)) {
      return res.status(400).json({
        success: false,
        message: "Valid Partner Name and 10-digit Indian mobile number (starting with 6-9) are required.",
      });
    }

    // Strict uniqueness enforcement on normalized last-10-digits
    const existingPhone = await Partner.findOne({ phone: cleanPhone }).lean<any>();
    if (existingPhone && !existingPhone.isDeleted) {
      return res.status(409).json({
        success: false,
        message: `Partner with mobile +91${cleanPhone} already exists (${existingPhone.name} • ${existingPhone.partnerId}). Duplicates are not allowed.`,
      });
    }

    let partnerId = String(body.loginId || body.partnerId || "")
      .trim()
      .toUpperCase();
    if (!partnerId) {
      const prefix = type === "DELIVERY_RIDER" ? "RDR" : "INP";
      partnerId = `${prefix}-${crypto.randomInt(10_000_000, 99_999_999)}`;
    }
    const existingId = await Partner.findOne({ partnerId }).lean<any>();
    if (existingId) {
      return res.status(409).json({
        success: false,
        message: `Partner / Login ID '${partnerId}' is already in use.`,
      });
    }

    const rawPass = String(body.password || "").trim() || generateTemporaryPassword();
    if (!isStrongPartnerPassword(rawPass)) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 12 characters with uppercase, lowercase, a number, and a symbol.",
      });
    }
    const email = String(body.email || "").trim().toLowerCase();
    const formattedPhone = `+91${cleanPhone}`;

    let vehicleType = "";
    let vehicleNumber = "";
    const licenseNumber = String(body.licenseNumber || "").trim();
    const aadhaarNumber = String(body.aadhaarNumber || "").trim();
    const documents = Array.isArray(body.documents) ? body.documents.filter(Boolean).map(String) : [];

    if (type === "DELIVERY_RIDER") {
      vehicleType = String(body.vehicleType || body.deliveryVehicleType || "Bike").trim();
      vehicleNumber = normalizeVehicleNumber(body.vehicleNumber || body.deliveryVehicleNumber || "");
      if (isPlaceholderVehicleNumber(vehicleNumber)) {
        return res.status(400).json({
          success: false,
          message: "Valid vehicle registration number is required (e.g. BR-01-AB-1234). Placeholder XX-0000 is not allowed.",
        });
      }
      const dupVehicle = await Partner.findOne({
        type: "DELIVERY_RIDER",
        vehicleNumber,
        isDeleted: { $ne: true },
      }).lean<any>();
      if (dupVehicle) {
        return res.status(409).json({
          success: false,
          message: `Vehicle registration ${vehicleNumber} is already registered to ${dupVehicle.name}.`,
        });
      }
    }

    const serviceCategories = Array.isArray(body.serviceCategories)
      ? body.serviceCategories.map((c: any) => String(c).trim()).filter(Boolean)
      : Array.isArray(body.categories)
      ? body.categories.map((c: any) => String(c).trim()).filter(Boolean)
      : [];
    const skills = Array.isArray(body.skills)
      ? body.skills.map((s: any) => String(s).trim()).filter(Boolean)
      : typeof body.skills === "string"
      ? body.skills
          .split(",")
          .map((s: string) => s.trim())
          .filter(Boolean)
      : [];
    const resolvedCategories = serviceCategories.length > 0 ? serviceCategories : skills;
    const resolvedSkills = skills.length > 0 ? skills : resolvedCategories;

    if (type === "TECHNICIAN" && resolvedCategories.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Technician must be assigned at least one service category or skill.",
      });
    }

    const maxActiveJobs = Math.max(
      1,
      Math.min(20, Number(body.maxActiveJobs || (type === "DELIVERY_RIDER" ? 3 : 1)))
    );

    const deliveryModel =
      type === "DELIVERY_RIDER"
        ? String(body.deliveryModel || body.role || "").toUpperCase() === "SHOP_DELIVERY"
          ? "SHOP_DELIVERY"
          : "INISHA_DELIVERY"
        : undefined;

    const userRole =
      type === "DELIVERY_RIDER"
        ? deliveryModel === "SHOP_DELIVERY"
          ? "SHOP_DELIVERY"
          : "INISHA_DELIVERY"
        : "TECHNICIAN";

    const phoneVariants = buildExactPhoneVariants(cleanPhone);
    const saltedUserHash = hashPasswordSalted(rawPass);
    const partnerHash = hashPartnerPassword(rawPass);

    let linkedUser = await User.findOne({ phoneNumber: { $in: phoneVariants } });
    if (linkedUser) {
      linkedUser.name = name;
      linkedUser.role = userRole;
      linkedUser.assignedPartnerId = partnerId;
      linkedUser.loginId = partnerId;
      linkedUser.passwordHash = saltedUserHash;
      linkedUser.mustChangePassword = true;
      linkedUser.isBlocked = false;
      linkedUser.isVerified = true;
      if (email) linkedUser.email = email;
      await linkedUser.save();
    } else {
      linkedUser = await User.create({
        phoneNumber: formattedPhone,
        name,
        email,
        role: userRole,
        loginId: partnerId,
        passwordHash: saltedUserHash,
        mustChangePassword: true,
        failedLoginAttempts: 0,
        loginLockedUntil: undefined,
        assignedPartnerId: partnerId,
        isVerified: true,
        isBlocked: false,
        walletBalance: 0,
      });
    }

    let partnerDoc: any;
    if (existingPhone && existingPhone.isDeleted) {
      partnerDoc = await Partner.findByIdAndUpdate(
        existingPhone._id,
        {
          $set: {
            partnerId,
            userId: String(linkedUser._id),
            type,
            deliveryModel,
            shopId: String(body.shopId || ""),
            name,
            formattedPhone,
            email,
            passwordHash: partnerHash,
            mustChangePassword: true,
            failedLoginAttempts: 0,
            serviceCategories: resolvedCategories,
            skills: resolvedSkills,
            vehicleType,
            vehicleNumber,
            licenseNumber,
            aadhaarNumber,
            documents,
            profilePhoto: String(body.profilePhoto || ""),
            kycStatus: body.isVerified === false ? "PENDING" : "APPROVED",
            isVerified: body.isVerified !== false,
            isBlocked: false,
            isOnline: Boolean(body.isOnline ?? body.isAvailable ?? false),
            isDeleted: false,
            deletedAt: undefined,
            activeJobCount: 0,
            maxActiveJobs,
            rating: 0,
            reviewCount: 0,
            completedJobs: 0,
            walletBalance: 0,
          },
        },
        { new: true }
      );
    } else {
      partnerDoc = await Partner.create({
        partnerId,
        userId: String(linkedUser._id),
        type,
        deliveryModel,
        shopId: String(body.shopId || ""),
        name,
        phone: cleanPhone,
        formattedPhone,
        email,
        passwordHash: partnerHash,
        mustChangePassword: true,
        serviceCategories: resolvedCategories,
        skills: resolvedSkills,
        vehicleType,
        vehicleNumber,
        licenseNumber,
        aadhaarNumber,
        documents,
        profilePhoto: String(body.profilePhoto || ""),
        kycStatus: body.isVerified === false ? "PENDING" : "APPROVED",
        isVerified: body.isVerified !== false,
        isBlocked: false,
        isOnline: Boolean(body.isOnline ?? body.isAvailable ?? false),
        isDeleted: false,
        activeJobCount: 0,
        maxActiveJobs,
        rating: 0,
        reviewCount: 0,
        completedJobs: 0,
        walletBalance: 0,
      });
    }

    const out = formatPartnerOut(partnerDoc.toObject());
    return res.status(201).json({
      success: true,
      message: `${type === "DELIVERY_RIDER" ? "Delivery Rider" : "Service Technician"} "${name}" onboarded cleanly.`,
      partner: out,
      deliveryPartner: out,
      credentials: {
        loginId: partnerId,
        phone: formattedPhone,
        temporaryPassword: rawPass,
        mustChangePassword: true,
        type,
      },
    });
  } catch (error: any) {
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Duplicate partner mobile number or Partner ID is not allowed.",
      });
    }
    return res.status(500).json({ success: false, message: error?.message || "Failed to onboard partner." });
  }
}

/**
 * GET /api/admin/partners
 * Unified Partner & Fleet listing with strict filters, capacity & real-GPS distance/ETA.
 */
router.get("/partners", async (req: Request, res: Response) => {
  try {
    await reconcilePartnerActiveJobs();

    const typeFilter = String(req.query.type || "").toUpperCase();
    const categoryFilter = String(req.query.category || "").trim();
    const onlineFilter = String(req.query.online || "").toLowerCase();
    const busyFilter = String(req.query.busy || "").toLowerCase();
    const search = String(req.query.search || "").trim().toLowerCase();
    const destLat = req.query.lat !== undefined ? Number(req.query.lat) : undefined;
    const destLng = req.query.lng !== undefined ? Number(req.query.lng) : undefined;

    const query: any = { isDeleted: { $ne: true } };
    if (typeFilter === "TECHNICIAN" || typeFilter === "DELIVERY_RIDER") {
      query.type = typeFilter;
    }
    if (onlineFilter === "true") query.isOnline = true;
    if (onlineFilter === "false") query.isOnline = false;

    const docs = await Partner.find(query).select("-passwordHash").sort({ isOnline: -1, createdAt: -1 }).lean<any[]>();

    let formatted = docs.map((d) => formatPartnerOut(d, destLat, destLng));

    if (categoryFilter) {
      formatted = formatted.filter((p) => {
        if (p.type !== "TECHNICIAN") return false;
        return doesTechnicianMatchCategory(p, {
          categoryId: categoryFilter,
          categoryName: categoryFilter,
          serviceTitle: categoryFilter,
        });
      });
    }

    if (busyFilter === "true") {
      formatted = formatted.filter((p) => p.activeJobCount > 0);
    } else if (busyFilter === "false") {
      formatted = formatted.filter((p) => p.activeJobCount < p.maxActiveJobs);
    }

    if (search) {
      formatted = formatted.filter((p) => {
        const hay = `${p.name} ${p.partnerId} ${p.phone} ${p.vehicleNumber} ${(p.skills || []).join(" ")} ${(p.serviceCategories || []).join(" ")}`.toLowerCase();
        return hay.includes(search);
      });
    }

    // Sort online first, then available capacity, then nearest real-GPS distance
    formatted.sort((a, b) => {
      if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
      if (a.atCapacity !== b.atCapacity) return a.atCapacity ? 1 : -1;
      if (a.distanceKm !== null && b.distanceKm !== null) return a.distanceKm - b.distanceKm;
      if (a.distanceKm !== null) return -1;
      if (b.distanceKm !== null) return 1;
      return 0;
    });

    return res.status(200).json({
      success: true,
      count: formatted.length,
      partners: formatted,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to list partners" });
  }
});

router.get("/partners/next-id", async (req: Request, res: Response) => {
  const type = String(req.query.type || "").toUpperCase() === "DELIVERY_RIDER" ? "DELIVERY_RIDER" : "TECHNICIAN";
  const prefix = type === "DELIVERY_RIDER" ? "RDR" : "INP";
  for (let attempt = 0; attempt < 20; attempt++) {
    const partnerId = `${prefix}-${crypto.randomInt(10_000_000, 99_999_999)}`;
    if (!(await Partner.exists({ partnerId }))) {
      return res.status(200).json({ success: true, partnerId });
    }
  }
  return res.status(503).json({ success: false, message: "Could not generate an available Partner ID. Try again." });
});

router.post("/partners", (req: Request, res: Response) => handleOnboardUnifiedPartner(req, res));

router.put("/partners/:id", async (req: Request, res: Response) => {
  try {
    const partner = await findUnifiedPartner(req.params.id);
    if (!partner) {
      return res.status(404).json({ success: false, message: "Partner not found." });
    }

    const body = req.body || {};
    if (body.name !== undefined) partner.name = String(body.name).trim();
    if (body.email !== undefined) partner.email = String(body.email).trim().toLowerCase();
    if (body.phone !== undefined) {
      const nextPhone = normalizePartnerPhone(body.phone);
      if (!/^[6-9]\d{9}$/.test(nextPhone)) {
        return res.status(400).json({ success: false, message: "Valid 10-digit Indian phone number required." });
      }
      if (nextPhone !== partner.phone) {
        const dup = await Partner.findOne({ phone: nextPhone, _id: { $ne: partner._id } }).lean<any>();
        if (dup) {
          return res.status(409).json({ success: false, message: `Phone +91${nextPhone} already belongs to another partner.` });
        }
        partner.phone = nextPhone;
        partner.formattedPhone = `+91${nextPhone}`;
      }
    }
    if (Array.isArray(body.serviceCategories)) {
      partner.serviceCategories = body.serviceCategories.map(String).filter(Boolean);
    }
    if (Array.isArray(body.skills)) {
      partner.skills = body.skills.map(String).filter(Boolean);
    } else if (typeof body.skills === "string") {
      partner.skills = body.skills
        .split(",")
        .map((s: string) => s.trim())
        .filter(Boolean);
    }
    if (body.vehicleType !== undefined) partner.vehicleType = body.vehicleType;
    if (body.vehicleNumber !== undefined) {
      const normVeh = normalizeVehicleNumber(body.vehicleNumber);
      if (partner.type === "DELIVERY_RIDER" && isPlaceholderVehicleNumber(normVeh)) {
        return res.status(400).json({ success: false, message: "Invalid vehicle registration number." });
      }
      partner.vehicleNumber = normVeh;
    }
    if (body.licenseNumber !== undefined) partner.licenseNumber = String(body.licenseNumber).trim();
    if (body.aadhaarNumber !== undefined) partner.aadhaarNumber = String(body.aadhaarNumber).trim();
    if (body.maxActiveJobs !== undefined) {
      partner.maxActiveJobs = Math.max(1, Math.min(20, Number(body.maxActiveJobs)));
    }
    if (typeof body.isOnline === "boolean") partner.isOnline = body.isOnline;
    if (typeof body.isAvailable === "boolean") partner.isOnline = body.isAvailable;
    if (typeof body.isVerified === "boolean") {
      partner.isVerified = body.isVerified;
      partner.kycStatus = body.isVerified ? "APPROVED" : "PENDING";
    }
    if (typeof body.isBlocked === "boolean") {
      partner.isBlocked = body.isBlocked;
      if (body.isBlocked) partner.isOnline = false;
    }

    await partner.save();
    return res.status(200).json({ success: true, partner: formatPartnerOut(partner.toObject()) });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to update partner" });
  }
});

const handleResetPartnerPassword = async (req: Request, res: Response) => {
  try {
    const partner = await findUnifiedPartner(req.params.id);
    if (!partner) {
      return res.status(404).json({ success: false, message: "Partner not found." });
    }
    const rawPass = String(req.body?.password || "").trim() || generateTemporaryPassword();
    if (!isStrongPartnerPassword(rawPass)) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 12 characters with uppercase, lowercase, a number, and a symbol.",
      });
    }
    partner.passwordHash = hashPartnerPassword(rawPass);
    partner.mustChangePassword = true;
    partner.failedLoginAttempts = 0;
    partner.loginLockedUntil = undefined;
    await partner.save();

    const saltedUserHash = hashPasswordSalted(rawPass);
    const variants = buildExactPhoneVariants(partner.phone);
    await Promise.all([
      User.updateMany(
        { $or: [{ assignedPartnerId: partner.partnerId }, ...(variants.length ? [{ phoneNumber: { $in: variants } }] : [])] },
        { $set: { passwordHash: saltedUserHash, mustChangePassword: true } }
      ).catch(() => {}),
      ProviderProfile.updateMany({ partnerId: partner.partnerId }, { $set: { passwordHash: saltedUserHash, mustChangePassword: true } }).catch(() => {}),
      DeliveryPartner.updateMany({ partnerId: partner.partnerId }, { $set: { password: saltedUserHash, mustChangePassword: true } }).catch(() => {}),
    ]);

    return res.status(200).json({
      success: true,
      message: "Temporary password reset cleanly.",
      loginId: partner.partnerId,
      temporaryPassword: rawPass,
      credentials: {
        loginId: partner.partnerId,
        phone: partner.formattedPhone || `+91${partner.phone}`,
        temporaryPassword: rawPass,
        mustChangePassword: true,
      },
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to reset password" });
  }
};

const handleTogglePartnerBlock = async (req: Request, res: Response) => {
  try {
    const partner = await findUnifiedPartner(req.params.id);
    if (!partner) {
      return res.status(404).json({ success: false, message: "Partner not found." });
    }
    const isBlocked = Boolean(req.body?.isBlocked);
    partner.isBlocked = isBlocked;
    if (isBlocked) partner.isOnline = false;
    await partner.save();

    const variants = buildExactPhoneVariants(partner.phone);
    await Promise.all([
      User.updateMany(
        { $or: [{ assignedPartnerId: partner.partnerId }, ...(variants.length ? [{ phoneNumber: { $in: variants } }] : [])] },
        { $set: { isBlocked } }
      ).catch(() => {}),
      ProviderProfile.updateMany({ partnerId: partner.partnerId }, { $set: { isBlocked } }).catch(() => {}),
      DeliveryPartner.updateMany({ partnerId: partner.partnerId }, { $set: { isBlocked } }).catch(() => {}),
    ]);

    return res.status(200).json({
      success: true,
      isBlocked,
      partner: formatPartnerOut(partner.toObject()),
      provider: formatPartnerOut(partner.toObject()),
      deliveryPartner: formatPartnerOut(partner.toObject()),
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to toggle block" });
  }
};

const handleSoftDeletePartner = async (req: Request, res: Response) => {
  try {
    const partner = await findUnifiedPartner(req.params.id);
    if (!partner) {
      return res.status(404).json({ success: false, message: "Partner not found." });
    }
    if (Number(partner.activeJobCount || 0) > 0) {
      return res.status(409).json({
        success: false,
        message: `Cannot deactivate ${partner.name} while they have ${partner.activeJobCount} active job(s). Unassign active jobs first.`,
      });
    }
    partner.isDeleted = true;
    partner.deletedAt = new Date();
    partner.isOnline = false;
    partner.isBlocked = true;
    await partner.save();

    const variants = buildExactPhoneVariants(partner.phone);
    await Promise.all([
      User.updateMany(
        { $or: [{ assignedPartnerId: partner.partnerId }, ...(variants.length ? [{ phoneNumber: { $in: variants } }] : [])] },
        { $set: { isBlocked: true, isOnline: false } }
      ).catch(() => {}),
      ProviderProfile.updateMany({ partnerId: partner.partnerId }, { $set: { isBlocked: true, isOnline: false } }).catch(() => {}),
      DeliveryPartner.updateMany({ partnerId: partner.partnerId }, { $set: { isBlocked: true, isAvailable: false } }).catch(() => {}),
    ]);

    return res.status(200).json({
      success: true,
      message: `Partner "${partner.name}" soft-deleted and deactivated.`,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to deactivate partner" });
  }
};

router.get("/partners/:id/kyc-documents/:documentId/signed-url", async (req: Request, res: Response) => {
  try {
    const partner = await findUnifiedPartner(req.params.id);
    if (!partner) return res.status(404).json({ success: false, message: "Partner not found." });

    const document = (partner.kycDocuments || []).find(
      (item: any) => item.documentId === req.params.documentId
    );
    if (!document) return res.status(404).json({ success: false, message: "KYC document not found." });

    const expiresAt = Math.floor(Date.now() / 1000) + 300;
    const url = cloudinary.utils.private_download_url(document.publicId, document.format, {
      resource_type: document.resourceType,
      type: "authenticated",
      expires_at: expiresAt,
    });
    return res.status(200).json({ success: true, url, expiresAt });
  } catch (error: any) {
    console.error("Failed to create a signed KYC document URL:", error);
    return res.status(500).json({ success: false, message: "Could not access the KYC document." });
  }
});

router.put("/partners/:id/reset-password", handleResetPartnerPassword);
router.put("/partners/:id/block", handleTogglePartnerBlock);
router.delete("/partners/:id", handleSoftDeletePartner);

// =====================================================================
// Typed Legacy-Compatible Endpoints (STRICTLY Single Source of Truth)
// =====================================================================
router.get("/providers", async (req: Request, res: Response) => {
  try {
    await reconcilePartnerActiveJobs();
    const docs = await Partner.find({ type: "TECHNICIAN", isDeleted: { $ne: true } })
      .select("-passwordHash")
      .sort({ isOnline: -1, createdAt: -1 })
      .lean<any[]>();
    const providers = docs.map((d) => formatPartnerOut(d));
    return res.status(200).json({ success: true, count: providers.length, providers });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to fetch technicians" });
  }
});

router.post("/providers/create", (req: Request, res: Response) => handleOnboardUnifiedPartner(req, res, "TECHNICIAN"));
router.post("/providers", (req: Request, res: Response) => handleOnboardUnifiedPartner(req, res, "TECHNICIAN"));

router.put("/providers/:id/status", async (req: Request, res: Response) => {
  try {
    const partner = await findUnifiedPartner(req.params.id);
    if (!partner) return res.status(404).json({ success: false, message: "Technician not found." });
    if (typeof req.body?.isApproved === "boolean") {
      partner.isVerified = req.body.isApproved;
      partner.kycStatus = req.body.isApproved ? "APPROVED" : "PENDING";
    }
    if (typeof req.body?.isOnline === "boolean") partner.isOnline = req.body.isOnline;
    await partner.save();
    return res.status(200).json({ success: true, provider: formatPartnerOut(partner.toObject()) });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});
router.put("/providers/:id/reset-password", handleResetPartnerPassword);
router.put("/providers/:id/block", handleTogglePartnerBlock);
router.delete("/providers/:id", handleSoftDeletePartner);

router.get("/delivery-partners", async (_req: Request, res: Response) => {
  try {
    await reconcilePartnerActiveJobs();
    const [docs, busyOrders] = await Promise.all([
      Partner.find({ type: "DELIVERY_RIDER", isDeleted: { $ne: true } })
        .select("-passwordHash")
        .sort({ isOnline: -1, createdAt: -1 })
        .lean<any[]>(),
      Order.find({
        status: { $in: ["RIDER_ASSIGNED", "RIDER_ACCEPTED", "PICKED_UP", "OUT_FOR_DELIVERY"] },
      })
        .select("orderNumber deliveryInfo.partnerId assignedPartner.partnerId")
        .lean<any[]>(),
    ]);

    const busyByPartner = new Map<string, string>();
    busyOrders.forEach((o) => {
      const pid = o.deliveryInfo?.partnerId || o.assignedPartner?.partnerId;
      if (pid) busyByPartner.set(String(pid), o.orderNumber);
    });

    const enriched = docs.map((p) => ({
      ...formatPartnerOut(p),
      activeOrderNumber: busyByPartner.get(p.partnerId) || null,
    }));

    return res.status(200).json({
      success: true,
      count: enriched.length,
      partners: enriched,
      deliveryPartners: enriched,
      users: enriched,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to fetch riders" });
  }
});

router.post("/delivery-partners", (req: Request, res: Response) => handleOnboardUnifiedPartner(req, res, "DELIVERY_RIDER"));
router.patch("/delivery-partners/:id/status", async (req: Request, res: Response) => {
  try {
    const partner = await findUnifiedPartner(req.params.id);
    if (!partner) return res.status(404).json({ success: false, message: "Delivery rider not found." });
    if (typeof req.body?.isAvailable === "boolean") partner.isOnline = req.body.isAvailable;
    if (typeof req.body?.isOnline === "boolean") partner.isOnline = req.body.isOnline;
    if (typeof req.body?.isVerified === "boolean") {
      partner.isVerified = req.body.isVerified;
      partner.kycStatus = req.body.isVerified ? "APPROVED" : "PENDING";
    }
    await partner.save();
    return res.status(200).json({ success: true, deliveryPartner: formatPartnerOut(partner.toObject()) });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});
router.put("/delivery-partners/:id/reset-password", handleResetPartnerPassword);
router.put("/delivery-partners/:id/block", handleTogglePartnerBlock);
router.delete("/delivery-partners/:id", handleSoftDeletePartner);

/**
 * GET /api/admin/dispatch-board
 * Live Dispatch Board: unassigned queue, assigned-waiting-accept (with countdown), active, completed today, per partner.
 */
router.get("/dispatch-board", async (req: Request, res: Response) => {
  try {
    await expireTimedOutOffers(req.app.get("io")).catch(() => {});
    await reconcilePartnerActiveJobs();

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [bookings, orders, partners] = await Promise.all([
      Booking.find({
        $or: [
          { status: { $in: ["PLACED", "AWAITING_APPROVAL", "PENDING_ADMIN_APPROVAL", "APPROVED", "ASSIGNED", "ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"] } },
          { status: "COMPLETED", updatedAt: { $gte: startOfToday } },
        ],
      })
        .sort({ updatedAt: -1 })
        .limit(150)
        .lean<any[]>(),
      Order.find({
        $or: [
          { status: { $in: ["PLACED", "SHOP_ACCEPTED", "PREPARING", "READY_FOR_PICKUP", "ADMIN_APPROVED", "APPROVED", "RIDER_ASSIGNED", "RIDER_ACCEPTED", "PICKED_UP", "OUT_FOR_DELIVERY"] } },
          { status: "DELIVERED", updatedAt: { $gte: startOfToday } },
        ],
      })
        .sort({ updatedAt: -1 })
        .limit(150)
        .lean<any[]>(),
      Partner.find({ isDeleted: { $ne: true } }).select("-passwordHash").sort({ isOnline: -1, name: 1 }).lean<any[]>(),
    ]);

    const normBooking = (b: any) => ({
      ...b,
      bookingId: b.bookingId || String(b._id),
      serviceTitle: formatHumanServiceLabel(b.serviceTitle || b.serviceName || b.categoryName || b.categoryId) || "Service",
      categoryName: formatHumanServiceLabel(b.categoryName || b.categoryId),
      remainingOfferSeconds: b.offerExpiresAt
        ? Math.max(0, Math.ceil((new Date(b.offerExpiresAt).getTime() - Date.now()) / 1000))
        : null,
    });

    const unassignedBookings = bookings.filter((b) => ["PLACED", "AWAITING_APPROVAL", "PENDING_ADMIN_APPROVAL", "APPROVED"].includes(String(b.status).toUpperCase())).map(normBooking);
    const offeredBookings = bookings.filter((b) => String(b.status).toUpperCase() === "ASSIGNED").map(normBooking);
    const activeBookings = bookings.filter((b) => ["ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"].includes(String(b.status).toUpperCase())).map(normBooking);
    const completedBookings = bookings.filter((b) => String(b.status).toUpperCase() === "COMPLETED").map(normBooking);

    const unassignedOrders = orders.filter((o) => ["PLACED", "SHOP_ACCEPTED", "PREPARING", "READY_FOR_PICKUP", "ADMIN_APPROVED", "APPROVED"].includes(String(o.status).toUpperCase()));
    const offeredOrders = orders
      .filter((o) => String(o.status).toUpperCase() === "RIDER_ASSIGNED")
      .map((o) => ({
        ...o,
        remainingOfferSeconds: o.offerExpiresAt
          ? Math.max(0, Math.ceil((new Date(o.offerExpiresAt).getTime() - Date.now()) / 1000))
          : null,
      }));
    const activeOrders = orders.filter((o) => ["RIDER_ACCEPTED", "PICKED_UP", "OUT_FOR_DELIVERY"].includes(String(o.status).toUpperCase()));
    const completedOrders = orders.filter((o) => String(o.status).toUpperCase() === "DELIVERED");

    return res.status(200).json({
      success: true,
      unassignedBookings,
      offeredBookings,
      activeBookings,
      completedBookings,
      unassignedOrders,
      offeredOrders,
      activeOrders,
      completedOrders,
      partners: partners.map((p) => formatPartnerOut(p)),
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to load dispatch board" });
  }
});

export default router;
