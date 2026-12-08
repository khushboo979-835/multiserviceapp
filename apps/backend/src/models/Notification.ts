import { Schema, model, Document } from "mongoose";

export type NotificationKind = "BOOKING" | "ORDER" | "SYSTEM";
export type NotificationRecipientRole = "ADMIN" | "CUSTOMER" | "PARTNER";

export interface INotification extends Document {
  kind: NotificationKind;
  recipientRole: NotificationRecipientRole;
  recipientId: string;
  type:
    | "NEW_ORDER"
    | "NEW_BOOKING"
    | "BOOKING_APPROVED"
    | "BOOKING_ASSIGNED"
    | "BOOKING_ACCEPTED"
    | "BOOKING_STATUS"
    | "BOOKING_COMPLETED"
    | "BOOKING_CANCELLED"
    | "ORDER_APPROVED"
    | "ORDER_ACCEPTED"
    | "ORDER_SHOP_REJECTED"
    | "ORDER_RIDER_DECLINED"
    | "ORDER_ASSIGNED"
    | "ORDER_STATUS"
    | "ORDER_DELIVERED"
    | "ORDER_CANCELLED"
    | "PAYOUT_REQUEST"
    | "STATUS_UPDATE"
    | "SYSTEM";
  title: string;
  referenceId: string;
  entityId?: string;
  link?: string;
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
    kind: {
      type: String,
      enum: ["BOOKING", "ORDER", "SYSTEM"],
      required: true,
      default: "BOOKING",
      index: true,
    },
    recipientRole: {
      type: String,
      enum: ["ADMIN", "CUSTOMER", "PARTNER"],
      required: true,
      default: "ADMIN",
      index: true,
    },
    recipientId: {
      type: String,
      required: true,
      default: "admin",
      index: true,
    },
    type: {
      type: String,
      enum: [
        "NEW_ORDER",
        "NEW_BOOKING",
        "BOOKING_APPROVED",
        "BOOKING_ASSIGNED",
        "BOOKING_ACCEPTED",
        "BOOKING_STATUS",
        "BOOKING_COMPLETED",
        "BOOKING_CANCELLED",
        "ORDER_APPROVED",
        "ORDER_ACCEPTED",
        "ORDER_SHOP_REJECTED",
        "ORDER_RIDER_DECLINED",
        "ORDER_ASSIGNED",
        "ORDER_STATUS",
        "ORDER_DELIVERED",
        "ORDER_CANCELLED",
        "PAYOUT_REQUEST",
        "STATUS_UPDATE",
        "SYSTEM",
      ],
      required: true,
      default: "NEW_BOOKING",
    },
    title: {
      type: String,
      default: "Notification",
    },
    referenceId: {
      type: String,
      required: true,
      index: true,
    },
    entityId: {
      type: String,
      default: "",
    },
    link: {
      type: String,
      default: "",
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

NotificationSchema.index({ recipientRole: 1, kind: 1, createdAt: -1 });
NotificationSchema.index({ recipientId: 1, isRead: 1, createdAt: -1 });

export const Notification = model<INotification>("Notification", NotificationSchema);
export default Notification;
