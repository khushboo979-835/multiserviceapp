import { Request, Response } from "express";
import crypto from "crypto";
import mongoose from "mongoose";
import Order, { IOrder, OrderStatus } from "../models/Order";
import Shop from "../models/Shop";
import Product from "../models/Product";
import Delivery from "../models/Delivery";
import Coupon from "../models/Coupon";
import { User } from "../models/User";
import { dispatchNotification } from "../services/notification.service";
import { AuthenticatedRequest, verifyJwtToken } from "../middleware/auth.middleware";
import {
  generateTaxInvoicePdf,
  signInvoiceDownloadToken,
  verifyInvoiceDownloadToken,
} from "../utils/pdfInvoice";
import { DeliveryPartner } from "../models/DeliveryPartner";
import { Partner } from "../models/Partner";
import {
  assignOrderRiderAtomic,
  getValidPartnerLocation,
  isFakeOrDefaultCoordinate,
  isRecentLocation,
  releasePartnerSlotAtomic,
  sendWithdrawalToPartner,
  unassignJobAtomic,
} from "../services/partnerDispatch.service";
import {
  normalizeOrderStatus,
  normalizePhoneLast10,
  validateOrderTransition,
} from "../utils/bookingLifecycle";
import { checkServiceability } from "../services/serviceability.service";

/**
 * Shared unit-price resolver used by both /orders/quote and /orders/checkout.
 * Ensures variant pricing matches Customer Product Detail, Cart, Admin, and Invoice PDF.
 */
const resolveProductUnitPrice = (prod: any, rawVariant?: string): number => {
  let resolved = Number(prod?.price) || 0;
  const variantText = String(rawVariant || "").trim();
  if (!variantText || !Array.isArray(prod?.variants) || prod.variants.length === 0) {
    return resolved;
  }

  const tokens = variantText
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);

  for (const variantGroup of prod.variants) {
    const groupPrice = Number(variantGroup?.price);
    if (!Number.isFinite(groupPrice) || groupPrice <= 0) continue;

    const groupName = String(variantGroup?.name || "").trim().toLowerCase();
    const options = Array.isArray(variantGroup?.options)
      ? variantGroup.options.map((o: any) => String(o || "").trim().toLowerCase()).filter(Boolean)
      : [];

    const matched = options.some((opt: string) =>
      tokens.some(
        (tok) =>
          tok === opt ||
          (groupName && tok === `${groupName}: ${opt}`) ||
          (groupName && tok === `${groupName}:${opt}`)
      )
    );

    if (matched) {
      resolved = groupPrice;
    }
  }

  return resolved;
};

const isAssignedRiderForOrder = (req: AuthenticatedRequest, order: any): boolean => {
  if (req.user?.role === "ADMIN") return true;
  const rawUserId = String(req.user?.id || req.user?.userId || "");
  const partnerClaim = String(req.user?.assignedPartnerId || "");
  const cleanPhone = normalizePhoneLast10(req.user?.phoneNumber || req.user?.phone || "");
  const orderPhone = normalizePhoneLast10(
    order?.assignedPartner?.phone || order?.deliveryInfo?.partnerPhone || ""
  );
  const candidateIds = [
    order?.assignedPartner?.id,
    order?.assignedPartner?.partnerId,
    order?.deliveryInfo?.partnerId,
  ]
    .filter(Boolean)
    .map(String);

  if (rawUserId && candidateIds.includes(rawUserId)) return true;
  if (partnerClaim && candidateIds.includes(partnerClaim)) return true;
  if (cleanPhone && orderPhone && cleanPhone === orderPhone) return true;
  return false;
};

const emitOrderToRooms = (io: any, order: any, payload: Record<string, any>) => {
  if (!io || !order) return;
  const orderId = String(order.orderId || order._id);
  const custPhone = normalizePhoneLast10(order.customerPhone || order.deliveryAddress?.phone || "");
  const partnerPhone = normalizePhoneLast10(order.assignedPartner?.phone || order.deliveryInfo?.partnerPhone || "");

  const rooms = new Set<string>([
    "admins",
    `order_${orderId}`,
    `order_${order._id}`,
    ...(order.customerId ? [`user:${order.customerId}`] : []),
    ...(order.userId ? [`user:${String(order.userId)}`] : []),
    ...(custPhone ? [`user:${custPhone}`] : []),
    ...(order.shopId ? [`shop:${order.shopId}`] : []),
    ...(order.assignedPartner?.id ? [`partner:${order.assignedPartner.id}`] : []),
    ...(order.deliveryInfo?.partnerId ? [`partner:${order.deliveryInfo.partnerId}`] : []),
    ...(partnerPhone ? [`partner:${partnerPhone}`] : []),
  ]);

  rooms.forEach((room) => {
    io.to(room).emit(`order:${orderId}:status`, payload);
    io.to(room).emit("order:status_update", payload);
    io.to(room).emit("order:status-changed", payload);
  });
};

/**
 * Generate 4-digit secure numeric OTP
 */
const generateOtp4 = (): string => {
  return crypto.randomInt(1000, 10000).toString();
};

/**
 * POST /api/orders/checkout
 * Place atomic customer order with single-shop cart enforcement
 */
