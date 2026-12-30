import mongoose, { Schema, model, Document } from "mongoose";
import crypto from "crypto";

export interface IBooking extends Document {
  bookingId?: string;
  serviceTitle?: string;
  serviceName?: string;
  categoryName?: string;
  userId: mongoose.Types.ObjectId;
  customerId: string;
  customerName: string;
  customerPhone: string;
  providerId?: string;
  providerProfileId?: string;
  deliveryPartnerId?: string;
  providerName?: string;
  providerPhone?: string;
  providerVehicle?: string;
  providerRating?: number;
  categoryId: string;
  subcategoryId: string;
  formValues: Record<string, any>;
  selectedAddress: {
    state?: string;
    district?: string;
    block?: string;
    city?: string;
    wardNumber?: number;
    mohalla?: string;
    road?: string;
    houseNo?: string;
    pincode?: string;
    contactName?: string;
    receiverPhone?: string;
    formattedAddress: string;
    landmark?: string;
    latitude: number;
    longitude: number;
  };
  status:
    | "AWAITING_APPROVAL"
    | "PENDING_ADMIN_APPROVAL"
    | "APPROVED"
    | "PLACED"
    | "PENDING"
    | "DRAFT"
    | "PENDING_PROVIDER"
    | "ASSIGNED"
    | "ACCEPTED"
    | "EN_ROUTE"
    | "ARRIVED"
    | "IN_PROGRESS"
    | "COMPLETED"
    | "CANCELLED"
    | "REJECTED";
  assignedPartner?: {
    id?: string;
    partnerId?: string;
    providerProfileId?: string;
    deliveryPartnerId?: string;
    name: string;
    phone: string;
    vehicleType?: string;
    vehicleNumber?: string;
    photo?: string;
    photoUrl?: string;
    rating?: number;
  };
  otp?: string;
  startServiceOtp?: string;
  providerCoords?: {
    latitude: number;
    longitude: number;
    heading?: number;
    updatedAt?: Date;
  };
  paymentMethod: "UPI" | "WALLET" | "CASH_AFTER_SERVICE";
  paymentStatus: "PENDING" | "UNDER_REVIEW" | "SUCCESS" | "FAILED" | "REFUNDED";
  cashCollected?: boolean;
  utrNumber?: string;
  transactionId?: string;
  idempotencyKey?: string;
  offerStatus?: "NONE" | "OFFERED" | "ACCEPTED" | "REJECTED" | "TIMEOUT";
  offerSentAt?: Date;
  offerExpiresAt?: Date;
  promisedServiceTime?: string;
  repairShop?: {
    shopId: string;
    name: string;
    phone?: string;
    address?: string;
    latitude?: number;
    longitude?: number;
  } | null;
  repairLogistics?: {
    mode: "PICKUP_SHOP_RETURN";
    stage:
      | "AWAITING_PICKUP"
      | "PICKED_UP_FROM_CUSTOMER"
      | "AT_REPAIR_SHOP"
      | "REPAIRED_READY"
      | "OUT_FOR_RETURN"
      | "DELIVERED";
    pickupVerifiedAt?: Date;
    droppedAtShopAt?: Date;
    repairedAt?: Date;
    returnOutAt?: Date;
    deliveredAt?: Date;
  } | null;
  dispatchOverride?: {
    isOverride: boolean;
    reason?: string;
    by?: string;
    at?: Date;
  };
  assignmentHistory?: {
    partnerId: string;
    partnerName?: string;
    action: "ASSIGNED" | "ACCEPTED" | "REJECTED" | "TIMEOUT" | "REASSIGNED" | "UNASSIGNED" | "COMPLETED" | "CANCELLED";
    reason?: string;
    by?: { role: string; id?: string; name?: string };
    at: Date;
  }[];
  pricing: {
    basePrice: number;
    tax: number;
    commission: number;
    couponDiscount: number;
    addOnPrice: number;
    providerEarnings: number;
    finalAmount: number;
  };
  timeline: {
    status: string;
    timestamp: Date;
    by?: {
      role: string;
      id?: string;
      name?: string;
    };
    note?: string;
  }[];
  scheduledDate: string;
  scheduledTime: string;
  createdAt: Date;
  updatedAt: Date;
}

