import mongoose, { Schema, Document } from "mongoose";

export type ShopVerticalType = "FOOD" | "GROCERY" | "STORE";
export type ShopCategoryType =
  | "RESTAURANT"
  | "GROCERY"
  | "MOBILE_ELECTRONICS"
  | "SWEETS_BAKERY"
  | "BEAUTY_WELLNESS"
  | "GENERAL";

export type DeliveryModelType = "SHOP_DELIVERY" | "INISHA_DELIVERY" | "HYBRID";
export type ShopKycStatusType = "PENDING" | "APPROVED" | "REJECTED";

export interface IShopAddress {
  street: string;
  landmark?: string;
  city: string;
  state: string;
  pincode: string;
}

export interface IShopOpeningHours {
  openTime: string; // e.g. "09:00 AM"
  closeTime: string; // e.g. "10:00 PM"
  isOpen: boolean;
  daysOpen?: string[];
}

export interface IShopDeliverySettings {
  deliveryModel: DeliveryModelType;
  radiusKm: number;
  minOrderAmount: number;
  baseDeliveryFee: number;
  freeDeliveryThreshold: number;
  estimatedPrepMins: number;
}

export interface IShop extends Document {
  shopId: string;
  ownerId?: string;
  ownerName?: string;
  ownerLoginId?: string;
  ownerPasswordHash?: string;
  mustChangePassword?: boolean;
  isBlocked?: boolean;
  name: string;
  shopName?: string;
  legalName?: string;
  vertical?: ShopVerticalType;
  category: ShopCategoryType;
  subCategories: string[];
  description: string;
  logoUrl: string;
  shopLogo?: string;
  coverImageUrl: string;
  shopBanner?: string;
  phone: string;
  email?: string;
  address: IShopAddress;
  location: {
    type: "Point";
    coordinates: [number, number]; // [longitude, latitude]
  };
  openingHours: IShopOpeningHours;
  deliverySettings: IShopDeliverySettings;
  commissionRate: number;
  rating: number;
  ratingsCount: number;
  // KYC & Licensing
  gstNumber?: string;
  gstin?: string;
  fssaiLicenseNumber?: string;
  fssaiNumber?: string;
  panNumber?: string;
  aadhaarNumber?: string;
  bankAccountNumber?: string;
  ifscCode?: string;
  licenseDocumentUrl?: string;
  isApproved: boolean;
  kycStatus: ShopKycStatusType;
  rejectionReason?: string;
  approvedAt?: Date;
  approvedBy?: string;
  isVerified: boolean;
  isActive: boolean;
  featured: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const ShopSchema: Schema = new Schema(
  {
    shopId: { type: String, required: true, unique: true, index: true },
    ownerId: { type: String, default: "", index: true },
    ownerName: { type: String, default: "" },
    ownerLoginId: { type: String, default: "", index: true },
    ownerPasswordHash: { type: String, default: "" },
    mustChangePassword: { type: Boolean, default: true },
    isBlocked: { type: Boolean, default: false, index: true },
    name: { type: String, required: true },
    shopName: { type: String, default: "" },
    legalName: { type: String, default: "" },
    vertical: {
      type: String,
      enum: ["FOOD", "GROCERY", "STORE"],
      default: "STORE",
      index: true,
    },
    category: {
      type: String,
      enum: [
        "RESTAURANT",
        "GROCERY",
        "MOBILE_ELECTRONICS",
        "SWEETS_BAKERY",
        "BEAUTY_WELLNESS",
        "GENERAL",
      ],
      required: true,
      index: true,
    },
    subCategories: { type: [String], default: [] },
    description: { type: String, default: "" },
    logoUrl: { type: String, default: "" },
    shopLogo: { type: String, default: "" },
    coverImageUrl: { type: String, default: "" },
    shopBanner: { type: String, default: "" },
    phone: { type: String, required: true },
    email: { type: String, default: "" },
    address: {
      street: { type: String, required: true },
      landmark: { type: String, default: "" },
      city: { type: String, default: "Patna" },
      state: { type: String, default: "Bihar" },
      pincode: { type: String, default: "800001" },
    },
    location: {
      type: {
        type: String,
        enum: ["Point"],
        default: "Point",
      },
      coordinates: {
        type: [Number], // [longitude, latitude]
        default: [85.1376, 25.5941],
        required: true,
      },
    },
    openingHours: {
      openTime: { type: String, default: "09:00 AM" },
      closeTime: { type: String, default: "10:00 PM" },
      isOpen: { type: Boolean, default: true },
      daysOpen: {
        type: [String],
        default: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
      },
    },
    deliverySettings: {
      deliveryModel: {
        type: String,
        enum: ["SHOP_DELIVERY", "INISHA_DELIVERY", "HYBRID"],
        default: "INISHA_DELIVERY",
      },
      radiusKm: { type: Number, default: 10 },
      minOrderAmount: { type: Number, default: 99 },
      baseDeliveryFee: { type: Number, default: 25 },
      freeDeliveryThreshold: { type: Number, default: 499 },
      estimatedPrepMins: { type: Number, default: 20 },
    },
    commissionRate: { type: Number, default: 8 },
    rating: { type: Number, default: 4.8 },
    ratingsCount: { type: Number, default: 1 },
    // KYC & Business Licensing
    gstNumber: { type: String, default: "" },
    gstin: { type: String, default: "" },
    fssaiLicenseNumber: { type: String, default: "" },
    fssaiNumber: { type: String, default: "" },
    panNumber: { type: String, default: "" },
    aadhaarNumber: { type: String, default: "" },
    bankAccountNumber: { type: String, default: "" },
    ifscCode: { type: String, default: "" },
    licenseDocumentUrl: { type: String, default: "" },
    isApproved: { type: Boolean, default: true, index: true },
    kycStatus: {
      type: String,
      enum: ["PENDING", "APPROVED", "REJECTED"],
      default: "APPROVED",
      index: true,
    },
    rejectionReason: { type: String, default: "" },
    approvedAt: { type: Date },
    approvedBy: { type: String, default: "" },
    isVerified: { type: Boolean, default: true },
    isActive: { type: Boolean, default: true, index: true },
    featured: { type: Boolean, default: false },
  },
  { timestamps: true }
);

ShopSchema.index({ location: "2dsphere" });
ShopSchema.index({ category: 1, isActive: 1 });
ShopSchema.index({ kycStatus: 1, isApproved: 1 });

export default mongoose.model<IShop>("Shop", ShopSchema);