export const createOrder = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const {
      shopId,
      items,
      deliveryAddress,
      paymentMethod = "COD",
      orderNotes = "",
      couponCode = "",
      isGift = false,
      giftRecipientName = "",
      giftMessage = "",
      idempotencyKey: rawBodyKey,
    } = req.body;

    const idempotencyKey = String(
      rawBodyKey || req.headers["x-idempotency-key"] || ""
    ).trim() || undefined;

    if (idempotencyKey) {
      const existingOrder = await Order.findOne({ idempotencyKey });
      if (existingOrder) {
        return res.status(200).json({
          success: true,
          message: `Order #${existingOrder.orderNumber} already recorded.`,
          order: existingOrder,
          deduplicated: true,
        });
      }
    }

    if (!shopId) {
      return res.status(400).json({
        success: false,
        message: "Shop ID is required to place an order.",
      });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Cart is empty. Please add items to checkout.",
      });
    }

    if (!deliveryAddress || !deliveryAddress.street || !deliveryAddress.phone) {
      return res.status(400).json({
        success: false,
        message: "Valid delivery address and contact phone number are required.",
      });
    }
    const customerCoords = Array.isArray(deliveryAddress.coordinates) && deliveryAddress.coordinates.length === 2
      ? [Number(deliveryAddress.coordinates[0]), Number(deliveryAddress.coordinates[1])]
      : [Number(deliveryAddress.longitude), Number(deliveryAddress.latitude)];
    if (
      !Number.isFinite(customerCoords[0]) ||
      !Number.isFinite(customerCoords[1]) ||
      isFakeOrDefaultCoordinate(customerCoords[1], customerCoords[0])
    ) {
      return res.status(400).json({
        success: false,
        message: "A valid delivery latitude and longitude are required to place an order.",
      });
    }

    const svcCheck = await checkServiceability(
      {
        lat: customerCoords[1],
        lng: customerCoords[0],
        pincode: deliveryAddress.pincode,
        state: deliveryAddress.state,
        district: deliveryAddress.district,
        block: deliveryAddress.block,
        city: deliveryAddress.city,
        wardNumber: deliveryAddress.wardNumber,
      },
      { requireCoordinates: true, bypassZeroAreaInTest: true }
    );
    if (!svcCheck.serviceable) {
      return res.status(422).json({
        success: false,
        code: "UNSERVICEABLE_AREA",
        serviceable: false,
        message: svcCheck.message || "Not serviceable in your area.",
      });
    }

    const isPlatformShopId = (id?: string | null) =>
      Boolean(id) && ["inisha_official", "inisha_retail", "default"].includes(String(id));

    const resolveHubCoordinates = async (): Promise<[number, number]> => {
      const candidateShops = await Shop.find({ isActive: true })
        .select("location")
        .sort({ createdAt: 1 })
        .limit(10)
        .lean();
      for (const candidate of candidateShops) {
        const coords = candidate?.location?.coordinates;
        if (
          Array.isArray(coords) &&
          coords.length === 2 &&
          !isFakeOrDefaultCoordinate(Number(coords[1]), Number(coords[0]))
        ) {
          return [Number(coords[0]), Number(coords[1])];
        }
      }
      return [Number(customerCoords[0]), Number(customerCoords[1])];
    };

    // Verify shop exists and is open (auto-provision official platform store when admin catalog products checkout via "inisha_official")
    let shop = await Shop.findOne({ shopId });
    if (!shop && isPlatformShopId(shopId)) {
      const firstProdId = String(items[0]?.productId || "");
      const firstOr: any[] = [{ id: firstProdId }];
      if (mongoose.Types.ObjectId.isValid(firstProdId)) {
        firstOr.push({ _id: firstProdId });
      }
      const catalogProdExists = await Product.exists({ $or: firstOr });
      if (catalogProdExists) {
        const hubCoords = await resolveHubCoordinates();
        shop = await Shop.findOneAndUpdate(
          { shopId: "inisha_official" },
          {
            $setOnInsert: {
              shopId: "inisha_official",
              name: "Inisha Retail Partner",
              shopName: "Inisha Retail Partner",
              vertical: "STORE",
              category: "MOBILE_ELECTRONICS",
              phone: "+919507860048",
              address: {
                street: deliveryAddress.street || "Inisha Central Fulfillment Hub",
                city: deliveryAddress.city || "Bhagalpur",
                state: "Bihar",
                pincode: deliveryAddress.pincode || "813210",
              },
              location: {
                type: "Point",
                coordinates: hubCoords,
              },
              openingHours: {
                openTime: "08:00 AM",
                closeTime: "10:00 PM",
                isOpen: true,
              },
              deliverySettings: {
                deliveryModel: "INISHA_DELIVERY",
                radiusKm: 25,
                minOrderAmount: 0,
                baseDeliveryFee: 25,
                freeDeliveryThreshold: 499,
                estimatedPrepMins: 20,
              },
              kycStatus: "APPROVED",
              isApproved: true,
              isActive: true,
              isVerified: true,
            },
          },
          { upsert: true, new: true }
        );
      }
    }

    if (!shop) {
      return res.status(404).json({
        success: false,
        message: "The requested shop was not found.",
      });
    }

    let shopCoords = shop.location?.coordinates;
    if (
      isPlatformShopId(shop.shopId) &&
      (!Array.isArray(shopCoords) ||
        shopCoords.length !== 2 ||
        isFakeOrDefaultCoordinate(Number(shopCoords[1]), Number(shopCoords[0])))
    ) {
      const repairedCoords = await resolveHubCoordinates();
      await Shop.updateOne(
        { _id: shop._id },
        { $set: { "location.type": "Point", "location.coordinates": repairedCoords } }
      );
      shopCoords = repairedCoords;
    }

    if (
      !Array.isArray(shopCoords) ||
      shopCoords.length !== 2 ||
      isFakeOrDefaultCoordinate(Number(shopCoords[1]), Number(shopCoords[0]))
    ) {
      return res.status(400).json({
        success: false,
        message: "This shop does not have a verified pickup location yet.",
      });
    }

    if (shop.openingHours?.isOpen === false) {
      return res.status(400).json({
        success: false,
        message: `${shop.name} is currently closed. Please check opening hours.`,
      });
    }

    // Single-Store Cart Verification: Fetch product records and enforce strict single-shop + server pricing
    let subtotal = 0;
    const validatedItems: any[] = [];

    for (const item of items) {
      if (!item.productId) {
        return res.status(400).json({ success: false, message: "Each cart item requires a productId." });
      }
      const prodOr: any[] = [{ id: String(item.productId) }];
      if (mongoose.Types.ObjectId.isValid(String(item.productId))) {
        prodOr.push({ _id: String(item.productId) });
      }
      const prod = await Product.findOne({ $or: prodOr });

      if (!prod) {
        return res.status(400).json({
          success: false,
          message: `Product '${item.name || item.productId}' is no longer available in catalog.`,
        });
      }

      if (
        prod.shopId &&
        String(prod.shopId) !== String(shop.shopId) &&
        !(isPlatformShopId(prod.shopId) && isPlatformShopId(shop.shopId))
      ) {
        return res.status(400).json({
          success: false,
          message: `Cart must contain items from a single shop (${shop.name}) only.`,
        });
      }

      if (prod.inStock === false) {
        return res.status(400).json({
          success: false,
          message: `'${prod.name}' is currently out of stock.`,
        });
      }

      const itemPrice = resolveProductUnitPrice(prod, item?.variant);
      if (!Number.isFinite(itemPrice) || itemPrice <= 0) {
        return res.status(400).json({
          success: false,
          message: `Invalid price for '${prod.name}'.`,
        });
      }

      const itemName = prod.name;
      const itemQty = Math.max(1, parseInt(item.quantity, 10) || 1);
      const itemImage = prod.imageUrl || "";
      const foodType =
        prod.foodAttributes?.isVeg !== undefined
          ? prod.foodAttributes.isVeg
            ? "VEG"
            : "NON_VEG"
          : item.foodType;

      subtotal += itemPrice * itemQty;

      validatedItems.push({
        productId: prod.id || prod._id.toString(),
        name: itemName,
        price: itemPrice,
        originalPrice: prod.originalPrice || itemPrice,
        quantity: itemQty,
        variant: item.variant || "",
        imageUrl: itemImage,
        foodType,
      });
    }

    // Check minimum order amount
    const minOrder = shop.deliverySettings?.minOrderAmount || 0;
    if (subtotal < minOrder) {
      return res.status(400).json({
        success: false,
        message: `Minimum order amount for ${shop.name} is ₹${minOrder}. Please add more items.`,
      });
    }

    // Calculate delivery, packaging/gift, coupon discount, 5% GST & final total (Single Source of Truth)
    const freeDeliveryThreshold = shop.deliverySettings?.freeDeliveryThreshold || 499;
    const baseDeliveryFee = shop.deliverySettings?.baseDeliveryFee ?? 25;
    const deliveryFee = subtotal >= freeDeliveryThreshold ? 0 : baseDeliveryFee;
    const packagingFee = (shop.category === "RESTAURANT" ? 15 : 0) + (Boolean(isGift) ? 30 : 0);

    let discount = 0;
    const cleanCoupon = String(couponCode || "").trim().toUpperCase();
    if (cleanCoupon) {
      const couponDoc = await Coupon.findOne({ code: cleanCoupon, isActive: true }).lean<any>().catch(() => null);
      if (couponDoc && (!couponDoc.expiresAt || new Date() <= new Date(couponDoc.expiresAt))) {
        const minVal = Number(couponDoc.minOrderValue || 0);
        if (subtotal >= minVal) {
          if (couponDoc.discountType === "PERCENTAGE") {
            discount = Math.round((subtotal * Number(couponDoc.discountValue || 0)) / 100);
            if (couponDoc.maxDiscount) {
              discount = Math.min(discount, Number(couponDoc.maxDiscount));
            }
          } else {
            discount = Number(couponDoc.discountValue || 0);
          }
          discount = Math.max(0, Math.min(discount, subtotal));
        }
      }
    }

    const taxableAmount = Math.max(0, subtotal - discount);
    const tax = Math.round(taxableAmount * 0.05); // 5% GST
    const total = Math.max(0, taxableAmount + deliveryFee + packagingFee + tax);

    // OTPs will ONLY be generated once Admin assigns a real partner
    const pickupOtp = "";
    const deliveryOtp = "";

    const timestamp = Date.now().toString().slice(-6);
    const randSuffix = crypto.randomInt(10, 99);
    const orderId = `ord_${Date.now()}_${randSuffix}`;
    const orderNumber = `IN-${shop.category.slice(0, 3).toUpperCase()}-${timestamp}${randSuffix}`;

    const rawUserId = req.user?.id || req.user?.userId;
    if (!rawUserId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required to place an order.",
      });
    }

    let userObjectId: mongoose.Types.ObjectId;
    let actualUser: any = null;

    if (mongoose.Types.ObjectId.isValid(rawUserId)) {
      userObjectId = new mongoose.Types.ObjectId(rawUserId);
      actualUser = await User.findById(userObjectId);
    } else {
      const cleanPhone = String(req.user?.phoneNumber || req.user?.phone || deliveryAddress?.phone || "").replace(/\D/g, "").slice(-10);
      if (cleanPhone) {
        actualUser = await User.findOne({
          $or: [{ phoneNumber: `+91${cleanPhone}` }, { phoneNumber: cleanPhone }],
        });
      }
      if (!actualUser && cleanPhone) {
        actualUser = await User.create({
          phoneNumber: `+91${cleanPhone}`,
          role: "CUSTOMER",
          name: req.user?.name || req.body.customerName || "Customer",
          walletBalance: 0,
          isVerified: true,
        });
      }
      userObjectId = actualUser ? (actualUser._id as mongoose.Types.ObjectId) : new mongoose.Types.ObjectId();
    }

    const customerId = userObjectId.toString();
    const customerName = actualUser?.name || req.user?.name || req.body.customerName || "Customer";
    const customerPhone = actualUser?.phoneNumber || req.user?.phoneNumber || deliveryAddress.phone;

    const newOrder = await Order.create({
      orderId,
      orderNumber,
      userId: userObjectId,
      customerId,
      customerName,
      customerPhone,
      shopId: shop.shopId,
      shopName: shop.name,
      items: validatedItems,
      pricing: {
        subtotal,
        deliveryFee,
        packagingFee,
        tax,
        discount,
        total,
      },
      deliveryAddress: {
        state: deliveryAddress.state || "",
        district: deliveryAddress.district || "",
        block: deliveryAddress.block || "",
        city: deliveryAddress.city || "",
        ...(deliveryAddress.wardNumber ? { wardNumber: Number(deliveryAddress.wardNumber) } : {}),
        mohalla: deliveryAddress.mohalla || "",
        road: deliveryAddress.road || "",
        houseNo: deliveryAddress.houseNo || "",
        street: deliveryAddress.street,
        landmark: deliveryAddress.landmark || "",
        pincode: deliveryAddress.pincode || "",
        contactName: deliveryAddress.contactName || "",
        coordinates: [Number(customerCoords[0]), Number(customerCoords[1])],
        phone: deliveryAddress.phone,
      },
      status: "PENDING_ADMIN_APPROVAL",
      assignedPartner: null,
      deliveryInfo: {
        deliveryModel: shop.deliverySettings?.deliveryModel === "SHOP_DELIVERY" ? "SHOP_DELIVERY" : "INISHA_DELIVERY",
        pickupOtp,
        deliveryOtp,
      },
      paymentMethod,
      paymentStatus: paymentMethod === "COD" ? "PENDING" : paymentMethod === "UPI" ? "UNDER_REVIEW" : "COMPLETED",
      cashCollected: false,
      ...(idempotencyKey ? { idempotencyKey } : {}),
      orderNotes:
        Boolean(isGift) && giftRecipientName
          ? `${orderNotes ? `${orderNotes} | ` : ""}Gift for ${giftRecipientName}${giftMessage ? `: ${giftMessage}` : ""}`
          : orderNotes,
      estimatedDeliveryTime: "Waiting for shop confirmation",
      statusHistory: [
        {
          status: "PENDING_ADMIN_APPROVAL",
          timestamp: new Date(),
          by: { role: req.user?.role || "CUSTOMER", id: customerId, name: customerName },
          note: `Order #${orderNumber} placed at ${shop.name}. Awaiting Admin approval.`,
        },
      ],
    });

    const io = req.app.get("io");
    const orderNotifPayload = {
      type: "NEW_ORDER",
      id: newOrder._id,
      orderId: newOrder.orderId,
      orderNumber: newOrder.orderNumber,
      customerName: newOrder.customerName || "Customer",
      customerPhone: newOrder.customerPhone || newOrder.deliveryAddress?.phone || "",
      service: `${newOrder.items.length} Items from ${shop.name}`,
      amount: newOrder.pricing.total,
      paymentMethod: newOrder.paymentMethod,
      address: newOrder.deliveryAddress?.street,
      time: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
      timestamp: Date.now(),
    };

    if (io) {
      io.to(`shop:${shop.shopId}`).emit("shop:new-order", {
        orderId: newOrder.orderId,
        orderNumber: newOrder.orderNumber,
        total: newOrder.pricing.total,
        itemsCount: newOrder.items.length,
        customerName: newOrder.customerName,
      });
    }

    await dispatchNotification({
      io,
      kind: "ORDER",
      recipientRole: "ADMIN",
      recipientId: "admin",
      type: "NEW_ORDER",
      title: "New Marketplace Store Order!",
      message: `${newOrder.customerName} placed order #${newOrder.orderNumber} from ${shop.name} (₹${newOrder.pricing.total})`,
      referenceId: newOrder.orderNumber,
      entityId: newOrder.orderId,
      link: `/orders?search=${encodeURIComponent(newOrder.orderNumber)}`,
      customerName: newOrder.customerName || "Customer",
      customerPhone: newOrder.customerPhone || "",
      amount: newOrder.pricing.total,
      socketEvent: "admin:order:new",
      socketPayload: orderNotifPayload,
    });
    await dispatchNotification({
      io,
      kind: "ORDER",
      recipientRole: "CUSTOMER",
      recipientId: customerId,
      recipientPhone: newOrder.customerPhone,
      type: "NEW_ORDER",
      title: "Order Placed",
      message: `Your order #${newOrder.orderNumber} from ${shop.name} is placed and awaiting confirmation.`,
      referenceId: newOrder.orderNumber,
      entityId: newOrder.orderId,
      link: `/(customer)/track-order/${newOrder.orderId}`,
      customerName: newOrder.customerName,
      customerPhone: newOrder.customerPhone,
      amount: newOrder.pricing.total,
      socketEvent: "order:status-changed",
      socketPayload: orderNotifPayload,
    });

    return res.status(201).json({
      success: true,
      message: "Order placed successfully!",
      order: newOrder,
    });
  } catch (error: any) {
    console.error("createOrder error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to place order",
      error: error?.message,
    });
  }
};

