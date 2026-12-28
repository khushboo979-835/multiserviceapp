import mongoose, { Schema, Document } from "mongoose";

export type OrderStatus =
  | "PLACED"
  | "SHOP_ACCEPTED"
  | "SHOP_REJECTED"
  | "PREPARING"
  | "PACKED"
  | "READY_FOR_PICKUP"
  | "ADMIN_APPROVED"
  | "APPROVED"
  | "RIDER_ASSIGNED"
  | "ASSIGNED"
  | "RIDER_ACCEPTED"
  | "REACHED_SHOP"
  | "PICKED_UP"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED"
  | "AWAITING_APPROVAL"
  | "PENDING_ADMIN_APPROVAL"
  | "PENDING"
  | "ACCEPTED";

export type OrderPaymentMethod = "COD" | "ONLINE" | "UPI" | "WALLET";
export type OrderPaymentStatus = "PENDING" | "UNDER_REVIEW" | "COMPLETED" | "SUCCESS" | "FAILED" | "REFUNDED";

export interface IOrderItem {
  productId: string;
  name: string;
  price: number;
  originalPrice?: number;
  quantity: number;
  variant?: string;
  imageUrl?: string;
  foodType?: "VEG" | "NON_VEG";
}

export interface IOrderPricing {
  subtotal: number;
  deliveryFee: number;
  tax: number;
  discount: number;
  packagingFee: number;
  total: number;
}

export interface IOrderDeliveryAddress {
  state?: string;
  district?: string;
  block?: string;
  city: string;
  wardNumber?: number;
  mohalla?: string;
  road?: string;
  houseNo?: string;
  street: string;
  landmark?: string;
  pincode: string;
  coordinates?: [number, number]; // [lng, lat]
  contactName?: string;
  phone: string;
}

export interface IOrderDeliveryInfo {
  deliveryModel: "SHOP_DELIVERY" | "INISHA_DELIVERY";
  partnerId?: string;
  partnerName?: string;
  partnerPhone?: string;
  partnerVehicle?: string;
  pickupOtp?: string; // 4-digit security code for shop pickup
  deliveryOtp?: string; // 4-digit code customer gives to delivery boy
  assignedAt?: Date;
  pickedUpAt?: Date;
  deliveredAt?: Date;
}

export interface IOrder extends Document {
  orderId: string;
  orderNumber: string;
  userId: mongoose.Types.ObjectId;
  customerId: string;
  customerName: string;
  customerPhone: string;
  shopId: string;
  shopName: string;
  items: IOrderItem[];
  pricing: IOrderPricing;
  deliveryAddress: IOrderDeliveryAddress;
  status: OrderStatus;
  deliveryInfo: IOrderDeliveryInfo;
  assignedPartner?: {
    id?: string;
    partnerId?: string;
    name: string;
    phone: string;
    vehicleType?: string;
    vehicleNumber?: string;
    photo?: string;
    photoUrl?: string;
    rating?: number;
  };
  paymentMethod: OrderPaymentMethod;
  paymentStatus: OrderPaymentStatus;
  cashCollected?: boolean;
  utrNumber?: string;
  paymentTransactionId?: string;
  idempotencyKey?: string;
  promisedDeliveryTime?: string;
  offerStatus?: "NONE" | "OFFERED" | "ACCEPTED" | "REJECTED" | "TIMEOUT";
  offerSentAt?: Date;
  offerExpiresAt?: Date;
  dispatchOverride?: {
    isOverride: boolean;
    reason?: string;
    by?: string;
    at?: Date;
  };
  assignmentHistory?: {
    partnerId: string;
    partnerName?: string;
    action: "ASSIGNED" | "ACCEPTED" | "REJECTED" | "TIMEOUT" | "REASSIGNED" | "UNASSIGNED" | "DELIVERED" | "CANCELLED";
    reason?: string;
    by?: { role: string; id?: string; name?: string };
    at: Date;
  }[];
  driverCoords?: {
    latitude: number;
    longitude: number;
    heading?: number;
    updatedAt?: Date;
  };
  orderNotes?: string;
  cancelledReason?: string;
  estimatedDeliveryTime?: string;
  statusHistory?: {
    status: string;
    timestamp: Date;
    by?: { role: string; id?: string; name?: string };
    note?: string;
  }[];
  createdAt: Date;
  updatedAt: Date;
}

