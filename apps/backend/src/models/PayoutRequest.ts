import mongoose, { Schema, Document } from "mongoose";

export interface IPayoutRequest extends Document {
  requestId: string;
  recipientRole: "PROVIDER" | "RIDER" | "SHOP_OWNER";
  recipientId: string;
  userId: string;
  name: string;
  phone: string;
  amount: number;
  bankDetails?: {
    accountNumber?: string;
    ifscCode?: string;
    upiId?: string;
    bankName?: string;
  };
  status: "PENDING" | "APPROVED" | "PAID" | "REJECTED";
  note?: string;
  processedAt?: Date;
  processedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

const PayoutRequestSchema = new Schema<IPayoutRequest>(
  {
    requestId: { type: String, required: true, unique: true, index: true },
    recipientRole: {
      type: String,
      enum: ["PROVIDER", "RIDER", "SHOP_OWNER"],
      required: true,
      index: true,
    },
    recipientId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    phone: { type: String, default: "" },
    amount: { type: Number, required: true, min: 1 },
    bankDetails: {
      accountNumber: { type: String, default: "" },
      ifscCode: { type: String, default: "" },
      upiId: { type: String, default: "" },
      bankName: { type: String, default: "" },
    },
    status: {
      type: String,
      enum: ["PENDING", "APPROVED", "PAID", "REJECTED"],
      default: "PENDING",
      index: true,
    },
    note: { type: String, default: "" },
    processedAt: { type: Date },
    processedBy: { type: String, default: "" },
  },
  { timestamps: true }
);

export const PayoutRequest = mongoose.model<IPayoutRequest>(
  "PayoutRequest",
  PayoutRequestSchema
);