/**
 * GET /api/orders/my-orders
 * Customer retrieves their order history
 */
export const getMyOrders = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rawUserId = req.user?.id || req.user?.userId;
    if (!rawUserId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required to fetch personal orders.",
      });
    }

    const rawPhone = req.user?.phoneNumber || req.user?.phone || "";
    const cleanPhone = String(rawPhone).replace(/\D/g, "").slice(-10);

    const userConditions: any[] = [{ customerId: rawUserId }];
    if (mongoose.Types.ObjectId.isValid(rawUserId)) {
      userConditions.push({ userId: new mongoose.Types.ObjectId(rawUserId) });
      userConditions.push({ userId: rawUserId });
    }
    if (cleanPhone) {
      userConditions.push({ customerPhone: `+91${cleanPhone}` });
      userConditions.push({ customerPhone: `+91 ${cleanPhone}` });
      userConditions.push({ customerPhone: cleanPhone });
      userConditions.push({ customerPhone: new RegExp(cleanPhone + "$") });
    }

    const orders = await Order.find({ $or: userConditions }).sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: orders.length,
      orders,
    });
  } catch (error: any) {
    console.error("getMyOrders error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch orders",
      error: error?.message,
    });
  }
};

/**
 * GET /api/orders/shop/:shopId
 * Merchant views all orders for their shop
 */
export const getShopOrders = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { shopId } = req.params;
    const { status } = req.query;

    if (req.user?.role !== "ADMIN") {
      if (!req.user?.shopId || (shopId && shopId.toLowerCase() !== "all" && req.user.shopId !== shopId)) {
        return res.status(403).json({ success: false, message: "Forbidden: cannot view another shop's orders" });
      }
    }

    const filter: any = {};
    if (shopId && shopId.toLowerCase() !== "all") {
      filter.shopId = shopId;
    }
    if (status && status !== "ALL") {
      filter.status = status;
    }

    const orders = await Order.find(filter).sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: orders.length,
      orders,
    });
  } catch (error: any) {
    console.error("getShopOrders error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch shop orders",
      error: error?.message,
    });
  }
};

/**
 * GET /api/orders/:id
 * Single order details
 */
export const getOrderById = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const order = await Order.findOne({
      $or: [{ orderId: id }, { orderNumber: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }],
    });

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    const rawUserId = String(req.user?.id || req.user?.userId || "");
    const cleanPhone = String(req.user?.phoneNumber || req.user?.phone || "").replace(/\D/g, "").slice(-10);
    const orderPhone = String(order.customerPhone || order.deliveryAddress?.phone || "").replace(/\D/g, "").slice(-10);
    const isAdmin = req.user?.role === "ADMIN";
    const isOwner =
      (rawUserId && (order.customerId === rawUserId || String(order.userId) === rawUserId)) ||
      (cleanPhone && orderPhone === cleanPhone);
    const isShopOwner = req.user?.role === "SHOP_OWNER" && req.user?.shopId === order.shopId;
    const isAssignedRider =
      (rawUserId && (order.assignedPartner?.id === rawUserId || order.deliveryInfo?.partnerId === rawUserId)) ||
      (req.user?.assignedPartnerId &&
        (order.assignedPartner?.partnerId === req.user.assignedPartnerId ||
          order.deliveryInfo?.partnerId === req.user.assignedPartnerId));

    if (!isAdmin && !isOwner && !isShopOwner && !isAssignedRider) {
      return res.status(403).json({ success: false, message: "Forbidden: unauthorized to view this order" });
    }

    const orderObj: any = order.toObject ? order.toObject() : { ...order };
    // Filter driverCoords to only valid recent GPS telemetry when a rider is assigned
    const assignedRiderId = orderObj.deliveryInfo?.partnerId || orderObj.assignedPartner?.partnerId;
    const hasRecentOrderGps =
      Boolean(assignedRiderId) &&
      orderObj.driverCoords?.latitude &&
      orderObj.driverCoords?.longitude &&
      isRecentLocation(orderObj.driverCoords.updatedAt) &&
      !isFakeOrDefaultCoordinate(orderObj.driverCoords.latitude, orderObj.driverCoords.longitude);

    // Hydrate assigned rider details from Partner collection so customers always see real name, phone & vehicle
    if (assignedRiderId) {
      const pDoc = await Partner.findOne({ partnerId: assignedRiderId }).lean<any>().catch(() => null);
      if (pDoc) {
        const partnerPhone = pDoc.formattedPhone || (pDoc.phone ? `+91${pDoc.phone}` : "");
        orderObj.assignedPartner = {
          ...(orderObj.assignedPartner || {}),
          id: orderObj.assignedPartner?.id || String(pDoc._id),
          partnerId: pDoc.partnerId,
          name: orderObj.assignedPartner?.name || orderObj.deliveryInfo?.partnerName || pDoc.name,
          phone: orderObj.assignedPartner?.phone || orderObj.deliveryInfo?.partnerPhone || partnerPhone,
          vehicleType: orderObj.assignedPartner?.vehicleType || pDoc.vehicleType || "",
          vehicleNumber:
            orderObj.assignedPartner?.vehicleNumber ||
            orderObj.deliveryInfo?.partnerVehicle ||
            [pDoc.vehicleType, pDoc.vehicleNumber].filter(Boolean).join(" • "),
          rating: Number(orderObj.assignedPartner?.rating ?? pDoc.rating ?? 0),
        };
      }
      if (!hasRecentOrderGps) {
        const validLoc = getValidPartnerLocation(pDoc, true);
        orderObj.driverCoords = validLoc
          ? { latitude: validLoc.latitude, longitude: validLoc.longitude, heading: 0, updatedAt: validLoc.updatedAt }
          : undefined;
      }
    } else if (!hasRecentOrderGps) {
      orderObj.driverCoords = undefined;
    }

    if (orderObj.shopId) {
      const shopDoc = await Shop.findOne({ shopId: orderObj.shopId }).lean<any>().catch(() => null);
      const sCoords = shopDoc?.location?.coordinates;
      if (
        Array.isArray(sCoords) &&
        sCoords.length === 2 &&
        !isFakeOrDefaultCoordinate(Number(sCoords[1]), Number(sCoords[0]))
      ) {
        orderObj.pickupShopLocation = {
          shopId: shopDoc.shopId,
          name: shopDoc.name || orderObj.shopName,
          phone: shopDoc.phone || "",
          address: [shopDoc.address?.street, shopDoc.address?.city, shopDoc.address?.pincode].filter(Boolean).join(", "),
          latitude: Number(sCoords[1]),
          longitude: Number(sCoords[0]),
        };
      }
    }

    // Rider must NEVER see customer's delivery OTP
    if (!isAdmin && !isOwner && isAssignedRider && orderObj.deliveryInfo) {
      delete orderObj.deliveryInfo.deliveryOtp;
    }

    return res.status(200).json({
      success: true,
      order: orderObj,
    });
  } catch (error: any) {
    console.error("getOrderById error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch order",
      error: error?.message,
    });
  }
};

