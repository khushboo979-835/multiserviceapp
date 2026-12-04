import mongoose, { Schema, Document } from "mongoose";
import crypto from "crypto";

export type PartnerType = "TECHNICIAN" | "DELIVERY_RIDER";
export type DeliveryModelType = "INISHA_DELIVERY" | "SHOP_DELIVERY";
export type PartnerVehicleType = "Bike" | "Scooter" | "Van" | "Bicycle" | "Auto" | "";
export type PartnerKycDocumentType = "AADHAAR" | "PAN" | "DRIVING_LICENSE";

export interface IPartnerKycDocument {
  documentId: string;
  documentType: PartnerKycDocumentType;
  publicId: string;
  resourceType: "image" | "raw";
  format: string;
  version: number;
  uploadedAt: Date;
}

const PARTNER_PASSWORD_ITERATIONS = 310_000;

export function hashPartnerPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.pbkdf2Sync(plain, salt, PARTNER_PASSWORD_ITERATIONS, 64, "sha512").toString("hex");
  return `pbkdf2$${PARTNER_PASSWORD_ITERATIONS}$${salt}$${hash}`;
}

export function verifyPartnerPassword(plain: string, stored: string): boolean {
  if (!stored || !plain) return false;
  if (stored.startsWith("pbkdf2$")) {
    const parts = stored.split("$");
    if (parts.length !== 4) return false;
    const iterations = Number(parts[1]);
    if (!Number.isSafeInteger(iterations) || iterations < 1 || iterations > 1_000_000) return false;
    const [, , salt, originalHash] = parts;
    const candidateHash = crypto.pbkdf2Sync(plain, salt, iterations, 64, "sha512");
    const expectedHash = Buffer.from(originalHash, "hex");
    return candidateHash.length === expectedHash.length && crypto.timingSafeEqual(candidateHash, expectedHash);
  }
  const parts = stored.split(":");
  if (parts.length !== 2) return false;
  const [salt, originalHash] = parts;
  const testHash = crypto.pbkdf2Sync(plain, salt, 1000, 64, "sha512").toString("hex");
  const candidateHash = Buffer.from(testHash, "hex");
  const expectedHash = Buffer.from(originalHash, "hex");
  return candidateHash.length === expectedHash.length && crypto.timingSafeEqual(candidateHash, expectedHash);
}

