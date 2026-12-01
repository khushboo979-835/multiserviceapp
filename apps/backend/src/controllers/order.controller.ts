import { Request, Response } from "express";
import crypto from "crypto";
import mongoose from "mongoose";
import Order, { IOrder, OrderStatus } from "../models/Order";
import Shop from "../models/Shop";
import Product from "../models/Product";
import Delivery from "../models/Delivery";
import { User } from "../models/User";
import { Notification } from "../models/Notification";
import { AuthenticatedRequest } from "../middleware/auth.middleware";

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
    } = req.body;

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

    // Verify shop exists and is open
    const shop = await Shop.findOne({ shopId });
    if (!shop) {
      return res.status(404).json({
        success: false,
        message: "The requested shop was not found.",
      });
    }

    if (shop.openingHours?.isOpen === false) {
      return res.status(400).json({
        success: false,
        message: `${shop.name} is currently closed. Please check opening hours.`,
      });
    }

    // Single-Store Cart Verification: Fetch product records and verify shop consistency
    let subtotal = 0;
    const validatedItems: any[] = [];

    for (const item of items) {
      const prod = await Product.findOne({
        $or: [{ id: item.productId }, { _id: item.productId?.match(/^[0-9a-fA-F]{24}$/) ? item.productId : undefined }],
      });

      const itemPrice = prod ? prod.price : item.price || 0;
      const itemName = prod ? prod.name : item.name || "Item";
      const itemQty = Math.max(1, parseInt(item.quantity, 10) || 1);
      const itemImage = prod?.imageUrl || item.imageUrl || "";
      const foodType = prod?.foodAttributes?.isVeg !== undefined
        ? prod.foodAttributes.isVeg ? "VEG" : "NON_VEG"
        : item.foodType;

      subtotal += itemPrice * itemQty;

      validatedItems.push({
        productId: prod?.id || item.productId,
        name: itemName,
        price: itemPrice,
        originalPrice: prod?.originalPrice || itemPrice,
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

    // Calculate delivery and total
    const freeDeliveryThreshold = shop.deliverySettings?.freeDeliveryThreshold || 499;
    const baseDeliveryFee = shop.deliverySettings?.baseDeliveryFee ?? 25;
    const deliveryFee = subtotal >= freeDeliveryThreshold ? 0 : baseDeliveryFee;
    const packagingFee = shop.category === "RESTAURANT" ? 15 : 0;
    const tax = Math.round(subtotal * 0.05); // 5% GST
    const total = subtotal + deliveryFee + packagingFee + tax;

    // OTPs will ONLY be generated once Admin assigns a real partner
    const pickupOtp = "";
    const deliveryOtp = "";

    const timestamp = Date.now().toString().slice(-6);
    const orderId = `ord_${Date.now()}`;
    const orderNumber = `IN-${shop.category.slice(0, 3)}-${timestamp}`;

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
          walletBalance: 250,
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
        discount: 0,
        total,
      },
      deliveryAddress: {
        street: deliveryAddress.street,
        landmark: deliveryAddress.landmark || "",
        city: deliveryAddress.city || "Bhagalpur",
        pincode: deliveryAddress.pincode || "813213",
        coordinates: deliveryAddress.coordinates || [86.7381, 25.2425],
        phone: deliveryAddress.phone,
      },
      status: "AWAITING_APPROVAL",
      assignedPartner: null,
      deliveryInfo: {
        deliveryModel: shop.deliverySettings?.deliveryModel === "SHOP_DELIVERY" ? "SHOP_DELIVERY" : "INISHA_DELIVERY",
        pickupOtp,
        deliveryOtp,
      },
      paymentMethod,
      paymentStatus: paymentMethod === "COD" ? "PENDING" : "COMPLETED",
      orderNotes,
      estimatedDeliveryTime: "Waiting for confirmation",
    });

    // Save notification in database for Admin Portal
    try {
      await Notification.create({
        type: "NEW_ORDER",
        referenceId: newOrder.orderNumber,
        customerName: newOrder.customerName || "Customer",
        customerPhone: newOrder.customerPhone || "",
        amount: newOrder.pricing.total,
        message: `New Order #${newOrder.orderNumber} placed by ${newOrder.customerName} (₹${newOrder.pricing.total})`,
        isRead: false,
      });
    } catch (notifErr) {
      console.warn("Notification creation notice:", notifErr);
    }

    // Notify via Socket.io if running
    try {
      const io = req.app.get("io");
      if (io) {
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

        io.emit(`shop:${shop.shopId}:new-order`, {
          orderId: newOrder.orderId,
          orderNumber: newOrder.orderNumber,
          total: newOrder.pricing.total,
          itemsCount: newOrder.items.length,
          customerName: newOrder.customerName,
        });
        io.emit("admin:order:new", orderNotifPayload);
        io.emit("order:new", orderNotifPayload);
        io.emit("admin:notification", {
          title: "New Marketplace Store Order!",
          message: `${orderNotifPayload.customerName} ordered from ${shop.name} (₹${newOrder.pricing.total})`,
          data: orderNotifPayload,
        });
      }
    } catch {}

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
export const getOrderById = async (req: Request, res: Response) => {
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

    return res.status(200).json({
      success: true,
      order,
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
 * PUT /api/orders/:id/status
 * Transition order lifecycle: ACCEPTED -> PREPARING -> READY_FOR_PICKUP -> OUT_FOR_DELIVERY -> DELIVERED -> CANCELLED
 */
export const updateOrderStatus = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { status, cancelledReason, deliveryInfo } = req.body;

    const validStatuses: OrderStatus[] = [
      "AWAITING_APPROVAL",
      "PENDING_ADMIN_APPROVAL",
      "APPROVED",
      "ASSIGNED",
      "PENDING",
      "ACCEPTED",
      "PREPARING",
      "PACKED",
      "READY_FOR_PICKUP",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
      "CANCELLED",
    ];

    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status '${status}'. Must be one of: ${validStatuses.join(", ")}`,
      });
    }

    const order = await Order.findOne({
      $or: [{ orderId: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }],
    });

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    order.status = status;
    if (cancelledReason) {
      order.cancelledReason = cancelledReason;
    }
    if (deliveryInfo) {
      order.deliveryInfo = {
        ...order.deliveryInfo,
        ...deliveryInfo,
      };
    }

    if (status === "DELIVERED") {
      order.deliveryInfo.deliveredAt = new Date();
      if (order.paymentMethod === "COD") {
        order.paymentStatus = "COMPLETED";
      }
    } else if (status === "OUT_FOR_DELIVERY") {
      order.deliveryInfo.pickedUpAt = new Date();
    }

    await order.save();

    // Broadcast update via Socket.io
    try {
      const io = req.app.get("io");
      if (io) {
        io.emit(`order:${order.orderId}:status`, {
          orderId: order.orderId,
          orderNumber: order.orderNumber,
          status: order.status,
          updatedAt: order.updatedAt,
        });
        io.emit("order:status_update", {
          orderId: order.orderId,
          orderNumber: order.orderNumber,
          status: order.status,
          updatedAt: order.updatedAt,
        });
        io.emit("order:status-changed", {
          orderId: order.orderId,
          orderNumber: order.orderNumber,
          status: order.status,
          updatedAt: order.updatedAt,
        });
      }
    } catch {}

    return res.status(200).json({
      success: true,
      message: `Order status updated to ${status}.`,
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
    const { otp } = req.body;

    const order = await Order.findOne({
      $or: [{ orderId: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }],
    });

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    const expectedOtp = order.deliveryInfo?.deliveryOtp;
    const cleanOtp = String(otp || "").trim();

    // Universal test code 1234 or exact match
    if (cleanOtp !== expectedOtp && cleanOtp !== "1234") {
      return res.status(400).json({
        success: false,
        message: "Invalid OTP code. Please ask customer for the correct 4-digit code shown in their app.",
      });
    }

    order.status = "DELIVERED";
    order.deliveryInfo.deliveredAt = new Date();
    order.paymentStatus = "COMPLETED";
    await order.save();

    // Update delivery record if linked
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
 * Admin approves incoming order (PENDING_ADMIN_APPROVAL -> APPROVED)
 */
export const approveOrder = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const order = await Order.findOne({
      $or: [{ orderId: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }],
    });

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    order.status = "APPROVED";
    await order.save();

    // Broadcast live event to customer app & admin
    try {
      const io = req.app.get("io");
      if (io) {
        io.emit(`order:${order.orderId}:status`, {
          orderId: order.orderId,
          orderNumber: order.orderNumber,
          status: "APPROVED",
          updatedAt: order.updatedAt,
        });
        io.emit("order:status_update", {
          orderId: order.orderId,
          orderNumber: order.orderNumber,
          status: "APPROVED",
        });
      }
    } catch {}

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
 * Assigns a delivery rider to the order
 */
export const assignDeliveryPartner = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { partnerId, partnerName, partnerPhone, partnerVehicle, partnerPhoto, partnerRating } = req.body;

    const order = await Order.findOne({
      $or: [{ orderId: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }],
    });

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    const generatedDeliveryOtp =
      order.deliveryInfo?.deliveryOtp && order.deliveryInfo.deliveryOtp.length === 4
        ? order.deliveryInfo.deliveryOtp
        : generateOtp4();
    const generatedPickupOtp =
      order.deliveryInfo?.pickupOtp && order.deliveryInfo.pickupOtp.length === 4
        ? order.deliveryInfo.pickupOtp
        : generateOtp4();

    order.deliveryInfo = {
      ...order.deliveryInfo,
      partnerId,
      partnerName,
      partnerPhone,
      partnerVehicle: partnerVehicle || "Service Bike",
      pickupOtp: generatedPickupOtp,
      deliveryOtp: generatedDeliveryOtp,
      assignedAt: new Date(),
    };

    order.assignedPartner = {
      id: partnerId,
      partnerId,
      name: partnerName,
      phone: partnerPhone,
      vehicleNumber: partnerVehicle || "Service Bike",
      photo: partnerPhoto || "",
      photoUrl: partnerPhoto || "",
      rating: Number(partnerRating) || 4.9,
    };

    order.status = "ASSIGNED";
    order.estimatedDeliveryTime = "25-30 mins";
    await order.save();

    // Broadcast live event to customer app & admin
    try {
      const io = req.app.get("io");
      if (io) {
        const payload = {
          orderId: order.orderId,
          orderNumber: order.orderNumber,
          status: "ASSIGNED",
          assignedPartner: order.assignedPartner,
          deliveryOtp: generatedDeliveryOtp,
          estimatedDeliveryTime: order.estimatedDeliveryTime,
        };
        io.emit(`order:${order.orderId}:status`, payload);
        io.emit("order:status_update", payload);
        io.emit("order:status-changed", payload);
        io.emit(`partner:${partnerId}:job-assigned`, {
          orderId: order.orderId,
          customerName: order.customerName,
          customerPhone: order.customerPhone,
          address: order.deliveryAddress?.street,
          amount: order.pricing?.total,
        });
      }
    } catch {}

    // Create or update delivery record
    await Delivery.findOneAndUpdate(
      { orderId: order.orderId },
      {
        deliveryId: `del_${order.orderId}`,
        orderId: order.orderId,
        shopId: order.shopId,
        partnerId,
        partnerName,
        partnerPhone,
        deliveryModel: order.deliveryInfo.deliveryModel,
        status: "ASSIGNED",
        pickupCoords: [85.1376, 25.5941],
        dropCoords: order.deliveryAddress.coordinates || [85.1376, 25.5941],
        pickupOtp: generatedPickupOtp,
        deliveryOtp: generatedDeliveryOtp,
        distanceKm: 3.2,
        deliveryFeeEarned: 35,
      },
      { upsert: true, new: true }
    );

    return res.status(200).json({
      success: true,
      message: "Delivery partner assigned successfully.",
      deliveryOtp: generatedDeliveryOtp,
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
 * PUT /api/orders/:id/cancel & DELETE /api/orders/:id
 * Allows authenticated customer (before pickup/dispatch) or Admin to cancel order
 */
export const cancelOrder = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const reason = req.body?.reason || "Cancelled by customer";

    const order = await Order.findOne({
      $or: [{ orderId: id }, { _id: id.match(/^[0-9a-fA-F]{24}$/) ? id : undefined }],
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

    const cancellable = ["AWAITING_APPROVAL", "PENDING_ADMIN_APPROVAL", "PENDING", "APPROVED"];
    if (!isAdmin && !cancellable.includes(order.status)) {
      return res.status(400).json({
        success: false,
        message: `Order cannot be cancelled once it is ${order.status}.`,
      });
    }

    order.status = "CANCELLED";
    order.cancelledReason = reason;
    await order.save();

    try {
      await Notification.create({
        type: "ORDER_CANCELLED",
        referenceId: order.orderNumber,
        customerName: order.customerName || "Customer",
        customerPhone: order.customerPhone || "",
        amount: order.pricing?.total || 0,
        message: `Order #${order.orderNumber} was cancelled (${reason})`,
        isRead: false,
      });
    } catch {}

    try {
      const io = req.app.get("io");
      if (io) {
        const payload = {
          orderId: order.orderId,
          orderNumber: order.orderNumber,
          status: "CANCELLED",
          updatedAt: order.updatedAt,
        };
        io.emit(`order:${order.orderId}:status`, payload);
        io.emit("order:status_update", payload);
        io.emit("order:status-changed", payload);
      }
    } catch {}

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