/**
 * PUT /api/orders/:id/shop-response
 * Shop Owner accepts or rejects a PLACED order. Shop reject returns order to Admin queue with alert.
 */
export const shopOrderResponse = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { action, reason } = req.body;
    const upperAction = String(action || "").toUpperCase();

    if (!["ACCEPT", "REJECT"].includes(upperAction)) {
      return res.status(400).json({ success: false, message: "action must be ACCEPT or REJECT." });
    }

    const order = await Order.findOne({
      $or: [{ orderId: id }, { orderNumber: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }],
    });
    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    const isAdmin = req.user?.role === "ADMIN";
    const isShopOwner = req.user?.role === "SHOP_OWNER" && req.user?.shopId === order.shopId;
    if (!isAdmin && !isShopOwner) {
      return res.status(403).json({ success: false, message: "Forbidden: only the order's shop owner or admin can respond." });
    }

    const actor = {
      role: req.user?.role || "SHOP_OWNER",
      id: String(req.user?.id || req.user?.userId || order.shopId),
      name: req.user?.name || order.shopName || "Shop Owner",
    };

    const io = req.app.get("io");

    if (upperAction === "REJECT") {
      const current = normalizeOrderStatus(order.status);
      if (["PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"].includes(current)) {
        return res.status(409).json({
          success: false,
          message: `Shop cannot reject order after status '${current}'.`,
        });
      }

      order.status = "PENDING_ADMIN_APPROVAL";
      order.estimatedDeliveryTime = "Shop declined — returned to Admin queue";
      order.statusHistory = order.statusHistory || [];
      order.statusHistory.push({
        status: "SHOP_REJECTED",
        timestamp: new Date(),
        by: actor,
        note: reason ? `Shop rejected order: ${reason}` : "Shop rejected order — returned to Admin queue.",
      });
      await order.save();

      emitOrderToRooms(io, order, {
        orderId: order.orderId,
        orderNumber: order.orderNumber,
        status: order.status,
        shopRejected: true,
      });

      await dispatchNotification({
        io,
        kind: "ORDER",
        recipientRole: "ADMIN",
        recipientId: "admin",
        type: "ORDER_SHOP_REJECTED",
        title: "Shop Declined Order — Action Required",
        message: `${order.shopName} declined order #${order.orderNumber}${reason ? ` (${reason})` : ""}. Please review or cancel.`,
        referenceId: order.orderNumber,
        entityId: order.orderId,
        link: `/orders?search=${encodeURIComponent(order.orderNumber)}`,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        amount: order.pricing?.total || 0,
        socketEvent: "admin:order:status",
        socketPayload: { orderId: order.orderId, orderNumber: order.orderNumber, status: order.status },
      });

      return res.status(200).json({
        success: true,
        message: "Order returned to Admin queue with alert.",
        order,
      });
    }

    const check = validateOrderTransition(order.status, "SHOP_ACCEPTED", { isAdmin });
    if (!check.ok) {
      return res.status(check.httpStatus).json({ success: false, message: check.message });
    }

    order.status = "SHOP_ACCEPTED";
    order.estimatedDeliveryTime = "Preparing at store";
    order.statusHistory = order.statusHistory || [];
    order.statusHistory.push({
      status: "SHOP_ACCEPTED",
      timestamp: new Date(),
      by: actor,
      note: `${order.shopName} accepted the order.`,
    });
    await order.save();

    emitOrderToRooms(io, order, {
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      status: "SHOP_ACCEPTED",
    });

    await dispatchNotification({
      io,
      kind: "ORDER",
      recipientRole: "CUSTOMER",
      recipientId: String(order.userId || order.customerId),
      recipientPhone: order.customerPhone,
      type: "ORDER_ACCEPTED",
      title: "Shop Accepted Your Order",
      message: `${order.shopName} accepted order #${order.orderNumber}.`,
      referenceId: order.orderNumber,
      entityId: order.orderId,
      link: `/(customer)/track-order/${order.orderId}`,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      amount: order.pricing?.total || 0,
      socketEvent: "order:status-changed",
      socketPayload: { orderId: order.orderId, status: "SHOP_ACCEPTED" },
    });

    return res.status(200).json({ success: true, message: "Order accepted by shop.", order });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Shop response failed" });
  }
};

/**
 * PUT /api/orders/:id/rider-response
 * Assigned delivery rider accepts or declines an assigned order.
 */
export const riderOrderResponse = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { action, reason } = req.body;
    const upperAction = String(action || "").toUpperCase();

    if (!["ACCEPT", "REJECT"].includes(upperAction)) {
      return res.status(400).json({ success: false, message: "action must be ACCEPT or REJECT." });
    }

    const order = await Order.findOne({
      $or: [{ orderId: id }, { orderNumber: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }],
    });
    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    if (!isAssignedRiderForOrder(req, order)) {
      return res.status(403).json({ success: false, message: "Forbidden: this delivery is not assigned to you." });
    }

    const actor = {
      role: req.user?.role || "INISHA_DELIVERY",
      id: String(req.user?.assignedPartnerId || req.user?.id || ""),
      name: req.user?.name || order.assignedPartner?.name || "Delivery Rider",
    };
    const io = req.app.get("io");

    if (upperAction === "REJECT") {
      const check = validateOrderTransition(order.status, "ADMIN_APPROVED");
      if (!check.ok) {
        return res.status(check.httpStatus).json({ success: false, message: check.message });
      }
      const oldRiderId = order.deliveryInfo?.partnerId || order.assignedPartner?.partnerId || "";
      const oldRiderName = order.deliveryInfo?.partnerName || actor.name;
      order.status = "ADMIN_APPROVED";
      order.offerStatus = "REJECTED";
      order.assignedPartner = undefined;
      order.deliveryInfo = {
        ...order.deliveryInfo,
        partnerId: "",
        partnerName: "",
        partnerPhone: "",
        partnerVehicle: "",
      };
      order.statusHistory = order.statusHistory || [];
      order.statusHistory.push({
        status: "RIDER_DECLINED",
        timestamp: new Date(),
        by: actor,
        note: reason ? `Rider declined: ${reason}` : "Rider declined delivery — returned to Admin dispatch.",
      });
      order.assignmentHistory = order.assignmentHistory || [];
      order.assignmentHistory.push({
        partnerId: oldRiderId,
        partnerName: oldRiderName,
        action: "REJECTED",
        reason: reason || "Rider declined",
        by: actor,
        at: new Date(),
      });
      await order.save();
      if (oldRiderId) {
        await releasePartnerSlotAtomic(oldRiderId);
      }

      await dispatchNotification({
        io,
        kind: "ORDER",
        recipientRole: "ADMIN",
        recipientId: "admin",
        type: "ORDER_RIDER_DECLINED",
        title: "Rider Declined Delivery",
        message: `${actor.name} declined order #${order.orderNumber}. Please assign another online rider.`,
        referenceId: order.orderNumber,
        entityId: order.orderId,
        link: `/orders?search=${encodeURIComponent(order.orderNumber)}`,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        amount: order.pricing?.total || 0,
        socketEvent: "admin:order:status",
        socketPayload: { orderId: order.orderId, status: order.status },
      });

      emitOrderToRooms(io, order, { orderId: order.orderId, status: order.status });
      return res.status(200).json({ success: true, message: "Returned to Admin queue for rider reassignment.", order });
    }

    if (order.offerExpiresAt && new Date(order.offerExpiresAt).getTime() < Date.now()) {
      const expPid = order.deliveryInfo?.partnerId || order.assignedPartner?.partnerId || "";
      const expName = order.deliveryInfo?.partnerName || actor.name;
      order.status = "ADMIN_APPROVED";
      order.offerStatus = "TIMEOUT";
      order.assignedPartner = undefined;
      order.deliveryInfo.partnerId = "";
      order.deliveryInfo.partnerName = "";
      order.deliveryInfo.partnerPhone = "";
      order.deliveryInfo.partnerVehicle = "";
      order.statusHistory = order.statusHistory || [];
      order.statusHistory.push({
        status: "ADMIN_APPROVED",
        timestamp: new Date(),
        by: { role: "SYSTEM", id: "offer-timer", name: "Dispatch Timer" },
        note: `Rider offer to ${expName} expired before acceptance.`,
      });
      await order.save();
      if (expPid) await releasePartnerSlotAtomic(expPid);
      return res.status(409).json({
        success: false,
        message: "Delivery offer expired before acceptance and returned to Admin dispatch queue.",
      });
    }

    const check = validateOrderTransition(order.status, "RIDER_ACCEPTED");
    if (!check.ok) {
      return res.status(check.httpStatus).json({ success: false, message: check.message });
    }

    order.status = "RIDER_ACCEPTED";
    order.offerStatus = "ACCEPTED";
    order.statusHistory = order.statusHistory || [];
    order.statusHistory.push({
      status: "RIDER_ACCEPTED",
      timestamp: new Date(),
      by: actor,
      note: `${actor.name} accepted delivery assignment.`,
    });
    order.assignmentHistory = order.assignmentHistory || [];
    order.assignmentHistory.push({
      partnerId: order.deliveryInfo?.partnerId || actor.id,
      partnerName: actor.name,
      action: "ACCEPTED",
      reason: "Rider accepted offer",
      by: actor,
      at: new Date(),
    });
    await order.save();

    emitOrderToRooms(io, order, {
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      status: "RIDER_ACCEPTED",
      assignedPartner: order.assignedPartner,
    });

    return res.status(200).json({ success: true, message: "Delivery accepted.", order });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Rider response failed" });
  }
};

