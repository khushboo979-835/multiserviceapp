import { Schema, model, Document } from "mongoose";

export type DisputeStatus =
  | "OPEN"
  | "UNDER_REVIEW"
  | "RESOLVED_REFUNDED"
  | "RESOLVED_NO_REFUND"
  | "REJECTED";

export interface IDispute extends Document {
  disputeId: string;
  bookingId: string;
  referenceKind: "BOOKING" | "ORDER";
  customerUserId?: string;
  customerName: string;
  customerPhone?: string;
  serviceTitle: string;
  partnerId?: string;
  partnerName?: string;
  amount: number;
  reason: string;
  customerComment: string;
  status: DisputeStatus;
  refundAmount: number;
  adminNotes?: string;
  resolvedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const DisputeSchema = new Schema<IDispute>(
  {
    disputeId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    bookingId: {
      type: String,
      required: true,
      index: true,
    },
    referenceKind: {
      type: String,
      enum: ["BOOKING", "ORDER"],
      default: "BOOKING",
    },
    customerUserId: { type: String },
    customerName: { type: String, required: true },
    customerPhone: { type: String },
    serviceTitle: { type: String, default: "Service / Order" },
    partnerId: { type: String },
    partnerName: { type: String },
    amount: { type: Number, default: 0 },
    reason: { type: String, required: true },
    customerComment: { type: String, default: "" },
    status: {
      type: String,
      enum: ["OPEN", "UNDER_REVIEW", "RESOLVED_REFUNDED", "RESOLVED_NO_REFUND", "REJECTED"],
      default: "OPEN",
      index: true,
    },
    refundAmount: { type: Number, default: 0 },
    adminNotes: { type: String, default: "" },
    resolvedAt: { type: Date },
  },
  { timestamps: true }
);

export const Dispute = model<IDispute>("Dispute", DisputeSchema);
