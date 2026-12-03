import { Router, Response } from "express";
import { Notification } from "../models/Notification";
import { AuthenticatedRequest, requireAuth } from "../middleware/auth.middleware";
import { normalizePhoneLast10 } from "../utils/bookingLifecycle";

const router = Router();

/**
 * GET /api/notifications/my
 * Returns persisted notifications belonging strictly to the authenticated user/partner.
 */
router.get("/my", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rawUserId = String(req.user?.id || req.user?.userId || "");
    const partnerId = String(req.user?.assignedPartnerId || "");
    const cleanPhone = normalizePhoneLast10(req.user?.phoneNumber || req.user?.phone || "");
    const role = String(req.user?.role || "CUSTOMER").toUpperCase();
    const isAdmin = role === "ADMIN";

    const idCandidates = Array.from(
      new Set([rawUserId, partnerId, cleanPhone].filter((v) => typeof v === "string" && v.trim().length > 0))
    );

    const filter: any = isAdmin
      ? { recipientRole: "ADMIN" }
      : { recipientId: { $in: idCandidates } };

    if (req.query.kind && ["BOOKING", "ORDER", "SYSTEM"].includes(String(req.query.kind))) {
      filter.kind = String(req.query.kind);
    }

    const notifications = await Notification.find(filter).sort({ createdAt: -1 }).limit(60);
    const unreadCount = await Notification.countDocuments({ ...filter, isRead: false });

    return res.status(200).json({
      success: true,
      unreadCount,
      notifications,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to load notifications" });
  }
});

/**
 * PUT /api/notifications/:id/read
 * Marks a single persisted notification belonging to the caller as read.
 */
router.put("/:id/read", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rawUserId = String(req.user?.id || req.user?.userId || "");
    const partnerId = String(req.user?.assignedPartnerId || "");
    const cleanPhone = normalizePhoneLast10(req.user?.phoneNumber || req.user?.phone || "");
    const isAdmin = req.user?.role === "ADMIN";
    const idCandidates = Array.from(new Set([rawUserId, partnerId, cleanPhone].filter(Boolean)));

    const notif = await Notification.findById(req.params.id);
    if (!notif) {
      return res.status(404).json({ success: false, message: "Notification not found" });
    }
    if (!isAdmin && !idCandidates.includes(notif.recipientId)) {
      return res.status(403).json({ success: false, message: "Forbidden" });
    }

    notif.isRead = true;
    await notif.save();
    return res.status(200).json({ success: true, notification: notif });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to update notification" });
  }
});

export default router;
