import { Expo, ExpoPushMessage } from "expo-server-sdk";
import mongoose from "mongoose";
import { Server } from "socket.io";
import { Notification, INotification, NotificationKind, NotificationRecipientRole } from "../models/Notification";
import { User } from "../models/User";
import { Partner } from "../models/Partner";
import { buildExactPhoneVariants, normalizePhoneLast10 } from "../utils/bookingLifecycle";

const expo = new Expo();

export interface DispatchNotificationInput {
  io?: Server;
  kind: NotificationKind;
  recipientRole: NotificationRecipientRole;
  recipientId: string;
  recipientPhone?: string;
  type: INotification["type"];
  title: string;
  message: string;
  referenceId: string;
  entityId?: string;
  link?: string;
  customerName?: string;
  customerPhone?: string;
  amount?: number;
  socketEvent?: string;
  socketPayload?: Record<string, any>;
}

/**
 * Sends Expo Push Notifications to all registered tokens for a user (non-blocking).
 */
export const sendExpoPushToRecipient = async (params: {
  recipientId?: string;
  recipientPhone?: string;
  title: string;
  body: string;
  data?: Record<string, any>;
}): Promise<void> => {
  try {
    const conditions: any[] = [];
    if (params.recipientId && mongoose.Types.ObjectId.isValid(params.recipientId)) {
      conditions.push({ _id: new mongoose.Types.ObjectId(params.recipientId) });
    }
    if (params.recipientId) {
      conditions.push({ assignedPartnerId: params.recipientId });
    }
    const phoneVariants = buildExactPhoneVariants(params.recipientPhone || "");
    if (phoneVariants.length > 0) {
      conditions.push({ phoneNumber: { $in: phoneVariants } });
    }
    if (conditions.length === 0) return;

    const cleanPhone10 = normalizePhoneLast10(params.recipientPhone || "");
    const partnerConditions: any[] = [];
    if (params.recipientId) {
      partnerConditions.push({ partnerId: params.recipientId });
      if (mongoose.Types.ObjectId.isValid(params.recipientId)) {
        partnerConditions.push({ _id: new mongoose.Types.ObjectId(params.recipientId) });
      }
    }
    if (cleanPhone10.length === 10) {
      partnerConditions.push({ phone: cleanPhone10 });
    }

    const [users, partners] = await Promise.all([
      User.find({ $or: conditions }).select("expoPushTokens").lean<any[]>(),
      partnerConditions.length > 0
        ? Partner.find({ isDeleted: { $ne: true }, $or: partnerConditions }).select("expoPushTokens").lean<any[]>()
        : Promise.resolve([]),
    ]);
    const tokens = Array.from(
      new Set(
        [...users, ...partners]
          .flatMap((u) => (Array.isArray(u.expoPushTokens) ? u.expoPushTokens : []))
          .filter((t): t is string => typeof t === "string" && Expo.isExpoPushToken(t))
      )
    );

    if (tokens.length === 0) return;

    const messages: ExpoPushMessage[] = tokens.map((to) => ({
      to,
      sound: "default",
      priority: "high",
      channelId: "dispatch-offers",
      title: params.title,
      body: params.body,
      data: params.data || {},
    }));

    const invalidTokens: string[] = [];
    const chunks = expo.chunkPushNotifications(messages);
    for (const chunk of chunks) {
      try {
        const tickets = await expo.sendPushNotificationsAsync(chunk);
        tickets.forEach((ticket: any, idx: number) => {
          if (ticket?.status === "error") {
            console.warn(
              `[PushService] Expo push error for ${params.recipientId || params.recipientPhone || "recipient"}:`,
              ticket?.details?.error || ticket?.message
            );
            if (
              ticket?.details?.error === "DeviceNotRegistered" ||
              ticket?.details?.error === "InvalidCredentials"
            ) {
              const badToken = String(chunk[idx]?.to || "");
              if (badToken) invalidTokens.push(badToken);
            }
          }
        });
      } catch {
        // Non-fatal push error
      }
    }

    if (invalidTokens.length > 0) {
      await Promise.all([
        User.updateMany({ expoPushTokens: { $in: invalidTokens } }, { $pull: { expoPushTokens: { $in: invalidTokens } } }).catch(() => {}),
        Partner.updateMany({ expoPushTokens: { $in: invalidTokens } }, { $pull: { expoPushTokens: { $in: invalidTokens } } }).catch(() => {}),
      ]);
    }
  } catch (err) {
    console.warn("[PushService] non-fatal dispatch warning:", err);
  }
};

/**
 * Persists a Notification document, emits exclusively to the target Socket.io room,
 * and dispatches Expo Push Notifications for Customer/Partner recipients.
 */
export const dispatchNotification = async (input: DispatchNotificationInput): Promise<void> => {
  try {
    const doc = await Notification.create({
      kind: input.kind,
      recipientRole: input.recipientRole,
      recipientId: input.recipientId,
      type: input.type,
      title: input.title,
      message: input.message,
      referenceId: input.referenceId,
      entityId: input.entityId || "",
      link: input.link || "",
      customerName: input.customerName || "Customer",
      customerPhone: input.customerPhone || "",
      amount: Number(input.amount || 0),
      isRead: false,
    }).catch((err) => {
      console.warn("[Notification] failed to persist notification:", err?.message || err);
      return null;
    });

    if (input.io) {
      const payload = {
        id: doc?._id?.toString() || input.entityId || input.referenceId,
        kind: input.kind,
        type: input.type,
        title: input.title,
        message: input.message,
        referenceId: input.referenceId,
        entityId: input.entityId,
        link: input.link,
        customerName: input.customerName,
        customerPhone: input.customerPhone,
        amount: input.amount || 0,
        timestamp: Date.now(),
        ...(input.socketPayload || {}),
      };

      if (input.recipientRole === "ADMIN") {
        input.io.to("admins").emit(input.socketEvent || "admin:notification", payload);
        if (input.socketEvent && input.socketEvent !== "admin:notification") {
          input.io.to("admins").emit("admin:notification", payload);
        }
      } else if (input.recipientRole === "CUSTOMER") {
        const custRooms = new Set<string>([`user:${input.recipientId}`]);
        const custPhone = normalizePhoneLast10(input.recipientPhone || "");
        if (custPhone) custRooms.add(`user:${custPhone}`);
        input.io
          .to(Array.from(custRooms))
          .emit(input.socketEvent || "customer:notification", payload);
      } else if (input.recipientRole === "PARTNER") {
        const partnerRooms = new Set<string>([`partner:${input.recipientId}`]);
        const partPhone = normalizePhoneLast10(input.recipientPhone || "");
        if (partPhone) partnerRooms.add(`partner:${partPhone}`);
        input.io
          .to(Array.from(partnerRooms))
          .emit(input.socketEvent || "partner:notification", payload);
      }
    }

    if (input.recipientRole === "CUSTOMER" || input.recipientRole === "PARTNER") {
      await sendExpoPushToRecipient({
        recipientId: input.recipientId,
        recipientPhone: input.recipientPhone,
        title: input.title,
        body: input.message,
        data: {
          kind: input.kind,
          referenceId: input.referenceId,
          entityId: input.entityId,
          link: input.link,
        },
      });
    }
  } catch (err) {
    console.warn("[NotificationService] dispatch warning:", err);
  }
};
