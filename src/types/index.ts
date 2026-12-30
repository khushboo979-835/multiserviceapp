export type UserRole =
  | "CUSTOMER"
  | "PROVIDER"
  | "ADMIN"
  | "SHOP_OWNER"
  | "SHOP_DELIVERY"
  | "INISHA_DELIVERY"
  | "TECHNICIAN";

export type KycStatus = "PENDING" | "APPROVED" | "REJECTED" | "NOT_SUBMITTED";

export interface GeoLocation {
  latitude: number;
  longitude: number;
  heading?: number | null;
  speed?: number | null;
  accuracy?: number | null;
  timestamp: number;
}

export interface SavedAddress {
  id: string;
  tag: "Home" | "Work" | "Other";
  state?: string;
  district?: string;
  block?: string;
  city: string;
  wardNumber?: number;
  mohalla?: string;
  road?: string;
  houseNo?: string;
  street: string;
  landmark?: string;
  pincode?: string;
  contactName?: string;
  receiverPhone?: string;
  formattedAddress: string;
  latitude?: number;
  longitude?: number;
  isDefault?: boolean;
}

export interface User {
  id: string;
  phoneNumber: string;
  phone?: string;
  role: UserRole;
  name?: string;
  email?: string;
  avatarUrl?: string;
  address?: string;
  city?: string;
  savedAddresses?: SavedAddress[];
  walletBalance?: number;
  kycStatus?: KycStatus;
  shopId?: string;
  assignedPartnerId?: string;
  loginId?: string;
  mustChangePassword?: boolean;
  isOnline?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface KycDocument {
  id: string;
  documentType: "AADHAAR" | "PAN" | "DRIVING_LICENSE" | "BUSINESS_REGISTRATION";
  documentUrl: string;
  status: KycStatus;
  rejectionReason?: string;
  uploadedAt: string;
}

export interface ProviderProfile {
  id: string;
  userId: string;
  partnerId?: string;
  name?: string;
  phone?: string;
  businessName?: string;
  servicesOffered: string[];
  kycStatus: KycStatus;
  documents: KycDocument[];
  isAvailable: boolean;
  currentLocation?: GeoLocation;
  averageRating: number;
  reviewCount: number;
  walletBalance: number;
  activeBookingId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  imageUrl: string;
  basePrice?: number;
  subcategories: Subcategory[];
  isActive: boolean;
}

export interface Subcategory {
  id: string;
  categoryId: string;
  name: string;
  slug: string;
  description: string;
  basePrice: number;
  imageUrl: string;
  formConfig: BookingFormConfig;
}

export type FormFieldType =
  | "TEXT"
  | "NUMBER"
  | "SELECT"
  | "MULTI_SELECT"
  | "DATE"
  | "TIME_SLOT"
  | "ADDRESS_GPS"
  | "IMAGE";

export interface FormFieldOption {
  label: string;
  value: string;
  priceModifier?: number;
}

export interface FormValidationRules {
  required: boolean;
  min?: number;
  max?: number;
  pattern?: string;
}

export interface FormField {
  id: string;
  label: string;
  type: FormFieldType;
  placeholder?: string;
  options?: FormFieldOption[];
  validation: FormValidationRules;
  priceModifierField?: boolean;
}

export interface BookingFormConfig {
  fields: FormField[];
}

export type BookingStatus =
  | "DRAFT"
  | "AWAITING_APPROVAL"
  | "PENDING_ADMIN_APPROVAL"
  | "APPROVED"
  | "ASSIGNED"
  | "PENDING_PROVIDER"
  | "ACCEPTED"
  | "EN_ROUTE"
  | "ARRIVED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED"
  | "REJECTED";

export type PaymentMethod = "UPI" | "WALLET" | "CASH_AFTER_SERVICE";

export type PaymentStatus = "PENDING" | "UNDER_REVIEW" | "SUCCESS" | "FAILED" | "REFUNDED";

export interface PricingDetail {
  basePrice: number;
  tax: number;
  commission: number;
  couponDiscount: number;
  addOnPrice: number;
  providerEarnings: number;
  finalAmount: number;
}

export interface BookingTimelineEvent {
  status: string;
  timestamp: string;
  note?: string;
}

export interface Booking {
  id: string;
  bookingId?: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  providerId?: string | null;
  providerName?: string | null;
  providerPhone?: string | null;
  providerVehicle?: string | null;
  assignedPartner?: {
    id?: string;
    partnerId?: string;
    name: string;
    phone: string;
    vehicleType?: string;
    vehicleNumber?: string;
    photo?: string;
    photoUrl?: string;
    rating?: number;
  } | null;
  serviceTitle?: string;
  serviceName?: string;
  categoryId: string;
  subcategoryId: string;
  formValues: Record<string, any>;
  selectedAddress: {
    formattedAddress: string;
    landmark?: string;
    latitude: number;
    longitude: number;
  };
  status: BookingStatus;
  otp?: string;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  utrNumber?: string;
  transactionId?: string;
  pricing: PricingDetail;
  repairShop?: {
    shopId?: string;
    name?: string;
    phone?: string;
    address?: string;
    latitude?: number;
    longitude?: number;
  } | null;
  repairLogistics?: {
    mode?: "PICKUP_SHOP_RETURN";
    stage?:
      | "AWAITING_PICKUP"
      | "PICKED_UP_FROM_CUSTOMER"
      | "AT_REPAIR_SHOP"
      | "REPAIRED_READY"
      | "OUT_FOR_RETURN"
      | "DELIVERED";
    pickupVerifiedAt?: string;
    droppedAtShopAt?: string;
    repairedAt?: string;
    returnOutAt?: string;
    deliveredAt?: string;
  } | null;
  timeline: BookingTimelineEvent[];
  scheduledDate: string;
  scheduledTime: string;
  createdAt: string;
  updatedAt: string;
}

export interface Slot {
  id: string;
  date: string;
  time: string;
  isAvailable: boolean;
}

export type TransactionType =
  | "DEPOSIT"
  | "WITHDRAWAL"
  | "BOOKING_PAYMENT"
  | "COMMISSION"
  | "REFUND"
  | "BONUS";

export interface Transaction {
  id: string;
  walletId: string;
  amount: number;
  type: TransactionType;
  status: "PENDING" | "SUCCESS" | "FAILED";
  referenceId?: string;
  description: string;
  createdAt: string;
}

export interface Wallet {
  id: string;
  userId: string;
  balance: number;
  transactions: Transaction[];
  createdAt: string;
  updatedAt: string;
}

export interface Review {
  id: string;
  bookingId: string;
  reviewerId: string;
  reviewerName: string;
  reviewerAvatarUrl?: string;
  targetId: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface SocketEventPayloads {
  "provider:update-location": {
    providerId: string;
    location: GeoLocation;
  };
  "provider:location-changed": {
    providerId: string;
    location: GeoLocation;
  };
  "booking:join-room": {
    bookingId: string;
  };
  "booking:status-changed": {
    bookingId: string;
    status: BookingStatus;
    timeline: BookingTimelineEvent[];
  };
  "booking:accepted": {
    bookingId: string;
    providerId: string;
    providerName: string;
    providerPhone: string;
    providerLocation: GeoLocation;
  };
  "chat:send-message": {
    bookingId: string;
    senderId: string;
    text: string;
    timestamp: string;
  };
  "chat:message-received": {
    bookingId: string;
    senderId: string;
    text: string;
    timestamp: string;
  };
}

export type ProductTypeCategory =
  | "MOBILE_PHONES"
  | "MOBILE_ACCESSORIES"
  | "GROCERY"
  | "BEAUTY_PARLOUR"
  | "HOME_NEEDS"
  | "ELECTRONICS"
  | "FRESH_VEGGIES_FRUITS"
  | "SNACKS_BEVERAGES"
  | "FOOTWEAR"
  | "MENS_FASHION"
  | "WOMENS_FASHION";

export interface MobileRepairIssueOption {
  name: string;
  price: number;
  description?: string;
}

export interface MobileModelRepairPricing {
  modelName: string;
  repairs: MobileRepairIssueOption[];
}

export interface MobileBrand {
  id: string;
  name: string;
  logoUrl: string;
  models: string[];
  repairs: MobileRepairIssueOption[];
  modelPricing?: MobileModelRepairPricing[];
}

export interface ProductVariant {
  name: string;
  options: string[];
  price?: number;
  mrp?: number;
  image?: string;
}

export interface ProductSpecification {
  label: string;
  value: string;
}

export interface Product {
  id: string;
  shopId?: string;
  shopName?: string;
  productType?: "RETAIL" | "FOOD" | "GROCERY" | "ELECTRONICS";
  name: string;
  category: ProductTypeCategory;
  categoryName: string;
  description: string;
  price: number;
  originalPrice: number;
  mrp?: number;
  discountPercentage: number;
  unit: string;
  imageUrl: string;
  images?: string[];
  inStock: boolean;
  stock?: number;
  rating: number;
  ratingsCount?: number;
  deliveryTimeMins: number;
  sellerName?: string;
  brand?: string;
  offerTitle?: string;
  couponCode?: string;
  offerDescription?: string;
  badgeText?: string;
  foodAttributes?: {
    isVeg: boolean;
    prepTimeMins?: number;
    spicyLevel?: string;
    calories?: number;
  };
  groceryAttributes?: {
    shelfLifeDays?: number;
    isPerishable?: boolean;
    originCountry?: string;
  };
  electronicsAttributes?: {
    warrantyMonths?: number;
    brand?: string;
    modelNumber?: string;
    inTheBox?: string[];
  };
  variants?: ProductVariant[];
  specifications?: ProductSpecification[];
}

export type ShopCategory =
  | "RESTAURANT"
  | "GROCERY"
  | "MOBILE_ELECTRONICS"
  | "SWEETS_BAKERY"
  | "BEAUTY_WELLNESS"
  | "GENERAL";

export interface Shop {
  _id?: string;
  shopId: string;
  ownerId?: string;
  name: string;
  legalName?: string;
  category: ShopCategory;
  subCategories: string[];
  description: string;
  logoUrl: string;
  coverImageUrl: string;
  phone: string;
  email?: string;
  address: {
    street: string;
    landmark?: string;
    city: string;
    state: string;
    pincode: string;
  };
  location: {
    type: string;
    coordinates: [number, number];
  };
  openingHours: {
    openTime: string;
    closeTime: string;
    isOpen: boolean;
  };
  deliverySettings: {
    deliveryModel: "SHOP_DELIVERY" | "INISHA_DELIVERY" | "HYBRID";
    radiusKm: number;
    minOrderAmount: number;
    baseDeliveryFee: number;
    freeDeliveryThreshold: number;
    estimatedPrepMins: number;
  };
  commissionRate: number;
  rating: number;
  ratingsCount: number;
  ownerName?: string;
  shopLogo?: string;
  shopBanner?: string;
  gstNumber?: string;
  fssaiLicenseNumber?: string;
  panNumber?: string;
  aadhaarNumber?: string;
  bankAccountNumber?: string;
  ifscCode?: string;
  licenseDocumentUrl?: string;
  isApproved?: boolean;
  kycStatus?: "PENDING" | "APPROVED" | "REJECTED";
  rejectionReason?: string;
  isActive: boolean;
  featured: boolean;
}

export type StoreOrderStatus =
  | "AWAITING_APPROVAL"
  | "PENDING_ADMIN_APPROVAL"
  | "APPROVED"
  | "ADMIN_APPROVED"
  | "ASSIGNED"
  | "RIDER_ASSIGNED"
  | "RIDER_ACCEPTED"
  | "PICKED_UP"
  | "PENDING"
  | "PLACED"
  | "ACCEPTED"
  | "SHOP_ACCEPTED"
  | "SHOP_REJECTED"
  | "PACKED"
  | "PREPARING"
  | "READY_FOR_PICKUP"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export interface StoreOrder {
  id: string;
  orderNumber: string;
  shopId?: string;
  shopName?: string;
  items: CartItem[];
  itemTotal: number;
  deliveryFee: number;
  discountAmount: number;
  giftWrapFee: number;
  taxAmount?: number;
  totalAmount: number;
  status: StoreOrderStatus;
  otp: string;
  pickupOtp?: string;
  deliveryOtp?: string;
  isGift: boolean;
  giftRecipientName?: string;
  giftMessage?: string;
  deliveryAddress: string;
  paymentMethod: string;
  paymentStatus: "PAID" | "PENDING_COD";
  deliveryPartner?: {
    id?: string;
    name: string;
    phone: string;
    vehicleNumber: string;
    photoUrl?: string;
    rating: number;
  } | null;
  placedAt: string;
  estimatedDeliveryTime: string;
}

export interface CartItem {
  product: Product;
  quantity: number;
  selectedVariant?: string;
}

export interface Coupon {
  code: string;
  discountType: "PERCENTAGE" | "FLAT";
  discountValue: number;
  minOrderValue: number;
  maxDiscount?: number;
  description: string;
  expiresAt: string;
}

export interface AIChatMessage {
  id: string;
  sender: "user" | "ai";
  text: string;
  timestamp: string;
  actionPayload?: {
    type: "OPEN_SERVICE" | "OPEN_PRODUCT" | "APPLY_COUPON";
    targetId: string;
    title: string;
  };
}

export interface GSTInvoice {
  invoiceNumber: string;
  invoiceDate: string;
  companyName: string;
  companyGstin: string;
  customerName: string;
  customerPhone: string;
  serviceAddress: string;
  serviceName: string;
  hsnSacCode: string;
  basePrice: number;
  cgstAmount: number;
  sgstAmount: number;
  convenienceFee: number;
  discountAmount: number;
  totalAmount: number;
  paymentMethod: string;
  paymentStatus: string;
}

export interface WithdrawalRequest {
  id: string;
  providerId: string;
  providerName: string;
  amount: number;
  payoutMethod: "UPI" | "BANK_TRANSFER";
  upiId?: string;
  bankAccount?: {
    accountNumber: string;
    ifscCode: string;
    bankName: string;
    accountHolder: string;
  };
  status: "PENDING" | "APPROVED" | "REJECTED";
  requestedAt: string;
  processedAt?: string;
}

export interface FranchiseCity {
  id: string;
  cityName: string;
  state: string;
  isActive: boolean;
  managerName: string;
  managerPhone: string;
  totalProviders: number;
  monthlyGmv: number;
}

export interface DisputeTicket {
  id: string;
  bookingId: string;
  customerId: string;
  customerName: string;
  providerId?: string;
  issueType: "POOR_SERVICE" | "OVERCHARGED" | "NO_SHOW" | "DAMAGED_ITEM" | "OTHER";
  description: string;
  status: "OPEN" | "INVESTIGATING" | "REFUNDED" | "RESOLVED";
  refundAmount?: number;
  createdAt: string;
}

export interface AttendanceRecord {
  date: string;
  checkInTime: string;
  checkOutTime?: string;
  totalHours: number;
  status: "PRESENT" | "HALF_DAY" | "ABSENT";
}

export interface CatalogServiceItem {
  id: string;
  serviceName: string;
  category: string;
  subCategory: string;
  price: number;
  discountedPrice?: number;
  duration: string;
  imageUrl: string;
  description: string;
  rating?: number;
  isAvailable?: boolean;
}

export interface CatalogShop {
  id: string;
  name: string;
  ownerName?: string;
  phone?: string;
  category: string;
  description?: string;
  address?: string;
  city?: string;
  pincode?: string;
  imageUrl: string;
  bannerUrl?: string;
  rating: number;
  totalRatings?: number;
  isOpenNow: boolean;
  deliveryRadiusKm?: number;
  deliveryTimeMinutes?: number;
  minOrderAmount?: number;
  commissionRate?: number;
  location?: {
    latitude: number;
    longitude: number;
    address?: string;
  };
}
