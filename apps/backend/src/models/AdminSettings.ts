import { Schema, model, Document } from "mongoose";

export interface ICategoryCommissionRule {
  categoryId: string;
  categoryName: string;
  commissionPercentage: number;
  fixedFee: number;
}

export interface IAdminSettings extends Document {
  companyUpiId: string;
  merchantName: string;
  commissionRate: number;
  convenienceFee: number;
  gstPercentage: number;
  minWithdrawalLimit: number;
  categoryCommissions: ICategoryCommissionRule[];
  supportContact: string;
  supportEmail: string;
  enableAutoDispatch: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const AdminSettingsSchema = new Schema<IAdminSettings>(
  {
    companyUpiId: {
      type: String,
      default: "7352082614-3@ybl",
    },
    merchantName: {
      type: String,
      default: "Inisha City Service",
    },
    commissionRate: {
      type: Number,
      default: 15, // 15% platform commission
    },
    convenienceFee: {
      type: Number,
      default: 29,
    },
    gstPercentage: {
      type: Number,
      default: 18,
    },
    minWithdrawalLimit: {
      type: Number,
      default: 500,
    },
    categoryCommissions: {
      type: [
        {
          categoryId: { type: String, required: true },
          categoryName: { type: String, required: true },
          commissionPercentage: { type: Number, default: 15 },
          fixedFee: { type: Number, default: 0 },
        },
      ],
      default: [],
    },
    supportContact: {
      type: String,
      default: "+91 98765 43210",
    },
    supportEmail: {
      type: String,
      default: "support@inishacityservice.com",
    },
    enableAutoDispatch: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

export const AdminSettings = model<IAdminSettings>(
  "AdminSettings",
  AdminSettingsSchema
);
