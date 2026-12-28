import { Schema, model, Document } from "mongoose";

export interface IServiceWard {
  number: number;
  name?: string;
  mohallas: string[];
}

export interface IServiceArea extends Document {
  areaId: string;
  state: string;
  district: string;
  block: string;
  city: string;
  pincodes: string[];
  wards: IServiceWard[];
  centerLat: number;
  centerLng: number;
  radiusKm: number;
  isActive: boolean;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const ServiceWardSchema = new Schema<IServiceWard>(
  {
    number: { type: Number, required: true, min: 1 },
    name: { type: String, default: "", trim: true },
    mohallas: { type: [String], default: [] },
  },
  { _id: false }
);

const ServiceAreaSchema = new Schema<IServiceArea>(
  {
    areaId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
    },
    state: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    district: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    block: {
      type: String,
      required: true,
      trim: true,
    },
    city: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    pincodes: {
      type: [String],
      default: [],
      index: true,
    },
    wards: {
      type: [ServiceWardSchema],
      default: [],
    },
    centerLat: {
      type: Number,
      required: true,
    },
    centerLng: {
      type: Number,
      required: true,
    },
    radiusKm: {
      type: Number,
      default: 10,
      min: 0.5,
      max: 100,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    notes: {
      type: String,
      default: "",
      trim: true,
    },
  },
  { timestamps: true }
);

ServiceAreaSchema.index({ state: 1, district: 1, block: 1, city: 1 });

export const ServiceArea = model<IServiceArea>("ServiceArea", ServiceAreaSchema);
