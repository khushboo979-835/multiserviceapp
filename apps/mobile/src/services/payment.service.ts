import { apiClient } from "../api/apiClient";

export interface UpiIntentResponse {
  success: boolean;
  bookingId: string;
  amount: number;
  currency: string;
  upiId: string;
  merchantName: string;
  bankName: string;
  upiIntent: string;
  supportedApps: string[];
  instructions: string[];
}

export interface UtrSubmitResponse {
  success: boolean;
  message: string;
  transaction?: any;
  bookingStatus?: string;
  error?: string;
}

export const PaymentService = {
  COMPANY_UPI_ID: "9507860048@ybl",
  MERCHANT_NAME: "Inisha",
  BANK_NAME: "Punjab National Bank",
  SUPPORT_CONTACT: "+91 95078 60048",
  SUPPORT_EMAIL: "support@inishacityservice.com",

  async fetchPublicConfig() {
    try {
      const res = await apiClient.get("/payment/config", { timeout: 8000 });
      const cfg = res.data?.config;
      if (cfg) {
        if (cfg.companyUpiId) this.COMPANY_UPI_ID = cfg.companyUpiId;
        if (cfg.merchantName) this.MERCHANT_NAME = cfg.merchantName;
        if (cfg.bankName) this.BANK_NAME = cfg.bankName;
        if (cfg.supportContact) this.SUPPORT_CONTACT = cfg.supportContact;
        if (cfg.supportEmail) this.SUPPORT_EMAIL = cfg.supportEmail;
      }
      return cfg || null;
    } catch {
      return null;
    }
  },

  /**
   * Generate standard NPCI UPI Deep Link Intent
   */
  generateUpiIntent(bookingId: string, amount: number, merchant = "Inisha", upiId = "9507860048@ybl"): string {
    const encodedMerchant = encodeURIComponent(merchant);
    const note = encodeURIComponent(`Booking_${bookingId.slice(-8)}`);
    return `upi://pay?pa=${upiId}&pn=${encodedMerchant}&am=${amount.toFixed(2)}&cu=INR&tn=${note}`;
  },

  /**
   * Create payment intent on server (never fabricates offline intent)
   */
  async createPaymentIntent(bookingId: string, amount: number, customerName?: string): Promise<UpiIntentResponse> {
    const res = await apiClient.post(
      "/payment/create-intent",
      { bookingId, amount, customerName },
      { timeout: 15000 }
    );
    if (!res.data?.success) {
      throw new Error(res.data?.message || "Could not create UPI payment intent on server.");
    }
    return res.data;
  },

  /**
   * Submit 12-digit UTR reference number (server verified, no optimistic offline success)
   */
  async submitUtr(payload: {
    bookingId: string;
    utrNumber: string;
    amount: number;
    customerId?: string;
    customerName?: string;
    customerPhone?: string;
  }): Promise<UtrSubmitResponse> {
    try {
      const res = await apiClient.post("/payment/submit-utr", payload, { timeout: 15000 });
      return res.data;
    } catch (err: any) {
      return {
        success: false,
        message: err?.response?.data?.message || err?.response?.data?.error || err?.message || "Failed to submit UTR. Check connection and retry.",
      };
    }
  },

  /**
   * Check status of a booking payment
   */
  async checkPaymentStatus(bookingId: string) {
    try {
      const res = await apiClient.get(`/payment/booking/${bookingId}/status`, { timeout: 10000 });
      return res.data;
    } catch {
      return { success: false, paymentStatus: "PENDING" };
    }
  },
};
