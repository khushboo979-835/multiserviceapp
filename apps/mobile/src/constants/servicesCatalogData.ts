export interface CatalogServiceItem {
  id: string;
  serviceName: string;
  category:
    | "Beauty Parlour"
    | "Mobile Repair"
    | "AC Repair"
    | "Electrician"
    | "Plumber"
    | "Carpenter"
    | "Cleaning"
    | "Appliance Repair"
    | "Pest Control"
    | (string & {});
  subCategory:
    | "Men's Grooming"
    | "Women's Beauty Services"
    | "Doorstep Mobile Repair"
    | "Home Repair"
    | (string & {});
  price: number;
  discountedPrice?: number;
  duration: string;
  imageUrl: string;
  description: string;
  rating?: number;
  isAvailable?: boolean;
}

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
  ) return "APPLIANCE";
  if (norm.includes("pest") || norm.includes("termite") || norm.includes("bug")) return "PEST";
  return null;
};

/**
 * Matches live sub-services from /api/categories/sub-services against a selected category/subcategory.
 */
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

  const targetHome = detectHomeRepairBucket(combined);
  if (targetHome) {
    return liveServices.filter((s) => {
      const itemNorm = `${s.category} ${s.subCategory}`.toLowerCase();
      if (isBeautyServiceText(itemNorm) || isMobileRepairText(itemNorm)) return false;
      return detectHomeRepairBucket(s.category) === targetHome || detectHomeRepairBucket(itemNorm) === targetHome;
    });
  }

  const catLower = categoryQuery.toLowerCase().trim();
  if (!catLower) return liveServices;
  return liveServices.filter((s) => {
    const c = (s.category || "").toLowerCase().trim();
    const sc = (s.subCategory || "").toLowerCase().trim();
    return c === catLower || c.includes(catLower) || catLower.includes(c) || sc === catLower;
  });
};

