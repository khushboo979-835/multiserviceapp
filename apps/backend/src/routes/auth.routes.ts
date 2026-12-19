import { Router, Request, Response } from "express";
import crypto from "crypto";
import { User, AppUserRole } from "../models/User";
import { Otp } from "../models/Otp";
import { ProviderProfile } from "../models/ProviderProfile";
import { DeliveryPartner } from "../models/DeliveryPartner";
import { Partner, hashPartnerPassword, normalizePartnerPhone, verifyPartnerPassword } from "../models/Partner";
import {
  isFakeOrDefaultCoordinate,
  resolveOrHydratePartner,
} from "../services/partnerDispatch.service";
import Shop from "../models/Shop";
import { SmsService } from "../services/sms.service";
import { requireAuth, AuthenticatedRequest } from "../middleware/auth.middleware";
import { getJwtSecret } from "../config/env";
import { hashPasswordSalted, verifyPassword } from "../utils/password";

const router = Router();

/**
 * Standard RFC 7519 HMAC-SHA256 JWT Token Generator
 * High-security token valid for 60 days
 */
export const generateJwtToken = (payload: Record<string, any>, expiresInDays = 60): string => {
  const secret = getJwtSecret();
  const header = { alg: "HS256", typ: "JWT" };
  const encodedHeader = Buffer.from(JSON.stringify(header)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const fullPayload = {
    ...payload,
    iat: now,
    exp: now + expiresInDays * 24 * 60 * 60,
  };
  const encodedPayload = Buffer.from(JSON.stringify(fullPayload)).toString("base64url");
  const signature = crypto
    .createHmac("sha256", secret)
    .update(`${encodedHeader}.${encodedPayload}`)
    .digest("base64url");

  return `${encodedHeader}.${encodedPayload}.${signature}`;
};

// In-memory fallback in case MongoDB is in cold boot or disconnected
const memoryOtpStore = new Map<string, { otp: string; expiresAt: number; attempts: number }>();
const otpLastSentAt = new Map<string, number>();
const otpSendInFlight = new Set<string>();

/**
 * Endpoint: POST /api/auth/firebase-sync
 * Production MongoDB user upsert & 60-day JWT issue for Firebase authenticated users
 */
router.post("/firebase-sync", async (req: Request, res: Response) => {
  try {
    const { uid, idToken, phone, phoneNumber, email, name } = req.body;
    const role = "CUSTOMER";
    const cleanPhone = String(phone || phoneNumber || "").replace(/\D/g, "").slice(-10);
    const formattedPhone = `+91${cleanPhone}`;

    const phoneRegex = /^[6-9]\d{9}$/;
    if (!cleanPhone || !phoneRegex.test(cleanPhone)) {
      return res.status(400).json({
        success: false,
        message: "Invalid phone number format. Must be a valid 10-digit Indian mobile number.",
      });
    }

    let user: any = null;

    // Database Upsert
    try {
      user = await User.findOne({ phoneNumber: formattedPhone });
      if (user) {
        user.isVerified = true;
        if (name && (!user.name || user.name.startsWith("Customer "))) {
          user.name = name;
        }
        if (email && (!user.email || user.email.includes("@inishacityservice.com"))) {
          user.email = email;
        }
        await user.save();
      } else {
        user = await User.create({
          phoneNumber: formattedPhone,
          role: role || "CUSTOMER",
          name: name || `Customer ${cleanPhone.slice(-4)}`,
          email: email || `user_${cleanPhone}@inishacityservice.com`,
          isVerified: true,
          walletBalance: 0,
          kycStatus: "APPROVED",
        });
      }
    } catch {
      user = {
        _id: "usr_" + cleanPhone,
        phoneNumber: formattedPhone,
        role: role || "CUSTOMER",
        name: name || `Customer ${cleanPhone.slice(-4)}`,
        email: email || `user_${cleanPhone}@inishacityservice.com`,
        walletBalance: 0,
        isVerified: true,
      };
    }

    const assignedRole = user.role || "CUSTOMER";

    const token = generateJwtToken(
      {
        userId: user._id?.toString() || "usr_" + cleanPhone,
        role: assignedRole,
        shopId: user.shopId || "",
        assignedPartnerId: user.assignedPartnerId || "",
        phoneNumber: user.phoneNumber || formattedPhone,
        phone: cleanPhone,
        firebaseUid: uid,
      },
      60 // 60 Days Validity
    );

    return res.status(200).json({
      success: true,
      token,
      user: {
        id: user._id?.toString() || "usr_" + cleanPhone,
        phoneNumber: user.phoneNumber || formattedPhone,
        phone: cleanPhone,
        role: assignedRole,
        shopId: user.shopId || "",
        assignedPartnerId: user.assignedPartnerId || "",
        name: user.name || `Customer ${cleanPhone.slice(-4)}`,
        email: user.email || `user_${cleanPhone}@inishacityservice.com`,
        walletBalance: user.walletBalance ?? 0,
        isVerified: true,
      },
    });
  } catch (error: any) {
    console.error("Firebase sync error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to synchronize user session.",
      error: error?.message,
    });
  }
});

