import { Schema, model, Document } from "mongoose";

export interface INotification extends Document {
  type: "NEW_ORDER" | "NEW_BOOKING" | "STATUS_UPDATE" | "ORDER_CANCELLED" | "BOOKING_CANCELLED" | "SYSTEM";
  referenceId: string; // Order Number or Booking ID
  customerName: string;
  customerPhone?: string;
  amount: number;
  message?: string;
  isRead: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const NotificationSchema = new Schema<INotification>(
  {
    type: {
      type: String,
      enum: ["NEW_ORDER", "NEW_BOOKING", "STATUS_UPDATE", "ORDER_CANCELLED", "BOOKING_CANCELLED", "SYSTEM"],
      required: true,
      default: "NEW_ORDER",
    },
    referenceId: {
      type: String,
      required: true,
      index: true,
    },
    customerName: {
      type: String,
      required: true,
      default: "Customer",
    },
    customerPhone: {
      type: String,
      default: "",
    },
    amount: {
      type: Number,
      required: true,
      default: 0,
    },
    message: {
      type: String,
      default: "",
    },
    isRead: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

export const Notification = model<INotification>("Notification", NotificationSchema);
export default Notification;