/**
 * PUT /api/orders/:id/status
 * Enforces Flow B Order State Machine with role/ownership checks, audit trail (`by`), and COD settlement rules.
 */
export const updateOrderStatus = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { status, cancelledReason, deliveryInfo, force, reason, note, cashCollected } = req.body;

    const order = await Order.findOne({
      $or: [{ orderId: id }, { orderNumber: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }],
    });

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    const roleUpper = String(req.user?.role || "").toUpperCase();
    const isAdmin = roleUpper === "ADMIN";
    const isShopOwner = roleUpper === "SHOP_OWNER" && req.user?.shopId === order.shopId;
    const isRider = isAssignedRiderForOrder(req, order);

    if (!isAdmin && !isShopOwner && !isRider) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: unauthorized to update this order status.",
      });
    }

    const prevCanonical = normalizeOrderStatus(order.status);
    const transition = validateOrderTransition(order.status, status, {
      isAdmin,
      force: Boolean(force),
      reason: reason || cancelledReason,
    });

    if (!transition.ok) {
      return res.status(transition.httpStatus).json({
        success: false,
        message: transition.message,
      });
    }

    const nextStatus = transition.nextStatus;

    // Role-level workflow permissions (non-Admin)
    if (!isAdmin) {
      if (isShopOwner && !["SHOP_ACCEPTED", "PREPARING", "READY_FOR_PICKUP"].includes(nextStatus)) {
        return res.status(403).json({
          success: false,
          message: `Shop owner cannot transition order to '${nextStatus}'.`,
        });
      }
      if (!isShopOwner && isRider && !["RIDER_ACCEPTED", "REACHED_SHOP", "PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED"].includes(nextStatus)) {
        return res.status(403).json({
          success: false,
          message: `Delivery rider cannot transition order to '${nextStatus}'.`,
        });
      }
    }

    // COD rule: rider/admin completing COD delivery must confirm cash collected (or Admin force override)
    if (nextStatus === "DELIVERED" && order.paymentMethod === "COD" && order.paymentStatus !== "COMPLETED" && order.paymentStatus !== "SUCCESS") {
      if (cashCollected !== true && !force) {
        return res.status(400).json({
          success: false,
          message: "Please confirm COD cash collected (cashCollected: true) before marking Delivered.",
        });
      }
    }

    order.status = nextStatus;
    if (cancelledReason || (force && reason)) {
      order.cancelledReason = cancelledReason || reason;
    }
    if (deliveryInfo) {
      order.deliveryInfo = {
        ...order.deliveryInfo,
        ...deliveryInfo,
      };
    }

    if (nextStatus === "DELIVERED") {
      order.deliveryInfo.deliveredAt = new Date();
      if (order.paymentMethod === "COD" && (cashCollected === true || force)) {
        order.cashCollected = true;
        order.paymentStatus = "COMPLETED";
      }
      // Credit rider trip count + delivery fee + release active slot ONLY once on transition into DELIVERED
      if (prevCanonical !== "DELIVERED" && order.deliveryInfo?.partnerId) {
        await releasePartnerSlotAtomic(order.deliveryInfo.partnerId, {
          completed: true,
          earningsToCredit: 35,
        });
        order.assignmentHistory = order.assignmentHistory || [];
        order.assignmentHistory.push({
          partnerId: order.deliveryInfo.partnerId,
          partnerName: order.deliveryInfo.partnerName || "",
          action: "DELIVERED",
          reason: note || "Order delivered",
          by: {
            role: req.user?.role || "SYSTEM",
            id: String(req.user?.assignedPartnerId || req.user?.id || ""),
            name: req.user?.name || order.deliveryInfo.partnerName || "System",
          },
          at: new Date(),
        });
        await DeliveryPartner.findOneAndUpdate(
          { partnerId: order.deliveryInfo.partnerId },
          { $inc: { totalDeliveries: 1, walletBalance: 35 } }
        ).catch(() => {});
        await Delivery.findOneAndUpdate(
          { orderId: order.orderId },
          { $set: { status: "DELIVERED", deliveredAt: new Date(), payoutStatus: "PAID" } }
        ).catch(() => {});
      }
    } else if (nextStatus === "CANCELLED" && prevCanonical !== "CANCELLED" && order.deliveryInfo?.partnerId) {
      await releasePartnerSlotAtomic(order.deliveryInfo.partnerId);
      await sendWithdrawalToPartner({
        io: req.app.get("io"),
        partnerId: order.deliveryInfo.partnerId,
        partnerPhone: order.deliveryInfo.partnerPhone,
        jobKind: "ORDER",
        referenceId: order.orderNumber,
        reason: cancelledReason || reason || "Order cancelled",
      });
    } else if (nextStatus === "PICKED_UP" || nextStatus === "OUT_FOR_DELIVERY") {
      if (!order.deliveryInfo.pickedUpAt) {
        order.deliveryInfo.pickedUpAt = new Date();
      }
    }

    order.statusHistory = order.statusHistory || [];
    order.statusHistory.push({
      status: nextStatus,
      timestamp: new Date(),
      by: {
        role: req.user?.role || "SYSTEM",
        id: String(req.user?.assignedPartnerId || req.user?.id || req.user?.userId || ""),
        name: req.user?.name || req.user?.role || "System",
      },
      note: note || reason || cancelledReason || `Order status updated to ${nextStatus}`,
    });

    await order.save();

    const io = req.app.get("io");
    emitOrderToRooms(io, order, {
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      updatedAt: order.updatedAt,
    });
    await dispatchNotification({
      io,
      kind: "ORDER",
      recipientRole: "CUSTOMER",
      recipientId: String(order.userId || order.customerId),
      recipientPhone: order.customerPhone,
      type: nextStatus === "DELIVERED" ? "ORDER_DELIVERED" : nextStatus === "CANCELLED" ? "ORDER_CANCELLED" : "ORDER_STATUS",
      title: `Order ${nextStatus.replace(/_/g, " ")}`,
      message: `Your order #${order.orderNumber} is now ${nextStatus.replace(/_/g, " ")}.`,
      referenceId: order.orderNumber,
      entityId: order.orderId,
      link: `/(customer)/track-order/${order.orderId}`,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      amount: order.pricing?.total || 0,
      socketEvent: "order:status-changed",
      socketPayload: { orderId: order.orderId, status: order.status },
    });
    if (["DELIVERED", "CANCELLED", "OUT_FOR_DELIVERY", "PICKED_UP"].includes(nextStatus)) {
      await dispatchNotification({
        io,
        kind: "ORDER",
        recipientRole: "ADMIN",
        recipientId: "admin",
        type: nextStatus === "DELIVERED" ? "ORDER_DELIVERED" : nextStatus === "CANCELLED" ? "ORDER_CANCELLED" : "ORDER_STATUS",
        title:
          nextStatus === "DELIVERED"
            ? "Order Delivered!"
            : nextStatus === "CANCELLED"
            ? "Order Cancelled"
            : `Order ${nextStatus.replace(/_/g, " ")}`,
        message: `Order #${order.orderNumber} (${order.shopName}) is now ${nextStatus.replace(/_/g, " ")}. Customer: ${order.customerName || "Customer"}.`,
        referenceId: order.orderNumber,
        entityId: order.orderId,
        link: `/orders?search=${encodeURIComponent(order.orderNumber)}`,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        amount: order.pricing?.total || 0,
        socketEvent: "admin:order:status",
        socketPayload: {
          orderId: order.orderId,
          orderNumber: order.orderNumber,
          status: order.status,
          service: `${(order.items || []).length} Items from ${order.shopName}`,
          paymentMethod: order.paymentMethod,
          partnerName: order.deliveryInfo?.partnerName || "",
        },
      });
    }

    return res.status(200).json({
      success: true,
      message: `Order status updated to ${nextStatus}.`,
      order,
    });
  } catch (error: any) {
    console.error("updateOrderStatus error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update order status",
      error: error?.message,
    });
  }
};

/**
 * POST /api/orders/:id/verify-otp
 * Rider submits the 4-digit customer delivery OTP upon doorstep arrival
 */