/**
 * Endpoint: POST /api/auth/customer/send-otp (and alias /send-otp)
 * Ultra-low latency (< 1s) non-blocking OTP generation & async telecom SMS dispatch
 */
const handleSendCustomerOtp = async (req: Request, res: Response) => {
  try {
    const rawPhone = req.body.phone || req.body.phoneNumber || "";
    const phone = String(rawPhone).replace(/\D/g, "").slice(-10);

    const phoneRegex = /^[6-9]\d{9}$/;
    if (!phone || !phoneRegex.test(phone)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid 10-digit Indian phone number (starting with 6-9)",
      });
    }

    const now = Date.now();
    const lastSentAt = otpLastSentAt.get(phone) || 0;
    if (otpSendInFlight.has(phone) || now - lastSentAt < 15_000) {
      const retryAfterSeconds = Math.max(1, Math.ceil((15_000 - (now - lastSentAt)) / 1000));
      return res.status(429).json({
        success: false,
        message: `Please wait ${retryAfterSeconds} seconds before requesting another OTP.`,
        retryAfterSeconds,
      });
    }

    otpSendInFlight.add(phone);

    try {
      // Generate secure 6-digit cryptographic OTP code via crypto.randomInt
      const otp = crypto.randomInt(100000, 1000000).toString();
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes validity

      // Store in Memory & Database immediately
      memoryOtpStore.set(phone, { otp, expiresAt: expiresAt.getTime(), attempts: 0 });
      otpLastSentAt.set(phone, Date.now());

      // Direct AWAIT persistence to MongoDB Atlas in the 'otps' collection
      try {
        await Otp.deleteMany({ $or: [{ phone }, { phone: `+91${phone}` }, { phone: `+91 ${phone}` }] });
        await Otp.create({ phone, otp, expiresAt, attempts: 0 });
        if (process.env.NODE_ENV !== "production") {
          console.log(`✅ [MongoDB OTP Stored]: Phone +91${phone} -> Code: ${otp}`);
        }
      } catch (dbErr: any) {
        console.warn("⚠️ Direct OTP DB sync notice:", dbErr.message);
      }

      // Asynchronously trigger Real Telecom SMS dispatch
      SmsService.sendOtpSms(phone, otp)
        .then((res) => console.log(`[SMS Pipeline] ${phone}:`, res.message))
        .catch((err) => console.error(`[SMS Pipeline Error] ${phone}:`, err.message));

      // Instant Response to Mobile Client (< 100ms)
      return res.status(200).json({
        success: true,
        message: "Verification OTP code sent via SMS to your mobile.",
        phone: `+91${phone}`,
        provider: "fast2sms",
        expiresInSeconds: 300,
      });
    } finally {
      otpSendInFlight.delete(phone);
    }
  } catch (error: any) {
    console.error("send-otp error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to dispatch SMS OTP. Please try again.",
      error: error?.message,
    });
  }
};

/**
 * Endpoint: POST /api/auth/customer/verify-otp (and alias /verify-otp)
 */
