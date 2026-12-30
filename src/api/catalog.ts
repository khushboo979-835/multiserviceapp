import {
  BookingFormConfig,
  CatalogServiceItem,
  CatalogShop,
  Category,
  FormFieldType,
  MobileBrand,
  Product,
  ProductTypeCategory,
  Subcategory,
} from "../types";

export type { CatalogServiceItem, CatalogShop };

const API_URL = process.env.EXPO_PUBLIC_API_URL || "https://multiserviceapp-4pdw.onrender.com/api";

export const catalogKeys = {
  categories: ["catalog", "categories"] as const,
  services: ["catalog", "services"] as const,
  shops: ["catalog", "shops"] as const,
  products: ["catalog", "products"] as const,
  mobileRepairs: ["catalog", "mobile-repairs"] as const,
  banners: ["catalog", "banners"] as const,
  offers: ["catalog", "offers"] as const,
};

export const shopProductsQueryKey = (shopId: string) =>
  ["catalog", "shops", shopId, "products"] as const;

export interface CatalogBanner {
  id: string;
  title: string;
  subtitle: string;
  tag: string;
  imageUrl: string;
  targetCategory: string;
  isActive: boolean;
  order: number;
}

const fetchJson = async (path: string) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 50000);
  try {
    const response = await fetch(`${API_URL}${path}`, { signal: controller.signal });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(data?.message || `Catalog request failed (${response.status})`);
    }
    return data;
  } finally {
    clearTimeout(timeout);
  }
};

const asList = (data: any, key: string): any[] =>
  Array.isArray(data) ? data : Array.isArray(data?.[key]) ? data[key] : [];

const nonEmptyString = (value: unknown, fallback: string): string =>
  typeof value === "string" && value.trim() ? value.trim() : fallback;

const numberOr = (value: unknown, fallback: number): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const isBeautyServiceText = (text: string): boolean => {
  const norm = text.toLowerCase();
  return (
    norm.includes("beauty") ||
    norm.includes("parlour") ||
    norm.includes("salon") ||
    norm.includes("groom") ||
    norm.includes("hair") ||
    norm.includes("cut") ||
    norm.includes("beard") ||
    norm.includes("facial") ||
    norm.includes("cleanup") ||
    norm.includes("detan") ||
    norm.includes("bleach") ||
    norm.includes("spa") ||
    norm.includes("massage") ||
    norm.includes("wax") ||
    norm.includes("makeup") ||
    norm.includes("bridal") ||
    norm.includes("threading") ||
    norm.includes("nail") ||
    norm.includes("manicure") ||
    norm.includes("pedicure")
  );
};

export const isWomenBeautyText = (text: string): boolean => {
  const norm = text.toLowerCase();
  return (
    norm.includes("women") ||
    norm.includes("female") ||
    norm.includes("bridal") ||
    norm.includes("saree") ||
    norm.includes("wax") ||
    norm.includes("makeup") ||
    norm.includes("threading") ||
    norm.includes("mehndi")
  );
};

export const isMobileRepairText = (text: string): boolean => {
  const norm = text.toLowerCase();
  return (
    norm.includes("mobile") ||
    norm.includes("phone") ||
    norm.includes("screen") ||
    norm.includes("display") ||
    norm.includes("jack") ||
    norm.includes("battery")
  );
};