// 1. Men's Grooming (15 Services)
export const MEN_GROOMING_CATALOG: CatalogServiceItem[] = [
  {
    id: "men_hair_cut",
    serviceName: "Hair Cutting",
    category: "Beauty Parlour",
    subCategory: "Men's Grooming",
    price: 100,
    duration: "30 min",
    imageUrl: "https://images.unsplash.com/photo-1503951914875-452162b0f3f1?w=600&q=80",
    description: "Professional men's haircut tailored to your style with neck cleanup and hot towel finish.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "men_hair_style",
    serviceName: "Hair Styling",
    category: "Beauty Parlour",
    subCategory: "Men's Grooming",
    price: 150,
    duration: "30 min",
    imageUrl: "https://images.unsplash.com/photo-1622286342621-4bd786c2447c?w=600&q=80",
    description: "Trendsetting hair setting using premium matte clay, wax, and blow-dry styling.",
    rating: 4.8,
    isAvailable: true,
  },
  {
    id: "men_beard_trim",
    serviceName: "Beard Trimming",
    category: "Beauty Parlour",
    subCategory: "Men's Grooming",
    price: 80,
    duration: "20 min",
    imageUrl: "https://images.unsplash.com/photo-1621605815971-fbc98d665033?w=600&q=80",
    description: "Even clipper trimming, neckline balancing, and beard oil nourishment.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "men_beard_style",
    serviceName: "Beard Styling",
    category: "Beauty Parlour",
    subCategory: "Men's Grooming",
    price: 120,
    duration: "30 min",
    imageUrl: "https://images.unsplash.com/photo-1517832606299-7ae9b720a186?w=600&q=80",
    description: "Sharp straight-razor edging, cheek contouring, and hot foam line styling.",
    rating: 4.8,
    isAvailable: true,
  },
  {
    id: "men_hair_color",
    serviceName: "Hair Coloring",
    category: "Beauty Parlour",
    subCategory: "Men's Grooming",
    price: 500,
    duration: "60 min",
    imageUrl: "https://images.unsplash.com/photo-1560066984-138dadb4c035?w=600&q=80",
    description: "100% ammonia-free natural black/brown grey coverage with herbal scalp shield.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "men_hair_spa",
    serviceName: "Hair Spa",
    category: "Beauty Parlour",
    subCategory: "Men's Grooming",
    price: 500,
    duration: "60 min",
    imageUrl: "https://images.unsplash.com/photo-1519735777090-ec97162dc266?w=600&q=80",
    description: "Intense hair spa treatment with steaming, keratin cream massage, and anti-dandruff care.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "men_head_massage",
    serviceName: "Head Massage",
    category: "Beauty Parlour",
    subCategory: "Men's Grooming",
    price: 150,
    duration: "20 min",
    imageUrl: "https://images.unsplash.com/photo-1540555700478-4be289fbecef?w=600&q=80",
    description: "Traditional Ayurvedic champi with warm almond/navratna oil to relieve stress.",
    rating: 5.0,
    isAvailable: true,
  },
  {
    id: "men_facial",
    serviceName: "Facial",
    category: "Beauty Parlour",
    subCategory: "Men's Grooming",
    price: 400,
    duration: "45 min",
    imageUrl: "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=600&q=80",
    description: "Deep cleansing fruit/gold facial to restore lost skin glow, remove dust and sun damage.",
    rating: 4.8,
    isAvailable: true,
  },
  {
    id: "men_cleanup",
    serviceName: "Cleanup",
    category: "Beauty Parlour",
    subCategory: "Men's Grooming",
    price: 250,
    duration: "30 min",
    imageUrl: "https://images.unsplash.com/photo-1512290900672-1f02377319e7?w=600&q=80",
    description: "Exfoliating face cleanup removing blackheads, whiteheads, and excessive oil buildup.",
    rating: 4.8,
    isAvailable: true,
  },
  {
    id: "men_detan",
    serviceName: "Detan",
    category: "Beauty Parlour",
    subCategory: "Men's Grooming",
    price: 300,
    duration: "30 min",
    imageUrl: "https://images.unsplash.com/photo-1616394584738-fc6e612e71b9?w=600&q=80",
    description: "Kojic acid & milk protein detan pack for fast removal of stubborn sun tanning.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "men_bleach",
    serviceName: "Bleach",
    category: "Beauty Parlour",
    subCategory: "Men's Grooming",
    price: 250,
    duration: "30 min",
    imageUrl: "https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=600&q=80",
    description: "Oxy/Gold glow face bleach that blends facial hair perfectly with skin tone.",
    rating: 4.7,
    isAvailable: true,
  },
  {
    id: "men_smoothening",
    serviceName: "Hair Smoothening",
    category: "Beauty Parlour",
    subCategory: "Men's Grooming",
    price: 1500,
    duration: "120 min",
    imageUrl: "https://images.unsplash.com/photo-1527799820374-dcf8d9d4a388?w=600&q=80",
    description: "Semi-permanent protein treatment that tames rough, frizzy, and unruly hair texture.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "men_straightening",
    serviceName: "Hair Straightening",
    category: "Beauty Parlour",
    subCategory: "Men's Grooming",
    price: 1500,
    duration: "120 min",
    imageUrl: "https://images.unsplash.com/photo-1580618672591-eb180b1a973f?w=600&q=80",
    description: "Permanent thermal straightening using L'Oreal Professional formula for pin-straight hair.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "men_manicure",
    serviceName: "Manicure",
    category: "Beauty Parlour",
    subCategory: "Men's Grooming",
    price: 250,
    duration: "30 min",
    imageUrl: "https://images.unsplash.com/photo-1604654894610-df63bc536371?w=600&q=80",
    description: "Warm soak, cuticle grooming, dead skin scrub, and relaxing hand massage.",
    rating: 4.8,
    isAvailable: true,
  },
  {
    id: "men_pedicure",
    serviceName: "Pedicure",
    category: "Beauty Parlour",
    subCategory: "Men's Grooming",
    price: 350,
    duration: "45 min",
    imageUrl: "https://images.unsplash.com/photo-1519415510236-718bdfcd89c8?w=600&q=80",
    description: "Foot soak, cracked heel scrubbing, nail clipping, and deep moisturizing massage.",
    rating: 4.9,
    isAvailable: true,
  },
];