export function isStrongPartnerPassword(password: string): boolean {
  return password.length >= 12 &&
    /[a-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /\d/.test(password) &&
    /[^A-Za-z0-9]/.test(password);
}

export function normalizePartnerPhone(raw: string): string {
  const digits = String(raw || "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

export function normalizeVehicleNumber(raw?: string): string {
  return String(raw || "").trim().toUpperCase().replace(/\s+/g, "-");
}

export function isPlaceholderVehicleNumber(raw?: string): boolean {
  const clean = normalizeVehicleNumber(raw);
  if (!clean || clean.length < 6) return true;
  if (clean.includes("XX-0000") || clean.includes("XX0000") || clean === "BR-01-XX-0000") {
    return true;
  }
  return !/[A-Z]{2}[-]?[0-9]{1,2}/.test(clean);
}

export interface IPartner extends Document {
  partnerId: string;
  userId?: string;
  type: PartnerType;
  deliveryModel?: DeliveryModelType;
  shopId?: string;
  name: string;
  phone: string; // normalized 10-digit unique mobile number
  formattedPhone: string;
  email?: string;
  passwordHash: string;
  mustChangePassword: boolean;
  failedLoginAttempts: number;
  loginLockedUntil?: Date;
  serviceCategories: string[]; // catalog category IDs / slugs for TECHNICIAN
  skills: string[]; // human-readable skill labels
  vehicleType?: PartnerVehicleType;
  vehicleNumber?: string;
  licenseNumber?: string;
  aadhaarNumber?: string;
  documents: string[];
  kycDocuments: IPartnerKycDocument[];
  profilePhoto?: string;
  kycStatus: "PENDING" | "APPROVED" | "REJECTED";
  isVerified: boolean;
  isBlocked: boolean;
  isOnline: boolean;
  isDeleted: boolean;
  deletedAt?: Date;
  currentLocation?: {
    type: "Point";
    coordinates: [number, number]; // [lng, lat] - undefined until real GPS arrives
    updatedAt?: Date;
  };
  activeJobCount: number;
  maxActiveJobs: number;
  expoPushTokens: string[];
  rating: number;
  reviewCount: number;
  completedJobs: number;
  walletBalance: number;
  legacyProviderProfileId?: string;
  legacyDeliveryPartnerId?: string;
  comparePassword(candidate: string): Promise<boolean>;
  createdAt: Date;
  updatedAt: Date;
}

const PartnerSchema = new Schema<IPartner>(
  {
    partnerId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
    },
    userId: {
      type: String,
      default: "",
      index: true,
    },
    type: {
      type: String,
      enum: ["TECHNICIAN", "DELIVERY_RIDER"],
      required: true,
      index: true,
    },
    deliveryModel: {
      type: String,
      enum: ["INISHA_DELIVERY", "SHOP_DELIVERY"],
      default: undefined,
    },
    shopId: {
      type: String,
      default: "",
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    phone: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
      set: (val: string) => normalizePartnerPhone(val),
      validate: {
        validator: (val: string) => /^[6-9]\d{9}$/.test(normalizePartnerPhone(val)),
        message: "Valid 10-digit Indian mobile number (starting with 6-9) is required.",
      },
    },
    formattedPhone: {
      type: String,
      default: "",
      trim: true,
    },
    email: {
      type: String,
      default: "",
      trim: true,
      lowercase: true,
    },
    passwordHash: {
      type: String,
      required: true,
    },
    mustChangePassword: {
      type: Boolean,
      default: true,
    },
    failedLoginAttempts: { type: Number, default: 0, min: 0 },
    loginLockedUntil: { type: Date, default: undefined },
    serviceCategories: {
      type: [String],
      default: [],
      index: true,
    },
    skills: {
      type: [String],
      default: [],
    },
    vehicleType: {
      type: String,
      enum: ["Bike", "Scooter", "Van", "Bicycle", "Auto", ""],
      default: "",
      set: (val: string) => {
        if (!val) return "";
        const upper = String(val).trim().toUpperCase();
        if (upper === "BIKE" || upper === "MOTORCYCLE") return "Bike";
        if (upper === "SCOOTER") return "Scooter";
        if (upper === "VAN") return "Van";
        if (upper === "BICYCLE") return "Bicycle";
        if (upper === "AUTO") return "Auto";
        return val.charAt(0).toUpperCase() + val.slice(1).toLowerCase();
      },
    },
    vehicleNumber: {
      type: String,
      default: "",
      trim: true,
      uppercase: true,
      set: (val: string) => normalizeVehicleNumber(val),
      validate: {
        validator: function (this: any, val: string) {
          if (this.type !== "DELIVERY_RIDER") return true;
          return !isPlaceholderVehicleNumber(val);
        },
        message: "Valid vehicle registration number (e.g. BR-01-AB-1234) is required for delivery riders. Placeholder XX-0000 is not allowed.",
      },
    },
    licenseNumber: {
      type: String,
      default: "",
      trim: true,
    },
    aadhaarNumber: {
      type: String,
      default: "",
      trim: true,
    },
    documents: {
      type: [String],
      default: [],
    },
    kycDocuments: {
      type: [
        new Schema<IPartnerKycDocument>(
          {
            documentId: { type: String, required: true },
            documentType: {
              type: String,
              enum: ["AADHAAR", "PAN", "DRIVING_LICENSE"],
              required: true,
            },
            publicId: { type: String, required: true },
            resourceType: { type: String, enum: ["image", "raw"], required: true },
            format: { type: String, required: true },
            version: { type: Number, required: true },
            uploadedAt: { type: Date, required: true },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    profilePhoto: {
      type: String,
      default: "",
    },
    kycStatus: {
      type: String,
      enum: ["PENDING", "APPROVED", "REJECTED"],
      default: "APPROVED",
    },
    isVerified: {
      type: Boolean,
      default: true,
      index: true,
    },
    isBlocked: {
      type: Boolean,
      default: false,
      index: true,
    },
    isOnline: {
      type: Boolean,
      default: false,
      index: true,
    },
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
    deletedAt: {
      type: Date,
      default: undefined,
    },
    currentLocation: {
      type: new Schema(
        {
          type: { type: String, enum: ["Point"], required: true },
          coordinates: { type: [Number], required: true },
          updatedAt: { type: Date },
        },
        { _id: false }
      ),
      default: undefined,
    },
    activeJobCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxActiveJobs: {
      type: Number,
      default: function (this: any) {
        return this.type === "DELIVERY_RIDER" ? 3 : 1;
      },
      min: 1,
      max: 20,
    },
    expoPushTokens: {
      type: [String],
      default: [],
    },
    rating: {
      type: Number,
      default: 0,
      min: 0,
      max: 5,
    },
    reviewCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    completedJobs: {
      type: Number,
      default: 0,
      min: 0,
    },
    walletBalance: {
      type: Number,
      default: 0,
    },
    legacyProviderProfileId: {
      type: String,
      default: "",
    },
    legacyDeliveryPartnerId: {
      type: String,
      default: "",
    },
  },
  { timestamps: true }
);

PartnerSchema.pre("validate", function (next) {
  if (this.phone) {
    this.phone = normalizePartnerPhone(this.phone);
    if (!this.formattedPhone && this.phone.length === 10) {
      this.formattedPhone = `+91${this.phone}`;
    }
  }
  if (!this.maxActiveJobs || this.maxActiveJobs < 1) {
    this.maxActiveJobs = this.type === "DELIVERY_RIDER" ? 3 : 1;
  }
  if (this.currentLocation && (!Array.isArray(this.currentLocation.coordinates) || this.currentLocation.coordinates.length !== 2)) {
    this.currentLocation = undefined;
  }
  next();
});

PartnerSchema.pre("save", function (next) {
  if (
    this.isModified("passwordHash") &&
    typeof this.passwordHash === "string" &&
    !this.passwordHash.startsWith("pbkdf2$") &&
    !/^[a-f0-9]{32}:[a-f0-9]{128}$/i.test(this.passwordHash)
  ) {
    this.passwordHash = hashPartnerPassword(this.passwordHash);
  }
  next();
});

PartnerSchema.methods.comparePassword = async function (candidate: string): Promise<boolean> {
  return verifyPartnerPassword(candidate, this.passwordHash);
};

PartnerSchema.index({ currentLocation: "2dsphere" }, { sparse: true });
PartnerSchema.index({ type: 1, isDeleted: 1, isBlocked: 1, isVerified: 1, isOnline: -1 });

export const Partner = mongoose.model<IPartner>("Partner", PartnerSchema);
export default Partner;
