import { create } from "zustand";
import { Product, CartItem, Coupon, StoreOrder, StoreOrderStatus } from "../types";

export interface AddItemResult {
  success: boolean;
  conflict: boolean;
  existingShopName?: string;
  error?: string;
}

interface CartStore {
  items: CartItem[];
  currentShopId: string | null;
  currentShopName: string | null;
  isGift: boolean;
  giftRecipientName: string;
  giftMessage: string;
  appliedCoupon: Coupon | null;
  orders: StoreOrder[];

  // Actions
  addItem: (
    product: Product,
    shopId?: string,
    shopName?: string,
    selectedVariant?: string
  ) => AddItemResult;
  forceAddItem: (
    product: Product,
    shopId?: string,
    shopName?: string,
    selectedVariant?: string
  ) => void;
  removeItem: (productId: string) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  clearCart: () => void;
  setGiftOptions: (isGift: boolean, recipientName?: string, message?: string) => void;
  applyCoupon: (coupon: Coupon) => void;
  removeCoupon: () => void;
  placeOrder: (deliveryAddress: string, paymentMethod: string, backendOrder?: any) => StoreOrder;
  updateOrderStatus: (orderId: string, status: StoreOrderStatus) => void;
  setOrders: (orders: StoreOrder[]) => void;
  clearCartStore: () => void;

  // Computed / Helpers
  getItemCount: () => number;
  getItemQuantity: (productId: string) => number;
  getSubtotal: () => number;
  getDiscount: () => number;
  getGiftWrapFee: () => number;
  getDeliveryFee: () => number;
  getTax: () => number;
  getFinalTotal: () => number;
}