export const verifyDeliveryOtp = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { otp, cashCollected } = req.body;

    const order = await Order.findOne({
      $or: [{ orderId: id }, { orderNumber: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }],
    });

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    if (!isAssignedRiderForOrder(req, order)) {
      return res.status(403).json({ success: false, message: "Forbidden: only the assigned rider can verify delivery OTP." });
    }

    const currentCanonical = normalizeOrderStatus(order.status);
    if (!["RIDER_ACCEPTED", "REACHED_SHOP", "PICKED_UP", "OUT_FOR_DELIVERY"].includes(currentCanonical)) {
      return res.status(409).json({
        success: false,
        message: `Cannot verify delivery OTP while order status is '${currentCanonical}'.`,
      });
    }

    const expectedOtp = order.deliveryInfo?.deliveryOtp;
    const cleanOtp = String(otp || "").trim();

    if (!expectedOtp || cleanOtp !== expectedOtp) {
      return res.status(400).json({
        success: false,
        message: "Invalid OTP code. Please ask customer for the correct 4-digit code shown in their app.",
      });
    }

    if (order.paymentMethod === "COD" && order.paymentStatus !== "COMPLETED" && order.paymentStatus !== "SUCCESS" && cashCollected !== true) {
      return res.status(400).json({
        success: false,
        message: "Confirm COD cash collected (cashCollected: true) when completing cash delivery.",
      });
    }

    order.status = "DELIVERED";
    order.deliveryInfo.deliveredAt = new Date();
    if (order.paymentMethod === "COD" && cashCollected === true) {
      order.cashCollected = true;
      order.paymentStatus = "COMPLETED";
    }
    order.statusHistory = order.statusHistory || [];
    order.statusHistory.push({
      status: "DELIVERED",
      timestamp: new Date(),
      by: {
        role: req.user?.role || "INISHA_DELIVERY",
        id: String(req.user?.assignedPartnerId || req.user?.id || order.deliveryInfo?.partnerId || ""),
        name: req.user?.name || order.deliveryInfo?.partnerName || "Delivery Partner",
      },
      note: "Delivery OTP verified and order delivered.",
    });
    order.assignmentHistory = order.assignmentHistory || [];
    order.assignmentHistory.push({
      partnerId: order.deliveryInfo?.partnerId || String(req.user?.assignedPartnerId || ""),
      partnerName: order.deliveryInfo?.partnerName || req.user?.name || "Delivery Partner",
      action: "DELIVERED",
      reason: "Delivery OTP verified",
      by: {
        role: req.user?.role || "INISHA_DELIVERY",
        id: String(req.user?.assignedPartnerId || req.user?.id || order.deliveryInfo?.partnerId || ""),
        name: req.user?.name || order.deliveryInfo?.partnerName || "Delivery Partner",
      },
      at: new Date(),
    });
    await order.save();

    if (order.deliveryInfo?.partnerId) {
      await releasePartnerSlotAtomic(order.deliveryInfo.partnerId, {
        completed: true,
        earningsToCredit: 35,
      });
      await DeliveryPartner.findOneAndUpdate(
        { partnerId: order.deliveryInfo.partnerId },
        { $inc: { totalDeliveries: 1, walletBalance: 35 } }
      ).catch(() => {});
    }

    const io = req.app.get("io");
    emitOrderToRooms(io, order, {
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      status: "DELIVERED",
      paymentStatus: order.paymentStatus,
      updatedAt: order.updatedAt,
    });
    await dispatchNotification({
      io,
      kind: "ORDER",
      recipientRole: "CUSTOMER",
      recipientId: String(order.userId || order.customerId),
      recipientPhone: order.customerPhone,
      type: "ORDER_DELIVERED",
      title: "Order Delivered!",
      message: `Your order #${order.orderNumber} has been delivered.`,
      referenceId: order.orderNumber,
      entityId: order.orderId,
      link: `/(customer)/track-order/${order.orderId}`,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      amount: order.pricing?.total || 0,
      socketEvent: "order:status-changed",
      socketPayload: { orderId: order.orderId, status: "DELIVERED" },
    });
    await dispatchNotification({
      io,
      kind: "ORDER",
      recipientRole: "ADMIN",
      recipientId: "admin",
      type: "ORDER_DELIVERED",
      title: "Work Done • Order Delivered!",
      message: `Order #${order.orderNumber} (${order.shopName}) delivered to ${order.customerName || "Customer"} by ${order.deliveryInfo?.partnerName || "Rider"}.`,
      referenceId: order.orderNumber,
      entityId: order.orderId,
      link: `/orders?search=${encodeURIComponent(order.orderNumber)}`,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      amount: order.pricing?.total || 0,
      socketEvent: "admin:order:status",
      socketPayload: {
        orderId: order.orderId,
        orderNumber: order.orderNumber,
        status: "DELIVERED",
        service: `${(order.items || []).length} Items from ${order.shopName}`,
        paymentMethod: order.paymentMethod,
        partnerName: order.deliveryInfo?.partnerName || "",
      },
    });

    await Delivery.findOneAndUpdate(
      { orderId: order.orderId },
      { $set: { status: "DELIVERED", deliveredAt: new Date(), payoutStatus: "PAID" } }
    );

    return res.status(200).json({
      success: true,
      message: "Delivery OTP verified successfully! Order marked as DELIVERED.",
      order,
    });
  } catch (error: any) {
    console.error("verifyDeliveryOtp error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to verify delivery OTP",
      error: error?.message,
    });
  }
};

/**
 * PUT /api/orders/:id/approve
 * Admin approves order (PLACED / READY_FOR_PICKUP -> ADMIN_APPROVED)
 */
export const approveOrder = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const order = await Order.findOne({
      $or: [{ orderId: id }, { orderNumber: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }],
    });

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    const check = validateOrderTransition(order.status, "ADMIN_APPROVED", { isAdmin: true });
    if (!check.ok) {
      return res.status(check.httpStatus).json({ success: false, message: check.message });
    }

    order.status = "ADMIN_APPROVED";
    order.statusHistory = order.statusHistory || [];
    order.statusHistory.push({
      status: "ADMIN_APPROVED",
      timestamp: new Date(),
      by: { role: "ADMIN", id: String(req.user?.id || "admin"), name: req.user?.name || "Super Admin" },
      note: "Order approved by Admin for rider dispatch.",
    });
    await order.save();

    const io = req.app.get("io");
    emitOrderToRooms(io, order, {
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      status: "ADMIN_APPROVED",
      updatedAt: order.updatedAt,
    });
    await dispatchNotification({
      io,
      kind: "ORDER",
      recipientRole: "CUSTOMER",
      recipientId: String(order.userId || order.customerId),
      recipientPhone: order.customerPhone,
      type: "ORDER_APPROVED",
      title: "Order Approved",
      message: `Your order #${order.orderNumber} is approved and waiting for rider dispatch.`,
      referenceId: order.orderNumber,
      entityId: order.orderId,
      link: `/(customer)/track-order/${order.orderId}`,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      amount: order.pricing?.total || 0,
      socketEvent: "order:status-changed",
      socketPayload: { orderId: order.orderId, status: "ADMIN_APPROVED" },
    });

    return res.status(200).json({
      success: true,
      message: "Order approved by Admin successfully!",
      order,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * POST /api/orders/:id/assign-partner
 * Assigns a verified, online delivery rider to the order
 */
export const assignDeliveryPartner = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { partnerId, partnerPhone, reassign, reason, allowOverride, promisedDeliveryTime } = req.body;

    if (!partnerId) {
      return res.status(400).json({ success: false, message: "partnerId is required." });
    }

    const result = await assignOrderRiderAtomic({
      orderIdParam: id,
      partnerIdInput: String(partnerId),
      partnerPhone: partnerPhone ? String(partnerPhone) : undefined,
      reassign: Boolean(reassign),
      reason: reason ? String(reason) : undefined,
      allowOverride: Boolean(allowOverride),
      promisedDeliveryTime: promisedDeliveryTime ? String(promisedDeliveryTime) : undefined,
      actor: {
        role: "ADMIN",
        id: String(req.user?.id || "admin"),
        name: req.user?.name || "Super Admin",
      },
      io: req.app.get("io"),
    });

    if (!result.ok) {
      return res.status(result.status).json({ success: false, message: result.message });
    }

    const { order, partner } = result;
    const shopDoc = await Shop.findOne({ shopId: order.shopId }).select("location").lean<any>().catch(() => null);
    const shopCoords = shopDoc?.location?.coordinates?.length === 2 ? shopDoc.location.coordinates : undefined;
    const dropCoords = order.deliveryAddress?.coordinates?.length === 2 ? order.deliveryAddress.coordinates : shopCoords;

    if (shopCoords && dropCoords) {
      await Delivery.findOneAndUpdate(
        { orderId: order.orderId },
        {
          deliveryId: `del_${order.orderId}`,
          orderId: order.orderId,
          shopId: order.shopId,
          partnerId: partner.partnerId,
          partnerName: partner.name,
          partnerPhone: partner.formattedPhone || `+91${partner.phone}`,
          deliveryModel: order.deliveryInfo?.deliveryModel || "INISHA_DELIVERY",
          status: "ASSIGNED",
          pickupCoords: shopCoords,
          dropCoords,
          pickupOtp: order.deliveryInfo?.pickupOtp || "",
          deliveryOtp: order.deliveryInfo?.deliveryOtp || "",
          deliveryFeeEarned: 35,
        },
        { upsert: true, new: true }
      ).catch(() => {});
    }

    return res.status(200).json({
      success: true,
      message: "Delivery rider assigned successfully.",
      offerExpiresAt: order.offerExpiresAt,
      order,
    });
  } catch (error: any) {
    console.error("assignDeliveryPartner error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to assign delivery partner",
      error: error?.message,
    });
  }
};

/**
 * POST /api/orders/:id/unassign-partner
 */