export const detectHomeRepairBucket = (
  text: string
): "AC" | "ELECTRICIAN" | "PLUMBER" | "CARPENTER" | "CLEANING" | "APPLIANCE" | "PEST" | null => {
  const norm = text.toLowerCase().trim();
  if (!norm) return null;
  if (norm === "ac" || /\bac\b/.test(norm) || norm.includes("air cond") || norm.includes("cooling")) return "AC";
  if (norm.includes("elec") || norm.includes("zap") || norm.includes("wire") || norm.includes("wiring") || norm.includes("switch")) return "ELECTRICIAN";
  if (norm.includes("plumb") || norm.includes("pipe") || norm.includes("tap") || norm.includes("water") || norm.includes("drain")) return "PLUMBER";
  if (norm.includes("carpent") || norm.includes("wood") || norm.includes("furniture") || norm.includes("door")) return "CARPENTER";
  if (norm.includes("clean") || norm.includes("sanit") || norm.includes("maid")) return "CLEANING";
  if (
    norm.includes("appliance") ||
    norm.includes("laptop") ||
    norm.includes("washing") ||
    norm.includes("fridge") ||
    norm.includes("refrigerator")
  ) {
    return "APPLIANCE";
  }
  if (norm.includes("pest") || norm.includes("termite") || norm.includes("bug")) return "PEST";
  return null;
};

/**
 * Matches live sub-services from /api/catalog/services against a selected category/subcategory.
 */
const cleanCategoryLabel = (val: string): string =>
  String(val || "")
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .trim();

export const filterLiveServicesByCategory = (
  liveServices: CatalogServiceItem[] | undefined,
  categoryQuery: string,
  subCategoryQuery = ""
): CatalogServiceItem[] => {
  if (!Array.isArray(liveServices) || liveServices.length === 0) return [];
  const combined = `${categoryQuery} ${subCategoryQuery}`.toLowerCase().trim();

  if (isBeautyServiceText(categoryQuery) || isBeautyServiceText(subCategoryQuery)) {
    const beautyItems = liveServices.filter((s) =>
      isBeautyServiceText(`${s.category} ${s.subCategory}`)
    );
    if (!subCategoryQuery) return beautyItems;
    const wantWomen = isWomenBeautyText(subCategoryQuery);
    const wantMen = subCategoryQuery.toLowerCase().includes("men") && !wantWomen;
    if (wantWomen) {
      return beautyItems.filter((s) => isWomenBeautyText(`${s.category} ${s.subCategory}`));
    }
    if (wantMen) {
      return beautyItems.filter((s) => !isWomenBeautyText(`${s.category} ${s.subCategory}`));
    }
    return beautyItems;
  }

  if (isMobileRepairText(combined)) {
    return liveServices.filter((s) => isMobileRepairText(`${s.category} ${s.subCategory}`));
  }

  const catLower = cleanCategoryLabel(categoryQuery);
  const subLower = cleanCategoryLabel(subCategoryQuery);
  if (!catLower && !subLower) return liveServices;

  const directMatches = liveServices.filter((s) => {
    const c = cleanCategoryLabel(s.category);
    const sc = cleanCategoryLabel(s.subCategory);
    if (!c && !sc) return false;
    return (
      Boolean(catLower && (c === catLower || c.includes(catLower) || catLower.includes(c) || sc === catLower || sc.includes(catLower))) ||
      Boolean(subLower && (c === subLower || sc === subLower || sc.includes(subLower) || subLower.includes(sc)))
    );
  });
  if (directMatches.length > 0) return directMatches;

  const targetHome = detectHomeRepairBucket(combined);
  if (targetHome) {
    return liveServices.filter((s) => {
      const itemNorm = `${s.category} ${s.subCategory}`.toLowerCase();
      if (isBeautyServiceText(itemNorm) || isMobileRepairText(itemNorm)) return false;
      return detectHomeRepairBucket(s.category) === targetHome || detectHomeRepairBucket(itemNorm) === targetHome;
    });
  }

  return [];
};

const fieldTypes: FormFieldType[] = ["TEXT", "NUMBER", "SELECT", "MULTI_SELECT", "DATE", "TIME_SLOT", "ADDRESS_GPS", "IMAGE"];

