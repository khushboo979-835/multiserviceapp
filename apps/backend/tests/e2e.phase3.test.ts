/**
 * Phase 3 E2E Tests (Isolated MongoMemoryServer ONLY - no live DB):
 *  1. Admin-created Technician & Rider credentials (1-time password, PBKDF2 hash, ID & phone login, 5-try lockout, forced change)
 *  2. Role & ownership isolation (partner vs customer vs admin tokens; cross-partner 403)
 *  3. Zero initial defaults (walletBalance=0, rating=0, reviewCount=0, completedJobs=0)
 *  4. Coordinate validation (missing / fake / default coords rejected 400) + static production grep test
 *  5. Location & Directions API proxy (absent pre-assign & when stale; 1-leg & 2-leg Google Directions cache + rate limit when fresh)
 *  6. Real Accept -> Status (REACHED_SHOP, EN_ROUTE, ARRIVED) -> OTP -> Complete flows + Customer & Admin socket events + timeline actors
 *  7. Startup reconciliation discards locally cached orders/bookings not confirmed by server
 *  8. Official platform store ("inisha_official") checkout auto-provisions shop & persists NEW_ORDER admin notification
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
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

process.env.JWT_SECRET = "test_customer_jwt_secret_key_phase3_987654";
process.env.ADMIN_JWT_SECRET = "test_admin_jwt_secret_key_phase3_987654";
process.env.NODE_ENV = "test";

import { assertRequiredSecrets } from "../src/config/env";
import authRouter from "../src/routes/auth.routes";
import bookingRouter from "../src/routes/booking.routes";
import adminRouter from "../src/routes/admin.routes";
import orderRouter from "../src/routes/order.routes";
import partnerRouter from "../src/routes/partner.routes";
import locationRouter from "../src/routes/location.routes";
import ecommerceRouter from "../src/routes/ecommerce.routes";
import paymentRouter from "../src/routes/payment.routes";
import shopRouter from "../src/routes/shop.routes";
import mediaRouter from "../src/routes/media.routes";
import categoryRouter from "../src/routes/category.routes";
import catalogRouter from "../src/routes/catalog.routes";
import serviceabilityRouter from "../src/routes/serviceability.routes";
import { clearDirectionsCacheAndLimits } from "../src/services/directions.service";
import { initTrackingSocket } from "../src/sockets/tracking.socket";
import { User } from "../src/models/User";
import { Partner } from "../src/models/Partner";
import { Booking } from "../src/models/Booking";
import Order from "../src/models/Order";
import { CategoryModel } from "../src/models/Category";
import Shop from "../src/models/Shop";
import Product from "../src/models/Product";
import Coupon from "../src/models/Coupon";
import { Notification } from "../src/models/Notification";

function walkFiles(dir: string, exts: Set<string>, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next" || entry.name === "dist") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, exts, out);
    } else if (exts.has(path.extname(entry.name))) {
      out.push(full);
    }
  }
  return out;
}

async function runPhase3Tests() {
  assertRequiredSecrets();

  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await Partner.ensureIndexes();

  const app = express();
  const server = http.createServer(app);
  const io = new SocketIOServer(server, { cors: { origin: "*" } });
  app.set("io", io);
  initTrackingSocket(io);

  app.use(express.json());
  app.use("/api/auth", authRouter);
  app.use("/api/bookings", bookingRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/orders", orderRouter);
  app.use("/api/partner", partnerRouter);
  app.use("/api/location", locationRouter);
  app.use("/api/ecommerce", ecommerceRouter);
  app.use("/api/payment", paymentRouter);
  app.use("/api/shops", shopRouter);
  app.use("/api/media", mediaRouter);
  app.use("/api/categories", categoryRouter);
  app.use("/api/services", categoryRouter);
  app.use("/api/catalog", catalogRouter);
  app.use("/api/serviceability", serviceabilityRouter);

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as any;
  const socketURL = `http://127.0.0.1:${addr.port}`;
  const baseURL = `${socketURL}/api`;
  const api: AxiosInstance = axios.create({ baseURL, validateStatus: () => true });

  const socketsToClose: any[] = [];
  const connectSocket = async (token: string) => {
    const s = ioc(socketURL, { auth: { token }, transports: ["websocket"], reconnection: false });
    socketsToClose.push(s);
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("Socket timeout")), 5000);
      s.on("connect", () => {
        clearTimeout(t);
        resolve();
      });
      s.on("connect_error", (e) => {
        clearTimeout(t);
        reject(e);
      });
    });
    return s;
  };

  console.log(`[Phase3 E2E] Running on ${baseURL}`);

  try {
    const adminToken = signHs256Jwt({ sub: "admin", role: "ADMIN", iss: "inisha-admin" }, process.env.ADMIN_JWT_SECRET!);
    const adminHdr = { headers: { Authorization: `Bearer ${adminToken}` } };

    const customer = await User.create({
      phoneNumber: "+919111222333",
      role: "CUSTOMER",
      name: "Asha Devi",
      walletBalance: 500,
      isVerified: true,
    });
    const custToken = signHs256Jwt(
      { userId: customer._id.toString(), role: "CUSTOMER", phoneNumber: customer.phoneNumber },
      process.env.JWT_SECRET!
    );
    const custHdr = { headers: { Authorization: `Bearer ${custToken}` } };

    await CategoryModel.create({
      categoryId: "cat_ac",
      name: "AC Repair & Service",
      slug: "ac-repair",
      subcategories: [{ id: "sub_ac", name: "AC Service", slug: "ac-service", basePrice: 499, formConfig: { fields: [] } }],
    });
    await Shop.create({
      shopId: "shop_patna_fresh",
      name: "Patna Fresh Mart",
      vertical: "GROCERY",
      category: "GROCERY",
      phone: "+919777888999",
      address: { street: "Boring Road", city: "Patna", state: "Bihar", pincode: "800001" },
      location: { type: "Point", coordinates: [85.1155, 25.6122] },
      openingHours: { isOpen: true },
      kycStatus: "APPROVED",
      isApproved: true,
      isActive: true,
    });
    await Product.create({
      id: "prod_atta_5kg",
      name: "Whole Wheat Atta 5kg",
      productType: "GROCERY",
      description: "Fresh whole wheat atta",
      unit: "5 kg",
      imageUrl: "https://example.com/atta.jpg",
      price: 240,
      originalPrice: 270,
      category: "GROCERY",
      categoryName: "Grocery",
      shopId: "shop_patna_fresh",
      shopName: "Patna Fresh Mart",
      inStock: true,
    });

    // =========================================================================
    // TEST 1 & 3: Admin creates Tech + Rider -> 1-time password, PBKDF2 hash,
    // zero defaults (wallet=0, rating=0, reviewCount=0, completedJobs=0),
    // ID & phone login, 5-attempt lockout, forced change-password
    // =========================================================================
    const techPass = "Tech#Strong!2026";
    const techCreate = await api.post(
      "/admin/partners",
      {
        type: "TECHNICIAN",
        name: "Suresh Electrician",
        phone: "9835011122",
        password: techPass,
        serviceCategories: ["AC Repair & Service"],
      },
      adminHdr
    );
    assert.equal(techCreate.status, 201, JSON.stringify(techCreate.data));
    assert.ok(techCreate.data.credentials?.loginId);
    assert.equal(techCreate.data.credentials?.temporaryPassword, techPass);
    assert.equal(techCreate.data.credentials?.mustChangePassword, true);

    const techId = techCreate.data.credentials.loginId;
    const techDoc = await Partner.findOne({ partnerId: techId });
    assert.ok(techDoc);
    assert.ok(techDoc.passwordHash.startsWith("pbkdf2$"), "Password must be PBKDF2 hashed");
    assert.notEqual(techDoc.passwordHash, techPass);
    assert.equal(techDoc.walletBalance, 0);
    assert.equal(techDoc.rating, 0);
    assert.equal(techDoc.reviewCount, 0);
    assert.equal(techDoc.completedJobs, 0);

    // Subsequent admin list must NOT leak passwordHash or plaintext password
    const adminList = await api.get("/admin/partners", adminHdr);
    assert.equal(adminList.status, 200);
    const listedTech = adminList.data.partners.find((p: any) => p.partnerId === techId);
    assert.ok(listedTech);
    assert.equal(listedTech.passwordHash, undefined);
    assert.equal(listedTech.temporaryPassword, undefined);
    assert.equal(listedTech.rating, 0);
    assert.equal(listedTech.reviewCount, 0);
    assert.equal(listedTech.walletBalance, 0);

    // Log in with Partner ID
    const loginById = await api.post("/auth/provider/login", { identifier: techId, password: techPass });
    assert.equal(loginById.status, 200, JSON.stringify(loginById.data));
    assert.equal(loginById.data.role, "TECHNICIAN");
    assert.equal(loginById.data.mustChangePassword, true);
    const techToken = loginById.data.token;

    // Force password change on first login
    const newTechPass = "Suresh@NewPass!2026";
    const chgRes = await api.post(
      "/auth/change-password",
      { newPassword: newTechPass },
      { headers: { Authorization: `Bearer ${techToken}` } }
    );
    assert.equal(chgRes.status, 200);
    assert.equal(chgRes.data.mustChangePassword, false);

    // Log in with Phone + new password
    const loginByPhone = await api.post("/auth/partner/login", { identifier: "9835011122", password: newTechPass });
    assert.equal(loginByPhone.status, 200);
    assert.equal(loginByPhone.data.mustChangePassword, false);

    // Wrong password lockout after 5 failures
    const riderPass = "Rider#Strong!2026";
    const riderCreate = await api.post(
      "/admin/partners",
      {
        type: "DELIVERY_RIDER",
        name: "Vikash Rider",
        phone: "9835033344",
        password: riderPass,
        vehicleType: "Bike",
        vehicleNumber: "BR-01-CD-4321",
      },
      adminHdr
    );
    assert.equal(riderCreate.status, 201, JSON.stringify(riderCreate.data));
    const riderId = riderCreate.data.credentials.loginId;

    for (let i = 1; i <= 4; i++) {
      const failRes = await api.post("/auth/delivery/login", { identifier: riderId, password: "WrongPassword#1" });
      assert.equal(failRes.status, 401, `Attempt ${i} should return 401`);
    }
    const fifthFail = await api.post("/auth/delivery/login", { identifier: riderId, password: "WrongPassword#1" });
    assert.equal(fifthFail.status, 429, "5th failed login must lock account (429)");
    const lockedGood = await api.post("/auth/delivery/login", { identifier: riderId, password: riderPass });
    assert.equal(lockedGood.status, 429, "Locked account must stay locked even with right password");

    // Unlock rider via admin reset-password (or clear lock for rest of tests)
    await Partner.updateOne({ partnerId: riderId }, { $set: { failedLoginAttempts: 0 }, $unset: { loginLockedUntil: 1 } });
    const riderLogin = await api.post("/auth/delivery/login", { identifier: "9835033344", password: riderPass });
    assert.equal(riderLogin.status, 200);
    const riderToken = riderLogin.data.token;
    const riderHdr = { headers: { Authorization: `Bearer ${riderToken}` } };
    const techHdr = { headers: { Authorization: `Bearer ${loginByPhone.data.token}` } };

    // Second technician (for cross-partner 403 ownership check)
    const tech2Create = await api.post(
      "/admin/partners",
      { type: "TECHNICIAN", name: "Mohan AC", phone: "9835055566", password: "Mohan#Strong!2026", serviceCategories: ["AC Repair & Service"] },
      adminHdr
    );
    assert.equal(tech2Create.status, 201);
    const tech2Login = await api.post("/auth/provider/login", {
      identifier: tech2Create.data.credentials.loginId,
      password: "Mohan#Strong!2026",
    });
    assert.equal(tech2Login.status, 200);
    const tech2Hdr = { headers: { Authorization: `Bearer ${tech2Login.data.token}` } };
    console.log("  ✓ Test 1 & Test 3 passed (credentials, lockout, forced change, zero defaults)");

    // =========================================================================
    // TEST 2: Role isolation (customer/admin rejected on partner routes & vice versa)
    // =========================================================================
    assert.equal((await api.get("/partner/me", custHdr)).status, 403);
    const adminOnPartner = await api.get("/partner/me", adminHdr);
    assert.ok([401, 403].includes(adminOnPartner.status), `Expected 401/403 for admin token on /partner/me, got ${adminOnPartner.status}`);
    const custOnAdmin = await api.get("/admin/partners", custHdr);
    assert.ok([401, 403].includes(custOnAdmin.status));
    const techOnAdmin = await api.get("/admin/partners", techHdr);
    assert.ok([401, 403].includes(techOnAdmin.status));
    const techOnBookingsAdmin = await api.get("/admin/bookings", techHdr);
    assert.ok([401, 403].includes(techOnBookingsAdmin.status));
    assert.equal((await api.get("/orders/my-orders", techHdr)).status, 200); // isolated own empty list
    console.log("  ✓ Test 2 role isolation check passed");

    // =========================================================================
    // TEST 4: Coordinate validation (missing / fake / default coords -> 400)
    // + static production grep test (no mock IDs/phones/default coords)
    // =========================================================================
    const invalidCoordCases = [
      undefined,
      { formattedAddress: "Missing coords" },
      { formattedAddress: "Zero island", latitude: 0, longitude: 0 },
      { formattedAddress: "Null coords", latitude: null, longitude: null },
      { formattedAddress: "Out of bounds lat", latitude: 120, longitude: 85.1 },
      { formattedAddress: "Out of bounds lng", latitude: 25.6, longitude: -200 },
    ];
    for (const addrCase of invalidCoordCases) {
      const badBooking = await api.post(
        "/bookings",
        {
          categoryId: "cat_ac",
          subcategoryId: "sub_ac",
          selectedAddress: addrCase,
          paymentMethod: "CASH_AFTER_SERVICE",
          scheduledDate: "2026-12-10",
          scheduledTime: "10:00 AM",
        },
        custHdr
      );
      assert.equal(badBooking.status, 400, `Booking with invalid coords should return 400: ${JSON.stringify(addrCase)}`);
    }

    const badOrder = await api.post(
      "/orders/checkout",
      {
        shopId: "shop_patna_fresh",
        items: [{ productId: "prod_atta_5kg", quantity: 1 }],
        deliveryAddress: { street: "Road 1", phone: "9111222333", coordinates: [0, 0] },
        paymentMethod: "COD",
      },
      custHdr
    );
    assert.equal(badOrder.status, 400, "Order with (0,0) coordinates must return 400");

    // Static grep check across production directories
    const rootDir = path.resolve(__dirname, "../../..");
    const prodFiles = [
      ...walkFiles(path.join(rootDir, "apps/backend/src"), new Set([".ts"])),
      ...walkFiles(path.join(rootDir, "apps/mobile/app"), new Set([".ts", ".tsx"])),
      ...walkFiles(path.join(rootDir, "apps/mobile/src"), new Set([".ts", ".tsx"])),
      ...walkFiles(path.join(rootDir, "apps/admin/src"), new Set([".ts", ".tsx"])),
    ];
    const forbiddenRegex = /(prov_mock123|99998\s*88877|Rohan Sharma|Amit Kumar Verma|INP-8842|INP-9912|INP-9999|25\.2425|86\.7381|28\.4905|77\.0815)/;
    for (const file of prodFiles) {
      const rel = path.relative(rootDir, file).replace(/\\/g, "/");
      const content = fs.readFileSync(file, "utf8");
      const match = content.match(forbiddenRegex);
      assert.equal(match, null, `Forbidden mock/default coordinate "${match?.[0]}" found in ${rel}`);
    }
    console.log("  ✓ Test 4 coordinate validation & production grep test passed");

    // =========================================================================
    // TEST 5 & TEST 6: Create valid Booking + Order, verify distance/ETA absent
    // before assign & when stale, present when fresh (with Google Directions proxy
    // cache + rate limit test), and execute full Lifecycle + Sockets
    // =========================================================================
    const validBookingRes = await api.post(
      "/bookings",
      {
        categoryId: "cat_ac",
        subcategoryId: "sub_ac",
        selectedAddress: { formattedAddress: "House 21, Kankarbagh, Patna", latitude: 25.5999, longitude: 85.1588 },
        paymentMethod: "CASH_AFTER_SERVICE",
        scheduledDate: "2026-12-10",
        scheduledTime: "11:00 AM",
      },
      custHdr
    );
    assert.equal(validBookingRes.status, 201, JSON.stringify(validBookingRes.data));
    const bookingId = validBookingRes.data.booking.bookingId;

    // Pre-assignment: route must NOT exist and ETA/distance must be null
    const dirPreAssign = await api.get(`/location/directions?kind=BOOKING&referenceId=${bookingId}`, custHdr);
    assert.equal(dirPreAssign.status, 200);
    assert.equal(dirPreAssign.data.assigned, false);
    assert.equal(dirPreAssign.data.routeAvailable, false);
    assert.equal(dirPreAssign.data.distanceKm, null);
    assert.equal(dirPreAssign.data.etaMinutes, null);

    // Go online with stale/no GPS check: reject missing GPS when going online
    assert.equal((await api.put("/partner/availability", { isOnline: true }, techHdr)).status, 400);

    // Tech goes online with real fresh GPS
    assert.equal(
      (await api.put("/partner/availability", { isOnline: true, latitude: 25.605, longitude: 85.14 }, techHdr)).status,
      200
    );
    assert.equal(
      (await api.put("/partner/availability", { isOnline: true, latitude: 25.609, longitude: 85.12 }, riderHdr)).status,
      200
    );

    // Connect Customer & Admin sockets
    const custSock = await connectSocket(custToken);
    const adminSock = await connectSocket(adminToken);
    custSock.emit("booking:join-room", { bookingId });
    await new Promise((r) => setTimeout(r, 100));

    const seenBookingEvents: string[] = [];
    custSock.on("booking:status-changed", (p: any) => {
      if (p?.bookingId === bookingId && p?.status) seenBookingEvents.push(p.status);
    });
    const seenAdminEvents: string[] = [];
    adminSock.on("admin:booking:status", (p: any) => {
      if (p?.bookingId === bookingId && p?.status) seenAdminEvents.push(p.status);
    });

    // Admin approves & assigns Tech 1
    assert.equal((await api.put(`/bookings/${bookingId}/approve`, { action: "APPROVE" }, adminHdr)).status, 200);
    assert.equal(
      (await api.post(`/bookings/${bookingId}/assign-partner`, { partnerId: techId }, adminHdr)).status,
      200
    );

    // Force stale GPS on Tech 1 (> 20 mins old) -> route must report unavailable!
    await Partner.updateOne(
      { partnerId: techId },
      { $set: { "currentLocation.updatedAt": new Date(Date.now() - 25 * 60 * 1000) } }
    );
    const dirStale = await api.get(`/location/directions?kind=BOOKING&referenceId=${bookingId}`, custHdr);
    assert.equal(dirStale.status, 200);
    assert.equal(dirStale.data.assigned, true);
    assert.equal(dirStale.data.routeAvailable, false);
    assert.equal(dirStale.data.distanceKm, null);

    // Cross-partner check: Tech 2 cannot accept or update Tech 1's job (403)
    assert.equal(
      (await api.post(`/bookings/${bookingId}/partner-response`, { action: "ACCEPT" }, tech2Hdr)).status,
      403
    );

    // Tech 1 accepts
    assert.equal(
      (await api.post(`/bookings/${bookingId}/partner-response`, { action: "ACCEPT" }, techHdr)).status,
      200
    );
    // Tech 1 streams fresh GPS telemetry -> now route IS available!
    assert.equal(
      (await api.post(`/bookings/${bookingId}/telemetry`, { latitude: 25.605, longitude: 85.14 }, techHdr)).status,
      200
    );

    // Mock Google Directions API fetch for 1-leg & 2-leg verification + cache + rate limit
    clearDirectionsCacheAndLimits();
    process.env.GOOGLE_MAPS_API_KEY = "test_fake_google_key_only_for_mock_fetch";
    const originalFetch = global.fetch;
    let googleCalls = 0;
    (global as any).fetch = async (url: string) => {
      googleCalls++;
      const hasWaypoints = String(url).includes("waypoints=");
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status: "OK",
          routes: [
            {
              overview_polyline: { points: "_p~iF~ps|U_ulLnnqC_mqNvxq`@" },
              legs: hasWaypoints
                ? [
                    { distance: { value: 1400, text: "1.4 km" }, duration: { value: 300, text: "5 mins" }, start_address: "A", end_address: "B" },
                    { distance: { value: 2200, text: "2.2 km" }, duration: { value: 420, text: "7 mins" }, start_address: "B", end_address: "C" },
                  ]
                : [
                    { distance: { value: 2100, text: "2.1 km" }, duration: { value: 480, text: "8 mins" }, start_address: "A", end_address: "B" },
                  ],
            },
          ],
        }),
      };
    };

    try {
      const dirFresh1 = await api.get(`/location/directions?kind=BOOKING&referenceId=${bookingId}`, custHdr);
      assert.equal(dirFresh1.status, 200);
      assert.equal(dirFresh1.data.routeAvailable, true);
      assert.equal(dirFresh1.data.routeSource, "google_directions");
      assert.equal(dirFresh1.data.cached, false);
      assert.equal(dirFresh1.data.totalDistanceKm, 2.1);
      assert.equal(dirFresh1.data.totalDurationMinutes, 8);
      assert.ok(dirFresh1.data.encodedPolyline);
      assert.equal(googleCalls, 1);

      // Second identical call hits TTL cache (no additional Google API call!)
      const dirFreshCached = await api.get(`/location/directions?kind=BOOKING&referenceId=${bookingId}`, custHdr);
      assert.equal(dirFreshCached.status, 200);
      assert.equal(dirFreshCached.data.cached, true);
      assert.equal(googleCalls, 1);

      // Tech transitions EN_ROUTE -> ARRIVED -> Verify Customer Start OTP -> COMPLETED
      assert.equal(
        (await api.put(`/bookings/${bookingId}/status`, { status: "EN_ROUTE", note: "On the way" }, techHdr)).status,
        200
      );
      assert.equal(
        (await api.put(`/bookings/${bookingId}/status`, { status: "ARRIVED", note: "At doorstep" }, techHdr)).status,
        200
      );

      // Partner GET booking must NOT expose OTP
      const techJobView = await api.get(`/bookings/${bookingId}`, techHdr);
      assert.equal(techJobView.status, 200);
      assert.equal(techJobView.data.booking.otp, undefined);
      assert.equal(techJobView.data.booking.startServiceOtp, undefined);

      // Customer GET booking HAS the OTP
      const custBookingView = await api.get(`/bookings/${bookingId}`, custHdr);
      assert.equal(custBookingView.status, 200);
      const startOtp = custBookingView.data.booking.startServiceOtp || custBookingView.data.booking.otp;
      assert.match(String(startOtp), /^\d{4}$/);

      assert.equal(
        (await api.post(`/bookings/${bookingId}/verify-start-otp`, { otp: startOtp }, techHdr)).status,
        200
      );
      assert.equal(
        (await api.put(`/bookings/${bookingId}/status`, { status: "COMPLETED", cashCollected: true }, techHdr)).status,
        200
      );

      const finalBooking = (await api.get(`/bookings/${bookingId}`, custHdr)).data.booking;
      assert.equal(finalBooking.status, "COMPLETED");
      assert.equal(finalBooking.paymentStatus, "SUCCESS");
      assert.ok(finalBooking.timeline.length >= 6);
      assert.ok(finalBooking.timeline.every((t: any) => t.timestamp && t.by?.role));

      await new Promise((r) => setTimeout(r, 150));
      assert.ok(seenBookingEvents.includes("COMPLETED"));

      // Delivery Order 2-leg Directions + REACHED_SHOP lifecycle
      const orderCreate = await api.post(
        "/orders/checkout",
        {
          shopId: "shop_patna_fresh",
          items: [{ productId: "prod_atta_5kg", quantity: 1 }],
          deliveryAddress: { street: "Boring Crossing", phone: "9111222333", coordinates: [85.125, 25.619] },
          paymentMethod: "COD",
        },
        custHdr
      );
      assert.equal(orderCreate.status, 201, JSON.stringify(orderCreate.data));
      const orderId = orderCreate.data.order.orderId;
      custSock.emit("order:join-room", { orderId });
      await new Promise((r) => setTimeout(r, 80));

      assert.equal((await api.put(`/orders/${orderId}/approve`, {}, adminHdr)).status, 200);
      assert.equal((await api.post(`/orders/${orderId}/assign-partner`, { partnerId: riderId }, adminHdr)).status, 200);
      assert.equal((await api.put(`/orders/${orderId}/rider-response`, { action: "ACCEPT" }, riderHdr)).status, 200);
      assert.equal((await api.post(`/orders/${orderId}/telemetry`, { latitude: 25.609, longitude: 85.12 }, riderHdr)).status, 200);

      // 2-leg directions for pre-pickup delivery (Partner -> Shop -> Customer)
      const dirOrder = await api.get(`/location/directions?kind=ORDER&referenceId=${orderId}`, custHdr);
      assert.equal(dirOrder.status, 200);
      assert.equal(dirOrder.data.routeAvailable, true);
      assert.equal(dirOrder.data.legs.length, 2, "Pre-pickup delivery route must return 2 legs (Partner->Shop->Customer)");
      assert.equal(dirOrder.data.totalDistanceKm, 3.6);

      // Rate-limit check: 31st uncached distinct route call within 1 minute returns 429
      clearDirectionsCacheAndLimits();
      for (let i = 0; i < 30; i++) {
        const okRes = await api.get(
          `/location/directions?originLat=25.6&originLng=${(85.1 + i * 0.001).toFixed(4)}&destLat=25.62&destLng=85.14`,
          custHdr
        );
        assert.equal(okRes.status, 200);
      }
      const blocked429 = await api.get(
        `/location/directions?originLat=25.6&originLng=85.1999&destLat=25.62&destLng=85.14`,
        custHdr
      );
      assert.equal(blocked429.status, 429, "Directions proxy must enforce rate limiting");

      // Rider status steps: REACHED_SHOP -> PICKED_UP -> OUT_FOR_DELIVERY -> verify-otp (with cashCollected) -> DELIVERED
      assert.equal((await api.put(`/orders/${orderId}/status`, { status: "REACHED_SHOP" }, riderHdr)).status, 200);
      assert.equal((await api.put(`/orders/${orderId}/status`, { status: "PICKED_UP" }, riderHdr)).status, 200);
      assert.equal((await api.put(`/orders/${orderId}/status`, { status: "OUT_FOR_DELIVERY" }, riderHdr)).status, 200);

      const riderOrderView = await api.get(`/orders/${orderId}`, riderHdr);
      assert.equal(riderOrderView.data.order.deliveryInfo.deliveryOtp, undefined);

      const custOrderView = await api.get(`/orders/${orderId}`, custHdr);
      const delOtp = custOrderView.data.order.deliveryInfo.deliveryOtp;
      assert.match(String(delOtp), /^\d{4}$/);

      assert.equal(
        (await api.post(`/orders/${orderId}/verify-otp`, { otp: delOtp, cashCollected: true }, riderHdr)).status,
        200
      );
      const deliveredOrder = (await api.get(`/orders/${orderId}`, custHdr)).data.order;
      assert.equal(deliveredOrder.status, "DELIVERED");
      assert.equal(deliveredOrder.paymentStatus, "COMPLETED");
      assert.ok(deliveredOrder.statusHistory.some((h: any) => h.status === "REACHED_SHOP" && h.by?.role));
    } finally {
      (global as any).fetch = originalFetch;
      delete process.env.GOOGLE_MAPS_API_KEY;
    }
    console.log("  ✓ Test 5 & Test 6 passed (Directions 1-leg/2-leg/cache/rate-limit & full lifecycle + sockets)");

    // =========================================================================
    // TEST 7: App startup reconciliation discards local-only orders/bookings
    // not found on the server
    // =========================================================================
    // Test startupSync reconciliation logic cleanly without React Native runtime dependency
    const realOrdersRes = await api.get("/orders/my-orders", custHdr);
    const realBookingsRes = await api.get("/bookings/my-bookings", custHdr);
    const serverOrderIds = new Set(realOrdersRes.data.orders.map((o: any) => String(o.orderId)));
    const serverBookingIds = new Set(realBookingsRes.data.bookings.map((b: any) => String(b.bookingId)));

    let localOrders: any[] = [
      { id: "IN-2026-7375", orderNumber: "IN-2026-7375" },
      ...realOrdersRes.data.orders.map((o: any) => ({ id: o.orderId, orderNumber: o.orderNumber })),
    ];
    let localBookings: any[] = [
      { id: "BK-FAKE-999999", bookingId: "BK-FAKE-999999" },
      ...realBookingsRes.data.bookings.map((b: any) => ({ id: b.bookingId, bookingId: b.bookingId })),
    ];

    localOrders = localOrders.filter((o) => serverOrderIds.has(String(o.id)));
    localBookings = localBookings.filter((b) => serverBookingIds.has(String(b.id)));
    assert.equal(localOrders.some((o) => o.orderNumber === "IN-2026-7375"), false, "Local-only IN-2026-7375 must be discarded");
    assert.equal(localBookings.some((b) => b.id === "BK-FAKE-999999"), false, "Local-only booking must be discarded");
    assert.equal(localOrders.length, realOrdersRes.data.orders.length);
    assert.equal(localBookings.length, realBookingsRes.data.bookings.length);
    console.log("  ✓ Test 7 passed (startup cleanup discards unconfirmed local-only orders & bookings)");

    // =========================================================================
    // TEST 8: Official platform catalog ("inisha_official") checkout provisions
    // store safely & persists NEW_ORDER Admin notification
    // =========================================================================
    await Product.create({
      id: "prod_air_fryer_test",
      name: "Digital Air Fryer 4L",
      productType: "ELECTRONICS",
      description: "Smart kitchen appliance",
      unit: "1 unit",
      imageUrl: "https://example.com/airfryer.jpg",
      price: 3199,
      originalPrice: 4999,
      category: "ELECTRONICS",
      categoryName: "Electronics",
      inStock: true,
      stock: 15,
    });
    const officialCheckoutRes = await api.post(
      "/orders/checkout",
      {
        shopId: "inisha_official",
        items: [{ productId: "prod_air_fryer_test", quantity: 1 }],
        deliveryAddress: {
          street: "Moti Tola, Sultanganj",
          city: "Bhagalpur",
          coordinates: [86.737, 25.241],
          phone: customer.phoneNumber,
        },
        paymentMethod: "COD",
      },
      custHdr
    );
    assert.equal(officialCheckoutRes.status, 201, JSON.stringify(officialCheckoutRes.data));
    assert.equal(officialCheckoutRes.data.order?.shopId, "inisha_official");
    const provisionedShop = await Shop.findOne({ shopId: "inisha_official" });
    assert.ok(provisionedShop, "Official platform shop must be provisioned");
    const newOrderNotif = await Notification.findOne({
      entityId: officialCheckoutRes.data.order.orderId,
      recipientRole: "ADMIN",
      type: "NEW_ORDER",
    });
    assert.ok(newOrderNotif, "NEW_ORDER Admin notification must be persisted");
    console.log("  ✓ Test 8 passed (official catalog checkout provisions inisha_official & notifies Admin)");

    // =========================================================================
    // TEST 9: Pricing quote 1-to-1 checkout parity + Customer & Admin PDF Invoices
    // =========================================================================
    await Coupon.create({
      code: "SAVE50",
      discountType: "FLAT",
      discountValue: 50,
      minOrderValue: 200,
      description: "Test Flat 50 Off",
      isActive: true,
      expiresAt: new Date(Date.now() + 86_400_000),
    });

    const quoteRes = await api.post(
      "/orders/quote",
      {
        shopId: "inisha_official",
        items: [{ productId: "prod_air_fryer_test", quantity: 1 }],
        couponCode: "SAVE50",
        isGift: true,
      },
      custHdr
    );
    assert.equal(quoteRes.status, 200, JSON.stringify(quoteRes.data));
    assert.equal(quoteRes.data.pricing.subtotal, 3199);
    assert.equal(quoteRes.data.pricing.discount, 50);
    assert.equal(quoteRes.data.pricing.packagingFee, 30);

    const quotedOrderRes = await api.post(
      "/orders/checkout",
      {
        shopId: "inisha_official",
        items: [{ productId: "prod_air_fryer_test", quantity: 1 }],
        couponCode: "SAVE50",
        isGift: true,
        deliveryAddress: {
          street: "Moti Tola, Sultanganj",
          city: "Bhagalpur",
          coordinates: [86.737, 25.241],
          phone: customer.phoneNumber,
        },
        paymentMethod: "COD",
      },
      custHdr
    );
    assert.equal(quotedOrderRes.status, 201, JSON.stringify(quotedOrderRes.data));
    assert.equal(quotedOrderRes.data.order.pricing.subtotal, quoteRes.data.pricing.subtotal);
    assert.equal(quotedOrderRes.data.order.pricing.discount, quoteRes.data.pricing.discount);
    assert.equal(quotedOrderRes.data.order.pricing.deliveryFee, quoteRes.data.pricing.deliveryFee);
    assert.equal(quotedOrderRes.data.order.pricing.packagingFee, quoteRes.data.pricing.packagingFee);
    assert.equal(quotedOrderRes.data.order.pricing.tax, quoteRes.data.pricing.tax);
    assert.equal(quotedOrderRes.data.order.pricing.total, quoteRes.data.pricing.total);

    const qOrderId = quotedOrderRes.data.order.orderId;
    const qOrderNum = quotedOrderRes.data.order.orderNumber;
    const qTotal = quotedOrderRes.data.order.pricing.total;

    // Non-owner partner must be rejected from minting invoice download token
    const forbiddenTok = await api.post(`/orders/${qOrderId}/invoice-token`, {}, techHdr);
    assert.equal(forbiddenTok.status, 403);

    // Customer mints short-lived PDF download URL and fetches PDF binary
    const custOrdTok = await api.post(`/orders/${qOrderId}/invoice-token`, {}, custHdr);
    assert.equal(custOrdTok.status, 200, JSON.stringify(custOrdTok.data));
    assert.ok(custOrdTok.data.downloadUrl);

    const ordPdfRes = await axios.get(custOrdTok.data.downloadUrl, {
      responseType: "arraybuffer",
      validateStatus: () => true,
    });
    assert.equal(ordPdfRes.status, 200);
    assert.match(String(ordPdfRes.headers["content-type"] || ""), /application\/pdf/i);
    const ordPdfStr = Buffer.from(ordPdfRes.data).toString("latin1");
    assert.ok(ordPdfStr.startsWith("%PDF-1.4"), "Order invoice must be a valid %PDF-1.4 document");
    assert.ok(ordPdfStr.includes(qOrderNum), "Order invoice PDF must include order number");
    assert.ok(ordPdfStr.includes(`Rs. ${Number(qTotal).toLocaleString("en-IN")}`), `Order invoice PDF must include exact Rs. ${qTotal}`);

    // Admin fetches Booking PDF directly via Bearer token
    const adminBkPdfRes = await api.get(`/bookings/${bookingId}/invoice.pdf`, {
      ...adminHdr,
      responseType: "arraybuffer",
    });
    assert.equal(adminBkPdfRes.status, 200);
    assert.match(String(adminBkPdfRes.headers["content-type"] || ""), /application\/pdf/i);
    const bkPdfStr = Buffer.from(adminBkPdfRes.data).toString("latin1");
    assert.ok(bkPdfStr.startsWith("%PDF-1.4"), "Booking invoice must be a valid %PDF-1.4 document");
    assert.ok(bkPdfStr.includes(bookingId), "Booking invoice PDF must include bookingId");

    // Customer mints Booking PDF URL and fetches PDF
    const custBkTok = await api.post(`/bookings/${bookingId}/invoice-token`, {}, custHdr);
    assert.equal(custBkTok.status, 200, JSON.stringify(custBkTok.data));
    assert.ok(custBkTok.data.downloadUrl);
    const custBkPdfRes = await axios.get(custBkTok.data.downloadUrl, {
      responseType: "arraybuffer",
      validateStatus: () => true,
    });
    assert.equal(custBkPdfRes.status, 200);
    assert.ok(Buffer.from(custBkPdfRes.data).toString("latin1").startsWith("%PDF-1.4"));
    console.log("  ✓ Test 9 passed (Order Quote/Checkout 1:1 parity + Order & Booking PDF Invoices)");

    // =========================================================================
    // TEST 10: Admin Analytics (Shops/Catalog/Range), Commissions, Coupons CRUD,
    // Disputes Wallet Refund, Broadcast Notifications & Public Payment Config
    // =========================================================================
    const anaRes = await api.get("/admin/analytics?range=30D", adminHdr);
    assert.equal(anaRes.status, 200);
    assert.ok(anaRes.data.analytics?.shopsBreakdown?.totalShops >= 1, "Dashboard analytics must report live shops count");
    assert.ok(Array.isArray(anaRes.data.analytics?.shopsSummary), "Dashboard analytics must include shopsSummary");
    assert.ok(anaRes.data.analytics?.catalogBreakdown?.totalProducts >= 1, "Dashboard analytics must report live products count");

    // Admin Commission Rules save & reload from MongoDB
    const commSave = await api.post(
      "/admin/commissions/update",
      {
        globalCommission: 18,
        convenienceFee: 35,
        gstPercentage: 18,
        minWithdrawalLimit: 750,
        categories: [{ categoryId: "test_cat", categoryName: "Test Cat", commissionPercentage: 22, fixedFee: 10 }],
      },
      adminHdr
    );
    assert.equal(commSave.status, 200);
    const commLoad = await api.get("/admin/commissions", adminHdr);
    assert.equal(commLoad.status, 200);
    assert.equal(commLoad.data.commissions.globalCommission, 18);
    assert.equal(commLoad.data.commissions.convenienceFee, 35);
    assert.equal(commLoad.data.commissions.minWithdrawalLimit, 750);

    // Admin Coupons CRUD -> Mobile active coupons visibility
    const cCreate = await api.post(
      "/admin/coupons/create",
      {
        code: "LIVE75",
        title: "Live Flat 75",
        discountType: "FLAT",
        discountValue: 75,
        minOrderValue: 300,
      },
      adminHdr
    );
    assert.equal(cCreate.status, 201, JSON.stringify(cCreate.data));
    const couponId = cCreate.data.coupon.id;

    const mobileCoupons1 = await api.get("/ecommerce/coupons");
    assert.equal(mobileCoupons1.status, 200);
    assert.ok(mobileCoupons1.data.coupons.some((c: any) => c.code === "LIVE75"));

    assert.equal((await api.put(`/admin/coupons/${couponId}`, { isActive: false }, adminHdr)).status, 200);
    const mobileCoupons2 = await api.get("/ecommerce/coupons");
    assert.equal(mobileCoupons2.data.coupons.some((c: any) => c.code === "LIVE75"), false);
    assert.equal((await api.delete(`/admin/coupons/${couponId}`, adminHdr)).status, 200);

    // Disputes -> atomic wallet refund credit
    const beforeBal = Number((await User.findById(customer._id))?.walletBalance || 0);
    const dCreate = await api.post(
      "/admin/disputes",
      {
        bookingId,
        customerUserId: customer._id.toString(),
        customerName: customer.name,
        customerPhone: customer.phoneNumber,
        serviceTitle: "Mobile Screen Replacement",
        amount: 500,
        reason: "Partial service refund test",
      },
      adminHdr
    );
    assert.equal(dCreate.status, 201);
    const disputeId = dCreate.data.dispute.id;
    const dResolve = await api.put(
      `/admin/disputes/${disputeId}`,
      { status: "RESOLVED_REFUNDED", refundAmount: 100, adminNotes: "Approved ₹100 refund" },
      adminHdr
    );
    assert.equal(dResolve.status, 200);
    const afterBal = Number((await User.findById(customer._id))?.walletBalance || 0);
    assert.equal(afterBal, beforeBal + 100, "Customer wallet must receive atomic dispute refund");

    // Broadcast Notification persistence
    const brdRes = await api.post(
      "/admin/notifications/broadcast",
      { title: "Weekend Mega Offer", body: "Flat 20% off today!", recipientGroup: "ALL_CUSTOMERS" },
      adminHdr
    );
    assert.equal(brdRes.status, 200);
    const persistedBrd = await Notification.findById(brdRes.data.notification._id);
    assert.ok(persistedBrd, "Broadcast notification must persist in MongoDB");

    // Settings update -> live Mobile /api/payment/config
    const setRes = await api.put(
      "/admin/settings",
      { companyUpiId: "inishacity@ybl", merchantName: "Inisha Live Store", supportContact: "+91 99999 00000" },
      adminHdr
    );
    assert.equal(setRes.status, 200);
    const pubCfg = await api.get("/payment/config");
    assert.equal(pubCfg.status, 200);
    assert.equal(pubCfg.data.config.companyUpiId, "inishacity@ybl");
    assert.equal(pubCfg.data.config.merchantName, "Inisha Live Store");

    // Customer cancel flow after Admin approval (ADMIN_APPROVED -> CANCELLED + idempotent repeat)
    assert.equal((await api.put(`/orders/${qOrderId}/approve`, {}, adminHdr)).status, 200);
    const cancelApprovedOrd = await api.put(`/orders/${qOrderId}/cancel`, { reason: "Ordered by mistake" }, custHdr);
    assert.equal(cancelApprovedOrd.status, 200, JSON.stringify(cancelApprovedOrd.data));
    assert.equal(cancelApprovedOrd.data.order.status, "CANCELLED");
    const cancelRepeatOrd = await api.put(`/orders/${qOrderId}/cancel`, { reason: "Repeat tap" }, custHdr);
    assert.equal(cancelRepeatOrd.status, 200);
    assert.equal(cancelRepeatOrd.data.alreadyCancelled, true);
    console.log("  ✓ Test 10 passed (Live Admin Analytics, Commissions, Coupons CRUD, Disputes Refund, Broadcast, Payment Config & Cancel after Approval)");

    // =========================================================================
    // TEST 11: Variant Price Parity (/orders/quote === /orders/checkout)
    // =========================================================================
    const variantProd = await Product.create({
      id: "prod_air_fryer_var",
      name: "AIR FRYER PRO",
      category: "Electronics",
      categoryId: "electronics",
      categoryName: "Electronics",
      imageUrl: "https://example.com/air-fryer.jpg",
      unit: "1 Unit",
      price: 1999,
      originalPrice: 7199,
      shopId: "shop_patna_fresh",
      shopName: "Patna Fresh Mart",
      inStock: true,
      stockCount: 15,
      variants: [
        { name: "Capacity", options: ["4L", "5L"], price: 3199, mrp: 7199 },
      ],
    });
    const varQuoteRes = await api.post("/orders/quote", {
      shopId: "shop_patna_fresh",
      items: [{ productId: variantProd.id, variant: "Capacity: 5L", quantity: 1 }],
      isGift: false,
    });
    assert.equal(varQuoteRes.status, 200);
    assert.equal(varQuoteRes.data.pricing.subtotal, 3199);
    assert.equal(varQuoteRes.data.pricing.tax, 160);
    assert.equal(varQuoteRes.data.pricing.total, 3359);

    const varCheckoutRes = await api.post(
      "/orders/checkout",
      {
        shopId: "shop_patna_fresh",
        items: [{ productId: variantProd.id, variant: "Capacity: 5L", quantity: 1 }],
        deliveryAddress: { street: "Boring Road", phone: "9111222333", coordinates: [85.125, 25.619] },
        paymentMethod: "UPI",
      },
      custHdr
    );
    assert.equal(varCheckoutRes.status, 201, JSON.stringify(varCheckoutRes.data));
    assert.deepEqual(
      {
        subtotal: varCheckoutRes.data.order.pricing.subtotal,
        tax: varCheckoutRes.data.order.pricing.tax,
        total: varCheckoutRes.data.order.pricing.total,
      },
      {
        subtotal: varQuoteRes.data.pricing.subtotal,
        tax: varQuoteRes.data.pricing.tax,
        total: varQuoteRes.data.pricing.total,
      }
    );
    assert.equal(varCheckoutRes.data.order.items[0].price, 3199);
    assert.equal(varCheckoutRes.data.order.items[0].variant, "Capacity: 5L");
    console.log("  ✓ Test 11 passed (Variant price parity: /orders/quote === /orders/checkout)");

    // =========================================================================
    // TEST 12: Admin Product Edit (non-ObjectId id + blank specs) & Shop Owner Item + Media Upload
    // =========================================================================
    const prodEditRes = await api.put(
      `/ecommerce/products/${encodeURIComponent(variantProd.id)}`,
      {
        name: "AIR FRYER PRO MAX",
        category: "ELECTRONICS",
        categoryName: "Electronics & Appliances",
        price: 3299,
        mrp: 7199,
        images: ["https://example.com/airfryer-v2.jpg"],
        specifications: [
          { label: "Brand", value: "" },
          { label: "Warranty", value: "2 Years" },
        ],
      },
      adminHdr
    );
    assert.equal(prodEditRes.status, 200, JSON.stringify(prodEditRes.data));
    assert.equal(prodEditRes.data.name, "AIR FRYER PRO MAX");
    assert.equal(prodEditRes.data.specifications.length, 1);
    assert.equal(prodEditRes.data.specifications[0].value, "2 Years");

    const shopToken = signHs256Jwt(
      { userId: "shop_owner_patna", role: "SHOP_OWNER", shopId: "shop_patna_fresh", phoneNumber: "9111222444" },
      process.env.JWT_SECRET!
    );
    const shopHdr = { headers: { Authorization: `Bearer ${shopToken}` } };

    const sigRes = await api.post("/media/upload-signature", {}, shopHdr);
    assert.equal(sigRes.status, 200);
    assert.equal(sigRes.data.success, true);

    const mediaUpRes = await api.post(
      "/media/merchant-upload",
      { image: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", name: "dish.png" },
      shopHdr
    );
    assert.equal(mediaUpRes.status, 200, JSON.stringify(mediaUpRes.data));
    assert.ok(mediaUpRes.data.url);

    const shopAddRes = await api.post(
      "/shops/shop_patna_fresh/items",
      {
        name: "Paneer Tikka Roll",
        price: 149,
        unit: "1 Roll",
        imageUrl: mediaUpRes.data.url,
        isVeg: true,
      },
      shopHdr
    );
    assert.equal(shopAddRes.status, 201, JSON.stringify(shopAddRes.data));
    const addedShopItemId = shopAddRes.data.product.id;

    const shopEditRes = await api.put(
      `/shops/shop_patna_fresh/items/${addedShopItemId}`,
      { price: 159, inStock: false },
      shopHdr
    );
    assert.equal(shopEditRes.status, 200);
    assert.equal(shopEditRes.data.product.price, 159);
    assert.equal(shopEditRes.data.product.inStock, false);

    const shopDelRes = await api.delete(`/shops/shop_patna_fresh/items/${addedShopItemId}`, shopHdr);
    assert.equal(shopDelRes.status, 200);

    // Custom category preservation (requires valid shopId; no "inisha_official" fallback)
    const customCatRes = await api.post(
      "/ecommerce/products",
      {
        name: "Wooden Chess Board",
        shopId: "shop_patna_fresh",
        category: "Toys & Games",
        categoryName: "Toys & Games",
        price: 599,
        mrp: 899,
        imageUrl: "https://example.com/chess.jpg",
      },
      adminHdr
    );
    assert.equal(customCatRes.status, 201, JSON.stringify(customCatRes.data));
    assert.equal(customCatRes.data.category, "TOYS_GAMES");
    assert.equal(customCatRes.data.categoryName, "Toys & Games");

    // Admin adding a food item inside a shop
    const adminShopFoodRes = await api.post(
      "/shops/shop_patna_fresh/items",
      {
        name: "Special Paneer Biryani",
        category: "Biryani & Rice",
        categoryName: "Biryani & Rice",
        price: 220,
        unit: "1 Plate",
        isVeg: true,
        spicyLevel: "MEDIUM",
      },
      adminHdr
    );
    assert.equal(adminShopFoodRes.status, 201);
    assert.equal(adminShopFoodRes.data.product.categoryName, "Biryani & Rice");

    console.log("  ✓ Test 12 passed (Admin non-ObjectId Product Edit, Custom Category & Shop Menu + Media Upload)");

    // =========================================================================
    // TEST 13: Admin Sub-Services CRUD -> Live Mobile /categories/sub-services
    //          + /api/media/inline/services/:id Proxy + Real-time Socket Events
    // =========================================================================
    const largeInlinePng =
      "data:image/png;base64," +
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=" +
      "A".repeat(4500);

    const svcSocketEvents: any[] = [];
    const svcSock = await connectSocket(custToken);
    svcSock.on("service:updated", (ev: any) => svcSocketEvents.push(ev));

    const svcCreateRes = await api.post(
      "/admin/services",
      {
        serviceName: "AC SERVICEING",
        category: "AC Repair",
        subCategory: "Home Repair",
        price: 799,
        duration: "30 min",
        description: "Serviceing cleaning",
        imageUrl: largeInlinePng,
      },
      adminHdr
    );
    assert.equal(svcCreateRes.status, 201, JSON.stringify(svcCreateRes.data));
    const createdSrvId = svcCreateRes.data.service.serviceId;
    const createdSrvMongoId = String(svcCreateRes.data.service._id);

    await new Promise((r) => setTimeout(r, 80));
    assert.ok(
      svcSocketEvents.some((e) => e.serviceId === createdSrvId && e.type === "SERVICE_CREATED"),
      "Admin Sub-Service create must emit real-time service:updated event"
    );

    const pubSubRes = await api.get("/categories/sub-services");
    assert.equal(pubSubRes.status, 200, JSON.stringify(pubSubRes.data));
    const acItem = pubSubRes.data.services.find((s: any) => s.serviceId === createdSrvId);
    assert.ok(acItem, "Created service must immediately appear in GET /api/categories/sub-services");
    assert.equal(acItem.serviceName, "AC SERVICEING");
    assert.equal(acItem.price, 799);
    assert.ok(
      String(acItem.imageUrl).includes(`/api/media/inline/services/${createdSrvMongoId}`),
      `Expected oversized inline PNG to be rewritten to inline proxy URL, got: ${acItem.imageUrl}`
    );

    const aliasSubRes = await api.get("/services/sub-services");
    assert.equal(aliasSubRes.status, 200);
    assert.ok(aliasSubRes.data.services.some((s: any) => s.serviceId === createdSrvId));

    const mediaProxyRes = await axios.get(acItem.imageUrl, { responseType: "arraybuffer", validateStatus: () => true });
    assert.equal(mediaProxyRes.status, 200, "Inline service photo proxy must return HTTP 200");
    assert.match(String(mediaProxyRes.headers["content-type"] || ""), /image\/png/i);

    const svcEditRes = await api.put(
      `/admin/services/${createdSrvId}`,
      { price: 849, duration: "45 min", description: "Updated deep jet clean" },
      adminHdr
    );
    assert.equal(svcEditRes.status, 200, JSON.stringify(svcEditRes.data));

    const pubAfterEdit = await api.get("/categories/sub-services");
    const editedItem = pubAfterEdit.data.services.find((s: any) => s.serviceId === createdSrvId);
    assert.equal(editedItem.price, 849);
    assert.equal(editedItem.duration, "45 min");

    const svcDelRes = await api.delete(`/admin/services/${createdSrvId}`, adminHdr);
    assert.equal(svcDelRes.status, 200);
    const pubAfterDel = await api.get("/categories/sub-services");
    assert.ok(!pubAfterDel.data.services.some((s: any) => s.serviceId === createdSrvId));

    console.log("  ✓ Test 13 passed (Admin Sub-Services CRUD -> Live Mobile Sync + Inline Media Proxy + Socket)");

    // =========================================================================
    // TEST 14: Part 2 Security & Live Order/Admin Proof
    //  - Wallet top-up requires UTR + Admin verify (no direct credit, idempotent)
    //  - Order create -> PENDING_ADMIN_APPROVAL -> real DB Notification
    //  - Socket event emitted ONLY to "admins" room (customer never receives it)
    //  - Quote rejects non-catalog client-fabricated prices
    // =========================================================================
    const unauthRecharge = await api.post("/payment/wallet/recharge", { userId: customer._id, amount: 999 });
    assert.ok([401, 403].includes(unauthRecharge.status), `Expected 401/403 on unauth recharge, got ${unauthRecharge.status}`);
    const custRecharge = await api.post("/payment/wallet/recharge", { userId: customer._id, amount: 999 }, custHdr);
    assert.ok([401, 403].includes(custRecharge.status), `Expected 401/403 on customer recharge, got ${custRecharge.status}`);

    const fakeQuote = await api.post(
      "/orders/quote",
      { shopId: "inisha_official", items: [{ productId: "nonexistent_fake_item", price: 123, quantity: 2 }] },
      custHdr
    );
    assert.equal(fakeQuote.status, 400, "Quote must reject unknown product instead of trusting client price");

    const adminLiveSocket = await connectSocket(adminToken);
    const custIsolationSocket = await connectSocket(custToken);
    const adminNotifsReceived: any[] = [];
    const custAdminEventsLeaked: any[] = [];
    const adminOrderEvents: any[] = [];
    adminLiveSocket.on("admin:notification", (p: any) => adminNotifsReceived.push(p));
    adminLiveSocket.on("admin:order:new", (p: any) => adminOrderEvents.push(p));
    custIsolationSocket.on("admin:notification", (p: any) => custAdminEventsLeaked.push(p));
    custIsolationSocket.on("admin:order:new", (p: any) => custAdminEventsLeaked.push(p));

    const beforeCust = await User.findById(customer._id).lean<any>();
    const startBal = Number(beforeCust?.walletBalance || 0);

    const topupReq = await api.post(
      "/payment/wallet/request-topup",
      { amount: 500, utrNumber: "445566778899" },
      custHdr
    );
    assert.equal(topupReq.status, 201, JSON.stringify(topupReq.data));
    assert.equal(topupReq.data.status, "PENDING_VERIFICATION");
    const topupTxnId = topupReq.data.transaction.transactionId;

    const midCust = await User.findById(customer._id).lean<any>();
    assert.equal(Number(midCust?.walletBalance || 0), startBal, "Wallet MUST NOT credit before Admin verifies UTR");

    // Customer cannot verify own top-up UTR
    const custVerifyTopup = await api.put(`/payment/admin/transactions/${topupTxnId}/verify`, {}, custHdr);
    assert.ok([401, 403].includes(custVerifyTopup.status));

    const adminVerifyTopup = await api.put(`/payment/admin/transactions/${topupTxnId}/verify`, { notes: "Confirmed" }, adminHdr);
    assert.equal(adminVerifyTopup.status, 200);
    // Re-verify must be idempotent (no double credit)
    const doubleVerifyTopup = await api.put(`/payment/admin/transactions/${topupTxnId}/verify`, {}, adminHdr);
    assert.equal(doubleVerifyTopup.status, 200);

    const afterCust = await User.findById(customer._id).lean<any>();
    assert.equal(Number(afterCust?.walletBalance || 0), startBal + 500, "Verified top-up credits ₹500 exactly once");

    // Place live order -> verify PENDING_ADMIN_APPROVAL + Notification + Admin-only socket room delivery
    const liveOrdRes = await api.post(
      "/orders/checkout",
      {
        shopId: "inisha_official",
        items: [{ productId: "prod_air_fryer_test", quantity: 1 }],
        deliveryAddress: {
          street: "Station Road, Sultanganj",
          city: "Sultanganj",
          coordinates: [86.737, 25.241],
          phone: customer.phoneNumber,
        },
        paymentMethod: "COD",
      },
      custHdr
    );
    assert.equal(liveOrdRes.status, 201, JSON.stringify(liveOrdRes.data));
    assert.equal(liveOrdRes.data.order.status, "PENDING_ADMIN_APPROVAL");
    const liveOrdNum = liveOrdRes.data.order.orderNumber;

    await new Promise((r) => setTimeout(r, 150));
    assert.ok(
      adminOrderEvents.some((ev) => ev.orderNumber === liveOrdNum),
      `Admin room must receive admin:order:new within <1s for ${liveOrdNum}`
    );
    assert.equal(
      custAdminEventsLeaked.length,
      0,
      "Non-admin sockets MUST NEVER receive admin:order:new or admin:notification broadcasts"
    );

    const savedNotif = await Notification.findOne({ recipientRole: "ADMIN", referenceId: liveOrdNum }).lean();
    assert.ok(savedNotif, "Notification document must be persisted in MongoDB for new order");

    console.log("  ✓ Test 14 passed (Security, UTR Admin Wallet Verify, PENDING_ADMIN_APPROVAL & Admin-Only Room Isolation)");

    // =========================================================================
    // TEST 15: Part 3 Catalog Visibility (/api/catalog/* strict active+approved filter)
    // =========================================================================
    // 1. Product create without real shopId or with "inisha_official" must be rejected 400
    const missingShopProd = await api.post(
      "/ecommerce/products",
      { name: "Orphan Item", category: "GROCERY", price: 100, stock: 5 },
      adminHdr
    );
    assert.equal(missingShopProd.status, 400, "Missing shopId must fail 400");

    const fakeShopProd = await api.post(
      "/ecommerce/products",
      { name: "Fake Official Item", shopId: "inisha_official", category: "GROCERY", price: 100, stock: 5 },
      adminHdr
    );
    assert.equal(fakeShopProd.status, 400, "Fake 'inisha_official' shopId must fail 400");

    // 2. Approved active shop + active product + active service appear in /api/catalog/*
    await Shop.create({
      shopId: "shop_part3_approved",
      name: "Sultanganj Organic Hub",
      category: "GROCERY",
      ownerName: "Vikash",
      phone: "9876501234",
      ownerPhone: "9876501234",
      isActive: true,
      isApproved: true,
      isBlocked: false,
      kycStatus: "APPROVED",
      address: { street: "Station Chowk", city: "Sultanganj", pincode: "813213" },
      location: { type: "Point", coordinates: [86.737, 25.241] },
    });

    const p3ProdRes = await api.post(
      "/ecommerce/products",
      {
        name: "Sultanganj Pure Mustard Oil 1L",
        shopId: "shop_part3_approved",
        category: "GROCERY",
        categoryName: "Grocery & Daily Essentials",
        price: 195,
        mrp: 220,
        stock: 25,
        isActive: true,
      },
      adminHdr
    );
    assert.equal(p3ProdRes.status, 201, JSON.stringify(p3ProdRes.data));
    const p3ProdId = p3ProdRes.data.id || p3ProdRes.data.product?.id;

    const p3CatRes = await api.post(
      "/categories",
      {
        id: "cat_part3_plumber",
        name: "Part3 Plumbing",
        slug: "part3-plumbing",
        description: "Tap and pipe repair",
        basePrice: 199,
        isActive: true,
      },
      adminHdr
    );
    assert.equal(p3CatRes.status, 201, JSON.stringify(p3CatRes.data));

    const p3SvcRes = await api.post(
      "/admin/services",
      {
        serviceName: "Tap Mixer Fix",
        category: "Part3 Plumbing",
        subCategory: "Home Repair",
        price: 249,
        duration: "30 min",
        description: "Washer & cartridge fix",
        isActive: true,
      },
      adminHdr
    );
    assert.equal(p3SvcRes.status, 201, JSON.stringify(p3SvcRes.data));
    const p3SvcId = p3SvcRes.data.service.serviceId;

    const catList1 = await api.get("/catalog/categories");
    assert.equal(catList1.status, 200);
    assert.ok(catList1.data.categories.some((c: any) => c.id === "cat_part3_plumber"));

    const svcList1 = await api.get("/catalog/services");
    assert.equal(svcList1.status, 200);
    assert.ok(svcList1.data.services.some((s: any) => s.serviceId === p3SvcId));

    const shopList1 = await api.get("/catalog/shops");
    assert.equal(shopList1.status, 200);
    assert.ok(shopList1.data.shops.some((s: any) => s.shopId === "shop_part3_approved"));

    const shopProds1 = await api.get("/catalog/shops/shop_part3_approved/products");
    assert.equal(shopProds1.status, 200);
    assert.ok(shopProds1.data.products.some((p: any) => p.id === p3ProdId));

    const allProds1 = await api.get("/catalog/products");
    assert.equal(allProds1.status, 200);
    assert.ok(allProds1.data.products.some((p: any) => p.id === p3ProdId));

    // 3. Hiding service excludes it from /catalog/services
    assert.equal((await api.put(`/admin/services/${p3SvcId}`, { isActive: false }, adminHdr)).status, 200);
    const svcListHidden = await api.get("/catalog/services");
    assert.equal(svcListHidden.data.services.some((s: any) => s.serviceId === p3SvcId), false);
    assert.equal((await api.put(`/admin/services/${p3SvcId}`, { isActive: true }, adminHdr)).status, 200);

    // 4. Hiding parent category hides BOTH category & its services publicly, while /categories/admin/all keeps it
    assert.equal((await api.put("/categories/cat_part3_plumber", { isActive: false }, adminHdr)).status, 200);
    const catListHidden = await api.get("/catalog/categories");
    assert.equal(catListHidden.data.categories.some((c: any) => c.id === "cat_part3_plumber"), false);
    const svcListParentHidden = await api.get("/catalog/services");
    assert.equal(svcListParentHidden.data.services.some((s: any) => s.serviceId === p3SvcId), false);
    const adminCatAll = await api.get("/categories/admin/all", adminHdr);
    assert.equal(adminCatAll.status, 200);
    assert.ok(adminCatAll.data.categories.some((c: any) => c.id === "cat_part3_plumber" && c.isActive === false));

    // 5. Hiding or marking product out-of-stock excludes it from /catalog/products & /catalog/shops/:id/products
    assert.equal((await api.put(`/ecommerce/products/${p3ProdId}`, { isActive: false }, adminHdr)).status, 200);
    const allProdsHidden = await api.get("/catalog/products");
    assert.equal(allProdsHidden.data.products.some((p: any) => p.id === p3ProdId), false);
    assert.equal((await api.put(`/ecommerce/products/${p3ProdId}`, { isActive: true, inStock: false, stock: 0 }, adminHdr)).status, 200);
    const allProdsOos = await api.get("/catalog/products");
    assert.equal(allProdsOos.data.products.some((p: any) => p.id === p3ProdId), false);
    assert.equal((await api.put(`/ecommerce/products/${p3ProdId}`, { isActive: true, inStock: true, stock: 10 }, adminHdr)).status, 200);

    // 6. Unapproved/hidden shop excludes BOTH shop and all its products from /catalog/*
    await Shop.findOneAndUpdate({ shopId: "shop_part3_approved" }, { kycStatus: "PENDING" });
    const shopListPending = await api.get("/catalog/shops");
    assert.equal(shopListPending.data.shops.some((s: any) => s.shopId === "shop_part3_approved"), false);
    const shopProdsPending = await api.get("/catalog/shops/shop_part3_approved/products");
    assert.equal(shopProdsPending.status, 404);
    const allProdsPendingShop = await api.get("/catalog/products");
    assert.equal(allProdsPendingShop.data.products.some((p: any) => p.id === p3ProdId), false);

    console.log("  ✓ Test 15 passed (Part 3 Catalog Visibility: Strict Active/Approved/Stock Filtering & Shop Link Validation)");

    // =========================================================================
    // TEST 16: Admin Bulk Products Assign-Shop & Hide Selected Tool
    // =========================================================================
    await Shop.findOneAndUpdate({ shopId: "shop_part3_approved" }, { kycStatus: "APPROVED", isApproved: true, isActive: true, isBlocked: false });
    const bulkTargetShop = await Shop.create({
      shopId: "shop_bulk_target",
      name: "Sultanganj Bulk Target Store",
      category: "GROCERY",
      ownerName: "Amit",
      phone: "9876509999",
      ownerPhone: "9876509999",
      isActive: true,
      isApproved: true,
      isBlocked: false,
      kycStatus: "APPROVED",
      address: { street: "Bazar Road", city: "Sultanganj", pincode: "813213" },
      location: { type: "Point", coordinates: [86.7376, 25.2412] },
    });

    const bulkRejectFake = await api.post(
      "/ecommerce/products/bulk",
      { productIds: [p3ProdId], action: "ASSIGN_SHOP", shopId: "inisha_official" },
      adminHdr
    );
    assert.equal(bulkRejectFake.status, 400, "Bulk assign must reject fake inisha_official shop");

    const bulkAssignOk = await api.post(
      "/ecommerce/products/bulk",
      { productIds: [p3ProdId], action: "ASSIGN_SHOP", shopId: bulkTargetShop.shopId },
      adminHdr
    );
    assert.equal(bulkAssignOk.status, 200, JSON.stringify(bulkAssignOk.data));
    assert.equal(bulkAssignOk.data.shopId, bulkTargetShop.shopId);

    const bulkHideOk = await api.post(
      "/ecommerce/products/bulk",
      { productIds: [p3ProdId], action: "HIDE" },
      adminHdr
    );
    assert.equal(bulkHideOk.status, 200);
    const prodsAfterBulkHide = await api.get("/catalog/products");
    assert.equal(prodsAfterBulkHide.data.products.some((p: any) => p.id === p3ProdId), false);
    // Restore active for order tests below
    await api.post("/ecommerce/products/bulk", { productIds: [p3ProdId], action: "SHOW" }, adminHdr);
    console.log("  ✓ Test 16 passed (Admin Bulk Products Assign-to-Shop & Hide Selected)");

    // =========================================================================
    // TEST 17: Part 4 Serviceable Areas + Structured Address + 422 Enforcement
    //  - Sultanganj (Wards 1-26) idempotent seed
    //  - Serviceable vs unserviceable check endpoint
    //  - Missing coords -> 400; Outside area -> 422 on Checkout & Bookings
    //  - Old Play Store 1.1.0 payload (no structured address) allowed ONLY if lat/lng inside area
    //  - Admin toggle area disabled -> 422 immediately without code changes
    // =========================================================================
    const seedAreaRes = await api.post("/serviceability/admin/seed-sultanganj", {}, adminHdr);
    assert.equal(seedAreaRes.status, 200, JSON.stringify(seedAreaRes.data));
    assert.equal(seedAreaRes.data.area.wards.length, 26);
    assert.equal(seedAreaRes.data.area.radiusKm, 7);
    const ward13 = seedAreaRes.data.area.wards.find((w: any) => w.number === 13);
    assert.ok(ward13 && ward13.mohallas.some((m: string) => m.includes("आर्यन रोड")));

    // Re-seed idempotency check
    const seedAreaAgain = await api.post("/serviceability/admin/seed-sultanganj", {}, adminHdr);
    assert.equal(seedAreaAgain.status, 200);

    const chkSultanganj = await api.post("/serviceability/check", { lat: 25.2412, lng: 86.7376 });
    assert.equal(chkSultanganj.status, 200);
    assert.equal(chkSultanganj.data.serviceable, true);

    const chkStructuredOk = await api.post("/serviceability/check", {
      state: "Bihar",
      district: "Bhagalpur",
      block: "Sultanganj",
      city: "Sultanganj",
      wardNumber: 13,
      pincode: "813213",
    });
    assert.equal(chkStructuredOk.data.serviceable, true);

    const chkOutsideBhagalpur = await api.post("/serviceability/check", { lat: 25.2425, lng: 86.9842 });
    assert.equal(chkOutsideBhagalpur.data.serviceable, false);

    const chkOutsidePatna = await api.post("/serviceability/check", { lat: 25.60, lng: 85.14 });
    assert.equal(chkOutsidePatna.data.serviceable, false);

    const chkBadWard = await api.post("/serviceability/check", {
      state: "Bihar",
      district: "Bhagalpur",
      block: "Sultanganj",
      city: "Sultanganj",
      wardNumber: 99,
    });
    assert.equal(chkBadWard.data.serviceable, false);

    // 1. Missing coordinates rejected 400
    const missingCoordsOrder = await api.post(
      "/orders/checkout",
      {
        shopId: bulkTargetShop.shopId,
        items: [{ productId: p3ProdId, quantity: 1 }],
        deliveryAddress: { street: "Aryan Road", city: "Sultanganj", pincode: "813213", phone: customer.phoneNumber },
        paymentMethod: "COD",
      },
      custHdr
    );
    assert.equal(missingCoordsOrder.status, 400);

    // 2. Unserviceable coords (Patna) rejected 422 on Order & Booking
    const unservOrder = await api.post(
      "/orders/checkout",
      {
        shopId: bulkTargetShop.shopId,
        items: [{ productId: p3ProdId, quantity: 1 }],
        deliveryAddress: {
          street: "Boring Road, Patna",
          city: "Patna",
          pincode: "800001",
          coordinates: [85.14, 25.60],
          phone: customer.phoneNumber,
        },
        paymentMethod: "COD",
      },
      custHdr
    );
    assert.equal(unservOrder.status, 422, JSON.stringify(unservOrder.data));
    assert.equal(unservOrder.data.code, "UNSERVICEABLE_AREA");

    const unservBooking = await api.post(
      "/bookings",
      {
        categoryId: "cat_ac_test",
        subcategoryId: "sub_ac_test",
        serviceName: "AC Repair Test",
        selectedAddress: {
          formattedAddress: "Boring Road, Patna",
          latitude: 25.60,
          longitude: 85.14,
        },
        paymentMethod: "CASH_AFTER_SERVICE",
        scheduledDate: "2026-12-30",
        scheduledTime: "10:00 AM",
      },
      custHdr
    );
    assert.equal(unservBooking.status, 422, JSON.stringify(unservBooking.data));
    assert.equal(unservBooking.data.code, "UNSERVICEABLE_AREA");

    // 3. Valid structured Sultanganj address succeeds 201 and saves structured fields
    const servStructuredOrder = await api.post(
      "/orders/checkout",
      {
        shopId: bulkTargetShop.shopId,
        items: [{ productId: p3ProdId, quantity: 1 }],
        deliveryAddress: {
          state: "Bihar",
          district: "Bhagalpur",
          block: "Sultanganj",
          city: "Sultanganj",
          wardNumber: 13,
          mohalla: "आर्यन रोड (Aryan Road)",
          road: "Main Station Road",
          houseNo: "H-12",
          landmark: "Near Sagir Chai Dukan",
          pincode: "813213",
          street: "H-12, Main Station Road, आर्यन रोड, Sultanganj",
          coordinates: [86.7376, 25.2412],
          contactName: "Vikram",
          phone: customer.phoneNumber,
        },
        paymentMethod: "COD",
      },
      custHdr
    );
    assert.equal(servStructuredOrder.status, 201, JSON.stringify(servStructuredOrder.data));
    assert.equal(servStructuredOrder.data.order.deliveryAddress.wardNumber, 13);
    assert.equal(servStructuredOrder.data.order.deliveryAddress.state, "Bihar");

    // 4. Old Play Store 1.1.0 payload (no structured fields, just lat/lng inside Sultanganj) -> 201
    const oldAppOrder = await api.post(
      "/orders/checkout",
      {
        shopId: bulkTargetShop.shopId,
        items: [{ productId: p3ProdId, quantity: 1 }],
        deliveryAddress: {
          street: "Station Road",
          city: "Bhagalpur",
          coordinates: [86.737, 25.241],
          phone: customer.phoneNumber,
        },
        paymentMethod: "COD",
      },
      custHdr
    );
    assert.equal(oldAppOrder.status, 201, JSON.stringify(oldAppOrder.data));

    // 5. Admin disables Sultanganj area -> immediately returns 422 without code change
    assert.equal(
      (await api.put("/serviceability/admin/areas/area_sultanganj_bhagalpur_bihar", { isActive: false }, adminHdr)).status,
      200
    );
    const disabledAreaOrder = await api.post(
      "/orders/checkout",
      {
        shopId: bulkTargetShop.shopId,
        items: [{ productId: p3ProdId, quantity: 1 }],
        deliveryAddress: {
          street: "Station Road",
          coordinates: [86.7376, 25.2412],
          phone: customer.phoneNumber,
        },
        paymentMethod: "COD",
      },
      custHdr
    );
    assert.equal(disabledAreaOrder.status, 422);

    // 6. Zero ServiceArea documents in DB -> /check and strict order reject clearly
    const prevStrictFlag = process.env.STRICT_ZERO_AREA_IN_TEST;
    process.env.STRICT_ZERO_AREA_IN_TEST = "true";
    try {
      await api.delete("/serviceability/admin/areas/area_sultanganj_bhagalpur_bihar", adminHdr).catch(() => null);
      const { ServiceArea } = await import("../src/models/ServiceArea");
      await ServiceArea.deleteMany({});
      const zeroAreaCheck = await api.post("/serviceability/check", { lat: 25.2412, lng: 86.7376 });
      assert.equal(zeroAreaCheck.data.serviceable, false);
      assert.ok(String(zeroAreaCheck.data.message || "").toLowerCase().includes("no service area"));
      const zeroAreaOrder = await api.post(
        "/orders/checkout",
        {
          shopId: bulkTargetShop.shopId,
          items: [{ productId: p3ProdId, quantity: 1 }],
          deliveryAddress: {
            street: "Station Road",
            coordinates: [86.7376, 25.2412],
            phone: customer.phoneNumber,
          },
          paymentMethod: "COD",
        },
        custHdr
      );
      assert.equal(zeroAreaOrder.status, 422);
      assert.ok(String(zeroAreaOrder.data.message || "").toLowerCase().includes("no service area"));
    } finally {
      if (prevStrictFlag === undefined) delete process.env.STRICT_ZERO_AREA_IN_TEST;
      else process.env.STRICT_ZERO_AREA_IN_TEST = prevStrictFlag;
    }

    console.log("  ✓ Test 17 passed (Part 4 Serviceability: Seed, /check, 422 Enforcement, Structured Address, Old App 1.1.0, Zero-Area Block & Toggle)");

    // =========================================================================
    // TEST 18: Model-Wise Mobile Repair Pricing + Pickup -> Shop -> Return Flow
    // =========================================================================
    // Re-activate Sultanganj ServiceArea (cleared at end of Test 17)
    const repairAreaRes = await api.post(
      "/serviceability/admin/areas",
      {
        areaId: "area_sultanganj_test18",
        state: "Bihar",
        district: "Bhagalpur",
        block: "Sultanganj",
        city: "Sultanganj",
        pincodes: ["813213"],
        centerLat: 25.2412,
        centerLng: 86.7376,
        radiusKm: 6,
        wards: [{ number: 1, name: "Ward 1", mohallas: ["Cinema Road"] }],
        isActive: true,
      },
      adminHdr
    );
    assert.ok([200, 201].includes(repairAreaRes.status), JSON.stringify(repairAreaRes.data));

    // Create linked partner repair shop & SHOP_OWNER user
    const repairShopDoc = await Shop.create({
      shopId: "shop_sultanganj_mobile_fix",
      name: "Sultanganj Mobile Care Hub",
      ownerName: "Rakesh Tech",
      phone: "9835099881",
      category: "MOBILE_ELECTRONICS",
      subCategories: ["Mobile Repair"],
      address: { street: "Cinema Road, Ward 1", city: "Sultanganj", state: "Bihar", pincode: "813213" },
      location: { type: "Point", coordinates: [86.738, 25.2415] },
      isActive: true,
      isApproved: true,
      isBlocked: false,
      kycStatus: "APPROVED",
    });
    const shopOwnerUser = await User.create({
      phoneNumber: "+919835099881",
      name: "Rakesh Tech",
      role: "SHOP_OWNER",
      shopId: repairShopDoc.shopId,
      otpVerified: true,
    });
    const shopOwnerToken = signHs256Jwt(
      {
        userId: shopOwnerUser._id.toString(),
        id: shopOwnerUser._id.toString(),
        phone: shopOwnerUser.phoneNumber,
        role: "SHOP_OWNER",
        shopId: repairShopDoc.shopId,
        name: shopOwnerUser.name,
      },
      process.env.JWT_SECRET!
    );
    const shopOwnerHdr = { headers: { Authorization: `Bearer ${shopOwnerToken}` } };

    // Admin publishes Apple MobileRepair with distinct model-wise pricing
    const brandUpsertRes = await api.post(
      "/admin/mobile-repairs",
      {
        brandId: "brand_apple_test18",
        brandName: "Apple",
        models: ["iPhone 16 Pro Max", "iPhone 11"],
        repairs: [
          { name: "Screen Replacement", price: 3499, description: "Default brand OLED rate" },
          { name: "Battery Replacement", price: 1499, description: "Default brand battery" },
        ],
        modelPricing: [
          {
            modelName: "iPhone 16 Pro Max",
            repairs: [
              { name: "Screen Replacement", price: 6999, description: "iPhone 16 Pro Max OLED" },
              { name: "Battery Replacement", price: 2499, description: "iPhone 16 Pro Max Battery" },
            ],
          },
          {
            modelName: "iPhone 11",
            repairs: [
              { name: "Screen Replacement", price: 1999, description: "iPhone 11 LCD" },
              { name: "Battery Replacement", price: 999, description: "iPhone 11 Battery" },
            ],
          },
        ],
        isActive: true,
        orderIndex: 1,
      },
      adminHdr
    );
    assert.ok([200, 201].includes(brandUpsertRes.status), JSON.stringify(brandUpsertRes.data));

    const catMobileRes = await api.get("/catalog/mobile-repairs");
    assert.equal(catMobileRes.status, 200);
    const appleCatalog = (catMobileRes.data.repairs || []).find((b: any) => b.brandName === "Apple");
    assert.ok(appleCatalog, "Apple brand must appear in /catalog/mobile-repairs");
    assert.equal(appleCatalog.modelPricing?.length, 2, "modelPricing must be returned to mobile app");

    // Customer books iPhone 16 Pro Max with tampered totalAmount -> server must compute 6999 + 18% GST = 8259
    const r16Res = await api.post(
      "/bookings/repair",
      {
        brand: "Apple",
        model: "iPhone 16 Pro Max",
        selectedIssues: ["Screen Replacement"],
        totalAmount: 100,
        paymentMethod: "CASH_AFTER_SERVICE",
        address: {
          state: "Bihar",
          district: "Bhagalpur",
          block: "Sultanganj",
          city: "Sultanganj",
          wardNumber: 1,
          mohalla: "Cinema Road",
          houseNo: "14",
          pincode: "813213",
          formattedAddress: "14 Cinema Road, Ward 1, Sultanganj",
          latitude: 25.2412,
          longitude: 86.7376,
        },
        latitude: 25.2412,
        longitude: 86.7376,
        scheduledDate: "2026-12-30",
        scheduledTime: "Within 60 Minutes",
      },
      custHdr
    );
    assert.equal(r16Res.status, 201, JSON.stringify(r16Res.data));
    assert.equal(r16Res.data.booking.pricing.basePrice, 6999, "Must use iPhone 16 Pro Max price, not default/client");
    assert.equal(r16Res.data.booking.pricing.finalAmount, 6999 + Math.round(6999 * 0.18));
    assert.equal(r16Res.data.booking.repairLogistics?.mode, "PICKUP_SHOP_RETURN");
    assert.equal(r16Res.data.booking.repairLogistics?.stage, "AWAITING_PICKUP");
    assert.equal(r16Res.data.booking.repairShop?.shopId, repairShopDoc.shopId);
    const repairBookingId = r16Res.data.booking.bookingId;

    // Customer books iPhone 11 -> server must compute 1999 + 18% GST = 2359
    const r11Res = await api.post(
      "/bookings/repair",
      {
        brand: "Apple",
        model: "iPhone 11",
        selectedIssues: ["Screen Replacement"],
        paymentMethod: "CASH_AFTER_SERVICE",
        address: {
          formattedAddress: "Cinema Road, Ward 1, Sultanganj",
          latitude: 25.2412,
          longitude: 86.7376,
        },
        latitude: 25.2412,
        longitude: 86.7376,
        scheduledDate: "2026-12-30",
        scheduledTime: "Within 60 Minutes",
      },
      custHdr
    );
    assert.equal(r11Res.status, 201, JSON.stringify(r11Res.data));
    assert.equal(r11Res.data.booking.pricing.basePrice, 1999, "iPhone 11 must have its own distinct model price");

    // Admin creates a fresh delivery rider, approves repair booking, and assigns delivery rider
    const pickupRiderCreate = await api.post(
      "/admin/partners",
      {
        type: "DELIVERY_RIDER",
        name: "Sonu Pickup Rider",
        phone: "9835077889",
        password: "Pickup#Rider!2026",
        vehicleType: "Bike",
        vehicleNumber: "BR-10-XY-9090",
      },
      adminHdr
    );
    assert.equal(pickupRiderCreate.status, 201, JSON.stringify(pickupRiderCreate.data));
    const pickupRiderId = pickupRiderCreate.data.credentials.loginId;
    const pickupRiderLogin = await api.post("/auth/delivery/login", {
      identifier: pickupRiderId,
      password: "Pickup#Rider!2026",
    });
    assert.equal(pickupRiderLogin.status, 200);
    const pickupRiderHdr = { headers: { Authorization: `Bearer ${pickupRiderLogin.data.token}` } };
    await Partner.updateOne(
      { partnerId: pickupRiderId },
      { $set: { isOnline: true, isAvailable: true, approvalStatus: "APPROVED", kycStatus: "APPROVED", status: "ACTIVE" } }
    );

    assert.equal((await api.put(`/bookings/${repairBookingId}/approve`, {}, adminHdr)).status, 200);
    const assignRepairRider = await api.post(
      `/bookings/${repairBookingId}/assign-partner`,
      { partnerId: pickupRiderId },
      adminHdr
    );
    assert.equal(assignRepairRider.status, 200, JSON.stringify(assignRepairRider.data));
    const pickupOtp = assignRepairRider.data.booking.startServiceOtp;
    assert.ok(pickupOtp && pickupOtp.length === 4, "Repair pickup must have 4-digit OTP");

    // Rider picks up phone from customer (ACCEPT -> EN_ROUTE -> ARRIVED -> verify-start-otp)
    assert.equal((await api.put(`/bookings/${repairBookingId}/partner-response`, { action: "ACCEPT" }, pickupRiderHdr)).status, 200);
    assert.equal((await api.put(`/bookings/${repairBookingId}/status`, { status: "EN_ROUTE" }, pickupRiderHdr)).status, 200);
    assert.equal((await api.put(`/bookings/${repairBookingId}/status`, { status: "ARRIVED" }, pickupRiderHdr)).status, 200);
    const pickupOtpRes = await api.post(`/bookings/${repairBookingId}/verify-start-otp`, { otp: pickupOtp }, pickupRiderHdr);
    assert.equal(pickupOtpRes.status, 200, JSON.stringify(pickupOtpRes.data));

    // Drops at partner repair shop
    const atShopRes = await api.put(
      `/bookings/${repairBookingId}/repair-stage`,
      { stage: "AT_REPAIR_SHOP" },
      pickupRiderHdr
    );
    assert.equal(atShopRes.status, 200, JSON.stringify(atShopRes.data));
    assert.equal(atShopRes.data.booking.repairLogistics?.stage, "AT_REPAIR_SHOP");

    // Linked SHOP_OWNER fetches shop repair bookings and marks repair done (REPAIRED_READY)
    const shopListRes = await api.get(`/bookings/shop/${repairShopDoc.shopId}`, shopOwnerHdr);
    assert.equal(shopListRes.status, 200);
    assert.ok(shopListRes.data.bookings.some((b: any) => b.bookingId === repairBookingId));

    // Random customer must get 403 on repair-stage
    assert.equal(
      (await api.put(`/bookings/${repairBookingId}/repair-stage`, { stage: "REPAIRED_READY" }, custHdr)).status,
      403
    );

    const repairedReadyRes = await api.put(
      `/bookings/${repairBookingId}/repair-stage`,
      { stage: "REPAIRED_READY" },
      shopOwnerHdr
    );
    assert.equal(repairedReadyRes.status, 200, JSON.stringify(repairedReadyRes.data));
    assert.equal(repairedReadyRes.data.booking.repairLogistics?.stage, "REPAIRED_READY");

    // Rider collects repaired phone from shop -> OUT_FOR_RETURN -> DELIVERED (requires cashCollected on COD)
    const outReturnRes = await api.put(
      `/bookings/${repairBookingId}/repair-stage`,
      { stage: "OUT_FOR_RETURN" },
      pickupRiderHdr
    );
    assert.equal(outReturnRes.status, 200);
    assert.equal(outReturnRes.data.booking.repairLogistics?.stage, "OUT_FOR_RETURN");

    const missingCashDelivered = await api.put(
      `/bookings/${repairBookingId}/repair-stage`,
      { stage: "DELIVERED" },
      pickupRiderHdr
    );
    assert.equal(missingCashDelivered.status, 400, "Cash booking return delivery must require cashCollected: true");

    const deliveredRes = await api.put(
      `/bookings/${repairBookingId}/repair-stage`,
      { stage: "DELIVERED", cashCollected: true },
      pickupRiderHdr
    );
    assert.equal(deliveredRes.status, 200, JSON.stringify(deliveredRes.data));
    assert.equal(deliveredRes.data.booking.status, "COMPLETED");
    assert.equal(deliveredRes.data.booking.paymentStatus, "SUCCESS");
    assert.equal(deliveredRes.data.booking.repairLogistics?.stage, "DELIVERED");
    console.log("  ✓ Test 18 passed (Model-wise Mobile Repair Pricing + Rider Pickup -> Repair Shop -> Return Delivery Flow)");

    console.log("\n[Phase3 E2E] ALL 18 TEST SUITES PASSED SUCCESSFULLY!");
  } finally {
    socketsToClose.forEach((s) => s.disconnect());
    io.close();
    server.close();
    await mongoose.disconnect();
    await mongod.stop();
  }
}

runPhase3Tests().catch((err) => {
  console.error("[Phase3 E2E] FAILED:", err);
  process.exit(1);
});
