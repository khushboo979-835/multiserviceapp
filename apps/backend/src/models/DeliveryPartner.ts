import mongoose, { Schema, Document } from "mongoose";
import crypto from "crypto";

function hashDeliveryPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.pbkdf2Sync(plain, salt, 1000, 64, "sha512").toString("hex");
  return `${salt}:${hash}`;
}

function verifyDeliveryPassword(plain: string, stored: string): boolean {
  if (!stored) return false;
  const parts = stored.split(":");
  if (parts.length !== 2) {
    return plain === stored;
  }
  const [salt, originalHash] = parts;
  const testHash = crypto.pbkdf2Sync(plain, salt, 1000, 64, "sha512").toString("hex");
  return testHash === originalHash;
}

export type VehicleType =
  | "Bike"
  | "Scooter"
  | "Van"
  | "Bicycle"
  | "Motorcycle"
  | "Auto"
  | "BIKE"
  | "SCOOTER"
  | "VAN"
  | "BICYCLE"
  | "MOTORCYCLE";

export interface IDeliveryPartner extends Document {
  partnerId: string;
  name: string;
  phone: string;
  email: string;
  password: string;
  vehicleType: VehicleType;
  vehicleNumber: string;
  licenseNumber: string;
  aadhaarNumber: string;
  profilePhoto: string;
  isAvailable: boolean;
  isVerified: boolean;
  isBlocked?: boolean;
  mustChangePassword?: boolean;
  role: string;
  currentLocation?: {
    type: "Point";
    coordinates: [number, number]; // [lng, lat]
  };
  walletBalance: number;
  totalDeliveries: number;
  rating: number;
  comparePassword(candidate: string): Promise<boolean>;
  createdAt: Date;
  updatedAt: Date;
}

const DeliveryPartnerSchema = new Schema<IDeliveryPartner>(
  {
    partnerId: {
      type: String,
      required: true,
      unique: true,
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
    },
    email: {
      type: String,
      default: "",
      trim: true,
      lowercase: true,
    },
    password: {
      type: String,
      required: true,
    },
    vehicleType: {
      type: String,
      enum: [
        "Bike",
        "Scooter",
        "Van",
        "Bicycle",
        "Motorcycle",
        "Auto",
        "BIKE",
        "SCOOTER",
        "VAN",
        "BICYCLE",
        "MOTORCYCLE",
      ],
      default: "Bike",
      set: (val: string) => {
        if (!val) return "Bike";
        const upper = String(val).trim().toUpperCase();
        if (upper === "BIKE" || upper === "MOTORCYCLE") return "Bike";
        if (upper === "SCOOTER") return "Scooter";
        if (upper === "VAN") return "Van";
        if (upper === "BICYCLE") return "Bicycle";
        if (upper === "AUTO") return "Auto";
        return val.charAt(0).toUpperCase() + val.slice(1);
      },
    },
    vehicleNumber: {
      type: String,
      required: [true, "Vehicle registration number is required"],
      trim: true,
      uppercase: true,
      validate: {
        validator: function (v: string) {
          if (!v) return false;
          const clean = v.trim().toUpperCase();
          if (clean.includes("XX-0000") || clean.includes("XX0000") || clean === "BR-01-XX-0000") {
            return false;
          }
          return clean.length >= 6;
        },
        message: "Invalid vehicle registration number. Placeholder XX-0000 is not allowed.",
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
    profilePhoto: {
      type: String,
      default: "",
    },
    isAvailable: {
      type: Boolean,
      default: true,
      index: true,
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
    mustChangePassword: {
      type: Boolean,
      default: true,
    },
    role: {
      type: String,
      default: "delivery",
      index: true,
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
      updatedAt: {
        type: Date,
      },
    },
    walletBalance: {
      type: Number,
      default: 0,
    },
    totalDeliveries: {
      type: Number,
      default: 0,
    },
    rating: {
      type: Number,
      default: 5.0,
    },
  },
  { timestamps: true }
);

// Hash password before saving using built-in Node crypto (PBKDF2-SHA512), skipping if already hashed
DeliveryPartnerSchema.pre("save", function (next) {
  if (!this.isModified("password")) return next();
  if (typeof this.password === "string" && this.password.includes(":") && this.password.length > 60) {
    return next();
  }
  try {
    this.password = hashDeliveryPassword(this.password);
    next();
  } catch (err: any) {
    next(err);
  }
});

DeliveryPartnerSchema.methods.comparePassword = async function (candidate: string): Promise<boolean> {
  return verifyDeliveryPassword(candidate, this.password);
};

DeliveryPartnerSchema.index({ currentLocation: "2dsphere" }, { sparse: true });

export const DeliveryPartner = mongoose.model<IDeliveryPartner>(
  "DeliveryPartner",
  DeliveryPartnerSchema
);

export default DeliveryPartner;