const normalizeFormConfig = (value: any): BookingFormConfig => ({
  fields: (Array.isArray(value?.fields) ? value.fields : [])
    .filter((field: any) => field && typeof field === "object")
    .map((field: any, index: number) => ({
      id: nonEmptyString(field.id, `field-${index}`),
      label: nonEmptyString(field.label, "Requirement"),
      type: fieldTypes.includes(field.type) ? field.type : "TEXT",
      placeholder: typeof field.placeholder === "string" ? field.placeholder : undefined,
      options: Array.isArray(field.options)
        ? field.options
            .filter((option: any) => option && typeof option === "object")
            .map((option: any) => ({
              label: nonEmptyString(option.label, "Option"),
              value: nonEmptyString(option.value, option.label || "option"),
              priceModifier: numberOr(option.priceModifier, 0),
            }))
        : undefined,
      validation: {
        required: field.validation?.required === true || field.required === true,
        min: Number.isFinite(Number(field.validation?.min)) ? Number(field.validation.min) : undefined,
        max: Number.isFinite(Number(field.validation?.max)) ? Number(field.validation.max) : undefined,
      },
      priceModifierField: field.priceModifierField === true,
    })),
});

export const fetchCatalogCategories = async (): Promise<Category[]> => {
  const list = asList(await fetchJson("/catalog/categories"), "categories");
  return list
    .filter((item) => item && item.isActive !== false)
    .map((item, index) => {
      const id = nonEmptyString(item.id || item.categoryId, `category-${index}`);
      const subcategories: Subcategory[] = (Array.isArray(item.subcategories) ? item.subcategories : []).map(
        (sub: any, subIndex: number) => ({
          id: nonEmptyString(sub?.id, `${id}-service-${subIndex}`),
          categoryId: id,
          name: nonEmptyString(sub?.name, nonEmptyString(item.name, "Service")),
          slug: nonEmptyString(sub?.slug, id),
          description: nonEmptyString(sub?.description, nonEmptyString(item.description, "")),
          basePrice: numberOr(sub?.basePrice, 0),
          imageUrl: nonEmptyString(sub?.imageUrl, nonEmptyString(item.imageUrl, "")),
          formConfig: normalizeFormConfig(sub?.formConfig),
        })
      );

      const basePrice = numberOr(item.basePrice ?? item.subcategories?.[0]?.basePrice, 0);
      return {
        id,
        name: nonEmptyString(item.name, "Service"),
        slug: nonEmptyString(item.slug, id),
        description: nonEmptyString(item.description, ""),
        imageUrl: nonEmptyString(item.imageUrl, ""),
        basePrice,
        subcategories,
        isActive: item.isActive !== false,
      };
    });
};

const productCategory = (value: unknown): ProductTypeCategory => {
  const category = String(value || "").toLowerCase();
  if (category.includes("foot") || category.includes("slipper") || category.includes("sandal") || category.includes("shoe")) return "FOOTWEAR";
  if (category.includes("saree") || category.includes("women") || category.includes("kurti") || category.includes("dress")) return "WOMENS_FASHION";
  if (category.includes("men") || category.includes("shirt") || category.includes("sock") || category.includes("t-shirt") || category.includes("pant")) return "MENS_FASHION";
  if (category.includes("groc") || category.includes("staple") || category.includes("dairy")) return "GROCERY";
  if (category.includes("accessor")) return "MOBILE_ACCESSORIES";
  if (category.includes("phone") || category.includes("mobile")) return "MOBILE_PHONES";
  if (category.includes("beauty") || category.includes("salon") || category.includes("parlour")) return "BEAUTY_PARLOUR";
  if (category.includes("elec")) return "ELECTRONICS";
  if (category.includes("home")) return "HOME_NEEDS";
  return "MOBILE_ACCESSORIES";
};