// 2. Women's Beauty (24 Services)
export const WOMEN_BEAUTY_CATALOG: CatalogServiceItem[] = [
  {
    id: "wom_hair_cut",
    serviceName: "Hair Cutting",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 200,
    duration: "30 min",
    imageUrl: "https://images.unsplash.com/photo-1562322140-8baeececf3df?w=600&q=80",
    description: "Layered, feather, U-cut, V-cut or straight haircut customized by expert stylists.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "wom_hair_style",
    serviceName: "Hair Styling",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 300,
    duration: "45 min",
    imageUrl: "https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=600&q=80",
    description: "Blow-dry curls, out-turns, beach waves, or sleek straight setting for special occasions.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "wom_hair_color",
    serviceName: "Hair Coloring",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 800,
    duration: "90 min",
    imageUrl: "https://images.unsplash.com/photo-1605497788044-5a32c7078486?w=600&q=80",
    description: "Root touch-up or global color using L'Oreal / Matrix professional damage-free creams.",
    rating: 4.8,
    isAvailable: true,
  },
  {
    id: "wom_hair_spa",
    serviceName: "Hair Spa",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 600,
    duration: "60 min",
    imageUrl: "https://images.unsplash.com/photo-1527799820374-dcf8d9d4a388?w=600&q=80",
    description: "Deep nourishing hair spa with Moroccan argan oil, ozone steam, and head massage.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "wom_straightening",
    serviceName: "Hair Straightening",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 2000,
    duration: "180 min",
    imageUrl: "https://images.unsplash.com/photo-1580618672591-eb180b1a973f?w=600&q=80",
    description: "Salon-grade thermal straightening for permanently glossy, frizz-free, silky straight tresses.",
    rating: 5.0,
    isAvailable: true,
  },
  {
    id: "wom_smoothening",
    serviceName: "Hair Smoothening",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 2500,
    duration: "180 min",
    imageUrl: "https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=600&q=80",
    description: "Keratin-infused smoothening that softens curls, eliminates humidity frizz, and adds mirror shine.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "wom_rebonding",
    serviceName: "Hair Rebonding",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 3000,
    duration: "240 min",
    imageUrl: "https://images.unsplash.com/photo-1560066984-138dadb4c035?w=600&q=80",
    description: "Heavy-duty structural chemical rebonding for extreme poker-straight hair that stays flawless.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "wom_facial",
    serviceName: "Facial",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 500,
    duration: "60 min",
    imageUrl: "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=600&q=80",
    description: "Multi-step herbal/diamond facial: cleansing, scrub, steam, blackhead extraction & glowing mask.",
    rating: 5.0,
    isAvailable: true,
  },
  {
    id: "wom_cleanup",
    serviceName: "Cleanup",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 300,
    duration: "40 min",
    imageUrl: "https://images.unsplash.com/photo-1512290900672-1f02377319e7?w=600&q=80",
    description: "Gentle yet deep pore clarifying cleanup, toner balancing, and aloe-vera hydration.",
    rating: 4.8,
    isAvailable: true,
  },
  {
    id: "wom_detan",
    serviceName: "Detan",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 350,
    duration: "30 min",
    imageUrl: "https://images.unsplash.com/photo-1616394584738-fc6e612e71b9?w=600&q=80",
    description: "Sara / Raaga tan-removal therapy targeting hyperpigmentation, sunspots, and pollution dullness.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "wom_bleach",
    serviceName: "Bleach",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 300,
    duration: "30 min",
    imageUrl: "https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?w=600&q=80",
    description: "VLCC Gold/Diamond bleach giving instant golden radiance and brightening skin complexion.",
    rating: 4.8,
    isAvailable: true,
  },
  {
    id: "wom_threading",
    serviceName: "Threading",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 50,
    duration: "10 min",
    imageUrl: "https://images.unsplash.com/photo-1560066984-138dadb4c035?w=600&q=80",
    description: "Organic cotton thread hair removal for forehead, chin, or full face touch-up.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "wom_eyebrow",
    serviceName: "Eyebrow Shaping",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 40,
    duration: "10 min",
    imageUrl: "https://images.unsplash.com/photo-1583001931096-959e9a1a6223?w=600&q=80",
    description: "Precision eyebrow shaping matching your natural facial arch with soothing astringent gel.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "wom_upperlip",
    serviceName: "Upper Lip Threading",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 30,
    duration: "10 min",
    imageUrl: "https://images.unsplash.com/photo-1598256989800-fe5f95da9787?w=600&q=80",
    description: "Quick, painless upper lip peach-fuzz removal leaving smooth skin for lipstick application.",
    rating: 4.8,
    isAvailable: true,
  },
  {
    id: "wom_waxing",
    serviceName: "Full Body Waxing",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 1200,
    duration: "120 min",
    imageUrl: "https://images.unsplash.com/photo-1540555700478-4be289fbecef?w=600&q=80",
    description: "Hygienic chocolate or honey wax for full arms, underarms, full legs, and back.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "wom_manicure",
    serviceName: "Manicure",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 300,
    duration: "40 min",
    imageUrl: "https://images.unsplash.com/photo-1604654894610-df63bc536371?w=600&q=80",
    description: "Cuticle care, nail filing, scrub, hand mask, and relaxing aromatherapeutic massage.",
    rating: 4.8,
    isAvailable: true,
  },
  {
    id: "wom_pedicure",
    serviceName: "Pedicure",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 400,
    duration: "45 min",
    imageUrl: "https://images.unsplash.com/photo-1519415510236-718bdfcd89c8?w=600&q=80",
    description: "Foot bath with Epsom salt, pumice scrubbing, calloused skin softening, and foot massage.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "wom_nail_art",
    serviceName: "Nail Art",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 300,
    duration: "45 min",
    imageUrl: "https://images.unsplash.com/photo-1632345031435-8727f6897d53?w=600&q=80",
    description: "Creative gel polish accents, glitters, stickers, or French tips on hands.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "wom_party_makeup",
    serviceName: "Party Makeup",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 1500,
    duration: "90 min",
    imageUrl: "https://images.unsplash.com/photo-1487412720507-e7ab37603c6f?w=600&q=80",
    description: "Flawless HD base, smokey/glitter eye look, eyelashes, contouring, and transfer-proof lips.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "wom_bridal_makeup",
    serviceName: "Bridal Makeup",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 5000,
    duration: "180 min",
    imageUrl: "https://images.unsplash.com/photo-1519741497674-611481863552?w=600&q=80",
    description: "Luxury bridal transformation: HD/Airbrush makeup, hair bun, dupatta styling & jewelry fixing.",
    rating: 5.0,
    isAvailable: true,
  },
  {
    id: "wom_saree_draping",
    serviceName: "Saree Draping",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 300,
    duration: "20 min",
    imageUrl: "https://images.unsplash.com/photo-1610030469983-98e550d6193c?w=600&q=80",
    description: "Pin-drop crisp saree pleating and pallu pinning in traditional, Bengali, or modern styles.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "wom_mehndi",
    serviceName: "Mehndi Design",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 300,
    duration: "30 min",
    imageUrl: "https://images.unsplash.com/photo-1560066984-138dadb4c035?w=600&q=80",
    description: "Pure organic henna Arabic or floral design for front and back hands.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "wom_head_massage",
    serviceName: "Head Massage",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 200,
    duration: "30 min",
    imageUrl: "https://images.unsplash.com/photo-1540555700478-4be289fbecef?w=600&q=80",
    description: "Warm coconut/olive oil deep head massage that stimulates follicles and calms tension.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "wom_skin_care",
    serviceName: "Skin Care",
    category: "Beauty Parlour",
    subCategory: "Women's Beauty Services",
    price: 500,
    duration: "45 min",
    imageUrl: "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?w=600&q=80",
    description: "Customized dermatological skin ritual balancing skin hydration, pore health, and elasticity.",
    rating: 4.8,
    isAvailable: true,
  },
];

