import { Schema, model, Document } from "mongoose";

export type AppUserRole =
  | "CUSTOMER"
  | "PROVIDER"
  | "ADMIN"
  | "SHOP_OWNER"
  | "SHOP_DELIVERY"
  | "INISHA_DELIVERY"
  | "TECHNICIAN";

export interface ISavedAddress {
  id: string;
  tag: "Home" | "Work" | "Other";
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
  pincode?: string;
  contactName?: string;
  receiverPhone?: string;
  formattedAddress: string;
  latitude?: number;
  longitude?: number;
  isDefault?: boolean;
}

export interface IUser extends Document {
  phoneNumber: string;
  role: AppUserRole;
  loginId?: string;
  passwordHash?: string;
  mustChangePassword?: boolean;
  name?: string;
  email?: string;
  avatarUrl?: string;
  dob?: string;
  age?: number;
  address?: string;
  city?: string;
  savedAddresses?: ISavedAddress[];
  expoPushTokens?: string[];
  isVerified: boolean;
  isBlocked: boolean;
  walletBalance: number;
  kycStatus?: string;
  shopId?: string;
  assignedPartnerId?: string;
  deliveryVehicleType?: "BIKE" | "SCOOTER" | "BICYCLE" | "VAN";
  deliveryVehicleNumber?: string;
  isOnline?: boolean;
  currentLocation?: {
    type: "Point";
    coordinates: [number, number]; // [longitude, latitude]
  };
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    phoneNumber: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    role: {
      type: String,
      enum: [
        "CUSTOMER",
        "PROVIDER",
        "ADMIN",
        "SHOP_OWNER",
        "SHOP_DELIVERY",
        "INISHA_DELIVERY",
        "TECHNICIAN",
      ],
      required: true,
      default: "CUSTOMER",
      index: true,
    },
    loginId: {
      type: String,
      default: "",
      index: true,
    },
    passwordHash: {
      type: String,
      default: "",
    },
    mustChangePassword: {
      type: Boolean,
      default: false,
    },
    name: {
      type: String,
      default: "",
    },
    email: {
      type: String,
      default: "",
    },
    avatarUrl: {
      type: String,
      default: "",
    },
    dob: {
      type: String,
      default: "",
    },
    age: {
      type: Number,
      default: undefined,
    },
    address: {
      type: String,
      default: "",
      trim: true,
    },
    city: {
      type: String,
      default: "",
      trim: true,
    },
    expoPushTokens: {
      type: [String],
      default: [],
    },
    savedAddresses: [
      {
        id: { type: String, required: true },
        tag: { type: String, enum: ["Home", "Work", "Other"], default: "Home" },
        state: { type: String, default: "" },
        district: { type: String, default: "" },
        block: { type: String, default: "" },
        city: { type: String, default: "Sultanganj" },
        wardNumber: { type: Number },
        mohalla: { type: String, default: "" },
        road: { type: String, default: "" },
        houseNo: { type: String, default: "" },
        street: { type: String, default: "" },
        landmark: { type: String, default: "" },
        pincode: { type: String, default: "" },
        contactName: { type: String, default: "" },
        receiverPhone: { type: String, default: "" },
        formattedAddress: { type: String, required: true },
        latitude: { type: Number },
        longitude: { type: Number },
        isDefault: { type: Boolean, default: false },
      },
    ],
    isVerified: {
      type: Boolean,
      default: true,
    },
    isBlocked: {
      type: Boolean,
      default: false,
    },
    walletBalance: {
      type: Number,
      default: 0,
    },
    kycStatus: {
      type: String,
      default: "APPROVED",
    },
    shopId: {
      type: String,
      default: "",
      index: true,
    },
    assignedPartnerId: {
      type: String,
      default: "",
      index: true,
    },
    deliveryVehicleType: {
      type: String,
      enum: ["BIKE", "SCOOTER", "BICYCLE", "VAN"],
      default: "BIKE",
    },
    deliveryVehicleNumber: {
      type: String,
      default: "",
    },
    isOnline: {
      type: Boolean,
      default: false,
    },
    currentLocation: {
      type: {
        type: String,
        enum: ["Point"],
      },
      coordinates: {
        type: [Number],
        default: undefined,
      },
    },
  },
  { timestamps: true }
);

UserSchema.index({ role: 1, createdAt: -1 });
UserSchema.index({ currentLocation: "2dsphere" }, { sparse: true });

export const User = model<IUser>("User", UserSchema);
