import { CategoryModel } from "../models/Category";
import { Service } from "../models/Service";
import { MobileRepair, DEFAULT_MOBILE_REPAIRS } from "../models/MobileRepair";

export type CanonicalBookingStatus =
  | "PLACED"
  | "APPROVED"
  | "ASSIGNED"
  | "ACCEPTED"
  | "EN_ROUTE"
  | "ARRIVED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED";

export interface TimelineActor {
  role: string;
  id?: string;
  name?: string;
}

const LEGACY_TO_CANONICAL: Record<string, CanonicalBookingStatus> = {
  AWAITING_APPROVAL: "PLACED",
  PENDING_ADMIN_APPROVAL: "PLACED",
  PENDING: "PLACED",
  DRAFT: "PLACED",
  PENDING_PROVIDER: "PLACED",
  PLACED: "PLACED",
  APPROVED: "APPROVED",
  ASSIGNED: "ASSIGNED",
  ACCEPTED: "ACCEPTED",
  EN_ROUTE: "EN_ROUTE",
  ON_THE_WAY: "EN_ROUTE",
  ARRIVED: "ARRIVED",
  IN_PROGRESS: "IN_PROGRESS",
  STARTED: "IN_PROGRESS",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
  REJECTED: "CANCELLED",
};

const ALLOWED_TRANSITIONS: Record<CanonicalBookingStatus, CanonicalBookingStatus[]> = {
  PLACED: ["APPROVED", "CANCELLED"],
  APPROVED: ["ASSIGNED", "CANCELLED"],
  ASSIGNED: ["ACCEPTED", "APPROVED", "PLACED", "CANCELLED"],
  ACCEPTED: ["EN_ROUTE", "CANCELLED"],
  EN_ROUTE: ["ARRIVED", "CANCELLED"],
  ARRIVED: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED"],
  COMPLETED: [],
  CANCELLED: [],
};

export const normalizeBookingStatus = (raw: string): CanonicalBookingStatus => {
  const key = String(raw || "PLACED").trim().toUpperCase();
  return LEGACY_TO_CANONICAL[key] || "PLACED";
};

export const validateBookingTransition = (
  currentRaw: string,
  nextRaw: string,
  options?: { isAdmin?: boolean; force?: boolean; reason?: string }
): { ok: true; nextStatus: CanonicalBookingStatus } | { ok: false; httpStatus: number; message: string } => {
  const current = normalizeBookingStatus(currentRaw);
  const upperNext = String(nextRaw || "").trim().toUpperCase();
  const next = LEGACY_TO_CANONICAL[upperNext];

  if (!next || !(upperNext in LEGACY_TO_CANONICAL)) {
    return {
      ok: false,
      httpStatus: 400,
      message: `Invalid booking status '${nextRaw}'.`,
    };
  }

  if (options?.force) {
    if (!options.isAdmin) {
      return {
        ok: false,
        httpStatus: 403,
        message: "Only administrators can perform a forced status override.",
      };
    }
    if (!options.reason || options.reason.trim().length < 3) {
      return {
        ok: false,
        httpStatus: 400,
        message: "Admin forced status override requires a descriptive reason (min 3 chars).",
      };
    }
    if (next === "CANCELLED" && (current === "IN_PROGRESS" || current === "COMPLETED")) {
      return {
        ok: false,
        httpStatus: 409,
        message: `Cannot cancel a booking that is already ${current}.`,
      };
    }
    return { ok: true, nextStatus: next };
  }

  if (next === "CANCELLED" && (current === "IN_PROGRESS" || current === "COMPLETED" || current === "CANCELLED")) {
    return {
      ok: false,
      httpStatus: 409,
      message: `Booking cannot be cancelled once it is ${current}.`,
    };
  }

  if (current === next) {
    return { ok: true, nextStatus: next };
  }

  const allowed = ALLOWED_TRANSITIONS[current] || [];
  if (!allowed.includes(next)) {
    return {
      ok: false,
      httpStatus: 409,
      message: `Illegal status transition from ${current} to ${next}. Allowed next states: ${allowed.join(", ") || "none"}.`,
    };
  }

  return { ok: true, nextStatus: next };
};

/**
 * Strips raw ID prefixes/hash suffixes so raw IDs like "cat_hair_coloring__mwvlumpm"
 * are never surfaced in admin or customer UIs.
 */