// 3. Mobile Repair (18 Services)
export const MOBILE_REPAIR_CATALOG: CatalogServiceItem[] = [
  {
    id: "mob_display",
    serviceName: "Display Replacement",
    category: "Mobile Repair",
    subCategory: "Doorstep Mobile Repair",
    price: 800,
    duration: "60 Min",
    imageUrl: "https://images.unsplash.com/photo-1580910051074-3eb694886505?w=600&q=80",
    description: "Original OEM AMOLED/IPS LCD screen replacement with responsive touch & vibrant colors.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "mob_touch",
    serviceName: "Touch Screen Replacement",
    category: "Mobile Repair",
    subCategory: "Doorstep Mobile Repair",
    price: 700,
    duration: "60 Min",
    imageUrl: "https://images.unsplash.com/photo-1598327105666-5b89351aff97?w=600&q=80",
    description: "Precision outer touch glass digitizer replacement when internal LCD is fully intact.",
    rating: 4.8,
    isAvailable: true,
  },
  {
    id: "mob_battery",
    serviceName: "Battery Replacement",
    category: "Mobile Repair",
    subCategory: "Doorstep Mobile Repair",
    price: 500,
    duration: "45 Min",
    imageUrl: "https://images.unsplash.com/photo-1619725002198-6a689b72f41d?w=600&q=80",
    description: "High-capacity certified battery replacement solving fast-draining, swollen, or heating issues.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "mob_charging_jack",
    serviceName: "Charging Jack Replacement",
    category: "Mobile Repair",
    subCategory: "Doorstep Mobile Repair",
    price: 300,
    duration: "45 Min",
    imageUrl: "https://images.unsplash.com/photo-1592899677977-9c10ca588bbd?w=600&q=80",
    description: "Type-C or Lightning charging port connector board replacement for loose or non-charging phones.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "mob_speaker",
    serviceName: "Speaker Repair",
    category: "Mobile Repair",
    subCategory: "Doorstep Mobile Repair",
    price: 250,
    duration: "30 Min",
    imageUrl: "https://images.unsplash.com/photo-1546435770-a3e426bf472b?w=600&q=80",
    description: "Ringer and bottom speaker replacement fixing distorted, crackling, or silent ringtones.",
    rating: 4.8,
    isAvailable: true,
  },
  {
    id: "mob_mic",
    serviceName: "Mic Repair",
    category: "Mobile Repair",
    subCategory: "Doorstep Mobile Repair",
    price: 250,
    duration: "30 Min",
    imageUrl: "https://images.unsplash.com/photo-1590658268037-6bf12165a8df?w=600&q=80",
    description: "Clear HD voice microphone replacement so callers can hear your voice loudly and clearly.",
    rating: 4.8,
    isAvailable: true,
  },
  {
    id: "mob_earpiece",
    serviceName: "Earpiece Repair",
    category: "Mobile Repair",
    subCategory: "Doorstep Mobile Repair",
    price: 250,
    duration: "30 Min",
    imageUrl: "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=600&q=80",
    description: "Ear speaker mesh cleaning or component replacement fixing very low volume during phone calls.",
    rating: 4.8,
    isAvailable: true,
  },
  {
    id: "mob_back_panel",
    serviceName: "Back Panel Replacement",
    category: "Mobile Repair",
    subCategory: "Doorstep Mobile Repair",
    price: 500,
    duration: "60 Min",
    imageUrl: "https://images.unsplash.com/photo-1565849904461-04a58ad377e0?w=600&q=80",
    description: "OEM glass/polycarbonate back body panel with color-matched camera bezel and adhesive seal.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "mob_camera",
    serviceName: "Camera Repair",
    category: "Mobile Repair",
    subCategory: "Doorstep Mobile Repair",
    price: 400,
    duration: "60 Min",
    imageUrl: "https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=600&q=80",
    description: "Rear/Front camera module replacement fixing blurry photos, black screen, or broken lens glass.",
    rating: 4.8,
    isAvailable: true,
  },
  {
    id: "mob_power_btn",
    serviceName: "Power Button Repair",
    category: "Mobile Repair",
    subCategory: "Doorstep Mobile Repair",
    price: 250,
    duration: "45 Min",
    imageUrl: "https://images.unsplash.com/photo-1585060544812-6b45742d762f?w=600&q=80",
    description: "Power key flex cable repair restoring responsive 1-click screen lock and power on/off.",
    rating: 4.8,
    isAvailable: true,
  },
  {
    id: "mob_vol_btn",
    serviceName: "Volume Button Repair",
    category: "Mobile Repair",
    subCategory: "Doorstep Mobile Repair",
    price: 250,
    duration: "45 Min",
    imageUrl: "https://images.unsplash.com/photo-1511707171634-5f897ff02560?w=600&q=80",
    description: "Volume up/down internal tactile switch replacement for sticky or unresponsive buttons.",
    rating: 4.8,
    isAvailable: true,
  },
  {
    id: "mob_software_update",
    serviceName: "Software Update",
    category: "Mobile Repair",
    subCategory: "Doorstep Mobile Repair",
    price: 150,
    duration: "30 Min",
    imageUrl: "https://images.unsplash.com/photo-1618761714954-0b8cd0026356?w=600&q=80",
    description: "Official Android/iOS system firmware update, security patch, and bug optimization.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "mob_software_install",
    serviceName: "Software Installation",
    category: "Mobile Repair",
    subCategory: "Doorstep Mobile Repair",
    price: 200,
    duration: "45 Min",
    imageUrl: "https://images.unsplash.com/photo-1607604276583-eef5d076aa5f?w=600&q=80",
    description: "Fresh OS flashing, bootloop recovery, phone unbricking, and essential utility setup.",
    rating: 4.8,
    isAvailable: true,
  },
  {
    id: "mob_network",
    serviceName: "Network Problem Repair",
    category: "Mobile Repair",
    subCategory: "Doorstep Mobile Repair",
    price: 300,
    duration: "90 Min",
    imageUrl: "https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?w=600&q=80",
    description: "SIM card tray, antenna flex cable, and baseband network IC diagnosis for 'No Service' faults.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "mob_water_damage",
    serviceName: "Water Damage Repair",
    category: "Mobile Repair",
    subCategory: "Doorstep Mobile Repair",
    price: 500,
    duration: "120 Min",
    imageUrl: "https://images.unsplash.com/photo-1584438784894-089d6a62b8fa?w=600&q=80",
    description: "Ultrasonic chemical motherboard descaling, component drying, and corrosion cleanup.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "mob_motherboard",
    serviceName: "Motherboard Repair",
    category: "Mobile Repair",
    subCategory: "Doorstep Mobile Repair",
    price: 800,
    duration: "180 Min",
    imageUrl: "https://images.unsplash.com/photo-1518770660439-4636190af475?w=600&q=80",
    description: "Micro-soldering repair for dead phones, short-circuits, power IC and charging IC faults.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "mob_fingerprint",
    serviceName: "Fingerprint Sensor Repair",
    category: "Mobile Repair",
    subCategory: "Doorstep Mobile Repair",
    price: 400,
    duration: "60 Min",
    imageUrl: "https://images.unsplash.com/photo-1550751827-4bd374c3f58b?w=600&q=80",
    description: "In-display or side-mounted fingerprint biometric scanner replacement and calibration.",
    rating: 4.8,
    isAvailable: true,
  },
  {
    id: "mob_face_unlock",
    serviceName: "Face Unlock Repair",
    category: "Mobile Repair",
    subCategory: "Doorstep Mobile Repair",
    price: 500,
    duration: "90 Min",
    imageUrl: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=600&q=80",
    description: "Dot projector, infrared camera sensor, and Face ID flex repair restoring secure unlocking.",
    rating: 4.9,
    isAvailable: true,
  },
];