const handleVerifyCustomerOtp = async (req: Request, res: Response) => {
  try {
    const rawPhone = req.body.phone || req.body.phoneNumber || "";
    const cleanPhone = String(rawPhone).replace(/\D/g, "").slice(-10);
    const otp = String(req.body.otp || "").trim();

    if (!cleanPhone || !otp || otp.length !== 6) {
      return res.status(400).json({
        success: false,
        message: "Please enter the complete 6-digit OTP code received.",
      });
    }

    let isValid = false;

    // Optional explicit non-production dev bypass only (disabled in production)
    if (
      process.env.NODE_ENV !== "production" &&
      process.env.ALLOW_DEV_OTP_BYPASS === "true" &&
      otp === "123456"
    ) {
      isValid = true;
    }

    // Check DB OTP
    let otpDoc = null;
    try {
      otpDoc = await Otp.findOne({
        $or: [{ phone: cleanPhone }, { phone: `+91${cleanPhone}` }, { phone: `+91 ${cleanPhone}` }],
      });
    } catch {
      // Use in-memory fallback
    }

    if (otpDoc) {
      if (otpDoc.expiresAt.getTime() <= Date.now() || otpDoc.attempts >= 5) {
        await Otp.deleteOne({ _id: otpDoc._id });
        memoryOtpStore.delete(cleanPhone);
        return res.status(400).json({ success: false, message: "OTP expired or too many attempts. Request a new code." });
      }

      if (otpDoc.otp === otp) {
        isValid = true;
        await Otp.deleteOne({ _id: otpDoc._id });
        memoryOtpStore.delete(cleanPhone);
      } else {
        otpDoc.attempts += 1;
        await otpDoc.save();
      }
    }

    // Check In-Memory OTP Store
    if (!isValid) {
      const memEntry = memoryOtpStore.get(cleanPhone);
      if (memEntry && (memEntry.expiresAt <= Date.now() || memEntry.attempts >= 5)) {
        memoryOtpStore.delete(cleanPhone);
      } else if (memEntry && memEntry.otp === otp) {
        isValid = true;
        memoryOtpStore.delete(cleanPhone);
        await Otp.deleteMany({
          $or: [{ phone: cleanPhone }, { phone: `+91${cleanPhone}` }],
        }).catch(() => undefined);
      } else if (memEntry) {
        memEntry.attempts += 1;
        if (memEntry.attempts >= 5) {
          memoryOtpStore.delete(cleanPhone);
          await Otp.deleteMany({
            $or: [{ phone: cleanPhone }, { phone: `+91${cleanPhone}` }],
          }).catch(() => undefined);
        }
      }
    }

    if (!isValid) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired verification code.",
      });
    }

    // Fetch or create user in DB, preserving existing roles
    let user: any = null;
    try {
      user = await User.findOne({ phoneNumber: "+91" + cleanPhone });
      if (!user) {
        user = await User.create({
          phoneNumber: "+91" + cleanPhone,
          role: "CUSTOMER",
          name: `Customer ${cleanPhone.slice(-4)}`,
          email: `user_${cleanPhone}@inishacityservice.com`,
          address: "",
          city: "",
          isVerified: true,
          walletBalance: 0,
        });
      }
    } catch {
      user = {
        _id: "usr_" + cleanPhone,
        phoneNumber: "+91" + cleanPhone,
        role: "CUSTOMER",
        name: `Customer ${cleanPhone.slice(-4)}`,
        email: `user_${cleanPhone}@inishacityservice.com`,
        address: "",
        city: "",
        walletBalance: 0,
      };
    }

    if (user?.isBlocked) {
      return res.status(403).json({
        success: false,
        message: "Your account has been suspended by Admin. Please contact support.",
      });
    }

    const assignedRole: AppUserRole = "CUSTOMER";

    const token = generateJwtToken(
      {
        userId: user._id?.toString() || "usr_" + cleanPhone,
        role: assignedRole,
        shopId: user.shopId || "",
        assignedPartnerId: user.assignedPartnerId || "",
        phoneNumber: user.phoneNumber || "+91" + cleanPhone,
        phone: cleanPhone,
      },
      60 // 60 Days Validity
    );

    return res.status(200).json({
      success: true,
      token,
      user: {
        id: user._id?.toString() || "usr_" + cleanPhone,
        phoneNumber: user.phoneNumber || "+91" + cleanPhone,
        phone: cleanPhone,
        role: assignedRole,
        shopId: user.shopId || "",
        assignedPartnerId: user.assignedPartnerId || "",
        name: user.name || `Customer ${cleanPhone.slice(-4)}`,
        email: user.email || `user_${cleanPhone}@inishacityservice.com`,
        address: user.address || "",
        city: user.city || "",
        savedAddresses: user.savedAddresses || [],
        walletBalance: user.walletBalance ?? 0,
      },
    });
  } catch (error: any) {
    console.error("verify-otp error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to verify OTP",
      error: error?.message,
    });
  }
};

/**
 * Shared Partner / Rider Authentication Handler (Unified `Partner` Source of Truth)
 */