export const normalizeProduct = (item: any, index = 0): Product => {
  const price = numberOr(item.price, 0);
  const originalPrice = numberOr(item.originalPrice ?? item.mrp, price);
  const imageUrl = nonEmptyString(item.imageUrl || (Array.isArray(item.images) && item.images[0]), "");
  const images =
    Array.isArray(item.images) && item.images.length > 0
      ? item.images.filter((img: any) => typeof img === "string" && img.trim())
      : imageUrl
      ? [imageUrl]
      : [];

  const variants = Array.isArray(item.variants)
    ? item.variants.map((v: any) => ({
        name: nonEmptyString(v.name, "Option"),
        options: Array.isArray(v.options) ? v.options.map((o: any) => String(o)) : [],
        price: v.price !== undefined ? numberOr(v.price, price) : undefined,
        mrp: v.mrp !== undefined ? numberOr(v.mrp, originalPrice) : undefined,
        image: typeof v.image === "string" ? v.image : undefined,
      }))
    : undefined;

  const specifications = Array.isArray(item.specifications)
    ? item.specifications
        .map((s: any) => ({
          label: nonEmptyString(s.label, ""),
          value: nonEmptyString(s.value, ""),
        }))
        .filter((s: any) => s.label && s.value)
    : undefined;

  const catType = productCategory(item.categoryName || item.category);
  const finalImg = images[0] || imageUrl || "";

  return {
    id: nonEmptyString(item.id || item._id, `product-${index}`),
    name: nonEmptyString(item.name, "Product"),
    category: catType,
    categoryName: nonEmptyString(item.categoryName || item.category, "General"),
    shopId: typeof item.shopId === "string" ? item.shopId : undefined,
    shopName: typeof item.shopName === "string" ? item.shopName : undefined,
    description: nonEmptyString(item.description, ""),
    price,
    originalPrice,
    mrp: originalPrice,
    discountPercentage: numberOr(
      item.discountPercentage,
      originalPrice > price ? Math.round(((originalPrice - price) / originalPrice) * 100) : 0
    ),
    unit: nonEmptyString(item.unit, "1 Unit"),
    imageUrl: finalImg,
    images,
    inStock: item.inStock !== false && !(typeof item.stock === "number" && item.stock <= 0),
    stock: numberOr(item.stock, 0),
    rating: numberOr(item.rating, 4.8),
    ratingsCount: numberOr(item.ratingsCount, 0),
    deliveryTimeMins: numberOr(item.deliveryTimeMins, 30),
    sellerName: nonEmptyString(item.sellerName || item.shopName, ""),
    brand: typeof item.brand === "string" ? item.brand : undefined,
    offerTitle: typeof item.offerTitle === "string" ? item.offerTitle : undefined,
    couponCode: typeof item.couponCode === "string" ? item.couponCode : undefined,
    offerDescription: typeof item.offerDescription === "string" ? item.offerDescription : undefined,
    badgeText: typeof item.badgeText === "string" ? item.badgeText : undefined,
    variants,
    specifications,
  };
};

export const fetchCatalogShops = async (category?: string): Promise<CatalogShop[]> => {
  const queryParam = category && category !== "ALL" ? `?category=${encodeURIComponent(category)}` : "";
  const list = asList(await fetchJson(`/catalog/shops${queryParam}`), "shops");
  return list
    .filter((item) => item && typeof item === "object")
    .map((item, index) => ({
      id: nonEmptyString(item.id || item._id, `shop-${index}`),
      name: nonEmptyString(item.name, "Local Shop"),
      ownerName: typeof item.ownerName === "string" ? item.ownerName : undefined,
      phone: typeof item.phone === "string" ? item.phone : undefined,
      category: nonEmptyString(item.category, "RETAIL"),
      description: nonEmptyString(item.description, ""),
      address: nonEmptyString(item.address, ""),
      city: nonEmptyString(item.city, ""),
      pincode: typeof item.pincode === "string" ? item.pincode : undefined,
      imageUrl: nonEmptyString(item.imageUrl, ""),
      bannerUrl: typeof item.bannerUrl === "string" ? item.bannerUrl : undefined,
      rating: numberOr(item.rating, 4.8),
      totalRatings: numberOr(item.totalRatings, 0),
      isOpenNow: item.isOpenNow !== false,
      deliveryRadiusKm: numberOr(item.deliveryRadiusKm, 10),
      deliveryTimeMinutes: numberOr(item.deliveryTimeMinutes, 30),
      minOrderAmount: numberOr(item.minOrderAmount, 0),
      commissionRate: numberOr(item.commissionRate, 10),
      location:
        item.location && typeof item.location === "object"
          ? {
              latitude: numberOr(item.location.latitude, 0),
              longitude: numberOr(item.location.longitude, 0),
              address: typeof item.location.address === "string" ? item.location.address : undefined,
            }
          : undefined,
    }));
};