export const OTHER_HOME_SERVICES_CATALOG: CatalogServiceItem[] = [
  // AC Repair & Service
  {
    id: "ac_service_jet",
    serviceName: "Split & Window AC Jet Cleaning",
    category: "AC Repair",
    subCategory: "Home Repair",
    price: 399,
    duration: "45 Min",
    imageUrl: "https://images.unsplash.com/photo-1621905251189-08b45d6a269e?w=600&q=80",
    description: "Power jet deep foam cleaning with indoor unit wash jacket and cooling check.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "ac_gas_refill",
    serviceName: "AC Gas Refill & Leak Check",
    category: "AC Repair",
    subCategory: "Home Repair",
    price: 1499,
    duration: "60 Min",
    imageUrl: "https://images.unsplash.com/photo-1581092160607-ee22621dd758?w=600&q=80",
    description: "Complete nitrogen leak test, vacuuming, and R32/R410A refrigerant refill.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "ac_install_uninstall",
    serviceName: "AC Installation / Uninstallation",
    category: "AC Repair",
    subCategory: "Home Repair",
    price: 999,
    duration: "90 Min",
    imageUrl: "https://images.unsplash.com/photo-1621905251189-08b45d6a269e?w=600&q=80",
    description: "Safe Split/Window AC mounting, copper pipe connection & drainage testing.",
    rating: 4.8,
    isAvailable: true,
  },

  // Electrician
  {
    id: "elec_wiring",
    serviceName: "Electrical Wiring & Short-Circuit Fix",
    category: "Electrician",
    subCategory: "Home Repair",
    price: 199,
    duration: "30 Min",
    imageUrl: "https://images.unsplash.com/photo-1621905252507-b35492cc74b4?w=600&q=80",
    description: "Doorstep diagnosis, circuit short-circuit check, and switchboard wiring repair.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "elec_fan_light",
    serviceName: "Ceiling Fan & Chandelier Installation",
    category: "Electrician",
    subCategory: "Home Repair",
    price: 149,
    duration: "30 Min",
    imageUrl: "https://images.unsplash.com/photo-1558618666-fcd25c85cd64?w=600&q=80",
    description: "Vibration-free ceiling fan, regulator, LED tube, or decorative light installation.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "elec_inverter_mcb",
    serviceName: "Inverter & MCB Box Setup",
    category: "Electrician",
    subCategory: "Home Repair",
    price: 399,
    duration: "60 Min",
    imageUrl: "https://images.unsplash.com/photo-1621905252507-b35492cc74b4?w=600&q=80",
    description: "Single/Double battery inverter connection and MCB trip breaker replacement.",
    rating: 4.8,
    isAvailable: true,
  },

  // Plumber
  {
    id: "plumb_drain",
    serviceName: "Plumbing Blockage & Tap Repair",
    category: "Plumber",
    subCategory: "Home Repair",
    price: 149,
    duration: "30 Min",
    imageUrl: "https://images.unsplash.com/photo-1585704032915-c3400ca199e7?w=600&q=80",
    description: "Sink pipe unblocking, tap leakage fix, and bathroom drainage overhaul.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "plumb_ro_filter",
    serviceName: "RO Water Purifier Full Service",
    category: "Plumber",
    subCategory: "Home Repair",
    price: 399,
    duration: "45 Min",
    imageUrl: "https://images.unsplash.com/photo-1585704032915-c3400ca199e7?w=600&q=80",
    description: "Sediment, carbon filter check, TDS testing, and membrane flush.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "plumb_motor_tank",
    serviceName: "Overhead Water Tank Cleaning",
    category: "Plumber",
    subCategory: "Home Repair",
    price: 599,
    duration: "60 Min",
    imageUrl: "https://images.unsplash.com/photo-1585704032915-c3400ca199e7?w=600&q=80",
    description: "High-pressure sludge extraction and antibacterial tank sanitization up to 1000L.",
    rating: 4.8,
    isAvailable: true,
  },

  // Home Cleaning
  {
    id: "clean_home_deep",
    serviceName: "Full Home Deep Cleaning (1BHK / 2BHK)",
    category: "Cleaning",
    subCategory: "Home Repair",
    price: 1499,
    duration: "180 Min",
    imageUrl: "https://images.unsplash.com/photo-1581578731548-c64695cc6952?w=600&q=80",
    description: "Floor scrubbing, cobweb removal, window glass shine, and full room sanitization.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "clean_bathroom",
    serviceName: "Bathroom & Tile Descaling",
    category: "Cleaning",
    subCategory: "Home Repair",
    price: 499,
    duration: "60 Min",
    imageUrl: "https://images.unsplash.com/photo-1584622650111-993a426fbf0a?w=600&q=80",
    description: "Hard-water stain removal, commode & washbasin disinfection, mirror polish.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "clean_kitchen",
    serviceName: "Kitchen & Chimney Grease Removal",
    category: "Cleaning",
    subCategory: "Home Repair",
    price: 699,
    duration: "90 Min",
    imageUrl: "https://images.unsplash.com/photo-1556911220-bff31c812dba?w=600&q=80",
    description: "Deep oil & soot degreaser wash for gas stove, tiles, cabinets, and chimney filter.",
    rating: 4.8,
    isAvailable: true,
  },

  // Appliance Repair (Laptop, Washing Machine, Refrigerator)
  {
    id: "app_laptop_pc",
    serviceName: "Laptop & PC Doorstep Diagnostic",
    category: "Appliance Repair",
    subCategory: "Home Repair",
    price: 499,
    duration: "60 Min",
    imageUrl: "https://images.unsplash.com/photo-1588872657578-7efd1f1555ed?w=600&q=80",
    description: "Hardware & OS fix, RAM/SSD upgrade, keyboard or hinge check for Dell, HP, Lenovo, Mac.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "app_washing_machine",
    serviceName: "Washing Machine Spin & Drain Repair",
    category: "Appliance Repair",
    subCategory: "Home Repair",
    price: 349,
    duration: "45 Min",
    imageUrl: "https://images.unsplash.com/photo-1626806787461-102c1bfaaea1?w=600&q=80",
    description: "Certified technicians for LG, Samsung, Whirlpool, IFB & Bosch front/top load units.",
    rating: 4.8,
    isAvailable: true,
  },
  {
    id: "app_refrigerator",
    serviceName: "Refrigerator Cooling & Gas Repair",
    category: "Appliance Repair",
    subCategory: "Home Repair",
    price: 349,
    duration: "60 Min",
    imageUrl: "https://images.unsplash.com/photo-1571175443880-49e1d25b2bc5?w=600&q=80",
    description: "Same-day compressor, thermostat, and freezer ice-block check for all brands.",
    rating: 4.9,
    isAvailable: true,
  },

  // Pest Control
  {
    id: "pest_cockroach_ant",
    serviceName: "Cockroach & Ant Herbal Gel Treatment",
    category: "Pest Control",
    subCategory: "Home Repair",
    price: 599,
    duration: "45 Min",
    imageUrl: "https://images.unsplash.com/photo-1581578731548-c64695cc6952?w=600&q=80",
    description: "100% kid & pet-safe odorless gel bait and spray with 90-day warranty.",
    rating: 4.9,
    isAvailable: true,
  },
  // Carpenter
  {
    id: "carp_door_lock",
    serviceName: "Door Lock, Hinge & Handle Repair",
    category: "Carpenter",
    subCategory: "Home Repair",
    price: 199,
    duration: "30 Min",
    imageUrl: "https://images.unsplash.com/photo-1504148455328-c376907d081c?w=600&q=80",
    description: "Main door lock fitting, tight hinge adjustment, and sliding bolt alignment.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "carp_furniture_fix",
    serviceName: "Bed, Wardrobe & Furniture Assembly",
    category: "Carpenter",
    subCategory: "Home Repair",
    price: 349,
    duration: "60 Min",
    imageUrl: "https://images.unsplash.com/photo-1504148455328-c376907d081c?w=600&q=80",
    description: "Modular wardrobe slider channel, drawer wheel, and wooden furniture repair.",
    rating: 4.8,
    isAvailable: true,
  },
  {
    id: "carp_curtain_drill",
    serviceName: "Curtain Rod, Shelf & Mirror Wall Drill",
    category: "Carpenter",
    subCategory: "Home Repair",
    price: 149,
    duration: "30 Min",
    imageUrl: "https://images.unsplash.com/photo-1504148455328-c376907d081c?w=600&q=80",
    description: "Precision wall drilling & anchor mounting for shelves, TV brackets & rods.",
    rating: 4.9,
    isAvailable: true,
  },
  {
    id: "pest_full_home",
    serviceName: "Complete Home Pest & Mosquito Shield",
    category: "Pest Control",
    subCategory: "Home Repair",
    price: 999,
    duration: "90 Min",
    imageUrl: "https://images.unsplash.com/photo-1584622650111-993a426fbf0a?w=600&q=80",
    description: "Full apartment barrier spray for mosquitoes, flies, lizards & crawling insects.",
    rating: 4.8,
    isAvailable: true,
  },
  {
    id: "pest_termite",
    serviceName: "Termite Control & Wood Protection",
    category: "Pest Control",
    subCategory: "Home Repair",
    price: 1499,
    duration: "120 Min",
    imageUrl: "https://images.unsplash.com/photo-1504148455328-c376907d081c?w=600&q=80",
    description: "Anti-termite drill-fill-seal wall and wardrobe treatment with 1-year protection.",
    rating: 4.9,
    isAvailable: true,
  },
];

export const ALL_SERVICES_CATALOG_LIST: CatalogServiceItem[] = [
  ...MEN_GROOMING_CATALOG,
  ...WOMEN_BEAUTY_CATALOG,
  ...MOBILE_REPAIR_CATALOG,
  ...OTHER_HOME_SERVICES_CATALOG,
];