export const useCartStore = create<CartStore>((set, get) => ({
  items: [],
  currentShopId: null,
  currentShopName: null,
  isGift: false,
  giftRecipientName: "",
  giftMessage: "",
  appliedCoupon: null,
  orders: [],

  addItem: (
    product: Product,
    shopId?: string,
    shopName?: string,
    selectedVariant?: string
  ): AddItemResult => {
    const state = get();
    const targetShopId = String(shopId || product.shopId || "").trim();
    if (!targetShopId) {
      return {
        success: false,
        conflict: false,
        error: "Store information is missing for this product. Please refresh and try again.",
      };
    }
    const targetShopName = shopName || product.shopName || product.sellerName || "";
    const normalizedVariant = String(
      selectedVariant ?? (product as any)?.selectedVariant ?? ""
    ).trim();

    // Single-Shop Cart Enforcement Check
    if (state.items.length > 0 && state.currentShopId && state.currentShopId !== targetShopId) {
      return {
        success: false,
        conflict: true,
        existingShopName: state.currentShopName || "Another Store",
      };
    }

    set((s) => {
      const existingIndex = s.items.findIndex(
        (item) =>
          item.product.id === product.id &&
          String(item.selectedVariant || "").trim() === normalizedVariant
      );
      if (existingIndex > -1) {
        const updated = [...s.items];
        updated[existingIndex] = {
          ...updated[existingIndex],
          product: { ...updated[existingIndex].product, ...product },
          quantity: updated[existingIndex].quantity + 1,
          ...(normalizedVariant ? { selectedVariant: normalizedVariant } : {}),
        };
        return { items: updated, currentShopId: targetShopId, currentShopName: targetShopName };
      }
      return {
        items: [
          ...s.items,
          {
            product,
            quantity: 1,
            ...(normalizedVariant ? { selectedVariant: normalizedVariant } : {}),
          },
        ],
        currentShopId: targetShopId,
        currentShopName: targetShopName,
      };
    });

    return { success: true, conflict: false };
  },

  forceAddItem: (
    product: Product,
    shopId?: string,
    shopName?: string,
    selectedVariant?: string
  ) => {
    const targetShopId = String(shopId || product.shopId || "").trim();
    if (!targetShopId) return;
    const targetShopName = shopName || product.shopName || product.sellerName || "";
    const normalizedVariant = String(
      selectedVariant ?? (product as any)?.selectedVariant ?? ""
    ).trim();

    set({
      items: [
        {
          product,
          quantity: 1,
          ...(normalizedVariant ? { selectedVariant: normalizedVariant } : {}),
        },
      ],
      currentShopId: targetShopId,
      currentShopName: targetShopName,
      appliedCoupon: null,
    });
  },

  removeItem: (productId: string) => {
    set((state) => {
      const remaining = state.items.filter((item) => item.product.id !== productId);
      return {
        items: remaining,
        currentShopId: remaining.length === 0 ? null : state.currentShopId,
        currentShopName: remaining.length === 0 ? null : state.currentShopName,
      };
    });
  },

  updateQuantity: (productId: string, quantity: number) => {
    set((state) => {
      if (quantity <= 0) {
        const remaining = state.items.filter((item) => item.product.id !== productId);
        return {
          items: remaining,
          currentShopId: remaining.length === 0 ? null : state.currentShopId,
          currentShopName: remaining.length === 0 ? null : state.currentShopName,
        };
      }
      return {
        items: state.items.map((item) =>
          item.product.id === productId ? { ...item, quantity } : item
        ),
      };
    });
  },

  clearCart: () => {
    set({
      items: [],
      currentShopId: null,
      currentShopName: null,
      appliedCoupon: null,
      isGift: false,
      giftRecipientName: "",
      giftMessage: "",
    });
  },

  setGiftOptions: (isGift: boolean, recipientName?: string, message?: string) => {
    set((state) => ({
      isGift,
      giftRecipientName: recipientName !== undefined ? recipientName : state.giftRecipientName,
      giftMessage: message !== undefined ? message : state.giftMessage,
    }));
  },

  applyCoupon: (coupon: Coupon) => {
    set({ appliedCoupon: coupon });
  },

  removeCoupon: () => {
    set({ appliedCoupon: null });
  },

  getItemCount: () => {
    return get().items.reduce((total, item) => total + item.quantity, 0);
  },

  getItemQuantity: (productId: string) => {
    const item = get().items.find((i) => i.product.id === productId);
    return item ? item.quantity : 0;
  },

  getSubtotal: () => {
    return get().items.reduce(
      (total, item) => total + item.product.price * item.quantity,
      0
    );
  },

  getDiscount: () => {
    const subtotal = get().getSubtotal();
    const coupon = get().appliedCoupon;
    if (!coupon || subtotal < coupon.minOrderValue) return 0;
    if (coupon.discountType === "FLAT") {
      return Math.min(coupon.discountValue, subtotal);
    }
    const pctDiscount = Math.round((subtotal * coupon.discountValue) / 100);
    return coupon.maxDiscount ? Math.min(pctDiscount, coupon.maxDiscount) : pctDiscount;
  },

  getGiftWrapFee: () => {
    return get().isGift ? 30 : 0;
  },

  getDeliveryFee: () => {
    const subtotal = get().getSubtotal();
    if (subtotal === 0) return 0;
    return subtotal >= 499 ? 0 : 25;
  },

  getTax: () => {
    const subtotal = get().getSubtotal();
    const discount = get().getDiscount();
    const taxable = Math.max(0, subtotal - discount);
    return Math.round(taxable * 0.05);
  },

  getFinalTotal: () => {
    const subtotal = get().getSubtotal();
    const discount = get().getDiscount();
    const giftFee = get().getGiftWrapFee();
    const delivery = get().getDeliveryFee();
    const tax = get().getTax();
    return Math.max(0, subtotal - discount + giftFee + delivery + tax);
  },

  placeOrder: (deliveryAddress: string, paymentMethod: string, backendOrder?: any) => {
    if (!backendOrder || (!backendOrder.orderId && !backendOrder._id) || !backendOrder.orderNumber) {
      throw new Error("Order confirmation from server is required before recording an order.");
    }
    const state = get();
    const orderNum = backendOrder.orderNumber;
    const subtotal = backendOrder.pricing?.subtotal ?? state.getSubtotal();
    const discount = backendOrder.pricing?.discount ?? state.getDiscount();
    const giftWrap = backendOrder.pricing?.packagingFee ?? state.getGiftWrapFee();
    const delivery = backendOrder.pricing?.deliveryFee ?? state.getDeliveryFee();
    const tax = backendOrder.pricing?.tax ?? state.getTax();
    const total = backendOrder.pricing?.total ?? state.getFinalTotal();

    const newOrder: StoreOrder = {
      id: backendOrder.orderId || backendOrder._id,
      orderNumber: orderNum,
      shopId: backendOrder.shopId || state.currentShopId || "",
      shopName: backendOrder.shopName || state.currentShopName || "",
      items: [...state.items],
      itemTotal: subtotal,
      deliveryFee: delivery,
      discountAmount: discount,
      giftWrapFee: giftWrap,
      taxAmount: tax,
      totalAmount: total,
      status: (backendOrder.status as StoreOrderStatus) || "PENDING_ADMIN_APPROVAL",
      otp: backendOrder.deliveryInfo?.deliveryOtp || "",
      pickupOtp: backendOrder.deliveryInfo?.pickupOtp || "",
      deliveryOtp: backendOrder.deliveryInfo?.deliveryOtp || "",
      isGift: state.isGift,
      giftRecipientName: state.isGift ? state.giftRecipientName : undefined,
      giftMessage: state.isGift ? state.giftMessage : undefined,
      deliveryAddress,
      paymentMethod: backendOrder.paymentMethod || paymentMethod,
      paymentStatus: backendOrder.paymentStatus || (paymentMethod.includes("COD") ? "PENDING" : "UNDER_REVIEW"),
      deliveryPartner: backendOrder.assignedPartner?.name
        ? {
            id: backendOrder.assignedPartner.id || backendOrder.assignedPartner.partnerId,
            name: backendOrder.assignedPartner.name,
            phone: backendOrder.assignedPartner.phone,
            vehicleNumber: backendOrder.assignedPartner.vehicleNumber || "",
            photoUrl: backendOrder.assignedPartner.photoUrl || backendOrder.assignedPartner.photo || "",
            rating: backendOrder.assignedPartner.rating || 0,
          }
        : null,
      placedAt: backendOrder.createdAt ? new Date(backendOrder.createdAt).toLocaleString() : "Just now",
      estimatedDeliveryTime: backendOrder.estimatedDeliveryTime || "Waiting for shop confirmation",
    };

    set((s) => ({
      orders: [newOrder, ...s.orders],
      items: [],
      currentShopId: null,
      currentShopName: null,
      appliedCoupon: null,
      isGift: false,
      giftRecipientName: "",
      giftMessage: "",
    }));

    return newOrder;
  },

  updateOrderStatus: (orderId: string, status: StoreOrderStatus) => {
    set((state) => ({
      orders: state.orders.map((ord) =>
        ord.id === orderId ? { ...ord, status } : ord
      ),
    }));
  },

  setOrders: (orders: StoreOrder[]) => set({ orders }),

  clearCartStore: () =>
    set({
      items: [],
      currentShopId: null,
      currentShopName: null,
      appliedCoupon: null,
      isGift: false,
      giftRecipientName: "",
      giftMessage: "",
      orders: [],
    }),
}));