export const fetchCatalogShopProducts = async (
  shopId: string
): Promise<{ shop: CatalogShop; products: Product[] }> => {
  const data = await fetchJson(`/catalog/shops/${encodeURIComponent(shopId)}/products`);
  const shopRaw = data?.shop || {};
  const shop: CatalogShop = {
    id: nonEmptyString(shopRaw.id || shopRaw._id, shopId),
    name: nonEmptyString(shopRaw.name, "Shop"),
    ownerName: typeof shopRaw.ownerName === "string" ? shopRaw.ownerName : undefined,
    phone: typeof shopRaw.phone === "string" ? shopRaw.phone : undefined,
    category: nonEmptyString(shopRaw.category, "RETAIL"),
    description: nonEmptyString(shopRaw.description, ""),
    address: nonEmptyString(shopRaw.address, ""),
    city: nonEmptyString(shopRaw.city, ""),
    pincode: typeof shopRaw.pincode === "string" ? shopRaw.pincode : undefined,
    imageUrl: nonEmptyString(shopRaw.imageUrl, ""),
    bannerUrl: typeof shopRaw.bannerUrl === "string" ? shopRaw.bannerUrl : undefined,
    rating: numberOr(shopRaw.rating, 4.8),
    totalRatings: numberOr(shopRaw.totalRatings, 0),
    isOpenNow: shopRaw.isOpenNow !== false,
    deliveryRadiusKm: numberOr(shopRaw.deliveryRadiusKm, 10),
    deliveryTimeMinutes: numberOr(shopRaw.deliveryTimeMinutes, 30),
    minOrderAmount: numberOr(shopRaw.minOrderAmount, 0),
    commissionRate: numberOr(shopRaw.commissionRate, 10),
  };
  const products = asList(data, "products")
    .filter((item) => item && typeof item === "object" && Number(item.price) > 0)
    .map((item, index) => normalizeProduct(item, index));

  return { shop, products };
};

export const fetchCatalogProducts = async (category?: string): Promise<Product[]> => {
  const queryParam = category && category !== "ALL" ? `?category=${encodeURIComponent(category)}` : "";
  const list = asList(await fetchJson(`/catalog/products${queryParam}`), "products");
  return list
    .filter((item) => item && typeof item === "object" && Number(item.price) > 0)
    .map((item, index) => normalizeProduct(item, index));
};

export const fetchProductDetails = async (id: string): Promise<Product> => {
  const data = await fetchJson(`/catalog/products/${encodeURIComponent(id)}`);
  const raw = data?.product || data;
  return normalizeProduct(raw);
};

export const fetchCatalogMobileRepairs = async (): Promise<MobileBrand[]> => {
  const list = asList(await fetchJson("/catalog/mobile-repairs"), "repairs");
  return list.map((r: any, idx: number) => ({
    id: nonEmptyString(r.brandId || r.id || r._id, `brand_${idx}`),
    name: nonEmptyString(r.brandName || r.name, "Brand"),
    logoUrl: nonEmptyString(r.logoUrl, ""),
    models: Array.isArray(r.models)
      ? r.models.map((m: any) => String(m || "").trim()).filter(Boolean)
      : [],
    repairs: Array.isArray(r.repairs)
      ? r.repairs.map((rp: any) => ({
          name: nonEmptyString(rp.name, "Inspection"),
          price: numberOr(rp.price, 0),
          description: nonEmptyString(rp.description, ""),
        }))
      : [],
    modelPricing: Array.isArray(r.modelPricing)
      ? r.modelPricing
          .map((mp: any) => ({
            modelName: nonEmptyString(mp.modelName, ""),
            repairs: Array.isArray(mp.repairs)
              ? mp.repairs.map((rp: any) => ({
                  name: nonEmptyString(rp.name, "Inspection"),
                  price: numberOr(rp.price, 0),
                  description: nonEmptyString(rp.description, ""),
                }))
              : [],
          }))
          .filter((mp: any) => Boolean(mp.modelName) && mp.repairs.length > 0)
      : [],
  }));
};

