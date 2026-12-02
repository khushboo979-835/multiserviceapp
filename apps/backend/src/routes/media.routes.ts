import crypto from "crypto";
import { Router, Request, Response } from "express";
import mongoose from "mongoose";
import { requireAdmin } from "../middleware/adminAuth";
import cloudinary, { deleteCloudinaryAsset } from "../services/cloudinary.service";
import { BannerModel } from "../models/Banner";
import Product from "../models/Product";
import { CategoryModel } from "../models/Category";
import { AdBannerModel } from "../models/AdBanner";

const router = Router();

/**
 * Serves inline data:image/... strings stored in MongoDB as fast cacheable binary HTTP images.
 */
router.get("/inline/:kind/:id", async (req: Request, res: Response) => {
  try {
    const { kind, id } = req.params;
    const { idx, sub } = req.query;
    const isObjectId = mongoose.Types.ObjectId.isValid(id);

    let rawImage = "";
    if (kind === "banners" && isObjectId) {
      const doc = await BannerModel.findById(id).select("imageUrl").lean<any>();
      rawImage = doc?.imageUrl || "";
    } else if (kind === "ads" && isObjectId) {
      const doc = await AdBannerModel.findById(id).select("imageUrl").lean<any>();
      rawImage = doc?.imageUrl || "";
    } else if (kind === "products") {
      const filter = isObjectId ? { _id: id } : { id };
      if (idx !== undefined) {
        const indexNum = Math.max(0, Number(idx) || 0);
        const doc: any = await Product.findOne(filter, { images: { $slice: [indexNum, 1] }, imageUrl: 1 }).lean<any>();
        rawImage = doc?.images?.[0] || doc?.imageUrl || "";
      } else {
        const doc = await Product.findOne(filter).select("imageUrl").lean<any>();
        rawImage = doc?.imageUrl || "";
      }
    } else if (kind === "categories") {
      const filter = isObjectId ? { _id: id } : { categoryId: id };
      const doc: any = await CategoryModel.findOne(filter).select("imageUrl subcategories").lean<any>();
      if (sub && Array.isArray(doc?.subcategories)) {
        const subDoc = doc.subcategories.find((s: any) => String(s.id) === String(sub));
        rawImage = subDoc?.imageUrl || "";
      } else {
        rawImage = doc?.imageUrl || "";
      }
    }

    if (!rawImage) {
      return res.status(404).json({ success: false, message: "Image not found" });
    }
    if (/^https?:\/\//i.test(rawImage)) {
      return res.redirect(302, rawImage);
    }

    const match = rawImage.match(/^data:([^;]+);base64,(.+)$/s);
    if (!match) {
      return res.status(404).json({ success: false, message: "Unsupported image format" });
    }

    const mimeType = match[1] || "image/jpeg";
    const buffer = Buffer.from(match[2], "base64");
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.contentType(mimeType);
    return res.status(200).send(buffer);
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to load image" });
  }
});

const cloudName = process.env.CLOUDINARY_CLOUD_NAME || "";
const apiKey = process.env.CLOUDINARY_API_KEY || "";
const apiSecret = process.env.CLOUDINARY_API_SECRET || "";
const uploadPreset = process.env.CLOUDINARY_UPLOAD_PRESET || "inisha_preset";

// Generate signature for signed Cloudinary uploads
router.post("/cloudinary-signature", requireAdmin, (_req: Request, res: Response) => {
  const timestamp = Math.floor(Date.now() / 1000);
  const params: Record<string, string | number> = {
    folder: "inisha/catalog",
    timestamp,
  };

  const signatureInput = Object.entries(params)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");

  const signature = crypto.createHmac("sha1", apiSecret).update(signatureInput).digest("hex");

  return res.status(200).json({
    success: true,
    configured: true,
    cloudName,
    apiKey,
    uploadPreset,
    timestamp,
    folder: params.folder,
    signature,
  });
});

// Direct backend Cloudinary upload
router.post("/upload", requireAdmin, async (req: Request, res: Response) => {
  try {
    const { image, name } = req.body;
    if (!image) {
      return res.status(400).json({ success: false, message: "No image payload provided" });
    }

    const uploadResult = await cloudinary.uploader.upload(image, {
      folder: "inisha/catalog",
      resource_type: "image",
    });

    return res.status(200).json({
      success: true,
      url: uploadResult.secure_url,
      publicId: uploadResult.public_id,
      name: name || "uploaded_image",
    });
  } catch (error: any) {
    console.error("Direct Cloudinary upload error:", error);
    // Fallback: return payload
    return res.status(200).json({
      success: true,
      url: req.body.image,
      name: req.body.name || "uploaded_image",
    });
  }
});

// Delete specific Cloudinary asset
router.delete("/cloudinary-asset", requireAdmin, async (req: Request, res: Response) => {
  try {
    const { url, publicId } = req.body;
    const target = publicId || url;
    if (!target) {
      return res.status(400).json({ success: false, message: "Asset URL or Public ID is required" });
    }

    const ok = await deleteCloudinaryAsset(target);
    return res.status(200).json({ success: true, deleted: ok });
  } catch (error: any) {
    console.warn("Error deleting Cloudinary asset:", error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

export default router;