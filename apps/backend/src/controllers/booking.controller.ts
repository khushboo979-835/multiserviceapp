import { Request, Response } from "express";
import crypto from "crypto";
import mongoose from "mongoose";
import { Booking } from "../models/Booking";
import { ProviderProfile } from "../models/ProviderProfile";
import { DeliveryPartner } from "../models/DeliveryPartner";
import { User } from "../models/User";
import { dispatchNotification } from "../services/notification.service";
import { AuthenticatedRequest } from "../middleware/auth.middleware";
import {
  buildExactPhoneVariants,
  formatHumanServiceLabel,
  normalizeBookingStatus,
  normalizePhoneLast10,
  resolveMobileRepairPricing,
  resolveServiceAndPricing,
  validateBookingTransition,
} from "../utils/bookingLifecycle";

const VALID_PAYMENT_METHODS = ["UPI", "WALLET", "CASH_AFTER_SERVICE"] as const;

const emitBookingToRooms = (io: any, booking: any, payload: Record<string, any>) => {
  if (!io || !booking) return;
  const ref = String(booking.bookingId || booking._id);
  const mongoId = String(booking._id);
  const custPhone = normalizePhoneLast10(booking.customerPhone || "");
  const partPhone = normalizePhoneLast10(booking.providerPhone || "");

  const rooms = new Set<string>([
    "admins",
    `booking_${ref}`,
    `booking_${mongoId}`,
    ...(booking.customerId ? [`user:${booking.customerId}`] : []),
    ...(booking.userId ? [`user:${String(booking.userId)}`] : []),
    ...(custPhone ? [`user:${custPhone}`] : []),
    ...(booking.providerId ? [`partner:${booking.providerId}`] : []),
    ...(booking.providerProfileId ? [`partner:${booking.providerProfileId}`] : []),
    ...(booking.deliveryPartnerId ? [`partner:${booking.deliveryPartnerId}`] : []),
    ...(partPhone ? [`partner:${partPhone}`] : []),
  ]);

  rooms.forEach((room) => {
    io.to(room).emit(`booking:${ref}:status`, payload);
    io.to(room).emit("booking:status_update", payload);
    io.to(room).emit("booking:status-changed", payload);
  });
};

const isAssignedPartnerForBooking = (req: AuthenticatedRequest, booking: any): boolean => {
  if (req.user?.role === "ADMIN") return true;
  const rawUserId = String(req.user?.id || req.user?.userId || "");
  const partnerIdClaim = String(req.user?.assignedPartnerId || "");
  const cleanPhone = normalizePhoneLast10(req.user?.phoneNumber || req.user?.phone || "");
  const bookingPartnerPhone = normalizePhoneLast10(
    booking?.assignedPartner?.phone || booking?.providerPhone || ""
  );
  const candidateIds = [
    booking?.providerId,
    booking?.providerProfileId,
    booking?.deliveryPartnerId,
    booking?.assignedPartner?.id,
    booking?.assignedPartner?.partnerId,
    booking?.assignedPartner?.providerProfileId,
    booking?.assignedPartner?.deliveryPartnerId,
  ]
    .filter(Boolean)
    .map(String);

  if (rawUserId && candidateIds.includes(rawUserId)) return true;
  if (partnerIdClaim && candidateIds.includes(partnerIdClaim)) return true;
  if (cleanPhone && bookingPartnerPhone && cleanPhone === bookingPartnerPhone) return true;
  return false;
};

const isBookingParticipantOrAdmin = (req: AuthenticatedRequest, booking: any): boolean => {
  if (req.user?.role === "ADMIN") return true;
  const rawUserId = String(req.user?.id || req.user?.userId || "");
  const cleanPhone = normalizePhoneLast10(req.user?.phoneNumber || req.user?.phone || "");
  const bookingPhone = normalizePhoneLast10(booking?.customerPhone || "");
  if (rawUserId && (String(booking?.userId) === rawUserId || booking?.customerId === rawUserId)) return true;
  if (cleanPhone && bookingPhone && cleanPhone === bookingPhone) return true;
  return isAssignedPartnerForBooking(req, booking);
};

// In-memory fallback map for active bookings telemetry when running offline or testing
export const telemetryStore = new Map<
  string,
  { latitude: number; longitude: number; heading?: number; updatedAt: number }
>();

/**
 * 1. Create a new booking
 * POST /api/bookings
 */