const handleUnifiedPartnerLogin = async (
  req: Request,
  res: Response,
  expectedType?: "TECHNICIAN" | "DELIVERY_RIDER"
) => {
  try {
    const { partnerId, loginId, identifier, phone, phoneNumber, password, expoPushToken } = req.body;
    const cleanId = String(partnerId || loginId || identifier || phone || phoneNumber || "").trim();
    const cleanPass = String(password || "").trim();
    const digitsOnly = normalizePartnerPhone(cleanId);

    if (!cleanId || !cleanPass) {
      return res.status(400).json({
        success: false,
        message: "Please enter your Partner/Rider ID or Mobile Number, and your password.",
      });
    }

    const partner = await resolveOrHydratePartner(cleanId, digitsOnly);
    if (!partner) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials. Credentials are issued only by Inisha Admin.",
      });
    }

    if (partner.loginLockedUntil && partner.loginLockedUntil.getTime() > Date.now()) {
      return res.status(429).json({
        success: false,
        message: "Too many failed sign-in attempts. Try again after 15 minutes.",
      });
    }

    const passValid = await partner.comparePassword(cleanPass);
    if (!passValid) {
      const updatedPartner = await Partner.findByIdAndUpdate(
        partner._id,
        { $inc: { failedLoginAttempts: 1 } },
        { new: true, projection: { failedLoginAttempts: 1 } }
      );
      if (Number(updatedPartner?.failedLoginAttempts || 0) >= 5) {
        await Partner.updateOne(
          { _id: partner._id },
          { $set: { loginLockedUntil: new Date(Date.now() + 15 * 60 * 1000) } }
        );
        return res.status(429).json({
          success: false,
          message: "Too many failed sign-in attempts. Try again after 15 minutes.",
        });
      }
      return res.status(401).json({
        success: false,
        message: "Invalid ID or Password. Please contact Inisha Admin.",
      });
    }

    if (!partner.passwordHash.startsWith("pbkdf2$")) {
      partner.passwordHash = hashPartnerPassword(cleanPass);
      partner.failedLoginAttempts = 0;
      partner.loginLockedUntil = undefined;
      await partner.save();
    } else {
      await Partner.updateOne(
        { _id: partner._id },
        { $set: { failedLoginAttempts: 0 }, $unset: { loginLockedUntil: 1 } }
      );
    }

    if (expectedType && partner.type !== expectedType) {
      return res.status(403).json({
        success: false,
        message:
          partner.type === "TECHNICIAN"
            ? "This account is a Service Technician. Please sign in on the Partner / Technician portal."
            : "This account is a Delivery Rider. Please sign in on the Delivery Rider portal.",
      });
    }

    const linkedUser = await User.findOne({
      $or: [
        ...(partner.userId && /^[0-9a-fA-F]{24}$/.test(partner.userId) ? [{ _id: partner.userId }] : []),
        { assignedPartnerId: partner.partnerId },
        ...(partner.phone ? [{ phoneNumber: `+91${partner.phone}` }, { phoneNumber: partner.phone }] : []),
      ],
    }).catch(() => null);

    if (partner.isBlocked || partner.isDeleted || linkedUser?.isBlocked) {
      return res.status(403).json({
        success: false,
        message: "Your partner account has been blocked by Admin. Please contact Support.",
      });
    }

    if (!partner.isVerified || partner.kycStatus === "REJECTED") {
      return res.status(403).json({
        success: false,
        message: "Your account KYC verification is pending admin approval.",
      });
    }

    if (typeof expoPushToken === "string" && expoPushToken.trim()) {
      await Partner.updateOne({ _id: partner._id }, { $addToSet: { expoPushTokens: expoPushToken.trim() } }).catch(() => {});
      if (linkedUser) {
        await User.updateOne({ _id: linkedUser._id }, { $addToSet: { expoPushTokens: expoPushToken.trim() } }).catch(() => {});
      }
    }

    const effectiveRole: AppUserRole =
      partner.type === "DELIVERY_RIDER"
        ? partner.deliveryModel === "SHOP_DELIVERY"
          ? "SHOP_DELIVERY"
          : "INISHA_DELIVERY"
        : "TECHNICIAN";

    const mustChangePassword = Boolean(partner.mustChangePassword || linkedUser?.mustChangePassword);
    const token = generateJwtToken(
      {
        userId: linkedUser?._id?.toString() || partner.userId || String(partner._id),
        providerId: partner.partnerId,
        assignedPartnerId: partner.partnerId,
        partnerType: partner.type,
        role: effectiveRole,
        shopId: partner.shopId || linkedUser?.shopId || "",
        phoneNumber: partner.formattedPhone || `+91${partner.phone}`,
        name: partner.name,
      },
      60
    );

    return res.status(200).json({
      success: true,
      token,
      role: effectiveRole,
      partnerType: partner.type,
      mustChangePassword,
      provider: {
        id: String(partner._id),
        partnerId: partner.partnerId,
        type: partner.type,
        name: partner.name,
        phone: partner.formattedPhone || `+91${partner.phone}`,
        email: partner.email,
        serviceCategories: partner.serviceCategories,
        skills: partner.skills,
        vehicleType: partner.vehicleType,
        vehicleNumber: partner.vehicleNumber,
        rating: partner.rating,
        reviewCount: partner.reviewCount,
        isOnline: partner.isOnline,
        isApproved: partner.isVerified,
        walletBalance: partner.walletBalance,
        activeJobCount: partner.activeJobCount,
        maxActiveJobs: partner.maxActiveJobs,
        mustChangePassword,
      },
      partner: {
        id: String(partner._id),
        partnerId: partner.partnerId,
        assignedPartnerId: partner.partnerId,
        type: partner.type,
        name: partner.name,
        phone: partner.formattedPhone || `+91${partner.phone}`,
        phoneNumber: partner.formattedPhone || `+91${partner.phone}`,
        deliveryVehicleType: partner.vehicleType,
        deliveryVehicleNumber: partner.vehicleNumber,
        serviceCategories: partner.serviceCategories,
        skills: partner.skills,
        isOnline: partner.isOnline,
        isAvailable: partner.isOnline,
        walletBalance: partner.walletBalance,
        totalTrips: partner.completedJobs,
        rating: partner.rating,
        activeJobCount: partner.activeJobCount,
        maxActiveJobs: partner.maxActiveJobs,
        mustChangePassword,
      },
      user: {
        id: linkedUser?._id?.toString() || partner.userId || String(partner._id),
        phoneNumber: partner.formattedPhone || `+91${partner.phone}`,
        phone: partner.phone,
        role: effectiveRole,
        partnerType: partner.type,
        assignedPartnerId: partner.partnerId,
        name: partner.name,
        email: partner.email,
        walletBalance: partner.walletBalance,
        mustChangePassword,
      },
    });
  } catch (error: any) {
    console.error("Unified partner login error:", error);
    return res.status(500).json({
      success: false,
      message: "Partner login failed",
      error: error?.message,
    });
  }
};