export const unassignDeliveryPartner = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const reason = String(req.body?.reason || "Unassigned by Admin dispatch").trim();
    const result = await unassignJobAtomic({
      kind: "ORDER",
      idParam: id,
      reason,
      actor: {
        role: "ADMIN",
        id: String(req.user?.id || "admin"),
        name: req.user?.name || "Super Admin",
      },
      io: req.app.get("io"),
    });
    if (!result.ok) {
      return res.status(result.status).json({ success: false, message: result.message });
    }
    return res.status(200).json({
      success: true,
      message: "Rider unassigned and order returned to dispatch queue.",
      order: result.doc,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to unassign rider" });
  }
};

/**
 * PUT /api/orders/:id/cancel & DELETE /api/orders/:id
 * Allows authenticated customer (before pickup/dispatch) or Admin to cancel order
 */
export const cancelOrder = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const reason = req.body?.reason || "Cancelled by customer";

    const order = await Order.findOne({
      $or: [
        { orderId: id },
        { orderNumber: id },
        { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined },
      ],
    });

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    const rawUserId = String(req.user?.id || req.user?.userId || "");
    const cleanPhone = String(req.user?.phoneNumber || req.user?.phone || "").replace(/\D/g, "").slice(-10);
    const orderPhone = String(order.customerPhone || "").replace(/\D/g, "").slice(-10);
    const isAdmin = req.user?.role === "ADMIN";
    const isOwner =
      (rawUserId && (order.customerId === rawUserId || String(order.userId) === rawUserId)) ||
      (cleanPhone && orderPhone === cleanPhone);

    if (!isAdmin && !isOwner) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to cancel this order.",
      });
    }

    if (String(order.status || "").toUpperCase() === "CANCELLED") {
      return res.status(200).json({
        success: true,
        alreadyCancelled: true,
        message: "Order is already cancelled.",
        order,
      });
    }

    const check = validateOrderTransition(order.status, "CANCELLED", { isAdmin });
    if (!check.ok && !isAdmin) {
      return res.status(409).json({
        success: false,
        message: check.message,
      });
    }

    const oldPartnerId = order.deliveryInfo?.partnerId || order.assignedPartner?.partnerId || "";
    const oldPartnerPhone = order.deliveryInfo?.partnerPhone || order.assignedPartner?.phone || "";
    order.status = "CANCELLED";
    order.offerStatus = "NONE";
    order.cancelledReason = reason;
    order.statusHistory = order.statusHistory || [];
    order.statusHistory.push({
      status: "CANCELLED",
      timestamp: new Date(),
      by: {
        role: req.user?.role || "CUSTOMER",
        id: rawUserId,
        name: isAdmin ? "Admin" : order.customerName || "Customer",
      },
      note: reason,
    });
    if (oldPartnerId) {
      order.assignmentHistory = order.assignmentHistory || [];
      order.assignmentHistory.push({
        partnerId: oldPartnerId,
        partnerName: order.deliveryInfo?.partnerName || "",
        action: "CANCELLED",
        reason,
        by: {
          role: req.user?.role || "CUSTOMER",
          id: rawUserId,
          name: isAdmin ? "Admin" : order.customerName || "Customer",
        },
        at: new Date(),
      });
    }
    await order.save();
    if (oldPartnerId) {
      await releasePartnerSlotAtomic(oldPartnerId);
      await sendWithdrawalToPartner({
        io: req.app.get("io"),
        partnerId: oldPartnerId,
        partnerPhone: oldPartnerPhone,
        jobKind: "ORDER",
        referenceId: order.orderNumber,
        reason: `Order cancelled: ${reason}`,
      });
    }

    const io = req.app.get("io");
    const cancelPayload = {
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      status: "CANCELLED",
      updatedAt: order.updatedAt,
    };
    emitOrderToRooms(io, order, cancelPayload);
    await dispatchNotification({
      io,
      kind: "ORDER",
      recipientRole: "ADMIN",
      recipientId: "admin",
      type: "ORDER_CANCELLED",
      title: "Store Order Cancelled",
      message: `Order #${order.orderNumber} was cancelled (${reason})`,
      referenceId: order.orderNumber,
      entityId: order.orderId,
      link: `/orders?search=${encodeURIComponent(order.orderNumber)}`,
      customerName: order.customerName || "Customer",
      customerPhone: order.customerPhone || "",
      amount: order.pricing?.total || 0,
      socketEvent: "order:status-changed",
      socketPayload: cancelPayload,
    });
    await dispatchNotification({
      io,
      kind: "ORDER",
      recipientRole: "CUSTOMER",
      recipientId: String(order.userId || order.customerId),
      recipientPhone: order.customerPhone,
      type: "ORDER_CANCELLED",
      title: "Order Cancelled",
      message: `Your order #${order.orderNumber} has been cancelled.`,
      referenceId: order.orderNumber,
      entityId: order.orderId,
      link: `/(customer)/track-order/${order.orderId}`,
      customerName: order.customerName || "Customer",
      customerPhone: order.customerPhone || "",
      amount: order.pricing?.total || 0,
      socketEvent: "order:status-changed",
      socketPayload: cancelPayload,
    });

    return res.status(200).json({
      success: true,
      message: "Order cancelled successfully.",
      order,
    });
  } catch (error: any) {
    console.error("cancelOrder error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to cancel order",
      error: error?.message,
    });
  }
};

/**
 * POST /api/orders/:id/telemetry
 * Assigned delivery rider updates live GPS location (throttled DB write, targeted socket room emit)
 */
export const updateOrderTelemetry = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const latitude = Number(req.body?.latitude);
    const longitude = Number(req.body?.longitude);
    const heading = Number(req.body?.heading || 0);

    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || isFakeOrDefaultCoordinate(latitude, longitude)) {
      return res.status(400).json({ success: false, message: "Valid non-placeholder latitude and longitude are required." });
    }

    const order = await Order.findOne({
      $or: [{ orderId: id }, { orderNumber: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }],
    });
    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found." });
    }
    if (!isAssignedRiderForOrder(req, order)) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: only the assigned delivery partner can stream location for this order.",
      });
    }
    const activeStates = ["RIDER_ASSIGNED", "RIDER_ACCEPTED", "REACHED_SHOP", "PICKED_UP", "OUT_FOR_DELIVERY"];
    if (!activeStates.includes(String(order.status || "").toUpperCase())) {
      return res.status(409).json({
        success: false,
        message: `GPS tracking is allowed only while delivery is active (current: ${order.status}).`,
      });
    }

    const now = Date.now();
    const lastDbUpdate = order.driverCoords?.updatedAt ? new Date(order.driverCoords.updatedAt).getTime() : 0;
    const coords = { latitude, longitude, heading, updatedAt: new Date(now) };

    const partnerId = order.deliveryInfo?.partnerId || order.assignedPartner?.partnerId || order.assignedPartner?.id;
    if (partnerId) {
      await Partner.updateOne(
        { partnerId },
        {
          $set: {
            currentLocation: {
              type: "Point",
              coordinates: [longitude, latitude],
              updatedAt: new Date(now),
            },
          },
        }
      ).catch(() => {});
    }

    if (now - lastDbUpdate >= 4000) {
      order.driverCoords = coords;
      await order.save();

      if (partnerId) {
        await DeliveryPartner.updateOne(
          { partnerId },
          {
            $set: {
              currentLocation: { type: "Point", coordinates: [longitude, latitude], updatedAt: new Date(now) },
            },
          }
        ).catch(() => {});
      }
      await Delivery.updateOne(
        { orderId: order.orderId },
        {
          $set: {
            "routeTracking.currentCoords": [longitude, latitude],
            "routeTracking.lastUpdated": new Date(now),
          },
        }
      ).catch(() => {});
    }

    const io = req.app.get("io");
    if (io) {
      const payload = {
        orderId: order.orderId,
        orderNumber: order.orderNumber,
        partnerId: order.deliveryInfo?.partnerId || order.assignedPartner?.id || "",
        location: { latitude, longitude, heading, timestamp: now },
      };
      const rooms = new Set<string>([
        "admins",
        `order_${order.orderId}`,
        ...(order.orderNumber ? [`order_${order.orderNumber}`] : []),
        `order_${order._id}`,
        ...(order.userId ? [`user:${String(order.userId)}`] : []),
        ...(order.customerId ? [`user:${order.customerId}`] : []),
      ]);
      rooms.forEach((r) => {
        io.to(r).emit("order:location-changed", payload);
        io.to(r).emit("provider:location-changed", payload);
      });
    }

    return res.status(200).json({
      success: true,
      coordinates: { latitude, longitude, heading, updatedAt: now },
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to update order telemetry" });
  }
};

/**
 * POST /api/orders/quote
 * Exact server-verified pricing preview so Customer Cart matches Checkout/Admin/Rider 1-to-1
 */
