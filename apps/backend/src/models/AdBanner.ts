import mongoose, { Document, Schema } from "mongoose";

export type AdTargetType = "category" | "shop" | "product" | "external_url";
export type AdPlacement = "home_middle" | "home_bottom" | "explore_top";

export interface IAdBanner extends Document {
  title: string;
  subtitle?: string;
  imageUrl: string;
  ctaText: string;
  targetType: AdTargetType;
  targetValue: string;
  placement: AdPlacement;
  isActive: boolean;
  priority: number;
  createdAt: Date;
  updatedAt: Date;
}

const AdBannerSchema = new Schema<IAdBanner>(
  {
    title: { type: String, required: true, trim: true },
    subtitle: { type: String, default: "", trim: true },
    imageUrl: { type: String, required: true, trim: true },
    ctaText: { type: String, default: "Explore Now", trim: true },
    targetType: {
      type: String,
      enum: ["category", "shop", "product", "external_url"],
      default: "category",
    },
    targetValue: { type: String, default: "", trim: true },
    placement: {
      type: String,
      enum: ["home_middle", "home_bottom", "explore_top"],
      default: "home_middle",
    },
    isActive: { type: Boolean, default: true },
    priority: { type: Number, default: 1 },
  },
  { timestamps: true }
);

export const AdBannerModel =
  mongoose.models.AdBanner || mongoose.model<IAdBanner>("AdBanner", AdBannerSchema);