router.post("/partner/login", (req: Request, res: Response) => handleUnifiedPartnerLogin(req, res));

/**
 * Endpoint: POST /api/auth/provider/login
 * Service Technician login using Admin-issued credentials only
 */
router.post("/provider/login", (req: Request, res: Response) =>
  handleUnifiedPartnerLogin(req, res, "TECHNICIAN")
);

/**
 * Endpoint: POST /api/auth/merchant/login (and alias /shop-owner/login)
 * Shop/Restaurant Owner login using Admin-issued credentials only
 */
const handleMerchantLogin = async (req: Request, res: Response) => {
  try {
    const { identifier, loginId, shopId, phone, phoneNumber, password } = req.body;
    const cleanId = String(identifier || loginId || shopId || phone || phoneNumber || "").trim();
    const cleanPass = String(password || "").trim();
    const digitsOnly = cleanId.replace(/\D/g, "").slice(-10);

    if (!cleanId || !cleanPass) {
      return res.status(400).json({
        success: false,
        message: "Please enter your Shop Login ID or Mobile Number, and your password.",
      });
    }

    const shopOrFilters: any[] = [
      { shopId: cleanId },
      { ownerLoginId: cleanId },
      { phone: cleanId },
    ];
    if (digitsOnly.length === 10) {
      shopOrFilters.push({ phone: `+91${digitsOnly}` }, { phone: `+91 ${digitsOnly}` }, { phone: digitsOnly });
    }
    const shop = await Shop.findOne({ $or: shopOrFilters });

    const userOrFilters: any[] = [{ loginId: cleanId }, { shopId: cleanId }];
    if (shop?.shopId) userOrFilters.push({ shopId: shop.shopId });
    if (digitsOnly.length === 10) {
      userOrFilters.push({ phoneNumber: `+91${digitsOnly}` }, { phoneNumber: digitsOnly });
    }
    const user = await User.findOne({ $or: userOrFilters });

    const storedHash = user?.passwordHash || shop?.ownerPasswordHash || "";
    if ((!shop && !user) || !verifyPassword(cleanPass, storedHash)) {
      return res.status(401).json({
        success: false,
        message: "Invalid Shop Login ID or Password. Credentials are issued by Inisha Super Admin.",
      });
    }

    if (user?.isBlocked || shop?.isBlocked) {
      return res.status(403).json({
        success: false,
        message: "Your shop account has been blocked by Admin. Please contact Support.",
      });
    }

    if (!shop?.isApproved && shop?.kycStatus === "REJECTED") {
      return res.status(403).json({
        success: false,
        message: "Your shop KYC is not approved.",
      });
    }

    const activeShopId = shop?.shopId || user?.shopId || "";
    if (!activeShopId) {
      return res.status(403).json({
        success: false,
        message: "No shop linked to these credentials.",
      });
    }

    if (user && user.role !== "ADMIN") {
      user.role = "SHOP_OWNER";
      user.shopId = activeShopId;
      if (!user.loginId && shop?.ownerLoginId) {
        user.loginId = shop.ownerLoginId;
      }
      await user.save().catch(() => {});
    }

    const mustChangePassword = Boolean(user?.mustChangePassword || shop?.mustChangePassword);

    const token = generateJwtToken(
      {
        userId: user?._id?.toString() || shop?.ownerId || activeShopId,
        role: "SHOP_OWNER",
        shopId: activeShopId,
        phoneNumber: user?.phoneNumber || shop?.phone || "",
        name: user?.name || shop?.ownerName || shop?.name || "Shop Owner",
      },
      60
    );

    return res.status(200).json({
      success: true,
      token,
      role: "SHOP_OWNER",
      mustChangePassword,
      shop,
      user: {
        id: user?._id?.toString() || activeShopId,
        phoneNumber: user?.phoneNumber || shop?.phone || "",
        role: "SHOP_OWNER",
        shopId: activeShopId,
        name: user?.name || shop?.ownerName || shop?.name || "Shop Owner",
        mustChangePassword,
      },
    });
  } catch (error: any) {
    console.error("Merchant login error:", error);
    return res.status(500).json({
      success: false,
      message: "Merchant login failed",
      error: error?.message,
    });
  }
};