export const formatHumanServiceLabel = (raw?: string | null): string => {
  const val = String(raw || "").trim();
  if (!val) return "";
  // Ignore obvious non-service generic strings only if caller checks empty
  if (/^(cat|sub|svc)_/i.test(val) || /__[a-z0-9]{5,}$/i.test(val)) {
    const cleaned = val
      .replace(/^(cat|sub|svc)_/i, "")
      .replace(/__[a-z0-9]+$/i, "")
      .replace(/[_-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return cleaned.replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
  return val;
};

export interface CatalogPricingResolution {
  serviceTitle: string;
  categoryName: string;
  categorySlug: string;
  basePrice: number;
  addOnPrice: number;
  tax: number;
  commission: number;
  providerEarnings: number;
  finalAmount: number;
}

/**
 * Resolves human-readable service name and computes authoritative pricing server-side
 * from Service / Category / MobileRepair catalogs.
 */
export const resolveServiceAndPricing = async (params: {
  categoryId?: string;
  subcategoryId?: string;
  serviceId?: string;
  serviceName?: string;
  serviceTitle?: string;
  formValues?: Record<string, any>;
}): Promise<CatalogPricingResolution | null> => {
  const { categoryId, subcategoryId, serviceId, serviceName, serviceTitle, formValues = {} } = params;

  const rawInputName = String(serviceName || serviceTitle || "").trim();
  const baseServiceNameOnly = rawInputName.replace(/\s*\([^)]*\)\s*$/, "").trim();
  const candidateNames = Array.from(new Set([rawInputName, baseServiceNameOnly].filter(Boolean)));

  const candidateService = await Service.findOne({
    isActive: true,
    $or: [
      ...(serviceId ? [{ serviceId }, ...(serviceId.match(/^[0-9a-fA-F]{24}$/) ? [{ _id: serviceId }] : [])] : []),
      ...(subcategoryId ? [{ serviceId: subcategoryId }] : []),
      ...candidateNames.map((n) => ({
        serviceName: new RegExp(`^${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"),
      })),
    ].filter(Boolean),
  })
    .lean<any>()
    .catch(() => null);

  if (candidateService && Number(candidateService.price) > 0) {
    const basePrice = Math.round(Number(candidateService.price));
    const tax = Math.round(basePrice * 0.18);
    const commission = Math.round(basePrice * 0.15);
    return {
      serviceTitle: rawInputName || candidateService.serviceName,
      categoryName: candidateService.category || candidateService.subCategory || "Home Services",
      categorySlug: String(candidateService.category || "services").toLowerCase().replace(/\s+/g, "-"),
      basePrice,
      addOnPrice: 0,
      tax,
      commission,
      providerEarnings: basePrice - commission,
      finalAmount: basePrice + tax,
    };
  }

  const catConditions: any[] = [];
  if (categoryId) {
    catConditions.push({ categoryId });
    catConditions.push({ slug: categoryId });
    if (categoryId.match(/^[0-9a-fA-F]{24}$/)) catConditions.push({ _id: categoryId });
  }
  if (subcategoryId) {
    catConditions.push({ "subcategories.id": subcategoryId });
    catConditions.push({ "subcategories.slug": subcategoryId });
  }
  for (const n of candidateNames) {
    catConditions.push({ name: new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") });
    catConditions.push({ "subcategories.name": new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") });
  }

  const categoryDoc =
    catConditions.length > 0
      ? await CategoryModel.findOne({ $or: catConditions }).lean<any>().catch(() => null)
      : null;

  if (categoryDoc) {
    const subs: any[] = Array.isArray(categoryDoc.subcategories) ? categoryDoc.subcategories : [];
    const matchedSub =
      subs.find((s) => s.id === subcategoryId || s.slug === subcategoryId) ||
      subs.find((s) =>
        candidateNames.some((n) => s.name?.toLowerCase() === n.toLowerCase())
      ) ||
      subs.find((s) =>
        candidateNames.some((n) => s.name?.toLowerCase().includes(n.toLowerCase()) || n.toLowerCase().includes(s.name?.toLowerCase() || ""))
      ) ||
      subs[0];

    const rawBase = Number(matchedSub?.basePrice || 0);
    if (rawBase > 0) {
      let addOnPrice = 0;
      const fields: any[] = Array.isArray(matchedSub?.formConfig?.fields) ? matchedSub.formConfig.fields : [];
      for (const f of fields) {
        const chosenVal = formValues[f.id];
        if (!chosenVal || !Array.isArray(f.options)) continue;
        if (f.type === "SELECT") {
          const opt = f.options.find((o: any) => o.value === chosenVal || o.label === chosenVal);
          if (opt?.priceModifier) addOnPrice += Number(opt.priceModifier) || 0;
        } else if (f.type === "MULTI_SELECT" && Array.isArray(chosenVal)) {
          for (const cv of chosenVal) {
            const opt = f.options.find((o: any) => o.value === cv || o.label === cv);
            if (opt?.priceModifier) addOnPrice += Number(opt.priceModifier) || 0;
          }
        }
      }

      const subtotal = Math.round(rawBase + addOnPrice);
      const tax = Math.round(subtotal * 0.18);
      const commission = Math.round(subtotal * 0.15);
      const cleanSubName = formatHumanServiceLabel(matchedSub?.name);
      const cleanCatName = formatHumanServiceLabel(categoryDoc.name);
      const cleanInputTitle = formatHumanServiceLabel(serviceTitle || serviceName);
      const resolvedTitle =
        cleanInputTitle && cleanInputTitle !== "Doorstep Service"
          ? cleanInputTitle
          : cleanSubName && cleanCatName && cleanSubName.toLowerCase() !== cleanCatName.toLowerCase()
          ? `${cleanCatName} - ${cleanSubName}`
          : cleanSubName || cleanCatName;

      return {
        serviceTitle: resolvedTitle,
        categoryName: cleanCatName || "Services",
        categorySlug: categoryDoc.slug || "services",
        basePrice: rawBase,
        addOnPrice,
        tax,
        commission,
        providerEarnings: subtotal - commission,
        finalAmount: subtotal + tax,
      };
    }
  }

  return null;
};

/**
 * Resolves authoritative server-side mobile repair pricing from MobileRepair brand catalog.
 */
export const resolveMobileRepairPricing = async (params: {
  brand?: string;
  model?: string;
  selectedIssues?: Array<string | { name?: string; title?: string }>;
}): Promise<{ repairTitle: string; basePrice: number; tax: number; commission: number; providerEarnings: number; finalAmount: number } | null> => {
  const { brand, model, selectedIssues } = params;
  const issueNames = Array.isArray(selectedIssues)
    ? selectedIssues
        .map((it) => (typeof it === "string" ? it : it?.name || it?.title || ""))
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  if (issueNames.length === 0) return null;

  const brandClean = String(brand || "").trim();
  const brandDoc =
    (brandClean
      ? await MobileRepair.findOne({
          isActive: true,
          $or: [
            { brandId: brandClean },
            { brandName: new RegExp(`^${brandClean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") },
          ],
        })
          .lean<any>()
          .catch(() => null)
      : null) ||
    DEFAULT_MOBILE_REPAIRS.find(
      (b) => b.brandName.toLowerCase() === brandClean.toLowerCase() || b.brandId === brandClean
    );

  const brandServices: any[] = Array.isArray(brandDoc?.repairs)
    ? brandDoc.repairs
    : Array.isArray(brandDoc?.services)
    ? brandDoc.services
    : [];

  const modelClean = String(model || "").trim().toLowerCase();
  const modelPricingList: any[] = Array.isArray(brandDoc?.modelPricing) ? brandDoc.modelPricing : [];
  const matchedModelEntry = modelClean
    ? modelPricingList.find((entry) => String(entry?.modelName || "").trim().toLowerCase() === modelClean)
    : null;
  const modelRepairs: any[] = Array.isArray(matchedModelEntry?.repairs) ? matchedModelEntry.repairs : [];

  let sum = 0;
  for (const name of issueNames) {
    const issueLower = name.toLowerCase();
    const modelFound = modelRepairs.find((s) => String(s?.name || "").trim().toLowerCase() === issueLower);
    const brandFound = brandServices.find((s) => String(s?.name || "").trim().toLowerCase() === issueLower);
    const chosen = modelFound && Number(modelFound.price) > 0 ? modelFound : brandFound;

    if (chosen && Number(chosen.price) > 0) {
      sum += Number(chosen.price);
    } else {
      const globalSvc = await Service.findOne({
        isActive: true,
        category: /mobile/i,
        serviceName: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"),
      })
        .lean<any>()
        .catch(() => null);
      if (globalSvc && Number(globalSvc.price) > 0) {
        sum += Number(globalSvc.price);
      } else if (issueLower.includes("doorstep mobile inspection")) {
        sum += 499;
      }
    }
  }

  if (sum <= 0) return null;

  const basePrice = Math.round(sum);
  const tax = Math.round(basePrice * 0.18);
  const commission = Math.round(basePrice * 0.15);
  return {
    repairTitle: `${brandClean || "Mobile"} ${String(model || "").trim()} Repair`.replace(/\s+/g, " ").trim(),
    basePrice,
    tax,
    commission,
    providerEarnings: basePrice - commission,
    finalAmount: basePrice + tax,
  };
};

export const normalizePhoneLast10 = (raw: string): string => {
  return String(raw || "").replace(/\D/g, "").slice(-10);
};

export const buildExactPhoneVariants = (raw: string): string[] => {
  const d = normalizePhoneLast10(raw);
  if (d.length !== 10) return [];
  return [`+91${d}`, `+91 ${d}`, `91${d}`, d, `0${d}`];
};

// =========================================================================
// FLOW B: PRODUCT ORDER STATE MACHINE (IN- STORE / FOOD / GROCERY)
// =========================================================================

export type CanonicalOrderStatus =
  | "PLACED"
  | "SHOP_ACCEPTED"
  | "PREPARING"
  | "READY_FOR_PICKUP"
  | "ADMIN_APPROVED"
  | "RIDER_ASSIGNED"
  | "RIDER_ACCEPTED"
  | "REACHED_SHOP"
  | "PICKED_UP"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

const LEGACY_ORDER_TO_CANONICAL: Record<string, CanonicalOrderStatus> = {
  PLACED: "PLACED",
  AWAITING_APPROVAL: "PLACED",
  PENDING_ADMIN_APPROVAL: "PLACED",
  PENDING: "PLACED",
  SHOP_REJECTED: "PLACED",
  SHOP_ACCEPTED: "SHOP_ACCEPTED",
  ACCEPTED: "SHOP_ACCEPTED",
  PREPARING: "PREPARING",
  PACKED: "READY_FOR_PICKUP",
  READY_FOR_PICKUP: "READY_FOR_PICKUP",
  ADMIN_APPROVED: "ADMIN_APPROVED",
  APPROVED: "ADMIN_APPROVED",
  RIDER_ASSIGNED: "RIDER_ASSIGNED",
  DRIVER_ASSIGNED: "RIDER_ASSIGNED",
  ASSIGNED: "RIDER_ASSIGNED",
  RIDER_ACCEPTED: "RIDER_ACCEPTED",
  DRIVER_ACCEPTED: "RIDER_ACCEPTED",
  REACHED_SHOP: "REACHED_SHOP",
  PICKED_UP: "PICKED_UP",
  OUT_FOR_DELIVERY: "OUT_FOR_DELIVERY",
  DELIVERED: "DELIVERED",
  CANCELLED: "CANCELLED",
  REJECTED: "CANCELLED",
};

const ALLOWED_ORDER_TRANSITIONS: Record<CanonicalOrderStatus, CanonicalOrderStatus[]> = {
  PLACED: ["SHOP_ACCEPTED", "ADMIN_APPROVED", "CANCELLED"],
  SHOP_ACCEPTED: ["PREPARING", "READY_FOR_PICKUP", "ADMIN_APPROVED", "CANCELLED"],
  PREPARING: ["READY_FOR_PICKUP", "ADMIN_APPROVED", "CANCELLED"],
  READY_FOR_PICKUP: ["ADMIN_APPROVED", "RIDER_ASSIGNED", "CANCELLED"],
  ADMIN_APPROVED: ["SHOP_ACCEPTED", "RIDER_ASSIGNED", "CANCELLED"],
  RIDER_ASSIGNED: ["RIDER_ACCEPTED", "ADMIN_APPROVED", "CANCELLED"],
  RIDER_ACCEPTED: ["REACHED_SHOP", "CANCELLED"],
  REACHED_SHOP: ["PICKED_UP"],
  PICKED_UP: ["OUT_FOR_DELIVERY"],
  OUT_FOR_DELIVERY: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};

export const normalizeOrderStatus = (raw: string): CanonicalOrderStatus => {
  const key = String(raw || "PLACED").trim().toUpperCase();
  return LEGACY_ORDER_TO_CANONICAL[key] || "PLACED";
};

export const validateOrderTransition = (
  currentRaw: string,
  nextRaw: string,
  options?: { isAdmin?: boolean; force?: boolean; reason?: string }
): { ok: true; nextStatus: CanonicalOrderStatus } | { ok: false; httpStatus: number; message: string } => {
  const current = normalizeOrderStatus(currentRaw);
  const upperNext = String(nextRaw || "").trim().toUpperCase();
  const next = LEGACY_ORDER_TO_CANONICAL[upperNext];

  if (!next || !(upperNext in LEGACY_ORDER_TO_CANONICAL)) {
    return { ok: false, httpStatus: 400, message: `Invalid order status '${nextRaw}'.` };
  }

  if (options?.force) {
    if (!options.isAdmin) {
      return { ok: false, httpStatus: 403, message: "Only administrators can perform a forced order override." };
    }
    if (!options.reason || options.reason.trim().length < 3) {
      return { ok: false, httpStatus: 400, message: "Admin override requires a reason (min 3 chars)." };
    }
    return { ok: true, nextStatus: next };
  }

  if (current === next) {
    return { ok: true, nextStatus: next };
  }

  const allowed = ALLOWED_ORDER_TRANSITIONS[current] || [];
  if (!allowed.includes(next)) {
    return {
      ok: false,
      httpStatus: 409,
      message: `Illegal order transition from '${current}' to '${next}'.`,
    };
  }

  return { ok: true, nextStatus: next };
};