export const createBooking = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rawUserId = req.user?.id || req.user?.userId;
    if (!rawUserId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required to book a service.",
      });
    }

    const {
      customerName,
      customerPhone,
      categoryId,
      subcategoryId,
      serviceId,
      serviceName,
      serviceTitle,
      formValues,
      selectedAddress,
      paymentMethod,
      scheduledDate,
      scheduledTime,
      idempotencyKey: rawKey,
    } = req.body;

    const idempotencyKey =
      String(rawKey || req.headers["x-idempotency-key"] || "").trim() || undefined;

    if (idempotencyKey) {
      const existingBooking = await Booking.findOne({ idempotencyKey });
      if (existingBooking) {
        return res.status(200).json({
          success: true,
          message: `Booking #${existingBooking.bookingId} already recorded.`,
          booking: existingBooking,
          deduplicated: true,
        });
      }
    }

    if (!scheduledDate || !String(scheduledDate).trim()) {
      return res.status(400).json({ success: false, message: "scheduledDate is required." });
    }
    if (!scheduledTime || !String(scheduledTime).trim()) {
      return res.status(400).json({ success: false, message: "scheduledTime slot is required." });
    }
    if (!VALID_PAYMENT_METHODS.includes(paymentMethod)) {
      return res.status(400).json({
        success: false,
        message: `Invalid paymentMethod. Must be one of: ${VALID_PAYMENT_METHODS.join(", ")}.`,
      });
    }

    const lat = Number(selectedAddress?.latitude);
    const lng = Number(selectedAddress?.longitude);
    if (
      !selectedAddress ||
      !String(selectedAddress.formattedAddress || "").trim() ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng)
    ) {
      return res.status(400).json({
        success: false,
        message: "Delivery address with valid latitude and longitude is required to book a service.",
      });
    }

    const catalogPricing = await resolveServiceAndPricing({
      categoryId,
      subcategoryId,
      serviceId,
      serviceName,
      serviceTitle,
      formValues: formValues || {},
    });
    if (!catalogPricing) {
      return res.status(400).json({
        success: false,
        message: "Selected service pricing could not be verified from catalog.",
      });
    }

    // OTP is generated ONLY when Admin assigns a real specialist
    const startServiceOtp = "";

    let userObjectId: mongoose.Types.ObjectId;
    let existingUser: any = null;
    if (mongoose.Types.ObjectId.isValid(rawUserId)) {
      userObjectId = new mongoose.Types.ObjectId(rawUserId);
      existingUser = await User.findById(userObjectId).catch(() => null);
    } else {
      const phoneVariants = buildExactPhoneVariants(req.user?.phoneNumber || customerPhone || "");
      existingUser = phoneVariants.length > 0 ? await User.findOne({ phoneNumber: { $in: phoneVariants } }) : null;
      if (!existingUser) {
        return res.status(401).json({
          success: false,
          message: "Customer account not found. Please sign in before booking.",
        });
      }
      userObjectId = existingUser._id as mongoose.Types.ObjectId;
    }

    const resolvedCustomerName =
      customerName && customerName !== "Customer"
        ? customerName
        : existingUser?.name && existingUser.name !== "Customer"
        ? existingUser.name
        : req.user?.name || "Customer";

    const resolvedCustomerPhone =
      customerPhone || existingUser?.phoneNumber || req.user?.phoneNumber || "";

    const resolvedServiceName = catalogPricing.serviceTitle;
    const generatedBookingId = `BK-${Date.now().toString().slice(-6)}${crypto.randomInt(10, 99)}`;

    // Handle WALLET deduction atomically if paying via wallet
    let initialPaymentStatus: "PENDING" | "UNDER_REVIEW" | "SUCCESS" = "PENDING";
    if (paymentMethod === "WALLET") {
      if (!existingUser || (existingUser.walletBalance || 0) < catalogPricing.finalAmount) {
        return res.status(400).json({
          success: false,
          message: "Insufficient wallet balance for this booking.",
        });
      }
      existingUser.walletBalance = (existingUser.walletBalance || 0) - catalogPricing.finalAmount;
      await existingUser.save();
      initialPaymentStatus = "SUCCESS";
    }

    const newBooking = await Booking.create({
      bookingId: generatedBookingId,
      userId: userObjectId,
      customerId: userObjectId.toString(),
      customerName: resolvedCustomerName,
      customerPhone: resolvedCustomerPhone,
      providerId: null,
      providerProfileId: null,
      deliveryPartnerId: null,
      providerName: "",
      providerPhone: "",
      providerVehicle: "",
      providerRating: 5.0,
      categoryId: categoryId || catalogPricing.categorySlug,
      categoryName: catalogPricing.categoryName,
      subcategoryId: subcategoryId || "sub_standard",
      serviceTitle: resolvedServiceName,
      serviceName: resolvedServiceName,
      formValues: formValues || {},
      selectedAddress: {
        formattedAddress: String(selectedAddress.formattedAddress).trim(),
        landmark: selectedAddress.landmark || "",
        latitude: lat,
        longitude: lng,
      },
      status: "PLACED",
      assignedPartner: null,
      otp: "",
      startServiceOtp: "",
      paymentMethod,
      paymentStatus: initialPaymentStatus,
      ...(idempotencyKey ? { idempotencyKey } : {}),
      pricing: {
        basePrice: catalogPricing.basePrice,
        tax: catalogPricing.tax,
        commission: catalogPricing.commission,
        couponDiscount: 0,
        addOnPrice: catalogPricing.addOnPrice,
        providerEarnings: catalogPricing.providerEarnings,
        finalAmount: catalogPricing.finalAmount,
      },
      timeline: [
        {
          status: "PLACED",
          timestamp: new Date(),
          by: {
            role: req.user?.role || "CUSTOMER",
            id: userObjectId.toString(),
            name: resolvedCustomerName,
          },
          note: `Service request placed for ${resolvedServiceName}.`,
        },
      ],
      scheduledDate: String(scheduledDate).trim(),
      scheduledTime: String(scheduledTime).trim(),
    });

    const io = req.app.get("io");
    const refId = newBooking.bookingId || newBooking._id.toString();
    await dispatchNotification({
      io,
      kind: "BOOKING",
      recipientRole: "ADMIN",
      recipientId: "admin",
      type: "NEW_BOOKING",
      title: "New Service Booking!",
      message: `${resolvedCustomerName} placed a booking for ${resolvedServiceName} (₹${newBooking.pricing?.finalAmount || 0})`,
      referenceId: refId,
      entityId: newBooking._id.toString(),
      link: `/bookings?search=${encodeURIComponent(refId)}`,
      customerName: resolvedCustomerName,
      customerPhone: resolvedCustomerPhone,
      amount: newBooking.pricing?.finalAmount || 0,
      socketEvent: "admin:booking:new",
      socketPayload: {
        bookingId: refId,
        service: resolvedServiceName,
        paymentMethod: newBooking.paymentMethod,
        address: newBooking.selectedAddress?.formattedAddress,
      },
    });
    await dispatchNotification({
      io,
      kind: "BOOKING",
      recipientRole: "CUSTOMER",
      recipientId: userObjectId.toString(),
      recipientPhone: resolvedCustomerPhone,
      type: "NEW_BOOKING",
      title: "Booking Placed",
      message: `Your booking #${refId} for ${resolvedServiceName} is awaiting confirmation.`,
      referenceId: refId,
      entityId: newBooking._id.toString(),
      link: `/(customer)/track-booking/${refId}`,
      customerName: resolvedCustomerName,
      customerPhone: resolvedCustomerPhone,
      amount: newBooking.pricing?.finalAmount || 0,
      socketEvent: "booking:status-changed",
      socketPayload: { bookingId: refId, status: "PLACED", timeline: newBooking.timeline },
    });

    return res.status(201).json({
      success: true,
      booking: newBooking,
      startServiceOtp,
    });
  } catch (error: any) {
    console.error("createBooking error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 1b. Create a Doorstep Mobile Repair Booking
 * POST /api/bookings/repair
 */
export const createRepairBooking = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rawUserId = req.user?.id || req.user?.userId;
    if (!rawUserId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required to book a repair.",
      });
    }

    const {
      brand,
      model,
      selectedIssues,
      customProblem,
      address,
      customerName,
      customerPhone,
      scheduledDate,
      scheduledTime,
      paymentMethod,
      idempotencyKey: rawRepairKey,
    } = req.body;

    const idempotencyKey =
      String(rawRepairKey || req.headers["x-idempotency-key"] || "").trim() || undefined;
    if (idempotencyKey) {
      const existingRepair = await Booking.findOne({ idempotencyKey });
      if (existingRepair) {
        return res.status(200).json({
          success: true,
          message: `Repair booking #${existingRepair.bookingId} already recorded.`,
          booking: existingRepair,
          deduplicated: true,
        });
      }
    }

    if (!scheduledDate || !String(scheduledDate).trim()) {
      return res.status(400).json({ success: false, message: "scheduledDate is required." });
    }
    if (!scheduledTime || !String(scheduledTime).trim()) {
      return res.status(400).json({ success: false, message: "scheduledTime is required." });
    }
    if (!VALID_PAYMENT_METHODS.includes(paymentMethod)) {
      return res.status(400).json({
        success: false,
        message: `Invalid paymentMethod. Must be one of: ${VALID_PAYMENT_METHODS.join(", ")}.`,
      });
    }

    const formattedAddress =
      typeof address === "string"
        ? address.trim()
        : String(address?.formattedAddress || address?.address || address?.street || "").trim();
    const latitude = Number(address?.latitude);
    const longitude = Number(address?.longitude);

    if (!formattedAddress || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      return res.status(400).json({
        success: false,
        message: "Valid service address with latitude and longitude is required.",
      });
    }

    const repairPricing = await resolveMobileRepairPricing({ brand, model, selectedIssues });
    if (!repairPricing) {
      return res.status(400).json({
        success: false,
        message: "Valid repair issues from catalog are required to compute booking price.",
      });
    }

    // OTP is generated ONLY when Admin assigns a real specialist
    const startServiceOtp = "";

    let userObjectId: mongoose.Types.ObjectId;
    let existingUser: any = null;
    if (mongoose.Types.ObjectId.isValid(rawUserId)) {
      userObjectId = new mongoose.Types.ObjectId(rawUserId);
      existingUser = await User.findById(userObjectId).catch(() => null);
    } else {
      const phoneVariants = buildExactPhoneVariants(req.user?.phoneNumber || customerPhone || "");
      existingUser = phoneVariants.length > 0 ? await User.findOne({ phoneNumber: { $in: phoneVariants } }) : null;
      if (!existingUser) {
        return res.status(401).json({
          success: false,
          message: "Customer account not found. Please sign in first.",
        });
      }
      userObjectId = existingUser._id as mongoose.Types.ObjectId;
    }

    const issuesList = Array.isArray(selectedIssues)
      ? selectedIssues.map((it) => (typeof it === "string" ? it : it?.name || JSON.stringify(it)))
      : [];

    const repairTitle = repairPricing.repairTitle;
    const generatedRepairBookingId = `BK-${Date.now().toString().slice(-6)}${crypto.randomInt(10, 99)}`;

    let initialPaymentStatus: "PENDING" | "UNDER_REVIEW" | "SUCCESS" = "PENDING";
    if (paymentMethod === "WALLET") {
      if (!existingUser || (existingUser.walletBalance || 0) < repairPricing.finalAmount) {
        return res.status(400).json({ success: false, message: "Insufficient wallet balance." });
      }
      existingUser.walletBalance = (existingUser.walletBalance || 0) - repairPricing.finalAmount;
      await existingUser.save();
      initialPaymentStatus = "SUCCESS";
    }

    const resolvedName = customerName || existingUser?.name || req.user?.name || "Customer";
    const newBooking = await Booking.create({
      bookingId: generatedRepairBookingId,
      userId: userObjectId,
      customerId: userObjectId.toString(),
      customerName: resolvedName,
      customerPhone: customerPhone || existingUser?.phoneNumber || req.user?.phoneNumber || "",
      providerId: null,
      providerProfileId: null,
      deliveryPartnerId: null,
      providerName: "",
      providerPhone: "",
      providerVehicle: "",
      providerRating: 5.0,
      categoryId: "cat_mobile",
      categoryName: "Mobile Repair",
      subcategoryId: "sub_mob_doorstep",
      serviceTitle: repairTitle,
      serviceName: repairTitle,
      formValues: {
        brand: brand || "",
        model: model || "",
        selectedIssues: issuesList,
        customProblem: customProblem || "",
        serviceCategory: "Mobile Repair",
        warrantyDays: 15,
      },
      selectedAddress: {
        formattedAddress,
        latitude,
        longitude,
      },
      status: "PLACED",
      assignedPartner: null,
      otp: "",
      startServiceOtp: "",
      paymentMethod,
      paymentStatus: initialPaymentStatus,
      ...(idempotencyKey ? { idempotencyKey } : {}),
      pricing: {
        basePrice: repairPricing.basePrice,
        tax: repairPricing.tax,
        commission: repairPricing.commission,
        couponDiscount: 0,
        addOnPrice: 0,
        providerEarnings: repairPricing.providerEarnings,
        finalAmount: repairPricing.finalAmount,
      },
      timeline: [
        {
          status: "PLACED",
          timestamp: new Date(),
          by: {
            role: req.user?.role || "CUSTOMER",
            id: userObjectId.toString(),
            name: resolvedName,
          },
          note: `Mobile repair request placed for ${repairTitle}.`,
        },
      ],
      scheduledDate: String(scheduledDate).trim(),
      scheduledTime: String(scheduledTime).trim(),
    });

    const io = req.app.get("io");
    const refId = newBooking.bookingId || newBooking._id.toString();
    await dispatchNotification({
      io,
      kind: "BOOKING",
      recipientRole: "ADMIN",
      recipientId: "admin",
      type: "NEW_BOOKING",
      title: "New Mobile Repair Booking!",
      message: `${resolvedName} booked ${repairTitle} (₹${newBooking.pricing?.finalAmount || 0})`,
      referenceId: refId,
      entityId: newBooking._id.toString(),
      link: `/bookings?search=${encodeURIComponent(refId)}`,
      customerName: resolvedName,
      customerPhone: newBooking.customerPhone,
      amount: newBooking.pricing?.finalAmount || 0,
      socketEvent: "admin:booking:new",
      socketPayload: {
        bookingId: refId,
        service: repairTitle,
        paymentMethod: newBooking.paymentMethod,
        address: formattedAddress,
      },
    });
    await dispatchNotification({
      io,
      kind: "BOOKING",
      recipientRole: "CUSTOMER",
      recipientId: userObjectId.toString(),
      recipientPhone: newBooking.customerPhone,
      type: "NEW_BOOKING",
      title: "Repair Booking Placed",
      message: `Your booking #${refId} for ${repairTitle} is placed and awaiting confirmation.`,
      referenceId: refId,
      entityId: newBooking._id.toString(),
      link: `/(customer)/track-booking/${refId}`,
      customerName: resolvedName,
      customerPhone: newBooking.customerPhone,
      amount: newBooking.pricing?.finalAmount || 0,
      socketEvent: "booking:status-changed",
      socketPayload: { bookingId: refId, status: "PLACED", timeline: newBooking.timeline },
    });

    return res.status(201).json({
      success: true,
      message: "Doorstep mobile repair booked successfully",
      booking: newBooking,
      startServiceOtp,
    });
  } catch (error: any) {
    console.error("createRepairBooking error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 2. Get booking details by ID
 * GET /api/bookings/:id
 */
export const getBookingById = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const query = id.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: id }, { bookingId: id }] }
      : { bookingId: id };

    const booking = await Booking.findOne(query).catch(() => null);

    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found" });
    }

    if (!isBookingParticipantOrAdmin(req, booking)) {
      return res.status(403).json({ success: false, message: "Forbidden: unauthorized to view this booking" });
    }

    const readableTitle = formatHumanServiceLabel(booking.serviceTitle || booking.serviceName || booking.categoryName || booking.categoryId);
    if (readableTitle && !booking.serviceTitle) {
      booking.serviceTitle = readableTitle;
      booking.serviceName = readableTitle;
    }

    // Merge latest memory telemetry if available
    const latestTele = telemetryStore.get(id) || telemetryStore.get(booking.bookingId || "");
    if (latestTele) {
      booking.providerCoords = {
        latitude: latestTele.latitude,
        longitude: latestTele.longitude,
        heading: latestTele.heading,
        updatedAt: new Date(latestTele.updatedAt),
      };
    }

    return res.status(200).json({ success: true, booking });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 3. Update Real-Time Telemetry from Provider App
 * POST /api/bookings/:id/telemetry
 */