router.post("/merchant/login", handleMerchantLogin);
router.post("/shop-owner/login", handleMerchantLogin);

/**
 * Endpoint: POST /api/auth/delivery/login
 * Delivery Rider login using Admin-issued credentials only
 */
router.post("/delivery/login", (req: Request, res: Response) =>
  handleUnifiedPartnerLogin(req, res, "DELIVERY_RIDER")
);

/**
 * Endpoint: POST /api/auth/change-password
 * Allows authenticated Partner / Rider / Shop Owner to update password (clears forced temporary password flag)
 */
router.post("/change-password", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const newPassword = String(req.body?.newPassword || "").trim();
    const currentPassword = String(req.body?.currentPassword || "").trim();

    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: "New password must be at least 6 characters long.",
      });
    }

    const userId = String(req.user?.userId || req.user?.id || "");
    const partnerIdClaim = String(req.user?.assignedPartnerId || req.user?.providerId || "");
    const shopIdClaim = String(req.user?.shopId || "");
    const phoneClaim = String(req.user?.phoneNumber || "");

    const user = userId && /^[0-9a-fA-F]{24}$/.test(userId) ? await User.findById(userId) : null;
    const unifiedPartner = partnerIdClaim ? await Partner.findOne({ partnerId: partnerIdClaim }) : null;
    const provider = partnerIdClaim ? await ProviderProfile.findOne({ partnerId: partnerIdClaim }) : null;
    const rider = partnerIdClaim ? await DeliveryPartner.findOne({ partnerId: partnerIdClaim }) : null;
    const shop = shopIdClaim ? await Shop.findOne({ shopId: shopIdClaim }) : null;

    const existingHash =
      unifiedPartner?.passwordHash || user?.passwordHash || provider?.passwordHash || shop?.ownerPasswordHash || "";
    const isForced = Boolean(
      unifiedPartner?.mustChangePassword ||
        user?.mustChangePassword ||
        provider?.mustChangePassword ||
        rider?.mustChangePassword ||
        shop?.mustChangePassword
    );

    if (!isForced) {
      if (!currentPassword) {
        return res.status(400).json({ success: false, message: "Current password is required." });
      }
      if (unifiedPartner) {
        const ok = await unifiedPartner.comparePassword(currentPassword);
        if (!ok) return res.status(401).json({ success: false, message: "Current password is incorrect." });
      } else if (rider) {
        const ok = await rider.comparePassword(currentPassword);
        if (!ok) return res.status(401).json({ success: false, message: "Current password is incorrect." });
      } else if (!verifyPassword(currentPassword, existingHash)) {
        return res.status(401).json({ success: false, message: "Current password is incorrect." });
      }
    }

    const newHash = hashPasswordSalted(newPassword);

    if (unifiedPartner) {
      unifiedPartner.passwordHash = hashPartnerPassword(newPassword);
      unifiedPartner.mustChangePassword = false;
      await unifiedPartner.save();
    }
    if (user) {
      user.passwordHash = newHash;
      user.mustChangePassword = false;
      await user.save();
    }
    if (provider) {
      provider.passwordHash = newHash;
      provider.mustChangePassword = false;
      await provider.save();
    }
    if (rider) {
      rider.password = newHash;
      rider.mustChangePassword = false;
      await rider.save();
    }
    if (shop) {
      shop.ownerPasswordHash = newHash;
      shop.mustChangePassword = false;
      await shop.save();
    }

    if (!user && !provider && !rider && !shop && phoneClaim) {
      return res.status(404).json({ success: false, message: "Account not found." });
    }

    return res.status(200).json({
      success: true,
      message: "Password updated successfully.",
      mustChangePassword: false,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || "Failed to update password",
    });
  }
});

