import { Request } from "express";

const DEFAULT_PUBLIC_ORIGIN = "https://multiserviceapp-4pdw.onrender.com";

/**
 * Resolves the externally reachable origin for the current API request.
 */
export const getPublicBaseUrl = (req: Request): string => {
  const forwardedProto = String(req.headers["x-forwarded-proto"] || "")
    .split(",")[0]
    .trim();
  const host = req.get("host") || "multiserviceapp-4pdw.onrender.com";
  const proto =
    forwardedProto ||
    (host.includes("onrender.com") || req.secure ? "https" : req.protocol || "https");
  return host ? `${proto}://${host}` : DEFAULT_PUBLIC_ORIGIN;
};

/**
 * MongoDB aggregation expression that rewrites oversized inline data URIs (>4 KB)
 * into fast cacheable /api/media/inline/... URLs directly in the database pipeline.
 */
export const compactImageExpr = (
  fieldPath: string,
  baseUrl: string,
  kind: "banners" | "products" | "categories" | "ads" | "services",
  querySuffix = ""
) => ({
  $let: {
    vars: { val: { $ifNull: [fieldPath, ""] } },
    in: {
      $cond: [
        {
          $and: [
            { $eq: [{ $type: "$$val" }, "string"] },
            { $gt: [{ $strLenCP: "$$val" }, 4096] },
            { $eq: [{ $substrCP: ["$$val", 0, 5] }, "data:"] },
          ],
        },
        {
          $concat: [
            baseUrl,
            "/api/media/inline/",
            kind,
            "/",
            { $toString: "$_id" },
            querySuffix,
          ],
        },
        "$$val",
      ],
    },
  },
});

/**
 * MongoDB aggregation expression for rewriting Product.images array items.
 */
export const compactImagesArrayExpr = (baseUrl: string) => ({
  $map: {
    input: { $range: [0, { $size: { $ifNull: ["$images", []] } }] },
    as: "idx",
    in: {
      $let: {
        vars: { item: { $arrayElemAt: ["$images", "$$idx"] } },
        in: {
          $cond: [
            {
              $and: [
                { $eq: [{ $type: "$$item" }, "string"] },
                { $gt: [{ $strLenCP: "$$item" }, 4096] },
                { $eq: [{ $substrCP: ["$$item", 0, 5] }, "data:"] },
              ],
            },
            {
              $concat: [
                baseUrl,
                "/api/media/inline/products/",
                { $toString: "$_id" },
                "?idx=",
                { $toString: "$$idx" },
              ],
            },
            "$$item",
          ],
        },
      },
    },
  },
});

/**
 * MongoDB aggregation expression for rewriting Category.subcategories[].imageUrl items.
 */
export const compactSubcategoriesExpr = (baseUrl: string) => ({
  $map: {
    input: { $ifNull: ["$subcategories", []] },
    as: "sub",
    in: {
      $mergeObjects: [
        "$$sub",
        {
          imageUrl: {
            $let: {
              vars: { img: { $ifNull: ["$$sub.imageUrl", ""] } },
              in: {
                $cond: [
                  {
                    $and: [
                      { $eq: [{ $type: "$$img" }, "string"] },
                      { $gt: [{ $strLenCP: "$$img" }, 4096] },
                      { $eq: [{ $substrCP: ["$$img", 0, 5] }, "data:"] },
                    ],
                  },
                  {
                    $concat: [
                      baseUrl,
                      "/api/media/inline/categories/",
                      { $toString: "$_id" },
                      "?sub=",
                      { $ifNull: ["$$sub.id", ""] },
                    ],
                  },
                  "$$img",
                ],
              },
            },
          },
        },
      ],
    },
  },
});