export const updateTelemetry = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { latitude, longitude, heading } = req.body;

    if (latitude === undefined || longitude === undefined || !Number.isFinite(Number(latitude)) || !Number.isFinite(Number(longitude))) {
      return res.status(400).json({
        success: false,
        message: "Valid latitude and longitude coordinates are required",
      });
    }

    const query = id.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: id }, { bookingId: id }] }
      : { bookingId: id };
    const booking = await Booking.findOne(query).catch(() => null);
    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found" });
    }
    if (!isAssignedPartnerForBooking(req, booking)) {
      return res.status(403).json({ success: false, message: "Forbidden: only the assigned partner can update telemetry" });
    }

    const telemetryData = {
      latitude: Number(latitude),
      longitude: Number(longitude),
      heading: Number(heading || 0),
      updatedAt: Date.now(),
    };

    telemetryStore.set(id, telemetryData);
    if (booking.bookingId) telemetryStore.set(booking.bookingId, telemetryData);

    await Booking.findByIdAndUpdate(booking._id, {
      providerCoords: {
        latitude: telemetryData.latitude,
        longitude: telemetryData.longitude,
        heading: telemetryData.heading,
        updatedAt: new Date(telemetryData.updatedAt),
      },
    }).catch(() => {});

    const io = req.app.get("io");
    if (io) {
      const payload = {
        bookingId: booking.bookingId || String(booking._id),
        providerId: booking.providerId || booking.deliveryPartnerId || "",
        location: telemetryData,
      };
      const rooms = new Set<string>([
        "admins",
        ...(booking.bookingId ? [`booking_${booking.bookingId}`] : []),
        `booking_${booking._id}`,
        ...(booking.userId ? [`user:${String(booking.userId)}`] : []),
        ...(booking.customerId ? [`user:${booking.customerId}`] : []),
      ]);
      rooms.forEach((r) => io.to(r).emit("provider:location-changed", payload));
    }

    return res.status(200).json({
      success: true,
      message: "Telemetry updated successfully",
      coordinates: telemetryData,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 4. Verify Doorstep Customer Start OTP
 * POST /api/bookings/:id/verify-start-otp
 */
export const verifyStartOtp = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { otp } = req.body;
    const cleanOtp = String(otp || "").trim();

    if (!cleanOtp) {
      return res.status(400).json({
        success: false,
        message: "Please enter the 4-digit doorstep verification code",
      });
    }

    const query = id.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: id }, { bookingId: id }] }
      : { bookingId: id };

    const booking = await Booking.findOne(query).catch(() => null);
    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found" });
    }
    if (!isAssignedPartnerForBooking(req, booking)) {
      return res.status(403).json({ success: false, message: "Forbidden: only the assigned partner can verify start OTP" });
    }

    const transition = validateBookingTransition(booking.status, "IN_PROGRESS", {
      isAdmin: req.user?.role === "ADMIN",
    });
    if (!transition.ok) {
      return res.status(transition.httpStatus).json({ success: false, message: transition.message });
    }

    const expectedOtp = booking.startServiceOtp || booking.otp;
    if (!expectedOtp || cleanOtp !== expectedOtp) {
      return res.status(400).json({
        success: false,
        message: "Invalid Doorstep Verification Code. Ask customer for the 4-digit OTP shown in their app.",
      });
    }

    booking.status = "IN_PROGRESS";
    booking.timeline.push({
      status: "IN_PROGRESS",
      timestamp: new Date(),
      by: {
        role: req.user?.role || "PROVIDER",
        id: String(req.user?.id || booking.providerId || ""),
        name: booking.providerName || req.user?.name || "Partner",
      },
      note: "Doorstep OTP verified by technician. Work started.",
    });
    await booking.save();

    const io = req.app.get("io");
    const refId = booking.bookingId || booking._id.toString();
    emitBookingToRooms(io, booking, {
      bookingId: refId,
      status: "IN_PROGRESS",
      timeline: booking.timeline,
    });
    await dispatchNotification({
      io,
      kind: "BOOKING",
      recipientRole: "CUSTOMER",
      recipientId: String(booking.userId || booking.customerId),
      recipientPhone: booking.customerPhone,
      type: "BOOKING_STATUS",
      title: "Work Started",
      message: `${booking.providerName || "Your technician"} verified your OTP and started work on #${refId}.`,
      referenceId: refId,
      entityId: booking._id.toString(),
      link: `/(customer)/track-booking/${refId}`,
      customerName: booking.customerName,
      customerPhone: booking.customerPhone,
      amount: booking.pricing?.finalAmount || 0,
      socketEvent: "booking:status-changed",
      socketPayload: { bookingId: refId, status: "IN_PROGRESS", timeline: booking.timeline },
    });

    return res.status(200).json({
      success: true,
      message: "Doorstep verification successful. Work in progress.",
      status: "IN_PROGRESS",
      booking,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 4b. Assign Partner to Booking (Admin Dispatch)
 * POST /api/bookings/:id/assign-partner
 */
export const assignPartnerToBooking = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { partnerId, partnerPhone, reassign } = req.body;

    if (!partnerId) {
      return res.status(400).json({ success: false, message: "partnerId is required." });
    }

    const query = id.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: id }, { bookingId: id }] }
      : { bookingId: id };

    const booking = await Booking.findOne(query);
    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found." });
    }

    if ((booking.providerId || booking.assignedPartner?.id) && !reassign) {
      return res.status(409).json({
        success: false,
        message: `Booking is already assigned to ${booking.providerName || booking.providerId}.`,
      });
    }

    const transition = validateBookingTransition(booking.status, "ASSIGNED", {
      isAdmin: req.user?.role === "ADMIN",
      force: Boolean(reassign && normalizeBookingStatus(booking.status) !== "APPROVED"),
      reason: reassign ? "Admin reassigned partner" : undefined,
    });
    if (!transition.ok) {
      return res.status(transition.httpStatus).json({ success: false, message: transition.message });
    }

    const phoneVariants = buildExactPhoneVariants(partnerPhone || "");
    const partnerLookupOr: any[] = [
      { partnerId },
      ...(phoneVariants.length > 0 ? [{ phone: { $in: phoneVariants } }] : []),
      ...(mongoose.Types.ObjectId.isValid(partnerId) ? [{ _id: partnerId }] : []),
    ];

    let providerProfile: any = await ProviderProfile.findOne({ $or: partnerLookupOr }).catch(() => null);
    let deliveryPartner: any = await DeliveryPartner.findOne({ $or: partnerLookupOr }).catch(() => null);

    // Cross-match by phone or partnerId so BOTH records stay linked
    const foundPhone = providerProfile?.phone || deliveryPartner?.phone || partnerPhone || "";
    const crossPhoneVariants = buildExactPhoneVariants(foundPhone);
    if (providerProfile && !deliveryPartner && crossPhoneVariants.length > 0) {
      deliveryPartner = await DeliveryPartner.findOne({
        $or: [{ partnerId: providerProfile.partnerId }, { phone: { $in: crossPhoneVariants } }],
      }).catch(() => null);
    } else if (deliveryPartner && !providerProfile && crossPhoneVariants.length > 0) {
      providerProfile = await ProviderProfile.findOne({
        $or: [{ partnerId: deliveryPartner.partnerId }, { phone: { $in: crossPhoneVariants } }],
      }).catch(() => null);
    }

    const partner = providerProfile || deliveryPartner;
    if (!partner) {
      return res.status(404).json({ success: false, message: "Partner not found in verified directory." });
    }

    const isVerified =
      (providerProfile ? providerProfile.isApproved !== false : true) &&
      (deliveryPartner ? deliveryPartner.isVerified === true : true);
    if (!isVerified) {
      return res.status(400).json({
        success: false,
        message: `Partner ${partner.name} is not verified/approved yet.`,
      });
    }

    const isOnline = providerProfile ? providerProfile.isOnline === true : Boolean(deliveryPartner?.isAvailable);
    if (!isOnline) {
      return res.status(400).json({
        success: false,
        message: `Partner ${partner.name} is currently offline / not on duty.`,
      });
    }

    // Category skill check when ProviderProfile defines skills
    if (providerProfile && Array.isArray(providerProfile.skills) && providerProfile.skills.length > 0) {
      const targetText = `${booking.categoryName || ""} ${booking.serviceTitle || ""} ${booking.serviceName || ""} ${booking.categoryId || ""}`.toLowerCase();
      const targetTokens = targetText
        .replace(/^(cat|sub)_/g, "")
        .split(/[\s,_\-&/]+/)
        .filter((t) => t.length >= 3);
      const skillsLower = providerProfile.skills.map((s: string) => String(s).toLowerCase());
      const hasWildcard = skillsLower.some((s: string) => s === "all" || s.includes("general") || s.includes("utility"));
      const hasSkillMatch =
        hasWildcard ||
        skillsLower.some((skill: string) => targetTokens.some((tok) => skill.includes(tok) || targetText.includes(skill)));
      if (!hasSkillMatch && targetTokens.length > 0) {
        return res.status(400).json({
          success: false,
          message: `Partner ${partner.name} skills (${providerProfile.skills.join(", ")}) do not match booking category (${booking.categoryName || booking.serviceTitle}).`,
        });
      }
    }

    const canonicalPartnerId = providerProfile?.partnerId || deliveryPartner?.partnerId || partner._id.toString();

    const busyBooking = await Booking.findOne({
      bookingId: { $ne: booking.bookingId },
      status: { $in: ["ASSIGNED", "ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"] },
      $or: [
        { providerId: canonicalPartnerId },
        { "assignedPartner.partnerId": canonicalPartnerId },
      ],
    })
      .select("bookingId status")
      .lean<any>();
    if (busyBooking) {
      return res.status(409).json({
        success: false,
        message: `Partner ${partner.name} is already assigned to active booking #${busyBooking.bookingId} (${busyBooking.status}).`,
      });
    }
    const providerProfileIdStr = providerProfile ? providerProfile._id.toString() : null;
    const deliveryPartnerIdStr = deliveryPartner ? deliveryPartner._id.toString() : null;
    const resolvedPartnerName = partner.name;
    const resolvedPartnerPhone = partner.phone;
    const resolvedVehicle = partner.vehicleNumber || partner.vehicleType || "Service Partner";
    const resolvedPhoto = partner.profilePhoto || partner.photoUrl || "";
    const resolvedRating = Number(partner.rating || 5.0);

    const generatedOtp =
      (booking.startServiceOtp && booking.startServiceOtp.length === 4 ? booking.startServiceOtp : "") ||
      (booking.otp && booking.otp.length === 4 ? booking.otp : "") ||
      crypto.randomInt(1000, 10000).toString();

    booking.providerId = canonicalPartnerId;
    booking.providerProfileId = providerProfileIdStr || undefined;
    booking.deliveryPartnerId = deliveryPartnerIdStr || undefined;
    booking.providerName = resolvedPartnerName;
    booking.providerPhone = resolvedPartnerPhone;
    booking.providerVehicle = resolvedVehicle;
    booking.providerRating = resolvedRating;
    booking.otp = generatedOtp;
    booking.startServiceOtp = generatedOtp;
    booking.status = "ASSIGNED";
    booking.assignedPartner = {
      id: canonicalPartnerId,
      partnerId: canonicalPartnerId,
      providerProfileId: providerProfileIdStr || undefined,
      deliveryPartnerId: deliveryPartnerIdStr || undefined,
      name: resolvedPartnerName,
      phone: resolvedPartnerPhone,
      vehicleType: partner.vehicleType || "PARTNER",
      vehicleNumber: resolvedVehicle,
      photo: resolvedPhoto,
      photoUrl: resolvedPhoto,
      rating: resolvedRating,
    };
    booking.timeline.push({
      status: "ASSIGNED",
      timestamp: new Date(),
      by: {
        role: "ADMIN",
        id: String(req.user?.id || "admin"),
        name: "Admin Dispatch",
      },
      note: `Partner ${resolvedPartnerName} assigned by Admin dispatch.`,
    });

    await booking.save();

    if (providerProfile) {
      await ProviderProfile.findByIdAndUpdate(providerProfile._id, {
        activeBookingId: booking.bookingId || booking._id.toString(),
      }).catch(() => {});
    }

    // Broadcast realtime dispatch alerts exclusively to rooms + persisted notifications + push
    const io = req.app.get("io");
    const refId = booking.bookingId || booking._id.toString();
    const statusPayload = {
      bookingId: refId,
      status: "ASSIGNED",
      providerId: canonicalPartnerId,
      providerName: resolvedPartnerName,
      providerPhone: resolvedPartnerPhone,
      providerVehicle: resolvedVehicle,
      assignedPartner: booking.assignedPartner,
      otp: generatedOtp,
      startServiceOtp: generatedOtp,
      timeline: booking.timeline,
    };
    emitBookingToRooms(io, booking, statusPayload);
    if (io) {
      io.to(`partner:${canonicalPartnerId}`).emit("partner:job-assigned", {
        bookingId: refId,
        serviceName: booking.serviceName || booking.serviceTitle,
        amount: booking.pricing?.finalAmount,
        earnings: booking.pricing?.providerEarnings,
        customerName: booking.customerName,
        customerPhone: booking.customerPhone,
        address: booking.selectedAddress?.formattedAddress,
      });
      io.to("admins").emit("admin:booking:assigned", {
        bookingId: refId,
        partnerId: canonicalPartnerId,
        partnerName: resolvedPartnerName,
      });
    }
    await dispatchNotification({
      io,
      kind: "BOOKING",
      recipientRole: "PARTNER",
      recipientId: canonicalPartnerId,
      recipientPhone: resolvedPartnerPhone,
      type: "BOOKING_ASSIGNED",
      title: "New Job Assigned!",
      message: `You have been assigned booking #${refId} (${booking.serviceTitle || booking.serviceName}) at ${booking.selectedAddress?.formattedAddress}.`,
      referenceId: refId,
      entityId: booking._id.toString(),
      link: `/(provider)/(tabs)`,
      customerName: booking.customerName,
      customerPhone: booking.customerPhone,
      amount: booking.pricing?.finalAmount || 0,
      socketEvent: "partner:job-assigned",
      socketPayload: statusPayload,
    });
    await dispatchNotification({
      io,
      kind: "BOOKING",
      recipientRole: "CUSTOMER",
      recipientId: String(booking.userId || booking.customerId),
      recipientPhone: booking.customerPhone,
      type: "BOOKING_ASSIGNED",
      title: "Partner Assigned",
      message: `${resolvedPartnerName} has been assigned to your booking #${refId}. Start OTP: ${generatedOtp}.`,
      referenceId: refId,
      entityId: booking._id.toString(),
      link: `/(customer)/track-booking/${refId}`,
      customerName: booking.customerName,
      customerPhone: booking.customerPhone,
      amount: booking.pricing?.finalAmount || 0,
      socketEvent: "booking:status-changed",
      socketPayload: statusPayload,
    });

    return res.status(200).json({
      success: true,
      message: `Partner ${resolvedPartnerName} successfully assigned to booking`,
      otp: generatedOtp,
      booking,
    });
  } catch (error: any) {
    console.error("assignPartnerToBooking error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 4d. Customer/Admin Cancel Booking (allowed while AWAITING_APPROVAL or APPROVED)
 * PUT /api/bookings/:id/cancel
 */
export const cancelBooking = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const reason = req.body?.reason || "Cancelled by customer";

    const query = id.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: id }, { bookingId: id }] }
      : { bookingId: id };

    const booking = await Booking.findOne(query);
    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found." });
    }

    const rawUserId = String(req.user?.id || req.user?.userId || "");
    const cleanPhone = String(req.user?.phoneNumber || req.user?.phone || "").replace(/\D/g, "").slice(-10);
    const bookingPhone = String(booking.customerPhone || "").replace(/\D/g, "").slice(-10);
    const isAdmin = req.user?.role === "ADMIN";
    const isOwner =
      (rawUserId && (booking.customerId === rawUserId || String(booking.userId) === rawUserId)) ||
      (cleanPhone && bookingPhone === cleanPhone);

    if (!isAdmin && !isOwner) {
      return res.status(403).json({ success: false, message: "Unauthorized to cancel this booking." });
    }

    const transition = validateBookingTransition(booking.status, "CANCELLED", {
      isAdmin,
    });
    if (!transition.ok) {
      return res.status(transition.httpStatus).json({
        success: false,
        message: transition.message,
      });
    }

    booking.status = "CANCELLED";
    booking.timeline.push({
      status: "CANCELLED",
      timestamp: new Date(),
      by: {
        role: req.user?.role || "CUSTOMER",
        id: rawUserId,
        name: isAdmin ? "Admin" : booking.customerName || "Customer",
      },
      note: reason,
    });
    await booking.save();

    const io = req.app.get("io");
    const refId = booking.bookingId || booking._id.toString();
    const cancelPayload = {
      bookingId: refId,
      status: "CANCELLED",
      timeline: booking.timeline,
    };
    emitBookingToRooms(io, booking, cancelPayload);
    await dispatchNotification({
      io,
      kind: "BOOKING",
      recipientRole: "ADMIN",
      recipientId: "admin",
      type: "BOOKING_CANCELLED",
      title: "Booking Cancelled",
      message: `Booking #${refId} (${booking.serviceTitle || booking.serviceName}) was cancelled (${reason}).`,
      referenceId: refId,
      entityId: booking._id.toString(),
      link: `/bookings?search=${encodeURIComponent(refId)}`,
      customerName: booking.customerName,
      customerPhone: booking.customerPhone,
      amount: booking.pricing?.finalAmount || 0,
      socketEvent: "booking:status-changed",
      socketPayload: cancelPayload,
    });
    await dispatchNotification({
      io,
      kind: "BOOKING",
      recipientRole: "CUSTOMER",
      recipientId: String(booking.userId || booking.customerId),
      recipientPhone: booking.customerPhone,
      type: "BOOKING_CANCELLED",
      title: "Booking Cancelled",
      message: `Your booking #${refId} has been cancelled.`,
      referenceId: refId,
      entityId: booking._id.toString(),
      link: `/(customer)/track-booking/${refId}`,
      customerName: booking.customerName,
      customerPhone: booking.customerPhone,
      amount: booking.pricing?.finalAmount || 0,
      socketEvent: "booking:status-changed",
      socketPayload: cancelPayload,
    });
    if (booking.providerId) {
      await dispatchNotification({
        io,
        kind: "BOOKING",
        recipientRole: "PARTNER",
        recipientId: String(booking.providerId),
        recipientPhone: booking.providerPhone,
        type: "BOOKING_CANCELLED",
        title: "Assigned Job Cancelled",
        message: `Booking #${refId} was cancelled (${reason}).`,
        referenceId: refId,
        entityId: booking._id.toString(),
        link: `/(provider)/(tabs)`,
        customerName: booking.customerName,
        customerPhone: booking.customerPhone,
        amount: booking.pricing?.finalAmount || 0,
        socketEvent: "booking:status-changed",
        socketPayload: cancelPayload,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Booking cancelled successfully.",
      booking,
    });
  } catch (error: any) {
    console.error("cancelBooking error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 4b. Admin Approve or Reject Booking
 * PUT /api/bookings/:id/approve
 */
export const approveBooking = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { action, reason } = req.body; // action: "APPROVE" | "REJECT"

    const query = id.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: id }, { bookingId: id }] }
      : { bookingId: id };

    const booking = await Booking.findOne(query);
    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found." });
    }

    const nextTarget = action === "REJECT" ? "CANCELLED" : "APPROVED";
    const transition = validateBookingTransition(booking.status, nextTarget, {
      isAdmin: req.user?.role === "ADMIN",
    });
    if (!transition.ok) {
      return res.status(transition.httpStatus).json({ success: false, message: transition.message });
    }

    if (action === "REJECT") {
      booking.status = "CANCELLED";
      booking.timeline.push({
        status: "CANCELLED",
        timestamp: new Date(),
        by: { role: "ADMIN", id: String(req.user?.id || "admin"), name: "Admin" },
        note: reason ? `Booking rejected by Admin: ${reason}` : "Booking rejected by Admin dispatch.",
      });
    } else {
      booking.status = "APPROVED";
      booking.timeline.push({
        status: "APPROVED",
        timestamp: new Date(),
        by: { role: "ADMIN", id: String(req.user?.id || "admin"), name: "Admin" },
        note: "Booking confirmed & approved by Admin. Ready for partner dispatch.",
      });
    }

    await booking.save();

    const io = req.app.get("io");
    const refId = booking.bookingId || booking._id.toString();
    const approvePayload = {
      bookingId: refId,
      status: booking.status,
      timeline: booking.timeline,
    };
    emitBookingToRooms(io, booking, approvePayload);
    if (io) {
      io.to("admins").emit("admin:booking:status", {
        bookingId: refId,
        status: booking.status,
      });
    }
    await dispatchNotification({
      io,
      kind: "BOOKING",
      recipientRole: "CUSTOMER",
      recipientId: String(booking.userId || booking.customerId),
      recipientPhone: booking.customerPhone,
      type: booking.status === "APPROVED" ? "BOOKING_APPROVED" : "BOOKING_CANCELLED",
      title: booking.status === "APPROVED" ? "Booking Approved" : "Booking Rejected",
      message:
        booking.status === "APPROVED"
          ? `Your booking #${refId} (${booking.serviceTitle || booking.serviceName}) has been approved.`
          : `Your booking #${refId} was declined (${reason || "Not available"}).`,
      referenceId: refId,
      entityId: booking._id.toString(),
      link: `/(customer)/track-booking/${refId}`,
      customerName: booking.customerName,
      customerPhone: booking.customerPhone,
      amount: booking.pricing?.finalAmount || 0,
      socketEvent: "booking:status-changed",
      socketPayload: approvePayload,
    });

    return res.status(200).json({
      success: true,
      message: `Booking ${booking.status === "APPROVED" ? "approved" : "rejected"} successfully.`,
      booking,
    });
  } catch (error: any) {
    console.error("approveBooking error:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 4c. Partner Accept or Reject Job
 * PUT /api/bookings/:id/partner-response
 */
export const partnerResponse = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { action, reason } = req.body; // action: "ACCEPT" | "REJECT"

    const query = id.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: id }, { bookingId: id }] }
      : { bookingId: id };

    const booking = await Booking.findOne(query);
    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found." });
    }
    if (!isAssignedPartnerForBooking(req, booking)) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: only the assigned partner can accept or reject this booking.",
      });
    }

    const nextTarget = action === "ACCEPT" ? "ACCEPTED" : "APPROVED";
    const transition = validateBookingTransition(booking.status, nextTarget, {
      isAdmin: req.user?.role === "ADMIN",
    });
    if (!transition.ok) {
      return res.status(transition.httpStatus).json({ success: false, message: transition.message });
    }

    if (action === "ACCEPT") {
      booking.status = "ACCEPTED";
      booking.timeline.push({
        status: "ACCEPTED",
        timestamp: new Date(),
        by: {
          role: req.user?.role || "PROVIDER",
          id: String(req.user?.id || booking.providerId || ""),
          name: booking.providerName || "Assigned Partner",
        },
        note: `Partner ${booking.providerName || "Assigned Partner"} accepted the job. Preparing to dispatch.`,
      });
    } else {
      const oldPartnerName = booking.providerName || "Assigned Partner";
      const prevProfileId = booking.providerProfileId;
      booking.status = "APPROVED";
      booking.providerId = undefined;
      booking.providerProfileId = undefined;
      booking.deliveryPartnerId = undefined;
      booking.assignedPartner = undefined;
      booking.providerName = "";
      booking.providerPhone = "";
      booking.providerVehicle = "";
      booking.timeline.push({
        status: "APPROVED",
        timestamp: new Date(),
        by: {
          role: req.user?.role || "PROVIDER",
          id: String(req.user?.id || ""),
          name: oldPartnerName,
        },
        note: `Partner ${oldPartnerName} rejected the job (${reason || "Unavailable"}). Returned to admin dispatch queue.`,
      });
      if (prevProfileId) {
        await ProviderProfile.findByIdAndUpdate(prevProfileId, { activeBookingId: null }).catch(() => {});
      }
    }

    await booking.save();

    const io = req.app.get("io");
    const refId = booking.bookingId || booking._id.toString();
    const respPayload = {
      bookingId: refId,
      status: booking.status,
      timeline: booking.timeline,
    };
    emitBookingToRooms(io, booking, respPayload);
    if (action === "REJECT") {
      await dispatchNotification({
        io,
        kind: "BOOKING",
        recipientRole: "ADMIN",
        recipientId: "admin",
        type: "BOOKING_STATUS",
        title: "Partner Rejected Booking",
        message: `Booking #${refId} was rejected by partner and returned to dispatch queue.`,
        referenceId: refId,
        entityId: booking._id.toString(),
        link: `/bookings?search=${encodeURIComponent(refId)}`,
        customerName: booking.customerName,
        customerPhone: booking.customerPhone,
        amount: booking.pricing?.finalAmount || 0,
        socketEvent: "admin:booking:status",
        socketPayload: respPayload,
      });
    } else {
      await dispatchNotification({
        io,
        kind: "BOOKING",
        recipientRole: "CUSTOMER",
        recipientId: String(booking.userId || booking.customerId),
        recipientPhone: booking.customerPhone,
        type: "BOOKING_ACCEPTED",
        title: "Partner Accepted Your Booking",
        message: `${booking.providerName || "Your partner"} accepted booking #${refId} and is preparing to depart.`,
        referenceId: refId,
        entityId: booking._id.toString(),
        link: `/(customer)/track-booking/${refId}`,
        customerName: booking.customerName,
        customerPhone: booking.customerPhone,
        amount: booking.pricing?.finalAmount || 0,
        socketEvent: "booking:status-changed",
        socketPayload: respPayload,
      });
      await dispatchNotification({
        io,
        kind: "BOOKING",
        recipientRole: "ADMIN",
        recipientId: "admin",
        type: "BOOKING_ACCEPTED",
        title: "Partner Accepted Job",
        message: `${booking.providerName || "Partner"} accepted booking #${refId}.`,
        referenceId: refId,
        entityId: booking._id.toString(),
        link: `/bookings?search=${encodeURIComponent(refId)}`,
        customerName: booking.customerName,
        customerPhone: booking.customerPhone,
        amount: booking.pricing?.finalAmount || 0,
        socketEvent: "admin:booking:status",
        socketPayload: respPayload,
      });
    }

    return res.status(200).json({
      success: true,
      message: action === "ACCEPT" ? "Job accepted" : "Job rejected and returned to queue",
      booking,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 5. Update Booking Status (EN_ROUTE, ARRIVED, COMPLETED, CANCELLED)
 * PUT /api/bookings/:id/status
 */
export const updateStatus = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { status, note, reason, force, cashCollected } = req.body;

    const query = id.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: id }, { bookingId: id }] }
      : { bookingId: id };

    const booking = await Booking.findOne(query);
    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found." });
    }

    const isAdmin = req.user?.role === "ADMIN";
    if (!isAdmin && !isAssignedPartnerForBooking(req, booking)) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: only admin or assigned partner can update booking status.",
      });
    }

    const previousStatus = normalizeBookingStatus(booking.status);
    const transition = validateBookingTransition(booking.status, status, {
      isAdmin,
      force: Boolean(force),
      reason: reason || note,
    });
    if (!transition.ok) {
      return res.status(transition.httpStatus).json({ success: false, message: transition.message });
    }

    const nextStatus = transition.nextStatus;
    const actor = {
      role: req.user?.role || (isAdmin ? "ADMIN" : "PROVIDER"),
      id: String(req.user?.id || req.user?.userId || booking.providerId || "system"),
      name: isAdmin ? "Admin" : booking.providerName || req.user?.name || "Partner",
    };

    booking.status = nextStatus;

    // Strict Payment Settling Rule (#4):
    // - CASH_AFTER_SERVICE becomes SUCCESS ONLY when partner confirms cashCollected at COMPLETED
    // - UPI stays UNDER_REVIEW until Admin explicitly verifies UTR in payment controller
    if (nextStatus === "COMPLETED") {
      if (booking.paymentMethod === "CASH_AFTER_SERVICE" && cashCollected === true) {
        booking.paymentStatus = "SUCCESS";
      }
    }

    const noteText = force
      ? `[ADMIN OVERRIDE] ${String(reason || note).trim()}`
      : note || `Status transitioned to ${nextStatus}`;

    booking.timeline.push({
      status: nextStatus,
      timestamp: new Date(),
      by: actor,
      note: noteText,
    });

    await booking.save();

    // If newly completed, increment both partner profiles once
    if (nextStatus === "COMPLETED" && previousStatus !== "COMPLETED" && booking.providerId) {
      const earningsToAdd = Number(booking.pricing?.providerEarnings || 0);
      const partnerPhoneVariants = buildExactPhoneVariants(booking.providerPhone || "");

      const dpFilter: any = {
        $or: [
          ...(booking.deliveryPartnerId && mongoose.Types.ObjectId.isValid(booking.deliveryPartnerId)
            ? [{ _id: booking.deliveryPartnerId }]
            : []),
          { partnerId: booking.providerId },
          ...(partnerPhoneVariants.length > 0 ? [{ phone: { $in: partnerPhoneVariants } }] : []),
          ...(mongoose.Types.ObjectId.isValid(booking.providerId) ? [{ _id: booking.providerId }] : []),
        ],
      };

      const ppFilter: any = {
        $or: [
          ...(booking.providerProfileId && mongoose.Types.ObjectId.isValid(booking.providerProfileId)
            ? [{ _id: booking.providerProfileId }]
            : []),
          { partnerId: booking.providerId },
          ...(partnerPhoneVariants.length > 0 ? [{ phone: { $in: partnerPhoneVariants } }] : []),
          ...(mongoose.Types.ObjectId.isValid(booking.providerId) ? [{ _id: booking.providerId }] : []),
        ],
      };

      await DeliveryPartner.findOneAndUpdate(dpFilter, {
        $inc: {
          totalDeliveries: 1,
          walletBalance: earningsToAdd,
        },
      }).catch((err) => console.warn("DeliveryPartner stats update warning:", err));

      await ProviderProfile.findOneAndUpdate(ppFilter, {
        $set: { activeBookingId: null },
        $inc: {
          completedJobs: 1,
          walletBalance: earningsToAdd,
        },
      }).catch((err) => console.warn("ProviderProfile stats update warning:", err));
    }

    const io = req.app.get("io");
    const refId = booking.bookingId || booking._id.toString();
    const statusPayload = {
      bookingId: refId,
      status: booking.status,
      paymentStatus: booking.paymentStatus,
      timeline: booking.timeline,
    };
    emitBookingToRooms(io, booking, statusPayload);
    await dispatchNotification({
      io,
      kind: "BOOKING",
      recipientRole: "CUSTOMER",
      recipientId: String(booking.userId || booking.customerId),
      recipientPhone: booking.customerPhone,
      type: nextStatus === "COMPLETED" ? "BOOKING_COMPLETED" : nextStatus === "CANCELLED" ? "BOOKING_CANCELLED" : "BOOKING_STATUS",
      title:
        nextStatus === "COMPLETED"
          ? "Service Completed!"
          : nextStatus === "ARRIVED"
          ? "Partner Arrived at Doorstep"
          : nextStatus === "EN_ROUTE"
          ? "Partner On The Way"
          : `Booking ${nextStatus.replace(/_/g, " ")}`,
      message:
        nextStatus === "COMPLETED"
          ? `Your booking #${refId} (${booking.serviceTitle || booking.serviceName}) is complete. Payment status: ${booking.paymentStatus}.`
          : `Your booking #${refId} is now ${nextStatus.replace(/_/g, " ")}.`,
      referenceId: refId,
      entityId: booking._id.toString(),
      link: `/(customer)/track-booking/${refId}`,
      customerName: booking.customerName,
      customerPhone: booking.customerPhone,
      amount: booking.pricing?.finalAmount || 0,
      socketEvent: "booking:status-changed",
      socketPayload: statusPayload,
    });
    if (nextStatus === "COMPLETED" || nextStatus === "CANCELLED") {
      await dispatchNotification({
        io,
        kind: "BOOKING",
        recipientRole: "ADMIN",
        recipientId: "admin",
        type: nextStatus === "COMPLETED" ? "BOOKING_COMPLETED" : "BOOKING_CANCELLED",
        title: nextStatus === "COMPLETED" ? "Service Completed" : "Booking Cancelled",
        message: `Booking #${refId} is now ${nextStatus}. Payment: ${booking.paymentStatus}.`,
        referenceId: refId,
        entityId: booking._id.toString(),
        link: `/bookings?search=${encodeURIComponent(refId)}`,
        customerName: booking.customerName,
        customerPhone: booking.customerPhone,
        amount: booking.pricing?.finalAmount || 0,
        socketEvent: "admin:booking:status",
        socketPayload: statusPayload,
      });
    }

    return res.status(200).json({
      success: true,
      message: `Booking status updated to ${nextStatus}`,
      booking,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 6. Get All Bookings for Admin & Live Dispatch
 * GET /api/bookings/admin/all & GET /api/bookings/all
 */
export const getAllBookings = async (req: Request, res: Response) => {
  try {
    const bookings = await Booking.find().sort({ createdAt: -1 }).limit(100);
    return res.status(200).json({
      success: true,
      count: bookings.length,
      bookings: bookings.map((b) => {
        const formattedTitle = formatHumanServiceLabel(b.serviceTitle || b.serviceName || b.categoryName || b.categoryId);
        const formattedCategory = formatHumanServiceLabel(b.categoryName || b.categoryId);
        return {
          id: b._id,
          _id: b._id,
          bookingId: b.bookingId || `BK-${b._id.toString().slice(-6).toUpperCase()}`,
          customerId: b.customerId,
          userId: b.userId,
          customerName: b.customerName || "Customer",
          customerPhone: b.customerPhone || "",
          serviceTitle: formattedTitle || "Service Booking",
          serviceName: formattedTitle || "Service Booking",
          category: formattedCategory,
          categoryName: formattedCategory,
          partnerName: b.providerName || null,
          partnerId: b.providerId || null,
          partnerPhone: b.providerPhone || null,
          providerName: b.providerName || null,
          providerId: b.providerId || null,
          providerPhone: b.providerPhone || null,
          amount: b.pricing?.finalAmount || 0,
          pricing: b.pricing,
          status: b.status || "PLACED",
          scheduledDate: b.scheduledDate || "",
          scheduledTime: b.scheduledTime || "",
          paymentMethod: b.paymentMethod || "CASH_AFTER_SERVICE",
          paymentStatus: b.paymentStatus || "PENDING",
          utrNumber: b.utrNumber || "",
          selectedAddress: b.selectedAddress || {
            formattedAddress: "",
            latitude: 0,
            longitude: 0,
          },
          address: b.selectedAddress?.formattedAddress || "",
          timeline: b.timeline || [],
          createdAt: b.createdAt,
          updatedAt: b.updatedAt,
        };
      }),
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 7. Get Customer Personal Bookings (Strict Account Isolation)
 * GET /api/bookings/my-bookings
 */
export const getMyBookings = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rawUserId = req.user?.id || req.user?.userId;
    if (!rawUserId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required to fetch personal bookings.",
      });
    }

    const rawPhone = req.user?.phoneNumber || req.user?.phone || "";
    const cleanPhone = String(rawPhone).replace(/\D/g, "").slice(-10);

    const userConditions: any[] = [{ customerId: rawUserId }];
    if (mongoose.Types.ObjectId.isValid(rawUserId)) {
      userConditions.push({ userId: new mongoose.Types.ObjectId(rawUserId) });
      userConditions.push({ userId: rawUserId });
    }
    if (cleanPhone) {
      userConditions.push({ customerPhone: `+91${cleanPhone}` });
      userConditions.push({ customerPhone: `+91 ${cleanPhone}` });
      userConditions.push({ customerPhone: cleanPhone });
      userConditions.push({ customerPhone: new RegExp(cleanPhone + "$") });
    }

    const bookings = await Booking.find({ $or: userConditions }).sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: bookings.length,
      bookings,
    });
  } catch (error: any) {
    console.error("getMyBookings error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch bookings",
      error: error?.message,
    });
  }
};