const OrderSchema: Schema = new Schema(
  {
    orderId: { type: String, required: true, unique: true, index: true },
    orderNumber: { type: String, required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    customerId: { type: String, required: true, index: true },
    customerName: { type: String, required: true },
    customerPhone: { type: String, required: true },
    shopId: { type: String, required: true, index: true },
    shopName: { type: String, required: true },
    items: [
      {
        productId: { type: String, required: true },
        name: { type: String, required: true },
        price: { type: Number, required: true },
        originalPrice: { type: Number },
        quantity: { type: Number, required: true, min: 1 },
        variant: { type: String, default: "" },
        imageUrl: { type: String, default: "" },
        foodType: { type: String, enum: ["VEG", "NON_VEG"], default: undefined },
      },
    ],
    pricing: {
      subtotal: { type: Number, required: true },
      deliveryFee: { type: Number, default: 0 },
      tax: { type: Number, default: 0 },
      discount: { type: Number, default: 0 },
      packagingFee: { type: Number, default: 0 },
      total: { type: Number, required: true },
    },
    deliveryAddress: {
      state: { type: String, default: "" },
      district: { type: String, default: "" },
      block: { type: String, default: "" },
      city: { type: String, default: "" },
      wardNumber: { type: Number },
      mohalla: { type: String, default: "" },
      road: { type: String, default: "" },
      houseNo: { type: String, default: "" },
      street: { type: String, required: true },
      landmark: { type: String, default: "" },
      pincode: { type: String, default: "" },
      coordinates: { type: [Number], default: [] },
      contactName: { type: String, default: "" },
      phone: { type: String, required: true },
    },
    status: {
      type: String,
      enum: [
        "PLACED",
        "SHOP_ACCEPTED",
        "SHOP_REJECTED",
        "PREPARING",
        "PACKED",
        "READY_FOR_PICKUP",
        "ADMIN_APPROVED",
        "APPROVED",
        "RIDER_ASSIGNED",
        "ASSIGNED",
        "RIDER_ACCEPTED",
        "REACHED_SHOP",
        "PICKED_UP",
        "OUT_FOR_DELIVERY",
        "DELIVERED",
        "CANCELLED",
        "AWAITING_APPROVAL",
        "PENDING_ADMIN_APPROVAL",
        "PENDING",
        "ACCEPTED",
      ],
      default: "PLACED",
      index: true,
    },
    assignedPartner: {
      id: { type: String, default: null },
      partnerId: { type: String, default: null },
      name: { type: String, default: null },
      phone: { type: String, default: null },
      vehicleType: { type: String, default: null },
      vehicleNumber: { type: String, default: null },
      photo: { type: String, default: null },
      photoUrl: { type: String, default: null },
      rating: { type: Number, default: 0 },
    },
    deliveryInfo: {
      deliveryModel: {
        type: String,
        enum: ["SHOP_DELIVERY", "INISHA_DELIVERY"],
        default: "INISHA_DELIVERY",
      },
      partnerId: { type: String, default: "" },
      partnerName: { type: String, default: "" },
      partnerPhone: { type: String, default: "" },
      partnerVehicle: { type: String, default: "" },
      pickupOtp: { type: String, default: "" },
      deliveryOtp: { type: String, default: "" },
      assignedAt: { type: Date },
      pickedUpAt: { type: Date },
      deliveredAt: { type: Date },
    },
    paymentMethod: {
      type: String,
      enum: ["COD", "ONLINE", "UPI", "WALLET"],
      default: "COD",
    },
    paymentStatus: {
      type: String,
      enum: ["PENDING", "UNDER_REVIEW", "COMPLETED", "SUCCESS", "FAILED", "REFUNDED"],
      default: "PENDING",
    },
    cashCollected: { type: Boolean, default: false },
    utrNumber: { type: String, default: "" },
    paymentTransactionId: { type: String, default: "" },
    idempotencyKey: { type: String, unique: true, sparse: true, index: true },
    promisedDeliveryTime: { type: String, default: "" },
    offerStatus: {
      type: String,
      enum: ["NONE", "OFFERED", "ACCEPTED", "REJECTED", "TIMEOUT"],
      default: "NONE",
    },
    offerSentAt: { type: Date },
    offerExpiresAt: { type: Date, index: true },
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
          enum: ["ASSIGNED", "ACCEPTED", "REJECTED", "TIMEOUT", "REASSIGNED", "UNASSIGNED", "DELIVERED", "CANCELLED"],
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
    driverCoords: {
      latitude: Number,
      longitude: Number,
      heading: Number,
      updatedAt: { type: Date },
    },
    orderNotes: { type: String, default: "" },
    cancelledReason: { type: String, default: "" },
    estimatedDeliveryTime: { type: String, default: "30-45 mins" },
    statusHistory: [
      {
        status: { type: String, required: true },
        timestamp: { type: Date, default: Date.now },
        by: {
          role: { type: String, default: "SYSTEM" },
          id: { type: String, default: "" },
          name: { type: String, default: "" },
        },
        note: { type: String, default: "" },
      },
    ],
  },
  { timestamps: true }
);

OrderSchema.index({ shopId: 1, status: 1 });
OrderSchema.index({ customerId: 1, createdAt: -1 });

export default mongoose.model<IOrder>("Order", OrderSchema);
