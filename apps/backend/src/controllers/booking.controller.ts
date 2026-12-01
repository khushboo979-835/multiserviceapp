import { Request, Response } from "express";
import crypto from "crypto";
import mongoose from "mongoose";
import { Booking } from "../models/Booking";
import { ProviderProfile } from "../models/ProviderProfile";
import { DeliveryPartner } from "../models/DeliveryPartner";
import { User } from "../models/User";
import { Notification } from "../models/Notification";
import { AuthenticatedRequest } from "../middleware/auth.middleware";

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
      customerId,
      customerName,
      customerPhone,
      categoryId,
      subcategoryId,
      serviceName,
      serviceTitle,
      formValues,
      selectedAddress,
      pricing,
      paymentMethod,
      paymentStatus,
      scheduledDate,
      scheduledTime,
    } = req.body;

    // OTP is generated ONLY when Admin assigns a real specialist
    const startServiceOtp = "";

    let userObjectId: mongoose.Types.ObjectId;
    let existingUser: any = null;
    if (mongoose.Types.ObjectId.isValid(rawUserId)) {
      userObjectId = new mongoose.Types.ObjectId(rawUserId);
      existingUser = await User.findById(userObjectId).catch(() => null);
    } else {
      const phoneToFind = req.user?.phoneNumber || customerPhone;
      existingUser = phoneToFind ? await User.findOne({ phoneNumber: phoneToFind }) : null;
      if (!existingUser && phoneToFind) {
        existingUser = await User.create({
          phoneNumber: phoneToFind,
          role: "CUSTOMER",
          name: customerName || req.user?.name || "Customer",
          walletBalance: 250,
          isVerified: true,
        });
      }
      userObjectId = existingUser ? (existingUser._id as mongoose.Types.ObjectId) : new mongoose.Types.ObjectId();
    }

    const resolvedCustomerName =
      customerName && customerName !== "Customer"
        ? customerName
        : existingUser?.name && existingUser.name !== "Customer"
        ? existingUser.name
        : req.user?.name || "Inisha Customer";

    const resolvedCustomerPhone =
      customerPhone || existingUser?.phoneNumber || req.user?.phoneNumber || "";

    const resolvedServiceName =
      serviceTitle ||
      serviceName ||
      formValues?.service_name ||
      subcategoryId ||
      categoryId ||
      "Doorstep Service";

    // Validate required fields
    if (!selectedAddress || !selectedAddress.formattedAddress) {
      return res.status(400).json({
        success: false,
        message: "Delivery address with GPS location is required to book a service.",
      });
    }

    const generatedBookingId = `BK-${Date.now().toString().slice(-6)}${crypto.randomInt(10, 99)}`;

    const newBooking = await Booking.create({
      bookingId: generatedBookingId,
      userId: userObjectId,
      customerId: userObjectId.toString(),
      customerName: resolvedCustomerName,
      customerPhone: resolvedCustomerPhone,
      providerId: null,
      providerName: "",
      providerPhone: "",
      providerVehicle: "",
      providerRating: 5.0,
      categoryId: categoryId || "cat_services",
      subcategoryId: subcategoryId || "sub_doorstep",
      serviceTitle: resolvedServiceName,
      serviceName: resolvedServiceName,
      formValues: formValues || {},
      selectedAddress: {
        formattedAddress: selectedAddress.formattedAddress,
        landmark: selectedAddress.landmark || "",
        latitude: Number(selectedAddress.latitude) || 25.2425,
        longitude: Number(selectedAddress.longitude) || 86.7381,
      },
      status: "AWAITING_APPROVAL",
      assignedPartner: null,
      otp: "",
      startServiceOtp: "",
      paymentMethod: paymentMethod || "CASH_AFTER_SERVICE",
      paymentStatus: paymentStatus || "PENDING",
      pricing: {
        basePrice: pricing?.basePrice || 499,
        tax: pricing?.tax || 89,
        commission: pricing?.commission || 75,
        couponDiscount: pricing?.couponDiscount || 0,
        addOnPrice: pricing?.addOnPrice || 0,
        providerEarnings: pricing?.providerEarnings || 424,
        finalAmount: pricing?.finalAmount || 588,
      },
      timeline: [
        {
          status: "AWAITING_APPROVAL",
          timestamp: new Date(),
          note: "Doorstep service request placed. Awaiting admin approval.",
        },
      ],
      scheduledDate: scheduledDate || new Date().toISOString().split("T")[0],
      scheduledTime: scheduledTime || "Within 30 Minutes",
    });

    // Save notification record to database
    try {
      await Notification.create({
        type: "NEW_BOOKING",
        referenceId: newBooking.bookingId || newBooking._id.toString(),
        customerName: resolvedCustomerName,
        customerPhone: resolvedCustomerPhone,
        amount: newBooking.pricing?.finalAmount || 0,
        message: `${resolvedCustomerName} placed a new booking for ${resolvedServiceName} (₹${newBooking.pricing?.finalAmount || 0})`,
        isRead: false,
      });
    } catch (notifErr) {
      console.warn("Notification creation error in createBooking:", notifErr);
    }

    // Phase 2: Instant Real-Time Admin Notification via Socket.io
    try {
      const io = req.app.get("io");
      if (io) {
        const notifPayload = {
          type: "NEW_BOOKING",
          id: newBooking._id,
          bookingId: newBooking.bookingId || `BK-${newBooking._id.toString().slice(-6).toUpperCase()}`,
          customerName: resolvedCustomerName,
          customerPhone: resolvedCustomerPhone,
          service: resolvedServiceName,
          amount: newBooking.pricing.finalAmount,
          paymentMethod: newBooking.paymentMethod,
          address: newBooking.selectedAddress?.formattedAddress,
          time: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
          timestamp: Date.now(),
        };
        io.emit("admin:booking:new", notifPayload);
        io.emit("booking:new", notifPayload);
        io.emit("admin:notification", {
          title: "New Doorstep Service Booking!",
          message: `${resolvedCustomerName} booked ${resolvedServiceName} (₹${newBooking.pricing.finalAmount})`,
          data: notifPayload,
        });
      }
    } catch (socketErr) {
      console.warn("Socket broadcast error in createBooking:", socketErr);
    }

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
      totalAmount,
      address,
      customerName,
      customerPhone,
      scheduledDate,
      scheduledTime,
      paymentMethod,
    } = req.body;

    // OTP is generated ONLY when Admin assigns a real specialist
    const startServiceOtp = "";

    let formattedAddress = "Rahmatnagar, Dilgouri, Sultanganj, Bhagalpur, Bihar 813213";
    let latitude = 25.2425;
    let longitude = 86.7381;

    if (typeof address === "string" && address.trim().length > 0) {
      formattedAddress = address.trim();
    } else if (address && typeof address === "object") {
      formattedAddress = address.formattedAddress || address.address || address.street || formattedAddress;
      if (typeof address.latitude === "number") latitude = address.latitude;
      if (typeof address.longitude === "number") longitude = address.longitude;
    }

    let userObjectId: mongoose.Types.ObjectId;
    if (mongoose.Types.ObjectId.isValid(rawUserId)) {
      userObjectId = new mongoose.Types.ObjectId(rawUserId);
    } else {
      const phoneToFind = req.user?.phoneNumber || customerPhone;
      let existingUser = phoneToFind ? await User.findOne({ phoneNumber: phoneToFind }) : null;
      if (!existingUser && phoneToFind) {
        existingUser = await User.create({
          phoneNumber: phoneToFind,
          role: "CUSTOMER",
          name: customerName || req.user?.name || "Customer",
          walletBalance: 250,
          isVerified: true,
        });
      }
      userObjectId = existingUser ? (existingUser._id as mongoose.Types.ObjectId) : new mongoose.Types.ObjectId();
    }

    const calculatedTotal = Number(totalAmount) > 0 ? Number(totalAmount) : 499;
    const basePrice = Math.max(1, Math.round(calculatedTotal * 0.85));
    const tax = calculatedTotal - basePrice;

    const issuesList = Array.isArray(selectedIssues)
      ? selectedIssues.map((it) => (typeof it === "string" ? it : it?.name || JSON.stringify(it)))
      : [];

    const repairTitle = `${brand || "Mobile"} ${model || "Device"} Repair`;
    const generatedRepairBookingId = `BK-${Date.now().toString().slice(-6)}${crypto.randomInt(10, 99)}`;

    const newBooking = await Booking.create({
      bookingId: generatedRepairBookingId,
      userId: userObjectId,
      customerId: userObjectId.toString(),
      customerName: customerName || req.user?.name || "Inisha Customer",
      customerPhone: customerPhone || req.user?.phoneNumber || "",
      providerId: null,
      providerName: "",
      providerPhone: "",
      providerVehicle: "",
      providerRating: 5.0,
      categoryId: "cat_mobile",
      subcategoryId: "sub_mob_doorstep",
      serviceTitle: repairTitle,
      serviceName: repairTitle,
      formValues: {
        brand: brand || "Generic",
        model: model || "Smartphone",
        selectedIssues: issuesList,
        customProblem: customProblem || "",
        serviceCategory: "Mobile Doorstep Repair",
        warrantyDays: 15,
      },
      selectedAddress: {
        formattedAddress,
        latitude,
        longitude,
      },
      status: "AWAITING_APPROVAL",
      assignedPartner: null,
      otp: "",
      startServiceOtp: "",
      paymentMethod: paymentMethod || "CASH_AFTER_SERVICE",
      paymentStatus: "PENDING",
      pricing: {
        basePrice,
        tax,
        commission: Math.round(basePrice * 0.15),
        couponDiscount: 0,
        addOnPrice: 0,
        providerEarnings: Math.round(basePrice * 0.85),
        finalAmount: calculatedTotal,
      },
      timeline: [
        {
          status: "AWAITING_APPROVAL",
          timestamp: new Date(),
          note: `Mobile repair request placed for ${repairTitle}. Awaiting admin approval.`,
        },
      ],
      scheduledDate: scheduledDate || new Date().toISOString().split("T")[0],
      scheduledTime: scheduledTime || "Within 60 Minutes",
    });

    // Save notification record to database
    try {
      await Notification.create({
        type: "NEW_BOOKING",
        referenceId: newBooking.bookingId || newBooking._id.toString(),
        customerName: customerName || "Customer",
        customerPhone: customerPhone || "",
        amount: newBooking.pricing?.finalAmount || 0,
        message: `${customerName || "Customer"} booked mobile repair: ${repairTitle} (₹${newBooking.pricing?.finalAmount || 0})`,
        isRead: false,
      });
    } catch (notifErr) {
      console.warn("Notification creation error in createRepairBooking:", notifErr);
    }

    // Phase 2: Instant Real-Time Admin Notification via Socket.io
    try {
      const io = req.app.get("io");
      if (io) {
        const notifPayload = {
          type: "NEW_BOOKING",
          id: newBooking._id,
          bookingId: newBooking.bookingId || `BK-${newBooking._id.toString().slice(-6).toUpperCase()}`,
          customerName: customerName || "Inisha Customer",
          customerPhone: customerPhone || "",
          service: repairTitle,
          amount: newBooking.pricing.finalAmount,
          paymentMethod: newBooking.paymentMethod,
          address: formattedAddress,
          time: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
          timestamp: Date.now(),
        };
        io.emit("admin:booking:new", notifPayload);
        io.emit("booking:new", notifPayload);
        io.emit("admin:notification", {
          title: "New Doorstep Repair Booking!",
          message: `${newBooking.customerName} booked ${repairTitle} (₹${newBooking.pricing.finalAmount})`,
          data: notifPayload,
        });
      }
    } catch (socketErr) {
      console.warn("Socket broadcast error in createRepairBooking:", socketErr);
    }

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
export const getBookingById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const query = id.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: id }, { bookingId: id }] }
      : { bookingId: id };

    let booking = await Booking.findOne(query).catch(() => null);

    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found" });
    }

    // Merge latest memory telemetry if available
    const latestTele = telemetryStore.get(id);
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
export const updateTelemetry = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { latitude, longitude, heading } = req.body;

    if (!latitude || !longitude) {
      return res.status(400).json({
        success: false,
        message: "latitude and longitude coordinates are required",
      });
    }

    const telemetryData = {
      latitude: Number(latitude),
      longitude: Number(longitude),
      heading: Number(heading || 0),
      updatedAt: Date.now(),
    };

    // Store in memory for ultra-fast non-blocking stream
    telemetryStore.set(id, telemetryData);

    // Persist to MongoDB asynchronously without blocking response
    Booking.findByIdAndUpdate(id, {
      providerCoords: {
        latitude: telemetryData.latitude,
        longitude: telemetryData.longitude,
        heading: telemetryData.heading,
        updatedAt: new Date(telemetryData.updatedAt),
      },
    }).catch(() => {});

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
export const verifyStartOtp = async (req: Request, res: Response) => {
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

    let isValid = false;
    if (booking) {
      if ((booking.startServiceOtp && booking.startServiceOtp === cleanOtp) || (booking.otp && booking.otp === cleanOtp)) {
        isValid = true;
        booking.status = "IN_PROGRESS";
        booking.timeline.push({
          status: "IN_PROGRESS",
          timestamp: new Date(),
          note: "Doorstep OTP verified by technician. Work started.",
        });
        await booking.save();

        try {
          const io = req.app.get("io");
          if (io) {
            io.emit(`booking:${booking.bookingId || booking._id}:status`, {
              bookingId: booking.bookingId || booking._id,
              status: "IN_PROGRESS",
              timeline: booking.timeline,
            });
            io.emit("booking:status-changed", {
              bookingId: booking.bookingId || booking._id,
              status: "IN_PROGRESS",
              timeline: booking.timeline,
            });
          }
        } catch {}
      }
    }

    if (!isValid) {
      return res.status(400).json({
        success: false,
        message: "Invalid Doorstep Verification Code. Ask customer for the 4-digit OTP shown in their app.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Doorstep verification successful. Work in progress.",
      status: "IN_PROGRESS",
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 4b. Assign Partner to Booking (Admin Dispatch)
 * POST /api/bookings/:id/assign-partner
 */
export const assignPartnerToBooking = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { partnerId, partnerName, partnerPhone, partnerVehicle } = req.body;

    if (!partnerId) {
      return res.status(400).json({ success: false, message: "partnerId is required." });
    }

    const query = id.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: id }, { bookingId: id }] }
      : { bookingId: id };

    let partner: any = await DeliveryPartner.findOne({
      $or: [
        { partnerId },
        ...(partnerPhone ? [{ phone: partnerPhone }] : []),
        ...(mongoose.Types.ObjectId.isValid(partnerId) ? [{ _id: partnerId }] : []),
      ],
    }).catch(() => null);

    if (!partner) {
      partner = await ProviderProfile.findOne({
        $or: [
          { partnerId },
          ...(partnerPhone ? [{ phone: partnerPhone }] : []),
          ...(mongoose.Types.ObjectId.isValid(partnerId) ? [{ _id: partnerId }] : []),
        ],
      }).catch(() => null);
    }

    const resolvedPartnerName = partnerName || partner?.name || "Service Partner";
    const resolvedPartnerPhone = partnerPhone || partner?.phone || "";
    const resolvedVehicle = partnerVehicle || partner?.vehicleNumber || partner?.vehicleType || "Service Vehicle";
    const resolvedPhoto = partner?.profilePhoto || partner?.photoUrl || "";
    const resolvedRating = Number(partner?.rating || 4.9);

    const booking = await Booking.findOne(query);
    if (!booking) {
      return res.status(404).json({ success: false, message: "Booking not found." });
    }

    const generatedOtp =
      (booking.startServiceOtp && booking.startServiceOtp.length === 4 ? booking.startServiceOtp : "") ||
      (booking.otp && booking.otp.length === 4 ? booking.otp : "") ||
      crypto.randomInt(1000, 10000).toString();

    booking.providerId = partnerId;
    booking.providerName = resolvedPartnerName;
    booking.providerPhone = resolvedPartnerPhone;
    booking.providerVehicle = resolvedVehicle;
    booking.providerRating = resolvedRating;
    booking.otp = generatedOtp;
    booking.startServiceOtp = generatedOtp;
    booking.status = "ASSIGNED";
    booking.assignedPartner = {
      id: partnerId,
      partnerId: partner?.partnerId || partnerId,
      name: resolvedPartnerName,
      phone: resolvedPartnerPhone,
      vehicleType: partner?.vehicleType || "BIKE",
      vehicleNumber: resolvedVehicle,
      photo: resolvedPhoto,
      photoUrl: resolvedPhoto || "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&q=80",
      rating: resolvedRating,
    };
    booking.timeline.push({
      status: "ASSIGNED",
      timestamp: new Date(),
      note: `Partner ${resolvedPartnerName} assigned by Super Admin dispatch.`,
    });

    await booking.save();

    // Broadcast realtime dispatch alerts
    try {
      const io = req.app.get("io");
      if (io) {
        const statusPayload = {
          bookingId: booking.bookingId || booking._id,
          status: "ASSIGNED",
          providerId: partnerId,
          providerName: resolvedPartnerName,
          providerPhone: resolvedPartnerPhone,
          providerVehicle: resolvedVehicle,
          assignedPartner: booking.assignedPartner,
          otp: generatedOtp,
          startServiceOtp: generatedOtp,
          timeline: booking.timeline,
        };
        io.emit(`booking:${booking.bookingId || booking._id}:status`, statusPayload);
        io.emit("booking:status_update", statusPayload);
        io.emit("booking:status-changed", statusPayload);
        io.emit(`partner:${partnerId}:job-assigned`, {
          bookingId: booking.bookingId || booking._id,
          serviceName: booking.serviceName || booking.serviceTitle,
          amount: booking.pricing?.finalAmount,
          earnings: booking.pricing?.providerEarnings,
          customerName: booking.customerName,
          customerPhone: booking.customerPhone,
          address: booking.selectedAddress?.formattedAddress,
        });
        io.emit("admin:booking:assigned", {
          bookingId: booking.bookingId || booking._id,
          partnerId,
          partnerName: resolvedPartnerName,
        });
      }
    } catch (e) {}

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

    const cancellable = ["AWAITING_APPROVAL", "PENDING_ADMIN_APPROVAL", "PENDING", "PLACED", "APPROVED"];
    if (!isAdmin && !cancellable.includes(booking.status)) {
      return res.status(400).json({
        success: false,
        message: `Booking cannot be cancelled once it is ${booking.status}.`,
      });
    }

    booking.status = "CANCELLED";
    booking.timeline.push({
      status: "CANCELLED",
      timestamp: new Date(),
      note: reason,
    });
    await booking.save();

    try {
      await Notification.create({
        type: "BOOKING_CANCELLED",
        referenceId: booking.bookingId || booking._id.toString(),
        customerName: booking.customerName || "Customer",
        customerPhone: booking.customerPhone || "",
        amount: booking.pricing?.finalAmount || 0,
        message: `Booking #${booking.bookingId || booking._id.toString().slice(-6)} was cancelled (${reason})`,
        isRead: false,
      });
    } catch {}

    try {
      const io = req.app.get("io");
      if (io) {
        const payload = {
          bookingId: booking.bookingId || booking._id,
          status: "CANCELLED",
          timeline: booking.timeline,
        };
        io.emit(`booking:${booking.bookingId || booking._id}:status`, payload);
        io.emit("booking:status_update", payload);
        io.emit("booking:status-changed", payload);
      }
    } catch {}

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
export const approveBooking = async (req: Request, res: Response) => {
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

    if (action === "REJECT") {
      booking.status = "CANCELLED";
      booking.timeline.push({
        status: "CANCELLED",
        timestamp: new Date(),
        note: reason ? `Booking rejected by Super Admin: ${reason}` : "Booking rejected by Super Admin dispatch.",
      });
    } else {
      booking.status = "APPROVED";
      booking.timeline.push({
        status: "APPROVED",
        timestamp: new Date(),
        note: "Booking confirmed & approved by Super Admin. Ready for partner dispatch.",
      });
    }

    await booking.save();

    try {
      const io = req.app.get("io");
      if (io) {
        io.emit(`booking:${booking.bookingId || booking._id}:status`, {
          bookingId: booking.bookingId || booking._id,
          status: booking.status,
          timeline: booking.timeline,
        });
        io.emit("admin:booking:status", {
          bookingId: booking.bookingId || booking._id,
          status: booking.status,
        });
      }
    } catch {}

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
export const partnerResponse = async (req: Request, res: Response) => {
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

    if (action === "ACCEPT") {
      booking.status = "ACCEPTED";
      booking.timeline.push({
        status: "ACCEPTED",
        timestamp: new Date(),
        note: `Partner ${booking.providerName || "Assigned Partner"} accepted the job. Preparing to dispatch.`,
      });
    } else {
      // REJECT: return booking to unassigned queue
      const oldPartnerName = booking.providerName || "Assigned Partner";
      booking.status = "PLACED";
      booking.providerId = undefined;
      booking.providerName = "";
      booking.providerPhone = "";
      booking.providerVehicle = "";
      booking.timeline.push({
        status: "PLACED",
        timestamp: new Date(),
        note: `Partner ${oldPartnerName} rejected the job (${reason || "Unavailable"}). Returned to admin dispatch queue.`,
      });
    }

    await booking.save();

    // Broadcast update
    try {
      const io = req.app.get("io");
      if (io) {
        io.emit(`booking:${booking.bookingId || booking._id}:status`, {
          bookingId: booking.bookingId || booking._id,
          status: booking.status,
          timeline: booking.timeline,
        });
        io.emit("booking:status-changed", {
          bookingId: booking.bookingId || booking._id,
          status: booking.status,
          timeline: booking.timeline,
        });
        if (action === "REJECT") {
          io.emit("admin:notification", {
            title: "Partner Rejected Booking",
            message: `Booking ${booking.bookingId || booking._id} was rejected and returned to dispatch queue.`,
            data: { bookingId: booking.bookingId || booking._id, status: "PLACED" },
          });
        }
      }
    } catch (e) {}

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
export const updateStatus = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { status, note } = req.body;

    const query = id.match(/^[0-9a-fA-F]{24}$/)
      ? { $or: [{ _id: id }, { bookingId: id }] }
      : { bookingId: id };

    const updateFields: any = {
      status,
      $push: {
        timeline: {
          status,
          timestamp: new Date(),
          note: note || `Status transitioned to ${status}`,
        },
      },
    };

    if (status === "COMPLETED") {
      updateFields.paymentStatus = "SUCCESS";
    }

    const booking = await Booking.findOneAndUpdate(query, updateFields, { new: true });

    if (booking) {
      // If completed, increment partner trip count and wallet balance
      if (status === "COMPLETED" && booking.providerId) {
        const earningsToAdd =
          booking.pricing?.providerEarnings ||
          Math.round((booking.pricing?.finalAmount || 499) * 0.85);

        try {
          await DeliveryPartner.findOneAndUpdate(
            {
              $or: [
                { partnerId: booking.providerId },
                ...(mongoose.Types.ObjectId.isValid(booking.providerId)
                  ? [{ _id: booking.providerId }]
                  : []),
              ],
            },
            {
              $inc: {
                totalDeliveries: 1,
                walletBalance: earningsToAdd,
              },
            }
          );
        } catch (partnerErr) {
          console.warn("Failed to update DeliveryPartner stats on completion:", partnerErr);
        }

        try {
          await ProviderProfile.findOneAndUpdate(
            {
              $or: [
                { partnerId: booking.providerId },
                ...(mongoose.Types.ObjectId.isValid(booking.providerId)
                  ? [{ _id: booking.providerId }]
                  : []),
              ],
            },
            {
              $inc: {
                completedJobs: 1,
                walletBalance: earningsToAdd,
              },
            }
          );
        } catch (providerErr) {
          console.warn("Failed to update ProviderProfile stats on completion:", providerErr);
        }
      }

      try {
        const io = req.app.get("io");
        if (io) {
          io.emit(`booking:${booking.bookingId || booking._id}:status`, {
            bookingId: booking.bookingId || booking._id,
            status: booking.status,
            timeline: booking.timeline,
          });
          io.emit("booking:status-changed", {
            bookingId: booking.bookingId || booking._id,
            status: booking.status,
            timeline: booking.timeline,
          });
          io.emit("booking:status_update", {
            bookingId: booking.bookingId || booking._id,
            status: booking.status,
            timeline: booking.timeline,
          });
        }
      } catch {}
    }

    return res.status(200).json({
      success: true,
      message: `Booking status updated to ${status}`,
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
      bookings: bookings.map((b) => ({
        id: b._id,
        _id: b._id,
        bookingId: b.bookingId || `BK-${b._id.toString().slice(-6).toUpperCase()}`,
        customerId: b.customerId,
        userId: b.userId,
        customerName: b.customerName || "Customer",
        customerPhone: b.customerPhone || "",
        serviceTitle: b.serviceTitle || b.serviceName || b.categoryId || "Doorstep Service",
        serviceName: b.serviceName || b.serviceTitle || b.categoryId || "Doorstep Service",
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
        selectedAddress: b.selectedAddress || {
          formattedAddress: "Address Not Provided",
          latitude: 0,
          longitude: 0,
        },
        address: b.selectedAddress?.formattedAddress || "",
        timeline: b.timeline || [],
        createdAt: b.createdAt,
        updatedAt: b.updatedAt,
      })),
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
