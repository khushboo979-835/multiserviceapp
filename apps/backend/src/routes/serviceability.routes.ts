import { Router, Request, Response } from "express";
import { ServiceArea } from "../models/ServiceArea";
import { SULTANGANJ_SERVICE_AREA_SEED } from "../data/sultanganjServiceArea";
import { checkServiceability } from "../services/serviceability.service";
import { requireAuth, requireRole } from "../middleware/auth.middleware";

const requireAdmin = [requireAuth, requireRole("ADMIN")];

const router = Router();

/**
 * POST /api/serviceability/check
 * Body: { lat, lng } | { pincode } | { state, district, block, city, wardNumber }
 */
router.post("/check", async (req: Request, res: Response) => {
  try {
    const result = await checkServiceability(req.body || {});
    return res.status(200).json({
      success: true,
      serviceable: result.serviceable,
      area: result.area,
      message: result.message,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      serviceable: false,
      area: null,
      message: error?.message || "Failed to verify serviceability.",
    });
  }
});

/**
 * GET /api/serviceability/areas
 * Public list of active serviceable areas & ward/mohalla hierarchy for structured address form.
 */
router.get("/areas", async (_req: Request, res: Response) => {
  try {
    const areas = await ServiceArea.find({ isActive: true })
      .sort({ state: 1, district: 1, city: 1 })
      .select("-__v")
      .lean();
    return res.status(200).json({
      success: true,
      count: areas.length,
      areas,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || "Unable to fetch service areas.",
    });
  }
});

/**
 * Admin CRUD: GET /api/serviceability/admin/areas
 */
router.get("/admin/areas", requireAdmin, async (_req: Request, res: Response) => {
  try {
    const areas = await ServiceArea.find({})
      .sort({ createdAt: -1 })
      .select("-__v")
      .lean();
    return res.status(200).json({
      success: true,
      count: areas.length,
      areas,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || "Unable to list service areas.",
    });
  }
});

/**
 * Admin CRUD: POST /api/serviceability/admin/areas
 */
router.post("/admin/areas", requireAdmin, async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const state = String(body.state || "").trim();
    const district = String(body.district || "").trim();
    const block = String(body.block || "").trim();
    const city = String(body.city || "").trim();
    const centerLat = Number(body.centerLat);
    const centerLng = Number(body.centerLng);
    const radiusKm = Number(body.radiusKm || 10);

    if (!state || !district || !block || !city) {
      return res.status(400).json({
        success: false,
        message: "State, district, block, and city are required.",
      });
    }
    if (!Number.isFinite(centerLat) || !Number.isFinite(centerLng) || (centerLat === 0 && centerLng === 0)) {
      return res.status(400).json({
        success: false,
        message: "Valid centerLat and centerLng are required.",
      });
    }

    const pincodes = Array.isArray(body.pincodes)
      ? body.pincodes.map((p: any) => String(p || "").trim()).filter(Boolean)
      : String(body.pincodes || "")
          .split(",")
          .map((p) => p.trim())
          .filter(Boolean);

    const wards = Array.isArray(body.wards)
      ? body.wards
          .map((w: any) => ({
            number: Number(w.number),
            name: String(w.name || `Ward ${w.number}`).trim(),
            mohallas: Array.isArray(w.mohallas)
              ? w.mohallas.map((m: any) => String(m || "").trim()).filter(Boolean)
              : [],
          }))
          .filter((w: any) => Number.isInteger(w.number) && w.number > 0)
      : [];

    const areaId =
      String(body.areaId || "").trim() ||
      `area_${city.toLowerCase().replace(/[^a-z0-9]+/g, "_")}_${Date.now().toString(36)}`;

    const area = await ServiceArea.create({
      areaId,
      state,
      district,
      block,
      city,
      pincodes,
      wards,
      centerLat,
      centerLng,
      radiusKm: Number.isFinite(radiusKm) && radiusKm > 0 ? radiusKm : 10,
      isActive: body.isActive !== false,
      notes: String(body.notes || "").trim(),
    });

    return res.status(201).json({ success: true, area });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || "Failed to create service area.",
    });
  }
});

/**
 * Admin CRUD: PUT /api/serviceability/admin/areas/:areaId
 */
router.put("/admin/areas/:areaId", requireAdmin, async (req: Request, res: Response) => {
  try {
    const { areaId } = req.params;
    const body = { ...(req.body || {}) };
    delete body._id;
    delete body.areaId;

    if (typeof body.pincodes === "string") {
      body.pincodes = body.pincodes
        .split(",")
        .map((p: string) => p.trim())
        .filter(Boolean);
    }

    const updated = await ServiceArea.findOneAndUpdate(
      { areaId },
      { $set: body },
      { new: true }
    );
    if (!updated) {
      return res.status(404).json({ success: false, message: "Service area not found." });
    }
    return res.status(200).json({ success: true, area: updated });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || "Failed to update service area.",
    });
  }
});

/**
 * Admin CRUD: DELETE /api/serviceability/admin/areas/:areaId
 */
router.delete("/admin/areas/:areaId", requireAdmin, async (req: Request, res: Response) => {
  try {
    const { areaId } = req.params;
    const deleted = await ServiceArea.findOneAndDelete({ areaId });
    if (!deleted) {
      return res.status(404).json({ success: false, message: "Service area not found." });
    }
    return res.status(200).json({ success: true, message: "Service area deleted." });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || "Failed to delete service area.",
    });
  }
});

/**
 * Admin Idempotent Seed Trigger: POST /api/serviceability/admin/seed-sultanganj
 */
router.post("/admin/seed-sultanganj", requireAdmin, async (_req: Request, res: Response) => {
  try {
    const area = await ServiceArea.findOneAndUpdate(
      { areaId: SULTANGANJ_SERVICE_AREA_SEED.areaId },
      { $set: SULTANGANJ_SERVICE_AREA_SEED },
      { upsert: true, new: true }
    );
    return res.status(200).json({ success: true, area });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error?.message || "Failed to seed Sultanganj wards.",
    });
  }
});

export default router;