/**
 * Endpoint: GET /api/auth/me
 * Returns current authenticated user and profile
 */
router.get("/me", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user?.id || req.user?.userId;
    const user = await User.findById(userId);

    if (!user) {
      const partnerClaim = req.user?.assignedPartnerId || req.user?.providerId;
      if (partnerClaim) {
        const partnerOnly = await Partner.findOne({ partnerId: partnerClaim, isDeleted: { $ne: true } }).lean<any>();
        if (partnerOnly) {
          return res.status(200).json({
            success: true,
            user: {
              ...(req.user || {}),
              id: partnerOnly.userId || String(partnerOnly._id),
              phoneNumber: partnerOnly.formattedPhone || (partnerOnly.phone ? `+91${partnerOnly.phone}` : req.user?.phoneNumber || ""),
              name: partnerOnly.name || req.user?.name || "Partner",
              assignedPartnerId: partnerOnly.partnerId,
              isOnline: Boolean(partnerOnly.isOnline),
              isVerified: Boolean(partnerOnly.isVerified),
              walletBalance: Number(partnerOnly.walletBalance ?? 0),
            },
          });
        }
      }
      return res.status(200).json({
        success: true,
        user: req.user,
      });
    }

    const effectiveRole =
      user.role === "ADMIN"
        ? "ADMIN"
        : req.user?.role === "SHOP_OWNER"
        ? "SHOP_OWNER"
        : user.role;
    const effectiveShopId = user.shopId || req.user?.shopId || "";

    let shopDetails = null;
    if (effectiveShopId) {
      shopDetails = await Shop.findOne({ shopId: effectiveShopId });
    }

    const linkedPartner = user.assignedPartnerId
      ? await Partner.findOne({ partnerId: user.assignedPartnerId, isDeleted: { $ne: true } }).lean<any>()
      : null;

    return res.status(200).json({
      success: true,
      user: {
        id: user._id.toString(),
        phoneNumber: linkedPartner?.formattedPhone || (linkedPartner?.phone ? `+91${linkedPartner.phone}` : user.phoneNumber),
        role: effectiveRole,
        name: linkedPartner?.name || user.name,
        email: linkedPartner?.email || user.email,
        address: user.address || "",
        city: user.city || "",
        dob: user.dob || "",
        age: user.age,
        savedAddresses: user.savedAddresses || [],
        walletBalance: linkedPartner?.walletBalance ?? user.walletBalance,
        isVerified: linkedPartner?.isVerified ?? user.isVerified,
        shopId: effectiveShopId,
        assignedPartnerId: linkedPartner?.partnerId || user.assignedPartnerId,
        isOnline: linkedPartner ? Boolean(linkedPartner.isOnline) : user.isOnline,
        currentLocation: user.currentLocation,
        shop: shopDetails,
      },
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: "Failed to fetch user profile",
      error: error?.message,
    });
  }
});

/**
 * Endpoint: PUT /api/auth/profile & PUT /api/auth/me
 * Update user profile (name, email, address, city, location)
 */
