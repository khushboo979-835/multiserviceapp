/**
 * End-to-End Integration Test against an isolated in-memory MongoDB instance.
 * Never touches live/production MongoDB.
 */
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
import express from "express";
import axios, { AxiosInstance } from "axios";
import { Server as SocketIOServer } from "socket.io";
import { io as ioc } from "socket.io-client";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";

function signHs256Jwt(payload: Record<string, any>, secret: string, expiresInSec = 3600): string {
  const headerB64 = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const fullPayload = { ...payload, iat: now, exp: now + expiresInSec };
  const payloadB64 = Buffer.from(JSON.stringify(fullPayload)).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(`${headerB64}.${payloadB64}`).digest("base64url");
  return `${headerB64}.${payloadB64}.${sig}`;
}

function hashTestPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.pbkdf2Sync(plain, salt, 1000, 64, "sha512").toString("hex");
  return `${salt}:${hash}`;
}

// Configure test secrets BEFORE importing backend modules that validate env secrets
process.env.JWT_SECRET = "test_customer_jwt_secret_key_1234567890";
process.env.ADMIN_JWT_SECRET = "test_admin_jwt_secret_key_1234567890";
process.env.NODE_ENV = "test";

import { assertRequiredSecrets } from "../src/config/env";
import authRouter from "../src/routes/auth.routes";
import bookingRouter from "../src/routes/booking.routes";
import adminRouter from "../src/routes/admin.routes";
import paymentRouter from "../src/routes/payment.routes";
import notificationRouter from "../src/routes/notification.routes";
import categoryRouter from "../src/routes/category.routes";
import shopRouter from "../src/routes/shop.routes";
import orderRouter from "../src/routes/order.routes";
import partnerRouter from "../src/routes/partner.routes";
import { initTrackingSocket } from "../src/sockets/tracking.socket";
import { User } from "../src/models/User";
import { CategoryModel } from "../src/models/Category";
import { ProviderProfile } from "../src/models/ProviderProfile";
import { DeliveryPartner } from "../src/models/DeliveryPartner";
import { Notification } from "../src/models/Notification";