export const getOrderQuote = async (req: Request, res: Response) => {
  try {
    const { shopId: rawShopId, items, couponCode = "", isGift = false } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(200).json({
        success: true,
        pricing: { subtotal: 0, deliveryFee: 0, packagingFee: 0, tax: 0, discount: 0, total: 0, freeDeliveryThreshold: 499 },
      });
    }

    const isPlatformShopId = (id?: string | null) =>
      Boolean(id) && ["inisha_official", "inisha_retail", "default"].includes(String(id));

    const firstProdId = String(items[0]?.productId || "");
    const firstOr: any[] = firstProdId ? [{ id: firstProdId }] : [];
    if (firstProdId && mongoose.Types.ObjectId.isValid(firstProdId)) {
      firstOr.push({ _id: firstProdId });
    }
    const firstProd = firstOr.length > 0 ? await Product.findOne({ $or: firstOr }).lean<any>().catch(() => null) : null;
    const shopId = String(rawShopId || firstProd?.shopId || "").trim();
    if (!shopId) {
      return res.status(400).json({ success: false, message: "shopId is required to quote order pricing." });
    }

    const shop = await Shop.findOne({ shopId }).lean<any>().catch(() => null);
    if (!shop && !isPlatformShopId(shopId)) {
      return res.status(404).json({ success: false, message: "Shop not found for order quote." });
    }

    const freeDeliveryThreshold = shop?.deliverySettings?.freeDeliveryThreshold ?? 499;
    const baseDeliveryFee = shop?.deliverySettings?.baseDeliveryFee ?? 25;
    const shopCategory = shop?.category || "MOBILE_ELECTRONICS";

    let subtotal = 0;
    for (const item of items) {
      if (!item?.productId) {
        return res.status(400).json({ success: false, message: "Each item requires a valid productId." });
      }
      const prodOr: any[] = [{ id: String(item.productId) }];
      if (mongoose.Types.ObjectId.isValid(String(item.productId))) {
        prodOr.push({ _id: String(item.productId) });
      }
      const prod = await Product.findOne({ $or: prodOr }).lean<any>().catch(() => null);
      if (!prod) {
        return res.status(400).json({
          success: false,
          message: `Product '${item.productId}' not found in live catalog.`,
        });
      }
      if (
        prod.shopId &&
        String(prod.shopId) !== shopId &&
        !(isPlatformShopId(prod.shopId) && isPlatformShopId(shopId))
      ) {
        return res.status(400).json({
          success: false,
          message: "Cart quote contains items from different shops.",
        });
      }
      const qty = Math.max(1, parseInt(item.quantity, 10) || 1);
      const verifiedPrice = resolveProductUnitPrice(prod, item?.variant);
      if (!Number.isFinite(verifiedPrice) || verifiedPrice <= 0) {
        return res.status(400).json({ success: false, message: `Invalid catalog price for '${prod.name}'.` });
      }
      subtotal += verifiedPrice * qty;
    }

    const deliveryFee = subtotal > 0 && subtotal < freeDeliveryThreshold ? baseDeliveryFee : 0;
    const packagingFee = (shopCategory === "RESTAURANT" ? 15 : 0) + (Boolean(isGift) ? 30 : 0);

    let discount = 0;
    const cleanCoupon = String(couponCode || "").trim().toUpperCase();
    if (cleanCoupon) {
      const couponDoc = await Coupon.findOne({ code: cleanCoupon, isActive: true }).lean<any>().catch(() => null);
      if (couponDoc && (!couponDoc.expiresAt || new Date() <= new Date(couponDoc.expiresAt))) {
        if (subtotal >= Number(couponDoc.minOrderValue || 0)) {
          if (couponDoc.discountType === "PERCENTAGE") {
            discount = Math.round((subtotal * Number(couponDoc.discountValue || 0)) / 100);
            if (couponDoc.maxDiscount) discount = Math.min(discount, Number(couponDoc.maxDiscount));
          } else {
            discount = Number(couponDoc.discountValue || 0);
          }
          discount = Math.max(0, Math.min(discount, subtotal));
        }
      }
    }

    const taxable = Math.max(0, subtotal - discount);
    const tax = Math.round(taxable * 0.05);
    const total = Math.max(0, taxable + deliveryFee + packagingFee + tax);

    return res.status(200).json({
      success: true,
      pricing: {
        subtotal,
        deliveryFee,
        packagingFee,
        tax,
        discount,
        total,
        freeDeliveryThreshold,
      },
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to calculate order quote" });
  }
};

const isOrderAuthorizedForInvoice = (user: any, order: any): boolean => {
  if (!user) return false;
  if (user.role === "ADMIN") return true;
  const rawUserId = String(user.id || user.userId || user.uid || "");
  const cleanPhone = String(user.phoneNumber || user.phone || "").replace(/\D/g, "").slice(-10);
  const orderPhone = String(order.customerPhone || order.deliveryAddress?.phone || "").replace(/\D/g, "").slice(-10);
  const isOwner =
    (rawUserId && (order.customerId === rawUserId || String(order.userId) === rawUserId)) ||
    (cleanPhone && orderPhone === cleanPhone);
  const isShopOwner = user.role === "SHOP_OWNER" && user.shopId === order.shopId;
  const isAssignedRider =
    (rawUserId && (order.assignedPartner?.id === rawUserId || order.deliveryInfo?.partnerId === rawUserId)) ||
    (user.assignedPartnerId &&
      (order.assignedPartner?.partnerId === user.assignedPartnerId ||
        order.deliveryInfo?.partnerId === user.assignedPartnerId));
  return Boolean(isOwner || isShopOwner || isAssignedRider);
};

/**
 * POST /api/orders/:id/invoice-token
 */
export const createOrderInvoiceToken = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const order = await Order.findOne({
      $or: [{ orderId: id }, { orderNumber: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }],
    }).lean<any>();
    if (!order) return res.status(404).json({ success: false, message: "Order not found" });
    if (!isOrderAuthorizedForInvoice(req.user, order)) {
      return res.status(403).json({ success: false, message: "Forbidden: unauthorized for invoice" });
    }
    const refId = String(order.orderId || order._id);
    const dt = signInvoiceDownloadToken({
      kind: "ORDER",
      refId,
      userId: String(req.user?.id || req.user?.userId || "user"),
      role: String(req.user?.role || "CUSTOMER"),
    });
    const proto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim() || req.protocol || "https";
    const baseUrl = `${proto}://${req.get("host")}`;
    return res.status(200).json({
      success: true,
      invoiceNumber: `INV-${order.orderNumber || refId}`,
      downloadUrl: `${baseUrl}/api/orders/${encodeURIComponent(refId)}/invoice.pdf?dt=${encodeURIComponent(dt)}`,
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to generate invoice link" });
  }
};

/**
 * GET /api/orders/:id/invoice.pdf
 */
export const downloadOrderInvoicePdf = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const order = await Order.findOne({
      $or: [{ orderId: id }, { orderNumber: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }],
    }).lean<any>();
    if (!order) return res.status(404).json({ success: false, message: "Order not found" });

    const candidateIds = [String(order.orderId || ""), String(order.orderNumber || ""), String(order._id || "")].filter(Boolean);
    const dtParam = String(req.query?.dt || "").trim();
    const bearerRaw = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();

    let authorized = false;
    if (dtParam) {
      const verified = verifyInvoiceDownloadToken(dtParam, "ORDER", candidateIds);
      if (verified) authorized = true;
    }
    if (!authorized && bearerRaw) {
      const decoded = verifyJwtToken(bearerRaw);
      if (decoded) {
        const mappedUser = {
          id: String(decoded.userId || decoded.id || (decoded.role === "ADMIN" ? "admin" : "")),
          userId: String(decoded.userId || decoded.id || ""),
          role: decoded.sub === "admin" || decoded.iss === "inisha-admin" ? "ADMIN" : String(decoded.role || "CUSTOMER").toUpperCase(),
          phoneNumber: decoded.phoneNumber || decoded.phone || "",
          shopId: decoded.shopId || "",
          assignedPartnerId: decoded.assignedPartnerId || "",
        };
        authorized = isOrderAuthorizedForInvoice(mappedUser, order);
      }
    }
    if (!authorized) {
      return res.status(401).json({ success: false, message: "Unauthorized to download invoice PDF." });
    }

    const invoiceNum = `INV-${order.orderNumber || order.orderId}`;
    const addr = order.deliveryAddress
      ? [order.deliveryAddress.street, order.deliveryAddress.landmark, order.deliveryAddress.city, order.deliveryAddress.pincode]
          .filter(Boolean)
          .join(", ")
      : "Address not available";

    const pdfBuffer = generateTaxInvoicePdf({
      invoiceNumber: invoiceNum,
      referenceId: order.orderNumber || order.orderId,
      kind: "ORDER",
      issuedAt: order.createdAt || new Date(),
      customerName: order.customerName || "Customer",
      customerPhone: order.customerPhone || order.deliveryAddress?.phone || "",
      customerAddress: addr,
      sellerOrShopName: order.shopName || "Inisha Retail Partner",
      partnerName: order.assignedPartner?.name || order.deliveryInfo?.partnerName || "",
      partnerPhone: order.assignedPartner?.phone || order.deliveryInfo?.partnerPhone || "",
      paymentMethod: order.paymentMethod || "COD",
      paymentStatus: order.paymentStatus || "PENDING",
      orderStatus: order.status || "PLACED",
      items: (order.items || []).map((it: any) => ({
        description: it.name || "Store Item",
        subText: it.variant ? `Variant: ${it.variant}` : undefined,
        hsnOrSac: "996511",
        quantity: Number(it.quantity || 1),
        unitPrice: Number(it.price || 0),
        totalPrice: Number(it.price || 0) * Number(it.quantity || 1),
      })),
      subtotal: Number(order.pricing?.subtotal || 0),
      discount: Number(order.pricing?.discount || 0),
      deliveryFee: Number(order.pricing?.deliveryFee || 0),
      packagingFee: Number(order.pricing?.packagingFee || 0),
      taxLabel: "GST (5.0%)",
      taxAmount: Number(order.pricing?.tax || 0),
      grandTotal: Number(order.pricing?.total || 0),
    });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="Invoice-${(order.orderNumber || order.orderId).replace(/[^A-Za-z0-9_-]/g, "_")}.pdf"`
    );
    return res.status(200).send(pdfBuffer);
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error?.message || "Failed to build PDF invoice" });
  }
};