const handleUpdateProfile = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user?.id || req.user?.userId || req.body?.userId;
    const phone = req.user?.phoneNumber || req.body?.phone || req.body?.phoneNumber;

    let user = null;
    if (userId && String(userId).match(/^[0-9a-fA-F]{24}$/)) {
      user = await User.findById(userId);
    }
    if (!user && phone) {
      const cleanPhone = String(phone).replace(/\D/g, "").slice(-10);
      user = await User.findOne({
        $or: [
          { phoneNumber: `+91${cleanPhone}` },
          { phoneNumber: cleanPhone },
        ],
      });
    }

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User account not found to update profile.",
      });
    }

    const { name, email, address, city, dob, age, currentLocation, savedAddresses, expoPushToken } = req.body;

    if (name !== undefined) user.name = String(name).trim();
    if (email !== undefined) user.email = String(email).trim().toLowerCase();
    if (address !== undefined) user.address = String(address).trim();
    if (city !== undefined) user.city = String(city).trim();
    if (dob !== undefined) user.dob = String(dob).trim();
    if (age !== undefined && !Number.isNaN(Number(age))) user.age = Number(age);
    if (Array.isArray(savedAddresses)) {
      const hasInvalidAddress = savedAddresses.some((savedAddress: any) => {
        const latitude = Number(savedAddress?.latitude);
        const longitude = Number(savedAddress?.longitude);
        return (
          !String(savedAddress?.formattedAddress || "").trim() ||
          isFakeOrDefaultCoordinate(latitude, longitude)
        );
      });
      if (hasInvalidAddress) {
        return res.status(400).json({
          success: false,
          message: "Every saved address must include a valid formatted address and GPS coordinates.",
        });
      }
      user.savedAddresses = savedAddresses;
    }
    if (currentLocation && Array.isArray(currentLocation.coordinates)) {
      user.currentLocation = currentLocation;
    }
    if (typeof expoPushToken === "string" && expoPushToken.trim()) {
      const existingTokens = Array.isArray(user.expoPushTokens) ? user.expoPushTokens : [];
      if (!existingTokens.includes(expoPushToken.trim())) {
        user.expoPushTokens = [...existingTokens, expoPushToken.trim()].slice(-5);
      }
    }

    await user.save();

    return res.status(200).json({
      success: true,
      message: "Profile details updated successfully",
      user: {
        id: user._id.toString(),
        phoneNumber: user.phoneNumber,
        role: user.role,
        name: user.name,
        email: user.email,
        dob: user.dob || "",
        age: user.age,
        address: user.address,
        city: user.city,
        savedAddresses: user.savedAddresses || [],
        walletBalance: user.walletBalance,
        isVerified: user.isVerified,
        shopId: user.shopId,
        assignedPartnerId: user.assignedPartnerId,
        isOnline: user.isOnline,
        currentLocation: user.currentLocation,
      },
    });
  } catch (error: any) {
    console.error("PUT /api/auth/profile error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update profile",
      error: error?.message,
    });
  }
};

router.put("/profile", requireAuth, handleUpdateProfile);
router.patch("/profile", requireAuth, handleUpdateProfile);
router.put("/me", requireAuth, handleUpdateProfile);
router.put("/customer/profile", requireAuth, handleUpdateProfile);

router.post("/push-token", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const token = String(req.body?.expoPushToken || req.body?.token || "").trim();
    if (!token) {
      return res.status(400).json({ success: false, message: "expoPushToken is required" });
    }
    const userId = req.user?.id || req.user?.userId;
    const partnerId = String(req.user?.assignedPartnerId || req.user?.providerId || "").trim();
    if (!userId && !partnerId) {
      return res.status(401).json({ success: false, message: "Authenticated user required" });
    }
    if (userId && String(userId).match(/^[0-9a-fA-F]{24}$/)) {
      await User.findByIdAndUpdate(userId, { $addToSet: { expoPushTokens: token } }).catch(() => {});
    }
    if (partnerId) {
      await Partner.findOneAndUpdate({ partnerId }, { $addToSet: { expoPushTokens: token } }).catch(() => {});
    }
    return res.status(200).json({ success: true, message: "Push token saved" });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to save push token" });
  }
});

// Customer Routes
router.post("/customer/send-otp", handleSendCustomerOtp);
router.post("/customer/verify-otp", handleVerifyCustomerOtp);

// Backwards compatibility aliases
router.post("/send-otp", handleSendCustomerOtp);
router.post("/verify-otp", handleVerifyCustomerOtp);

export default router;