async function runTests() {
  assertRequiredSecrets();

  const mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  await mongoose.connect(uri);

  const app = express();
  const server = http.createServer(app);
  const io = new SocketIOServer(server, { cors: { origin: "*" } });
  app.set("io", io);
  initTrackingSocket(io);

  app.use(express.json());
  app.use("/api/auth", authRouter);
  app.use("/api/bookings", bookingRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/payment", paymentRouter);
  app.use("/api/notifications", notificationRouter);
  app.use("/api/categories", categoryRouter);
  app.use("/api/shops", shopRouter);
  app.use("/api/orders", orderRouter);
  app.use("/api/partner", partnerRouter);

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as any;
  const baseURL = `http://127.0.0.1:${addr.port}/api`;
  const api: AxiosInstance = axios.create({ baseURL, validateStatus: () => true });

  console.log(`[E2E] Listening on ${baseURL} with MongoMemoryServer`);

  try {
    // 1. Seed isolated in-memory catalog, customer, admin, online partner, offline partner
    const passHash = hashTestPassword("Pass@123");

    const customerUser = await User.create({
      name: "Asha Devi",
      phoneNumber: "+919111111111",
      password: passHash,
      role: "CUSTOMER",
      dob: "1996-05-14",
      age: 30,
      walletBalance: 0,
    });

    const otherCustomer = await User.create({
      name: "Other User",
      phoneNumber: "+919222222222",
      password: passHash,
      role: "CUSTOMER",
      walletBalance: 0,
    });

    const onlinePartnerUser = await User.create({
      name: "Vikash Technician",
      phoneNumber: "+919333333333",
      password: passHash,
      role: "PROVIDER",
      walletBalance: 0,
    });

    const onlinePartnerProfile = await ProviderProfile.create({
      userId: String(onlinePartnerUser._id),
      partnerId: "prov_vikash_1",
      name: "Vikash Technician",
      phone: "+919333333333",
      passwordHash: passHash,
      skills: ["AC Repair & Service"],
      isOnline: true,
      isApproved: true,
    });

    const offlinePartner = await DeliveryPartner.create({
      partnerId: "dp_offline_1",
      name: "Offline Rider",
      phone: "+919444444444",
      password: "pass",
      vehicleType: "Bike",
      vehicleNumber: "BR-01-XY-9999",
      isVerified: true,
      isAvailable: false,
    });

    const unverifiedPartner = await ProviderProfile.create({
      userId: "usr_unverified_1",
      partnerId: "prov_unverified_1",
      name: "Unverified Tech",
      phone: "+919555555555",
      passwordHash: passHash,
      skills: ["AC Repair & Service"],
      isOnline: true,
      isApproved: false,
    });

    await CategoryModel.create({
      categoryId: "cat_ac_e2e",
      name: "AC Repair & Service",
      slug: "ac-repair",
      description: "AC services",
      imageUrl: "https://example.com/ac.jpg",
      isActive: true,
      orderIndex: 1,
      subcategories: [
        {
          id: "sub_ac_foam",
          name: "Split AC Foam Jet Service",
          slug: "split-ac-foam-jet",
          description: "Complete jet servicing",
          basePrice: 499,
          imageUrl: "https://example.com/ac.jpg",
          formConfig: { fields: [] },
        },
      ],
    });

    const customerToken = signHs256Jwt(
      { id: String(customerUser._id), userId: String(customerUser._id), role: "CUSTOMER", phoneNumber: customerUser.phoneNumber, name: customerUser.name },
      process.env.JWT_SECRET!
    );
    const otherCustomerToken = signHs256Jwt(
      { id: String(otherCustomer._id), userId: String(otherCustomer._id), role: "CUSTOMER", phoneNumber: otherCustomer.phoneNumber, name: otherCustomer.name },
      process.env.JWT_SECRET!
    );
    const partnerToken = signHs256Jwt(
      {
        id: String(onlinePartnerUser._id),
        userId: String(onlinePartnerUser._id),
        role: "PROVIDER",
        phoneNumber: onlinePartnerUser.phoneNumber,
        name: onlinePartnerUser.name,
        assignedPartnerId: onlinePartnerProfile.partnerId,
      },
      process.env.JWT_SECRET!
    );
    const adminToken = signHs256Jwt(
      { id: "admin_1", role: "ADMIN", name: "Super Admin" },
      process.env.ADMIN_JWT_SECRET!
    );

    const custHeaders = { Authorization: `Bearer ${customerToken}` };
    const otherCustHeaders = { Authorization: `Bearer ${otherCustomerToken}` };
    const partnerHeaders = { Authorization: `Bearer ${partnerToken}` };
    const adminHeaders = { Authorization: `Bearer ${adminToken}` };

    // 2. Security & Auth checks
    const unauthTx = await api.get("/payment/admin/transactions");
    assert.equal(unauthTx.status, 401, "Unauthenticated admin ledger must return 401");

    const custTx = await api.get("/payment/admin/transactions", { headers: custHeaders });
    assert.ok(custTx.status === 401 || custTx.status === 403, `Customer accessing admin ledger must return 401/403, got ${custTx.status}`);

    const fakeProviders = await api.get("/admin/providers", { headers: adminHeaders });
    assert.equal(fakeProviders.status, 200);
    assert.ok(
      !JSON.stringify(fakeProviders.data).includes("Rohan Sharma"),
      "Fake partner Rohan Sharma must never appear"
    );

    // 3. Validation checks on booking creation
    const missingDateRes = await api.post(
      "/bookings",
      {
        categoryId: "cat_ac_e2e",
        subcategoryId: "sub_ac_foam",
        paymentMethod: "CASH_AFTER_SERVICE",
        scheduledTime: "10 AM - 12 PM",
        selectedAddress: { formattedAddress: "Kankarbagh", latitude: 25.59, longitude: 85.13 },
      },
      { headers: custHeaders }
    );
    assert.equal(missingDateRes.status, 400, "Missing scheduledDate must return 400");

    // 4. Full COD Booking Creation + Server-side Pricing
    const codCreate = await api.post(
      "/bookings",
      {
        categoryId: "cat_ac_e2e",
        subcategoryId: "sub_ac_foam",
        paymentMethod: "CASH_AFTER_SERVICE",
        scheduledDate: "2026-12-05",
        scheduledTime: "10 AM - 12 PM",
        selectedAddress: { formattedAddress: "Boring Road, Patna", latitude: 25.61, longitude: 85.12 },
        pricing: { basePrice: 1, finalAmount: 1 }, // Client spoof attempt
      },
      { headers: custHeaders }
    );
    assert.equal(codCreate.status, 201, `Expected 201 on valid booking, got ${codCreate.status}: ${JSON.stringify(codCreate.data)}`);
    const codBooking = codCreate.data.booking;
    assert.equal(codBooking.serviceTitle, "AC Repair & Service - Split AC Foam Jet Service");
    assert.equal(codBooking.pricing.basePrice, 499, "Server must ignore spoofed client price");
    assert.equal(codBooking.status, "PENDING_ADMIN_APPROVAL");
    assert.equal(codBooking.paymentStatus, "PENDING", "COD payment must stay PENDING until completed + cashCollected");

    // Cross-customer isolation check
    const readOther = await api.get(`/bookings/${codBooking.bookingId}`, { headers: otherCustHeaders });
    assert.equal(readOther.status, 403, "Another customer cannot read someone else's booking");

    // Verify Admin persisted BOOKING notification exists (and is NOT ORDER kind)
    const adminNotifs = await api.get("/admin/notifications?kind=BOOKING", { headers: adminHeaders });
    assert.equal(adminNotifs.status, 200);
    assert.ok(
      adminNotifs.data.notifications.some((n: any) => n.referenceId === codBooking.bookingId && n.kind === "BOOKING"),
      "Admin notification must be persisted with kind BOOKING"
    );

    // 5. Admin Approves Booking
    const approveRes = await api.put(
      `/bookings/${codBooking.bookingId}/approve`,
      { action: "APPROVE" },
      { headers: adminHeaders }
    );
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.data.booking.status, "APPROVED");

    // 6. Reject Assigning Offline or Unverified Partner
    const assignOffline = await api.post(
      `/bookings/${codBooking.bookingId}/assign-partner`,
      { partnerId: offlinePartner.partnerId },
      { headers: adminHeaders }
    );
    assert.ok(assignOffline.status >= 400, "Offline partner cannot be assigned");

    const assignUnverified = await api.post(
      `/bookings/${codBooking.bookingId}/assign-partner`,
      { partnerId: unverifiedPartner.partnerId },
      { headers: adminHeaders }
    );
    assert.ok(assignUnverified.status >= 400, "Unverified partner cannot be assigned");

    // 7. Assign Verified Online Partner
    const assignOk = await api.post(
      `/bookings/${codBooking.bookingId}/assign-partner`,
      { partnerId: onlinePartnerProfile.partnerId },
      { headers: adminHeaders }
    );
    assert.equal(assignOk.status, 200, `Assign online partner failed: ${JSON.stringify(assignOk.data)}`);
    assert.equal(assignOk.data.booking.status, "ASSIGNED");
    assert.ok(assignOk.data.booking.startServiceOtp && assignOk.data.booking.startServiceOtp.length === 4);

    // 8. State Machine Guard: Illegal Jump ASSIGNED -> COMPLETED must return 409
    const illegalJump = await api.put(
      `/bookings/${codBooking.bookingId}/status`,
      { status: "COMPLETED" },
      { headers: partnerHeaders }
    );
    assert.equal(illegalJump.status, 409, "Jumping ASSIGNED -> COMPLETED must be rejected with 409");

    // 9. Partner Accept -> En Route -> Arrived -> OTP Verify -> Complete (Cash Collected)
    const acceptRes = await api.put(
      `/bookings/${codBooking.bookingId}/partner-response`,
      { action: "ACCEPT" },
      { headers: partnerHeaders }
    );
    assert.equal(acceptRes.status, 200);
    assert.equal(acceptRes.data.booking.status, "ACCEPTED");

    const enRouteRes = await api.put(
      `/bookings/${codBooking.bookingId}/status`,
      { status: "EN_ROUTE", note: "Partner on the way" },
      { headers: partnerHeaders }
    );
    assert.equal(enRouteRes.status, 200);

    const arrivedRes = await api.put(
      `/bookings/${codBooking.bookingId}/status`,
      { status: "ARRIVED", note: "Arrived at doorstep" },
      { headers: partnerHeaders }
    );
    assert.equal(arrivedRes.status, 200);

    const badOtpRes = await api.post(
      `/bookings/${codBooking.bookingId}/verify-start-otp`,
      { otp: "0000" },
      { headers: partnerHeaders }
    );
    assert.ok(badOtpRes.status >= 400, "Wrong OTP must fail");

    const goodOtpRes = await api.post(
      `/bookings/${codBooking.bookingId}/verify-start-otp`,
      { otp: assignOk.data.booking.startServiceOtp },
      { headers: partnerHeaders }
    );
    assert.equal(goodOtpRes.status, 200);
    assert.equal(goodOtpRes.data.booking.status, "IN_PROGRESS");

    const completeWithoutCash = await api.put(
      `/bookings/${codBooking.bookingId}/status`,
      { status: "COMPLETED" },
      { headers: partnerHeaders }
    );
    assert.equal(completeWithoutCash.status, 400, "COD completion requires explicit cash collection");
    const completeWithCash = await api.put(
      `/bookings/${codBooking.bookingId}/status`,
      { status: "COMPLETED", cashCollected: true },
      { headers: partnerHeaders }
    );
    assert.equal(completeWithCash.status, 200);
    assert.equal(completeWithCash.data.booking.status, "COMPLETED");
    assert.equal(completeWithCash.data.booking.paymentStatus, "SUCCESS");
    assert.ok(
      completeWithCash.data.booking.timeline.some((event: any) => event.status === "CASH_COLLECTED"),
      "Cash collection must be recorded in booking history"
    );

    // 10. Second Cash booking: Complete WITH cashCollected:true -> paymentStatus becomes SUCCESS
    const codCreate2 = await api.post(
      "/bookings",
      {
        categoryId: "cat_ac_e2e",
        subcategoryId: "sub_ac_foam",
        paymentMethod: "CASH_AFTER_SERVICE",
        scheduledDate: "2026-12-06",
        scheduledTime: "2 PM - 4 PM",
        selectedAddress: { formattedAddress: "Boring Road, Patna", latitude: 25.61, longitude: 85.12 },
      },
      { headers: custHeaders }
    );
    const bk2Id = codCreate2.data.booking.bookingId;
    await api.put(`/bookings/${bk2Id}/approve`, { action: "APPROVE" }, { headers: adminHeaders });
    const bk2Assign = await api.post(`/bookings/${bk2Id}/assign-partner`, { partnerId: onlinePartnerProfile.partnerId }, { headers: adminHeaders });
    await api.put(`/bookings/${bk2Id}/partner-response`, { action: "ACCEPT" }, { headers: partnerHeaders });
    await api.put(`/bookings/${bk2Id}/status`, { status: "EN_ROUTE" }, { headers: partnerHeaders });
    await api.put(`/bookings/${bk2Id}/status`, { status: "ARRIVED" }, { headers: partnerHeaders });
    await api.post(`/bookings/${bk2Id}/verify-start-otp`, { otp: bk2Assign.data.booking.startServiceOtp }, { headers: partnerHeaders });
    const bk2Complete = await api.put(
      `/bookings/${bk2Id}/status`,
      { status: "COMPLETED", cashCollected: true },
      { headers: partnerHeaders }
    );
    assert.equal(bk2Complete.status, 200);
    assert.equal(bk2Complete.data.booking.paymentStatus, "SUCCESS", "Completing COD with cashCollected:true marks SUCCESS");

    // 11. UPI Flow: Submit UTR -> UNDER_REVIEW -> Admin Verify -> SUCCESS without auto-completing service
    const upiCreate = await api.post(
      "/bookings",
      {
        categoryId: "cat_ac_e2e",
        subcategoryId: "sub_ac_foam",
        paymentMethod: "UPI",
        scheduledDate: "2026-12-07",
        scheduledTime: "4 PM - 6 PM",
        selectedAddress: { formattedAddress: "Boring Road, Patna", latitude: 25.61, longitude: 85.12 },
      },
      { headers: custHeaders }
    );
    assert.equal(upiCreate.status, 201);
    const upiBooking = upiCreate.data.booking;

    const utrRes = await api.post(
      "/payment/submit-utr",
      {
        bookingId: upiBooking.bookingId,
        utrNumber: "432198765432",
        amount: upiBooking.pricing.finalAmount,
      },
      { headers: custHeaders }
    );
    assert.equal(utrRes.status, 200);
    assert.equal(utrRes.data.bookingStatus, "UNDER_REVIEW", "UPI payment must stay UNDER_REVIEW until Admin verifies");
    const txnId = utrRes.data.transaction?.transactionId || utrRes.data.transaction?._id;

    // Customer cannot verify own UTR
    const custVerifyAttempt = await api.put(`/payment/admin/transactions/${txnId}/verify`, {}, { headers: custHeaders });
    assert.ok(custVerifyAttempt.status === 401 || custVerifyAttempt.status === 403, `Customer verify UTR must return 401/403, got ${custVerifyAttempt.status}`);

    const adminVerify = await api.put(`/payment/admin/transactions/${txnId}/verify`, { notes: "Matched in bank" }, { headers: adminHeaders });
    assert.equal(adminVerify.status, 200);
    assert.equal(adminVerify.data.success, true);

    const reloadedUpi = await api.get(`/bookings/${upiBooking.bookingId}`, { headers: custHeaders });
    assert.equal(reloadedUpi.data.booking.paymentStatus, "SUCCESS");
    assert.equal(reloadedUpi.data.booking.status, "PENDING_ADMIN_APPROVAL", "Verifying UPI UTR must NOT auto-complete unfulfilled booking");

    // 12. Customer 360 Exact Phone Search & Stored Timeline Check
    const c360Res = await api.get(`/admin/users/${customerUser._id}/customer-360`, { headers: adminHeaders });
    assert.equal(c360Res.status, 200);
    assert.equal(c360Res.data.profile.dob, "1996-05-14");
    assert.equal(c360Res.data.summary.totalBookings, 3);
    const foundBk = c360Res.data.history.find((h: any) => h.id === bk2Id);
    assert.ok(foundBk, "Customer 360 history must contain completed booking");
    assert.ok(Array.isArray(foundBk.timeline) && foundBk.timeline.length >= 6, "Stored timeline must contain real progression entries");
    assert.ok(foundBk.timeline[0].by, "Timeline entries must record actor `by`");

    // Exact 10-digit search does not match partial numbers of other users
    const phoneSearch = await api.get(`/admin/users?search=9111111111`, { headers: adminHeaders });
    assert.equal(phoneSearch.status, 200);
    assert.equal(phoneSearch.data.users.length, 1);
    assert.equal(phoneSearch.data.users[0].name, "Asha Devi");

    // 13. Admin-Only Partner/Rider/Shop Onboarding, Salted Passwords, Forced Password Change & Block
    const createFoodShop = await api.post(
      "/shops",
      {
        name: "Biryani House E2E",
        ownerName: "Imran Khan",
        vertical: "FOOD",
        category: "RESTAURANT",
        phone: "+919666666666",
        address: { street: "Station Road", city: "Patna", state: "Bihar", pincode: "800001" },
        location: { type: "Point", coordinates: [85.1376, 25.5941] },
        isActive: true,
        isApproved: true,
      },
      { headers: adminHeaders }
    );
    assert.equal(createFoodShop.status, 201, "Admin creates Food shop");
    const foodShopId = createFoodShop.data.shop.shopId;
    const shopCreds = createFoodShop.data.credentials;
    assert.ok(shopCreds?.loginId && shopCreds?.temporaryPassword, "Shop creation returns Admin-issued credentials");

    const publicShopsList = await api.get("/shops?vertical=FOOD&activeOnly=true");
    assert.equal(publicShopsList.status, 200);
    assert.ok(!JSON.stringify(publicShopsList.data).includes("ownerPasswordHash"), "Public shop list never exposes ownerPasswordHash");

    // Shop owner login with temp password -> forced password change
    const shopTempLogin = await api.post("/auth/merchant/login", {
      loginId: shopCreds.loginId,
      password: shopCreds.temporaryPassword,
    });
    assert.equal(shopTempLogin.status, 200);
    assert.equal(shopTempLogin.data.mustChangePassword, true, "First login flags mustChangePassword:true");
    const shopHeaders = { Authorization: `Bearer ${shopTempLogin.data.token}` };

    const shopChangePw = await api.post(
      "/auth/change-password",
      { newPassword: "ShopOwnerStrong#99" },
      { headers: shopHeaders }
    );
    assert.equal(shopChangePw.status, 200);

    const shopRelogin = await api.post("/auth/merchant/login", {
      loginId: shopCreds.loginId,
      password: "ShopOwnerStrong#99",
    });
    assert.equal(shopRelogin.status, 200);
    assert.equal(shopRelogin.data.mustChangePassword, false);

    // Master fallback password rejected on rider & shop login
    const fakeMasterLogin = await api.post("/auth/merchant/login", {
      loginId: shopCreds.loginId,
      password: "InishaShop@2026",
    });
    assert.equal(fakeMasterLogin.status, 401, "Hardcoded fallback password must fail 401");

    // Admin adds a second Grocery shop & item for single-shop cart check
    const createGroceryShop = await api.post(
      "/shops",
      {
        name: "Fresh Mart E2E",
        vertical: "GROCERY",
        category: "GROCERY",
        phone: "+919777777777",
        address: { street: "Kankarbagh", city: "Patna", state: "Bihar", pincode: "800020" },
        location: { type: "Point", coordinates: [85.1585, 25.6022] },
        isActive: true,
        isApproved: true,
      },
      { headers: adminHeaders }
    );
    assert.equal(createGroceryShop.status, 201);
    const groceryShopId = createGroceryShop.data.shop.shopId;

    // Customer cannot add items to shop catalog (403)
    const custAddItemAttempt = await api.post(
      `/shops/${foodShopId}/items`,
      { name: "Hacked Biryani", price: 1 },
      { headers: custHeaders }
    );
    assert.equal(custAddItemAttempt.status, 403);

    // Shop Owner adds menu item + toggles shop Open
    const addDish = await api.post(
      `/shops/${foodShopId}/items`,
      { name: "Hyderabadi Chicken Biryani", price: 240, unit: "Full", isVeg: false },
      { headers: shopHeaders }
    );
    assert.equal(addDish.status, 201);
    const dishId = addDish.data.product.id;

    const addGroceryItem = await api.post(
      `/shops/${groceryShopId}/items`,
      { name: "Basmati Rice 5kg", price: 450, unit: "5 kg", isVeg: true },
      { headers: adminHeaders }
    );
    assert.equal(addGroceryItem.status, 201);
    const riceId = addGroceryItem.data.product.id;

    // Onboard Online Delivery Rider via Admin (returns credentials, walletBalance === 0)
    const createRiderRes = await api.post(
      "/admin/delivery-partners",
      {
        name: "Suresh Rider",
        phone: "+919888888888",
        vehicleType: "BIKE",
        vehicleNumber: "BR-01-EF-5555",
        isAvailable: true,
      },
      { headers: adminHeaders }
    );
    assert.equal(createRiderRes.status, 201);
    const createdDp = createRiderRes.data.deliveryPartner;
    const riderId = createdDp.partnerId;
    const riderCreds = createRiderRes.data.credentials;
    assert.equal(createdDp.walletBalance, 0, "New rider starts with walletBalance 0");
    assert.ok(riderCreds?.temporaryPassword);

    const riderMasterReject = await api.post("/auth/delivery/login", {
      partnerId: riderId,
      password: "InishaRider@2026",
    });
    assert.equal(riderMasterReject.status, 401);

    const riderTempLogin = await api.post("/auth/delivery/login", {
      partnerId: riderId,
      password: riderCreds.temporaryPassword,
    });
    assert.equal(riderTempLogin.status, 200);
    assert.equal(riderTempLogin.data.mustChangePassword, true);
    const riderHeaders = { Authorization: `Bearer ${riderTempLogin.data.token}` };

    await api.post("/auth/change-password", { newPassword: "RiderStrong#88" }, { headers: riderHeaders });

    // Admin block/unblock check
    await api.put(`/admin/delivery-partners/${riderId}/block`, { isBlocked: true }, { headers: adminHeaders });
    const blockedLogin = await api.post("/auth/delivery/login", { partnerId: riderId, password: "RiderStrong#88" });
    assert.equal(blockedLogin.status, 403, "Blocked rider must be rejected 403");
    await api.put(`/admin/delivery-partners/${riderId}/block`, { isBlocked: false }, { headers: adminHeaders });
    const availabilityWithoutGps = await api.put("/partner/availability", { isOnline: true }, { headers: riderHeaders });
    assert.equal(availabilityWithoutGps.status, 400, "Going online without real GPS must be rejected");
    const availOnline = await api.put(
      "/partner/availability",
      { isOnline: true, latitude: 25.60, longitude: 85.14 },
      { headers: riderHeaders }
    );
    assert.equal(availOnline.status, 200);
    assert.deepEqual(availOnline.data.currentLocation.coordinates, [85.14, 25.60]);

    // 14. Flow B: Product / Food Order Lifecycle (IN-) + Mixed Cart Check + Rider Response + OTP + Payout
    // Mixed-shop cart item rejected
    const mixedCheckout = await api.post(
      "/orders/checkout",
      {
        shopId: foodShopId,
        items: [
          { productId: dishId, quantity: 1, price: 1 },
          { productId: riceId, quantity: 1, price: 1 },
        ],
        deliveryAddress: { street: "Boring Road", city: "Patna", pincode: "800001", phone: "+919111111111", coordinates: [85.14, 25.60] },
        paymentMethod: "COD",
      },
      { headers: custHeaders }
    );
    assert.equal(mixedCheckout.status, 400, "Mixed shop cart must be rejected 400");

    // Valid single-shop COD checkout (client price spoofing ignored -> server computes from ₹240 * 2 = ₹480 subtotal)
    const orderCheckout = await api.post(
      "/orders/checkout",
      {
        shopId: foodShopId,
        items: [{ productId: dishId, quantity: 2, price: 1 }],
        deliveryAddress: { street: "Boring Road", city: "Patna", pincode: "800001", phone: "+919111111111", coordinates: [85.14, 25.60] },
        paymentMethod: "COD",
      },
      { headers: custHeaders }
    );
    assert.equal(orderCheckout.status, 201);
    const ord = orderCheckout.data.order;
    const ordId = ord.orderNumber || ord.orderId;
    assert.equal(ord.status, "PENDING_ADMIN_APPROVAL");
    assert.equal(ord.paymentStatus, "PENDING");
    assert.ok(ord.pricing.subtotal === 480, `Server must calculate subtotal=480 ignoring price=1, got ${ord.pricing.subtotal}`);

    // Shop rejects -> returns to PENDING_ADMIN_APPROVAL + Admin notification created
    const shopReject = await api.put(
      `/orders/${ordId}/shop-response`,
      { action: "REJECT", reason: "Chef stepped out" },
      { headers: shopHeaders }
    );
    assert.equal(shopReject.status, 200);
    assert.equal(shopReject.data.order.status, "PENDING_ADMIN_APPROVAL");

    // Shop accepts -> PREPARING -> READY_FOR_PICKUP
    assert.equal((await api.put(`/orders/${ordId}/shop-response`, { action: "ACCEPT" }, { headers: shopHeaders })).status, 200);
    assert.equal((await api.put(`/orders/${ordId}/status`, { status: "PREPARING" }, { headers: shopHeaders })).status, 200);
    assert.equal((await api.put(`/orders/${ordId}/status`, { status: "READY_FOR_PICKUP" }, { headers: shopHeaders })).status, 200);

    // Admin approves -> tries assigning offline rider (rejected) -> assigns online verified rider
    assert.equal((await api.put(`/orders/${ordId}/approve`, {}, { headers: adminHeaders })).status, 200);
    const assignOfflineRider = await api.post(`/orders/${ordId}/assign-partner`, { partnerId: offlinePartner.partnerId }, { headers: adminHeaders });
    assert.equal(assignOfflineRider.status, 400, "Offline rider assignment rejected");

    const assignRider = await api.post(`/orders/${ordId}/assign-partner`, { partnerId: riderId }, { headers: adminHeaders });
    assert.equal(assignRider.status, 200);
    assert.equal(assignRider.data.order.status, "RIDER_ASSIGNED");

    // Rider declines -> returns to ADMIN_APPROVED, then Admin re-assigns
    const riderDecline = await api.put(`/orders/${ordId}/rider-response`, { action: "REJECT", reason: "Flat tyre" }, { headers: riderHeaders });
    assert.equal(riderDecline.status, 200);
    assert.equal(riderDecline.data.order.status, "ADMIN_APPROVED");

    const reAssignRider = await api.post(`/orders/${ordId}/assign-partner`, { partnerId: riderId }, { headers: adminHeaders });
    assert.equal(reAssignRider.status, 200);
    const deliveryOtp = reAssignRider.data.order?.deliveryInfo?.deliveryOtp;
    assert.ok(deliveryOtp && deliveryOtp.length === 4, "4-digit deliveryOtp generated on rider assignment");
    assert.equal((await api.put(`/orders/${ordId}/rider-response`, { action: "ACCEPT" }, { headers: riderHeaders })).status, 200);
    assert.equal((await api.put(`/orders/${ordId}/status`, { status: "REACHED_SHOP" }, { headers: riderHeaders })).status, 200);
    assert.equal((await api.put(`/orders/${ordId}/status`, { status: "PICKED_UP" }, { headers: riderHeaders })).status, 200);
    assert.equal((await api.put(`/orders/${ordId}/status`, { status: "OUT_FOR_DELIVERY" }, { headers: riderHeaders })).status, 200);

    // Illegal jump -> 409; Admin force override without reason -> 400
    const illegalOrderJump = await api.put(`/orders/${ordId}/status`, { status: "CANCELLED" }, { headers: adminHeaders });
    assert.equal(illegalOrderJump.status, 409, "Cannot cancel after OUT_FOR_DELIVERY");

    // COD OTP verification without cashCollected:true fails 400
    const missingCashOtp = await api.post(`/orders/${ordId}/verify-otp`, { otp: deliveryOtp }, { headers: riderHeaders });
    assert.equal(missingCashOtp.status, 400);

    const completeOrder = await api.post(
      `/orders/${ordId}/verify-otp`,
      { otp: deliveryOtp, cashCollected: true },
      { headers: riderHeaders }
    );
    assert.equal(completeOrder.status, 200);
    assert.equal(completeOrder.data.order.status, "DELIVERED");
    assert.equal(completeOrder.data.order.paymentStatus, "COMPLETED");

    // Rider live dashboard & Payout workflow
    const partnerMe = await api.get("/partner/me", { headers: riderHeaders });
    assert.equal(partnerMe.status, 200);
    assert.equal(partnerMe.data.partner.totalTrips, 1);
    assert.equal(partnerMe.data.partner.todayEarnings, 35);
    assert.equal(partnerMe.data.history.length, 1);

    // Provider earned ₹499 from Flow A earlier -> request ₹200 payout & Admin approves
    const payoutReq = await api.post(
      "/partner/payouts",
      { amount: 200, upiId: "vikash@okaxis" },
      { headers: partnerHeaders }
    );
    assert.equal(payoutReq.status, 201);
    const payId = payoutReq.data.payout.requestId;

    const adminPayoutApprove = await api.put(
      `/admin/payouts/${payId}`,
      { status: "PAID", utrNumber: "UTR99887766" },
      { headers: adminHeaders }
    );
    assert.equal(adminPayoutApprove.status, 200);
    assert.equal(adminPayoutApprove.data.payout.status, "PAID");

    // 15. Idempotency Deduplication, Double-Assignment 409, Socket GPS Room Isolation, Live-Tracking & Post-Pickup Cancel 409
    const idemKeyOrd = "idem_order_test_001";
    const ord2Res1 = await api.post(
      "/orders/checkout",
      {
        shopId: foodShopId,
        idempotencyKey: idemKeyOrd,
        items: [{ productId: dishId, quantity: 1 }],
        deliveryAddress: { street: "Kankarbagh", city: "Patna", pincode: "800020", coordinates: [85.14, 25.60], phone: "+919111111111" },
        paymentMethod: "COD",
      },
      { headers: custHeaders }
    );
    assert.equal(ord2Res1.status, 201);
    const ord2Id = ord2Res1.data.order.orderId;

    const ord2Res2 = await api.post(
      "/orders/checkout",
      {
        shopId: foodShopId,
        idempotencyKey: idemKeyOrd,
        items: [{ productId: dishId, quantity: 1 }],
        deliveryAddress: { street: "Kankarbagh", city: "Patna", pincode: "800020", coordinates: [85.14, 25.60], phone: "+919111111111" },
        paymentMethod: "COD",
      },
      { headers: custHeaders }
    );
    assert.equal(ord2Res2.status, 200);
    assert.equal(ord2Res2.data.order.orderId, ord2Id, "Idempotency retry must return existing order, never duplicate");
    assert.equal(ord2Res2.data.deduplicated, true);

    const idemKeyBk = "idem_booking_test_001";
    const bkDedup1 = await api.post(
      "/bookings",
      {
        idempotencyKey: idemKeyBk,
        categoryId: "cat_ac_e2e",
        subcategoryId: "sub_ac_foam",
        paymentMethod: "CASH_AFTER_SERVICE",
        scheduledDate: "2026-12-10",
        scheduledTime: "10 AM - 12 PM",
        selectedAddress: { formattedAddress: "Patna Boring Rd", latitude: 25.61, longitude: 85.12 },
      },
      { headers: custHeaders }
    );
    assert.equal(bkDedup1.status, 201);
    const bkDedup2 = await api.post(
      "/bookings",
      {
        idempotencyKey: idemKeyBk,
        categoryId: "cat_ac_e2e",
        subcategoryId: "sub_ac_foam",
        paymentMethod: "CASH_AFTER_SERVICE",
        scheduledDate: "2026-12-10",
        scheduledTime: "10 AM - 12 PM",
        selectedAddress: { formattedAddress: "Patna Boring Rd", latitude: 25.61, longitude: 85.12 },
      },
      { headers: custHeaders }
    );
    assert.equal(bkDedup2.status, 200);
    assert.equal(bkDedup2.data.booking.bookingId, bkDedup1.data.booking.bookingId, "Booking idempotency deduplicates retries");

    // Order 3 for double-assignment prevention test
    const ord3Res = await api.post(
      "/orders/checkout",
      {
        shopId: foodShopId,
        items: [{ productId: dishId, quantity: 1 }],
        deliveryAddress: { street: "Ashiana", city: "Patna", pincode: "800014", coordinates: [85.14, 25.60], phone: "+919111111111" },
        paymentMethod: "COD",
      },
      { headers: custHeaders }
    );
    assert.equal(ord3Res.status, 201);
    const ord3Id = ord3Res.data.order.orderId;

    await api.put(`/admin/partners/${riderId}`, { maxActiveJobs: 1 }, { headers: adminHeaders });
    await api.put(`/orders/${ord2Id}/shop-response`, { action: "ACCEPT" }, { headers: shopHeaders });
    await api.put(`/orders/${ord2Id}/approve`, {}, { headers: adminHeaders });
    const assignOrd2 = await api.post(
      `/orders/${ord2Id}/assign-partner`,
      { partnerId: riderId, promisedDeliveryTime: "20-25 mins" },
      { headers: adminHeaders }
    );
    assert.equal(assignOrd2.status, 200);
    assert.equal(assignOrd2.data.order.estimatedDeliveryTime, "20-25 mins");

    await api.put(`/orders/${ord3Id}/shop-response`, { action: "ACCEPT" }, { headers: shopHeaders });
    await api.put(`/orders/${ord3Id}/approve`, {}, { headers: adminHeaders });
    const doubleAssignOrd3 = await api.post(
      `/orders/${ord3Id}/assign-partner`,
      { partnerId: riderId },
      { headers: adminHeaders }
    );
    assert.equal(doubleAssignOrd3.status, 409, "Assigning a busy rider to a second active order must fail 409");

    // Socket room security + live GPS location isolation
    const wsUrl = `http://127.0.0.1:${addr.port}`;
    const custSocket = ioc(wsUrl, { auth: { token: customerToken }, transports: ["websocket"] });
    const intruderSocket = ioc(wsUrl, { auth: { token: otherCustomerToken }, transports: ["websocket"] });

    await Promise.all([
      new Promise<void>((res) => custSocket.on("connect", res)),
      new Promise<void>((res) => intruderSocket.on("connect", res)),
    ]);

    custSocket.emit("order:join-room", { orderId: ord2Id });
    intruderSocket.emit("order:join-room", { orderId: ord2Id });
    await new Promise((r) => setTimeout(r, 120));

    let custReceivedGps: any = null;
    let intruderReceivedGps = false;
    custSocket.on("order:location-changed", (p: any) => {
      custReceivedGps = p;
    });
    intruderSocket.on("order:location-changed", () => {
      intruderReceivedGps = true;
    });

    // Customer cannot spoof telemetry
    const spoofTele = await api.post(
      `/orders/${ord2Id}/telemetry`,
      { latitude: 25.605, longitude: 85.145 },
      { headers: custHeaders }
    );
    assert.equal(spoofTele.status, 403, "Customer cannot post rider telemetry");

    // Assigned rider sends real telemetry
    await api.put(`/orders/${ord2Id}/rider-response`, { action: "ACCEPT" }, { headers: riderHeaders });
    const riderTele = await api.post(
      `/orders/${ord2Id}/telemetry`,
      { latitude: 25.605, longitude: 85.145, heading: 90 },
      { headers: riderHeaders }
    );
    assert.equal(riderTele.status, 200);
    await new Promise((r) => setTimeout(r, 150));

    assert.ok(custReceivedGps && custReceivedGps.location?.latitude === 25.605, "Owning customer must receive rider GPS");
    assert.equal(intruderReceivedGps, false, "Other customer must NEVER receive another customer's order GPS");

    custSocket.disconnect();
    intruderSocket.disconnect();

    // Admin live-tracking radar check
    const liveTrack = await api.get("/admin/live-tracking", { headers: adminHeaders });
    assert.equal(liveTrack.status, 200);
    const trackedOrd2 = liveTrack.data.activeOrders.find((o: any) => o.orderId === ord2Id);
    assert.ok(trackedOrd2?.driverCoords?.latitude === 25.605, "Admin live tracking radar returns persisted driverCoords");

    // Cancel allowed before PICKED_UP -> rejected 409 once PICKED_UP
    assert.equal((await api.put(`/orders/${ord2Id}/status`, { status: "REACHED_SHOP" }, { headers: riderHeaders })).status, 200);
    assert.equal((await api.put(`/orders/${ord2Id}/status`, { status: "PICKED_UP" }, { headers: riderHeaders })).status, 200);
    const lateCancel = await api.put(`/orders/${ord2Id}/cancel`, { reason: "Too late" }, { headers: custHeaders });
    assert.equal(lateCancel.status, 409, "Customer cannot cancel order once PICKED_UP");

    console.log("\n[E2E] ALL ASSERTIONS PASSED SUCCESSFULLY!");
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

runTests().catch((err) => {
  console.error("\n[E2E] TEST FAILED:", err);
  process.exit(1);
});