export const fetchCatalogBanners = async (): Promise<CatalogBanner[]> => {
  const list = asList(await fetchJson("/banners"), "banners");
  if (!list || list.length === 0) return [];
  return list
    .filter((item) => item && item.isActive !== false)
    .map((item, index) => ({
      id: nonEmptyString(item.id || item._id, `banner-${index}`),
      title: nonEmptyString(item.title, "Special offer"),
      subtitle: nonEmptyString(item.subtitle, ""),
      tag: nonEmptyString(item.tag, "OFFER"),
      imageUrl: nonEmptyString(item.imageUrl, ""),
      targetCategory: nonEmptyString(item.targetCategory, "All Services"),
      isActive: item.isActive !== false,
      order: numberOr(item.order, index),
    }));
};

export const fetchCatalogOffers = async (): Promise<CatalogBanner[]> => {
  try {
    const data = await fetchJson("/offers");
    const rawList = asList(data, "offers").length > 0 ? asList(data, "offers") : asList(data, "banners");
    if (!rawList || rawList.length === 0) return fetchCatalogBanners();
    return rawList
      .filter((item) => item && item.isActive !== false)
      .map((item, index) => ({
        id: nonEmptyString(item.id || item._id, `offer-${index}`),
        title: nonEmptyString(item.title, "Special Offer"),
        subtitle: nonEmptyString(item.subtitle, ""),
        tag: nonEmptyString(item.tag, "SPECIAL OFFER"),
        imageUrl: nonEmptyString(item.imageUrl, ""),
        targetCategory: nonEmptyString(item.targetCategory, "All Services"),
        isActive: item.isActive !== false,
        order: numberOr(item.order, index),
      }));
  } catch {
    return fetchCatalogBanners();
  }
};

export const fetchActiveCoupons = async () => {
  try {
    const data = await fetchJson("/ecommerce/coupons");
    return Array.isArray(data?.coupons) ? data.coupons : [];
  } catch {
    return [];
  }
};

export const fetchCatalogServices = async (category?: string): Promise<CatalogServiceItem[]> => {
  const queryParam = category ? `?category=${encodeURIComponent(category)}` : "";
  const list = asList(await fetchJson(`/catalog/services${queryParam}`), "services");
  const apiOrigin = API_URL.replace(/\/api\/?$/, "");
  return list
    .filter((item) => item && typeof item === "object" && item.isActive !== false)
    .map((item, index) => {
      const rawImg = nonEmptyString(item.imageUrl, "");
      const imageUrl = rawImg.startsWith("/") ? `${apiOrigin}${rawImg}` : rawImg;
      return {
        id: nonEmptyString(item.id || item.serviceId || item._id, `srv-${index}`),
        serviceName: nonEmptyString(item.serviceName || item.title, "Service"),
        category: nonEmptyString(item.category, "General"),
        subCategory: nonEmptyString(item.subCategory, "Standard"),
        price: numberOr(item.price, 0),
        discountedPrice: item.discountedPrice !== undefined ? numberOr(item.discountedPrice, 0) : undefined,
        duration: nonEmptyString(item.duration, "30 min"),
        imageUrl,
        description: nonEmptyString(item.description, "Verified doorstep specialist at transparent pricing."),
        rating: numberOr(item.rating, 4.9),
        isAvailable: item.isActive !== false,
      };
    });
};
