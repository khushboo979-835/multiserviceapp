import { Router, Request, Response } from "express";
import { AdBannerModel } from "../models/AdBanner";
import { requireAdmin } from "../middleware/adminAuth";
import { compactImageExpr, getPublicBaseUrl } from "../utils/inlineMediaProxy";

const router = Router();

const emitAdUpdate = (req: Request, action: string, id?: string) => {
  const io = req.app.get("io");
  if (io) {
    const event = { action, id, timestamp: Date.now() };
    io.emit("ads:updated", event);
    io.emit("catalog_updated", { type: `AD_${action}`, id, timestamp: event.timestamp });
  }
};

// Public route: GET /api/ads?active=true&placement=home_middle
router.get("/", async (req: Request, res: Response) => {
  try {
    const { active, placement } = req.query;
    const filter: any = {};
    if (active === "true") filter.isActive = true;
    else if (active === "false") filter.isActive = false;
    else filter.isActive = true;

    if (placement && ["home_middle", "home_bottom", "explore_top"].includes(String(placement))) {
      filter.placement = String(placement);
    }

    const baseUrl = getPublicBaseUrl(req);
    const ads = await AdBannerModel.aggregate([
      { $match: filter },
      { $addFields: { imageUrl: compactImageExpr("$imageUrl", baseUrl, "ads") } },
      { $sort: { priority: 1, createdAt: -1 } },
    ]);

    return res.status(200).json({ success: true, ads });
  } catch (err: any) {
    return res.status(200).json({ success: true, ads: [], message: err?.message });
  }
});

// Admin route: GET /api/ads/admin
router.get("/admin", requireAdmin, async (_req: Request, res: Response) => {
  try {
    const ads = await AdBannerModel.find().sort({ priority: 1, createdAt: -1 }).lean();
    return res.status(200).json({ success: true, ads });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err?.message || "Unable to fetch ads" });
  }
});

// Admin route: POST /api/ads
router.post("/", requireAdmin, async (req: Request, res: Response) => {
  try {
    const { title, subtitle, imageUrl, ctaText, targetType, targetValue, placement, isActive, priority } = req.body;
    if (!title || !imageUrl) {
      return res.status(400).json({ success: false, message: "Title and imageUrl are required" });
    }
    const ad = await AdBannerModel.create({
      title: String(title).trim(),
      subtitle: subtitle ? String(subtitle).trim() : "",
      imageUrl: String(imageUrl).trim(),
      ctaText: ctaText ? String(ctaText).trim() : "Explore Now",
      targetType: targetType || "category",
      targetValue: targetValue ? String(targetValue).trim() : "",
      placement: placement || "home_middle",
      isActive: isActive !== false,
      priority: Number(priority) || 1,
    });
    emitAdUpdate(req, "CREATED", String(ad._id));
    return res.status(201).json({ success: true, ad });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err?.message || "Unable to create ad" });
  }
});

// Admin route: PUT /api/ads/:id
router.put("/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const ad = await AdBannerModel.findByIdAndUpdate(
      req.params.id,
      { $set: req.body },
      { new: true }
    );
    if (!ad) {
      return res.status(404).json({ success: false, message: "Ad banner not found" });
    }
    emitAdUpdate(req, "UPDATED", String(ad._id));
    return res.status(200).json({ success: true, ad });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err?.message || "Unable to update ad" });
  }
});

// Admin route: DELETE /api/ads/:id
router.delete("/:id", requireAdmin, async (req: Request, res: Response) => {
  try {
    const ad = await AdBannerModel.findByIdAndDelete(req.params.id);
    if (!ad) {
      return res.status(404).json({ success: false, message: "Ad banner not found" });
    }
    emitAdUpdate(req, "DELETED", String(req.params.id));
    return res.status(200).json({ success: true, message: "Ad banner removed" });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err?.message || "Unable to delete ad" });
  }
});

export default router;