const BookingSchema = new Schema<IBooking>(
  {
    bookingId: {
      type: String,
      index: true,
      default: "",
    },
    serviceTitle: {
      type: String,
      default: "",
    },
    serviceName: {
      type: String,
      default: "",
    },
    categoryName: {
      type: String,
      default: "",
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    customerId: {
      type: String,
      required: true,
      index: true,
    },
    customerName: {
      type: String,
      required: true,
    },
    customerPhone: {
      type: String,
      required: true,
    },
    providerId: {
      type: String,
      index: true,
      default: null,
    },
    providerProfileId: {
      type: String,
      index: true,
      default: null,
    },
    deliveryPartnerId: {
      type: String,
      index: true,
      default: null,
    },
    providerName: {
      type: String,
      default: "",
    },
    providerPhone: {
      type: String,
      default: "",
    },
    providerVehicle: {
      type: String,
      default: "",
    },
    providerRating: {
      type: Number,
      default: 0,
    },
    categoryId: {
      type: String,
      required: true,
    },
    subcategoryId: {
      type: String,
      required: true,
    },
    formValues: {
      type: Map,
      of: Schema.Types.Mixed,
      default: {},
    },
    selectedAddress: {
      state: { type: String, default: "" },
      district: { type: String, default: "" },
      block: { type: String, default: "" },
      city: { type: String, default: "" },
      wardNumber: { type: Number },
      mohalla: { type: String, default: "" },
      road: { type: String, default: "" },
      houseNo: { type: String, default: "" },
      pincode: { type: String, default: "" },
      contactName: { type: String, default: "" },
      receiverPhone: { type: String, default: "" },
      formattedAddress: { type: String, required: true },
      landmark: String,
      latitude: { type: Number, required: true },
      longitude: { type: Number, required: true },
    },
    status: {
      type: String,
      enum: [
        "AWAITING_APPROVAL",
        "PENDING_ADMIN_APPROVAL",
        "APPROVED",
        "PLACED",
        "PENDING",
        "DRAFT",
        "PENDING_PROVIDER",
        "ASSIGNED",
        "ACCEPTED",
        "EN_ROUTE",
        "ARRIVED",
        "IN_PROGRESS",
        "COMPLETED",
        "CANCELLED",
        "REJECTED",
      ],
      required: true,
      default: "AWAITING_APPROVAL",
      index: true,
    },
    assignedPartner: {
      id: { type: String, default: null },
      partnerId: { type: String, default: null },
      providerProfileId: { type: String, default: null },
      deliveryPartnerId: { type: String, default: null },
      name: { type: String, default: null },
      phone: { type: String, default: null },
      vehicleType: { type: String, default: null },
      vehicleNumber: { type: String, default: null },
      photo: { type: String, default: null },
      photoUrl: { type: String, default: null },
      rating: { type: Number, default: 0 },
    },
    otp: { type: String, default: "" },
    startServiceOtp: {
      type: String,
      default: "",
    },
    providerCoords: {
      latitude: Number,
      longitude: Number,
      heading: Number,
      updatedAt: { type: Date, default: Date.now },
    },
    paymentMethod: {
      type: String,
      enum: ["UPI", "WALLET", "CASH_AFTER_SERVICE"],
      required: true,
      default: "CASH_AFTER_SERVICE",
    },
    paymentStatus: {
      type: String,
      enum: ["PENDING", "UNDER_REVIEW", "SUCCESS", "FAILED", "REFUNDED"],
      required: true,
      default: "PENDING",
    },
    cashCollected: { type: Boolean, default: false },
    utrNumber: String,
    transactionId: String,
    idempotencyKey: { type: String, unique: true, sparse: true, index: true },
    offerStatus: {
      type: String,
      enum: ["NONE", "OFFERED", "ACCEPTED", "REJECTED", "TIMEOUT"],
      default: "NONE",
    },
    offerSentAt: { type: Date },
    offerExpiresAt: { type: Date, index: true },
    promisedServiceTime: { type: String, default: "" },
    repairShop: {
      shopId: { type: String, default: "" },
      name: { type: String, default: "" },
      phone: { type: String, default: "" },
      address: { type: String, default: "" },
      latitude: { type: Number },
      longitude: { type: Number },
    },
    repairLogistics: {
      mode: { type: String, enum: ["PICKUP_SHOP_RETURN"] },
      stage: {
        type: String,
        enum: [
          "AWAITING_PICKUP",
          "PICKED_UP_FROM_CUSTOMER",
          "AT_REPAIR_SHOP",
          "REPAIRED_READY",
          "OUT_FOR_RETURN",
          "DELIVERED",
        ],
      },
      pickupVerifiedAt: { type: Date },
      droppedAtShopAt: { type: Date },
      repairedAt: { type: Date },
      returnOutAt: { type: Date },
      deliveredAt: { type: Date },
    },
    dispatchOverride: {
      isOverride: { type: Boolean, default: false },
      reason: { type: String, default: "" },
      by: { type: String, default: "" },
      at: { type: Date },
    },
    assignmentHistory: [
      {
        partnerId: { type: String, default: "" },
        partnerName: { type: String, default: "" },
        action: {
          type: String,
          enum: ["ASSIGNED", "ACCEPTED", "REJECTED", "TIMEOUT", "REASSIGNED", "UNASSIGNED", "COMPLETED", "CANCELLED"],
        },
        reason: { type: String, default: "" },
        by: {
          role: { type: String, default: "SYSTEM" },
          id: { type: String, default: "" },
          name: { type: String, default: "" },
        },
        at: { type: Date, default: Date.now },
      },
    ],
    pricing: {
      basePrice: { type: Number, required: true },
      tax: { type: Number, required: true },
      commission: { type: Number, required: true },
      couponDiscount: { type: Number, default: 0 },
      addOnPrice: { type: Number, default: 0 },
      providerEarnings: { type: Number, required: true },
      finalAmount: { type: Number, required: true },
    },
    timeline: [
      {
        status: { type: String, required: true },
        timestamp: { type: Date, default: Date.now },
        by: {
          role: { type: String, default: "SYSTEM" },
          id: { type: String, default: "" },
          name: { type: String, default: "" },
        },
        note: String,
      },
    ],
    scheduledDate: {
      type: String,
      required: true,
    },
    scheduledTime: {
      type: String,
      required: true,
    },
  },
  { timestamps: true }
);

// High-performance compound indexes for dispatching and admin queries
BookingSchema.index({ customerId: 1, createdAt: -1 });
BookingSchema.index({ userId: 1, createdAt: -1 });
BookingSchema.index({ providerId: 1, status: 1 });
BookingSchema.index({ status: 1, createdAt: -1 });
BookingSchema.index({ "selectedAddress.latitude": 1, "selectedAddress.longitude": 1 });

export const Booking = model<IBooking>("Booking", BookingSchema);
export const ServiceBooking = Booking;
