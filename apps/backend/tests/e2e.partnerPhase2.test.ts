/**
 * Phase 2 E2E Tests: Unified Partner Model, Concurrency-Safe Dispatch, Capacity,
 * Role/Category Isolation, Socket Room Isolation, Offer Timeout & Full Lifecycle.
 * Uses isolated mongodb-memory-server ONLY.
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

process.env.JWT_SECRET = "test_customer_jwt_secret_key_phase2_123456";
process.env.ADMIN_JWT_SECRET = "test_admin_jwt_secret_key_phase2_123456";
process.env.NODE_ENV = "test";

import { assertRequiredSecrets } from "../src/config/env";
import authRouter from "../src/routes/auth.routes";
import bookingRouter from "../src/routes/booking.routes";
import adminRouter from "../src/routes/admin.routes";
import orderRouter from "../src/routes/order.routes";
import partnerRouter from "../src/routes/partner.routes";
import { initTrackingSocket } from "../src/sockets/tracking.socket";
import { User } from "../src/models/User";
import { Partner } from "../src/models/Partner";
import { Booking } from "../src/models/Booking";
import Order from "../src/models/Order";
import { CategoryModel } from "../src/models/Category";
import Shop from "../src/models/Shop";
import Product from "../src/models/Product";
import { expireTimedOutOffers } from "../src/services/partnerDispatch.service";

async function runPhase2Tests() {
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

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as any;
  const socketURL = `http://127.0.0.1:${addr.port}`;
  const baseURL = `${socketURL}/api`;
  const api: AxiosInstance = axios.create({ baseURL, validateStatus: () => true });

  console.log(`[Phase2 E2E] Running on ${baseURL} with MongoMemoryServer`);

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

  try {
    const adminToken = signHs256Jwt({ role: "ADMIN", iss: "inisha-admin", sub: "admin" }, process.env.ADMIN_JWT_SECRET!);

    const customer = await User.create({ name: "Sita Kumari", phoneNumber: "+919100000001", role: "CUSTOMER" });
    const otherCustomer = await User.create({ name: "Other User", phoneNumber: "+919100000002", role: "CUSTOMER" });
    const customerToken = signHs256Jwt({ userId: String(customer._id), role: "CUSTOMER", phoneNumber: customer.phoneNumber }, process.env.JWT_SECRET!);
    const otherCustToken = signHs256Jwt({ userId: String(otherCustomer._id), role: "CUSTOMER", phoneNumber: otherCustomer.phoneNumber }, process.env.JWT_SECRET!);

    await CategoryModel.create({
      categoryId: "cat_ac_service",
      name: "AC Repair & Service",
      slug: "ac-repair",
      subcategories: [{ id: "sub_ac_split", name: "Split AC Jet Clean", slug: "ac-jet", basePrice: 599 }],
    });

    const shop = await Shop.create({
      shopId: "shop_test_fresh_1",
      name: "Fresh Kirana Store",
      vertical: "GROCERY",
      category: "GROCERY",
      phone: "+919100000099",
      address: { street: "Station Road", city: "Bhagalpur", state: "Bihar", pincode: "812001" },
      location: { type: "Point", coordinates: [86.9842, 25.2425] },
      isActive: true,
      isApproved: true,
      kycStatus: "APPROVED",
      deliverySettings: { deliveryModel: "INISHA_DELIVERY", baseDeliveryFee: 35 },
    });

    const product = await Product.create({
      id: "prod_atta_5kg",
      shopId: shop.shopId,
      shopName: shop.name,
      productType: "GROCERY",
      name: "Chakki Fresh Atta 5kg",
      category: "GROCERY",
      categoryName: "Grocery",
      description: "Fresh whole wheat atta",
      price: 250,
      originalPrice: 280,
      mrp: 280,
      unit: "5 kg",
      imageUrl: "https://example.com/atta.jpg",
      inStock: true,
    });

    // Onboard 2 Technicians (AC & Plumbing) and 3 Delivery Riders via Admin Unified API
    const tech1Res = await api.post("/admin/partners", {
      type: "TECHNICIAN",
      name: "Manoj AC Tech",
      phone: "9300000001",
      serviceCategories: ["AC Repair & Service"],
      password: "TechStrongPass@1",
      isOnline: true,
      maxActiveJobs: 1,
    }, { headers: { Authorization: `Bearer ${adminToken}` } });
    assert.equal(tech1Res.status, 201, "Tech1 should be onboarded cleanly");
    const tech1Id = tech1Res.data.credentials.loginId;

    // Duplicate phone must be rejected with 409
    const dupPhoneRes = await api.post("/admin/partners", {
      type: "TECHNICIAN",
      name: "Duplicate Manoj",
      phone: "+91 9300000001",
      serviceCategories: ["AC Repair & Service"],
    }, { headers: { Authorization: `Bearer ${adminToken}` } });
    assert.equal(dupPhoneRes.status, 409, "Duplicate phone must return 409");

    const tech2Res = await api.post("/admin/partners", {
      type: "TECHNICIAN",
      name: "Suresh Plumber",
      phone: "9300000002",
      serviceCategories: ["Plumbing"],
      password: "TechStrongPass@2",
      isOnline: true,
      maxActiveJobs: 1,
    }, { headers: { Authorization: `Bearer ${adminToken}` } });
    assert.equal(tech2Res.status, 201);
    const tech2Id = tech2Res.data.credentials.loginId;

    // Tech 3 matching AC for reassign tests
    const tech3Res = await api.post("/admin/partners", {
      type: "TECHNICIAN",
      name: "Alok AC Specialist",
      phone: "9300000003",
      serviceCategories: ["AC Repair & Service"],
      password: "TechStrongPass@3",
      isOnline: true,
      maxActiveJobs: 1,
    }, { headers: { Authorization: `Bearer ${adminToken}` } });
    assert.equal(tech3Res.status, 201);
    const tech3Id = tech3Res.data.credentials.loginId;

    // 3 Delivery Riders (maxActiveJobs = 2 for concurrency flood test)
    const riderIds: string[] = [];
    for (let i = 1; i <= 3; i++) {
      const r = await api.post("/admin/partners", {
        type: "DELIVERY_RIDER",
        name: `Rider ${i}`,
        phone: `940000000${i}`,
        vehicleType: "Bike",
        vehicleNumber: `BR-10-AB-100${i}`,
        password: `RiderStrongPass@${i}`,
        isOnline: true,
        maxActiveJobs: 2,
      }, { headers: { Authorization: `Bearer ${adminToken}` } });
      assert.equal(r.status, 201);
      riderIds.push(r.data.credentials.loginId);
    }

    // Verify Delivery Rider login & Technician login tokens
    const tech1Login = await api.post("/auth/provider/login", { partnerId: tech1Id, password: "TechStrongPass@1" });
    assert.equal(tech1Login.status, 200);
    assert.equal(tech1Login.data.mustChangePassword, true);
    const tech1Token = tech1Login.data.token;

    const tech2Login = await api.post("/auth/provider/login", { partnerId: tech2Id, password: "TechStrongPass@2" });
    assert.equal(tech2Login.status, 200);
    const tech2Token = tech2Login.data.token;

    const tech3Login = await api.post("/auth/provider/login", { partnerId: tech3Id, password: "TechStrongPass@3" });
    assert.equal(tech3Login.status, 200);
    const tech3Token = tech3Login.data.token;

    const rider1Login = await api.post("/auth/delivery/login", { partnerId: riderIds[0], password: "RiderStrongPass@1" });
    assert.equal(rider1Login.status, 200);
    const rider1Token = rider1Login.data.token;

    // Wrong portal role must reject cleanly
    const crossLogin = await api.post("/auth/delivery/login", { partnerId: tech1Id, password: "TechStrongPass@1" });
    assert.equal(crossLogin.status, 403, "Technician must be blocked on Rider portal");

    // ------------------------------------------------------------------
    // TEST 1: Two simultaneous assign requests for the same booking -> one 200, one 409
    // ------------------------------------------------------------------
    const bk1Res = await api.post("/bookings", {
      categoryId: "cat_ac_service",
      subcategoryId: "sub_ac_split",
      customerName: "Sita Kumari",
      customerPhone: "9100000001",
      paymentMethod: "CASH_AFTER_SERVICE",
      scheduledDate: "2026-12-05",
      scheduledTime: "11:00 AM",
      selectedAddress: { formattedAddress: "Adampur, Bhagalpur", latitude: 25.249, longitude: 86.981 },
    }, { headers: { Authorization: `Bearer ${customerToken}`, "X-Idempotency-Key": "p2_bk_1" } });
    assert.equal(bk1Res.status, 201);
    const bk1Id = bk1Res.data.booking.bookingId;

    await api.put(`/bookings/${bk1Id}/approve`, { action: "APPROVE" }, { headers: { Authorization: `Bearer ${adminToken}` } });

    const [sim1, sim2] = await Promise.all([
      api.post(`/bookings/${bk1Id}/assign-partner`, { partnerId: tech1Id }, { headers: { Authorization: `Bearer ${adminToken}` } }),
      api.post(`/bookings/${bk1Id}/assign-partner`, { partnerId: tech3Id }, { headers: { Authorization: `Bearer ${adminToken}` } }),
    ]);
    const simStatuses = [sim1.status, sim2.status].sort();
    assert.deepEqual(simStatuses, [200, 409], "Concurrent booking assignment must yield exactly one 200 and one 409");
    console.log("✓ Test 1 passed: Simultaneous assign -> one 200, one 409");

    // Find who actually won sim1/sim2 and return bk1 cleanly to queue or reject so we know deterministic winner
    const bk1AfterSim = (await Booking.findOne({ bookingId: bk1Id }).lean<any>())!;
    const winnerTechId = bk1AfterSim.providerId!;

    // ------------------------------------------------------------------
    // TEST 2: Partner at maxActiveJobs cannot receive another job; frees after reject / timeout / completion
    // ------------------------------------------------------------------
    const bk2Res = await api.post("/bookings", {
      categoryId: "cat_ac_service",
      subcategoryId: "sub_ac_split",
      customerName: "Sita Kumari",
      customerPhone: "9100000001",
      paymentMethod: "CASH_AFTER_SERVICE",
      scheduledDate: "2026-12-05",
      scheduledTime: "01:00 PM",
      selectedAddress: { formattedAddress: "Tilkamanjhi, Bhagalpur", latitude: 25.245, longitude: 86.979 },
    }, { headers: { Authorization: `Bearer ${customerToken}`, "X-Idempotency-Key": "p2_bk_2" } });
    assert.equal(bk2Res.status, 201);
    const bk2Id = bk2Res.data.booking.bookingId;
    await api.put(`/bookings/${bk2Id}/approve`, { action: "APPROVE" }, { headers: { Authorization: `Bearer ${adminToken}` } });

    const overCapRes = await api.post(
      `/bookings/${bk2Id}/assign-partner`,
      { partnerId: winnerTechId },
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(overCapRes.status, 409, "Partner at maxActiveJobs=1 must be rejected with 409");

    // Simulate offer timeout on bk1 -> returns bk1 to APPROVED and frees winnerTech capacity
    await Booking.updateOne({ bookingId: bk1Id }, { $set: { offerExpiresAt: new Date(Date.now() - 5000) } });
    const expired = await expireTimedOutOffers(io);
    assert.equal(expired.expiredBookings, 1, "Expired booking offer must be swept");
    const freedPartner = (await Partner.findOne({ partnerId: winnerTechId }).lean<any>())!;
    assert.equal(freedPartner.activeJobCount, 0, "activeJobCount must decrement to 0 on timeout");

    // Now winnerTech CAN be assigned again!
    const retryAssign = await api.post(
      `/bookings/${bk1Id}/assign-partner`,
      { partnerId: tech1Id },
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(retryAssign.status, 200);

    // Reject frees capacity too
    const rejRes = await api.put(
      `/bookings/${bk1Id}/partner-response`,
      { action: "REJECT", reason: "Busy right now" },
      { headers: { Authorization: `Bearer ${tech1Token}` } }
    );
    assert.equal(rejRes.status, 200);
    const tech1AfterRej = (await Partner.findOne({ partnerId: tech1Id }).lean<any>())!;
    assert.equal(tech1AfterRej.activeJobCount, 0, "activeJobCount must decrement to 0 on reject");
    console.log("✓ Test 2 passed: Capacity cap & free on reject / timeout");

    // ------------------------------------------------------------------
    // TEST 3: Role mismatch (Rider->Booking, Tech->Order) & Category mismatch rejected
    // ------------------------------------------------------------------
    const riderOnBooking = await api.post(
      `/bookings/${bk1Id}/assign-partner`,
      { partnerId: riderIds[0] },
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(riderOnBooking.status, 400, "Delivery Rider must never be assigned to service booking");

    const catMismatch = await api.post(
      `/bookings/${bk1Id}/assign-partner`,
      { partnerId: tech2Id },
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(catMismatch.status, 400, "Plumber technician must be rejected for AC Repair booking");

    const customerPartnerAccess = await api.get("/partner/me", {
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    const adminPartnerAccess = await api.get("/partner/me", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(customerPartnerAccess.status, 403, "Customer tokens cannot access partner endpoints");
    assert.equal(adminPartnerAccess.status, 403, "Admin tokens cannot access partner endpoints");

    const ordTestRes = await api.post("/orders/checkout", {
      shopId: shop.shopId,
      items: [{ productId: product.id, quantity: 1 }],
      paymentMethod: "COD",
      deliveryAddress: { street: "Khalifabag", city: "Bhagalpur", pincode: "812002", phone: "9100000001", coordinates: [86.98, 25.24] },
      idempotencyKey: "p2_ord_role_test",
    }, { headers: { Authorization: `Bearer ${customerToken}` } });
    assert.equal(ordTestRes.status, 201);
    const ord1Id = ordTestRes.data.order.orderId;
    await api.put(`/orders/${ord1Id}/approve`, {}, { headers: { Authorization: `Bearer ${adminToken}` } });

    const techOnOrder = await api.post(
      `/orders/${ord1Id}/assign-partner`,
      { partnerId: tech1Id },
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(techOnOrder.status, 400, "Technician must never be offered a delivery order");
    console.log("✓ Test 3 passed: Technician/Rider role separation & Category mismatch enforced");

    // ------------------------------------------------------------------
    // TEST 4: Exclusive Socket/Push Isolation + Reassign Withdrawal to Old Partner
    // ------------------------------------------------------------------
    const tech1Sock = await connectSocket(tech1Token);
    const tech2Sock = await connectSocket(tech2Token);
    const tech3Sock = await connectSocket(tech3Token);
    const custSock = await connectSocket(customerToken);
    const otherCustSock = await connectSocket(otherCustToken);

    custSock.emit("booking:join-room", { bookingId: bk1Id });
    await new Promise((r) => setTimeout(r, 150));

    let tech1Offers = 0;
    let tech2Offers = 0;
    let otherCustEvents = 0;
    let tech1Withdrawn = 0;
    let tech3Offers = 0;

    tech1Sock.on("partner:job-assigned", () => tech1Offers++);
    tech1Sock.on("partner:job-withdrawn", () => tech1Withdrawn++);
    tech2Sock.on("partner:job-assigned", () => tech2Offers++);
    tech3Sock.on("partner:job-assigned", () => tech3Offers++);
    otherCustSock.on("booking:status-changed", () => otherCustEvents++);
    otherCustSock.on("partner:location-changed", () => otherCustEvents++);

    const assign1 = await api.post(
      `/bookings/${bk1Id}/assign-partner`,
      { partnerId: tech1Id },
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(assign1.status, 200);
    await new Promise((r) => setTimeout(r, 200));

    assert.equal(tech1Offers, 1, "Assigned Tech1 must receive offer");
    assert.equal(tech2Offers, 0, "Unassigned Tech2 must receive ZERO offers");
    assert.equal(otherCustEvents, 0, "Other customer must receive ZERO events");

    // Check Partner Jobs API never exposes customer OTP
    const offeredFetch = await api.get("/partner/jobs?status=offered", { headers: { Authorization: `Bearer ${tech1Token}` } });
    assert.equal(offeredFetch.status, 200);
    assert.equal(offeredFetch.data.offeredJobs.length, 1);
    assert.equal(offeredFetch.data.offeredJobs[0].otp, undefined, "Partner must never see customer OTP");
    assert.equal(offeredFetch.data.offeredJobs[0].startServiceOtp, undefined, "Partner must never see startServiceOtp");

    // Reassign to Tech3 -> Tech1 receives withdrawal, slot frees on Tech1, Tech3 gets offer
    const reassignRes = await api.post(
      `/bookings/${bk1Id}/assign-partner`,
      { partnerId: tech3Id, reassign: true, reason: "Nearest AC technician" },
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(reassignRes.status, 200);
    await new Promise((r) => setTimeout(r, 200));

    assert.equal(tech1Withdrawn, 1, "Old partner Tech1 must receive withdrawal event");
    assert.equal(tech3Offers, 1, "New partner Tech3 must receive offer");
    const tech1AfterReassign = (await Partner.findOne({ partnerId: tech1Id }).lean<any>())!;
    assert.equal(tech1AfterReassign.activeJobCount, 0, "Old partner activeJobCount must be released");
    console.log("✓ Test 4 passed: Exclusive room delivery + reassign withdrawal");

    // ------------------------------------------------------------------
    // TEST 5: Full Flow for Service Booking & Delivery Order (OTP, COD, Earnings, History)
    // ------------------------------------------------------------------
    await api.put(`/bookings/${bk1Id}/partner-response`, { action: "ACCEPT" }, { headers: { Authorization: `Bearer ${tech3Token}` } });
    await api.put(`/bookings/${bk1Id}/status`, { status: "EN_ROUTE" }, { headers: { Authorization: `Bearer ${tech3Token}` } });
    await api.put(`/bookings/${bk1Id}/status`, { status: "ARRIVED" }, { headers: { Authorization: `Bearer ${tech3Token}` } });

    const customerBkView = await api.get(`/bookings/${bk1Id}`, { headers: { Authorization: `Bearer ${customerToken}` } });
    const bookingOtp = customerBkView.data.booking.startServiceOtp;
    assert.ok(bookingOtp && bookingOtp.length === 4);

    // Send real GPS telemetry and verify Customer sees non-null recent coords
    const teleRes = await api.post(
      `/bookings/${bk1Id}/telemetry`,
      { latitude: 25.2495, longitude: 86.982, heading: 90 },
      { headers: { Authorization: `Bearer ${tech3Token}` } }
    );
    assert.equal(teleRes.status, 200);
    const bkWithGps = await api.get(`/bookings/${bk1Id}`, { headers: { Authorization: `Bearer ${customerToken}` } });
    assert.equal(bkWithGps.data.booking.providerCoords.latitude, 25.2495);

    const startOtpRes = await api.post(`/bookings/${bk1Id}/verify-start-otp`, { otp: bookingOtp }, { headers: { Authorization: `Bearer ${tech3Token}` } });
    assert.equal(startOtpRes.status, 200);

    const completeBkRes = await api.put(
      `/bookings/${bk1Id}/status`,
      { status: "COMPLETED", cashCollected: true, note: "AC cleaned & tested" },
      { headers: { Authorization: `Bearer ${tech3Token}` } }
    );
    assert.equal(completeBkRes.status, 200);
    assert.equal(completeBkRes.data.booking.paymentStatus, "SUCCESS");
    assert.ok(completeBkRes.data.booking.assignmentHistory.length >= 3);

    const tech3Done = (await Partner.findOne({ partnerId: tech3Id }).lean<any>())!;
    assert.equal(tech3Done.activeJobCount, 0);
    assert.equal(tech3Done.completedJobs, 1);
    assert.ok(tech3Done.walletBalance > 0, "Partner wallet must be credited on completion");

    // Delivery Order full flow (ord1Id)
    const assignOrd1 = await api.post(`/orders/${ord1Id}/assign-partner`, { partnerId: riderIds[0] }, { headers: { Authorization: `Bearer ${adminToken}` } });
    assert.equal(assignOrd1.status, 200);
    await api.put(`/orders/${ord1Id}/rider-response`, { action: "ACCEPT" }, { headers: { Authorization: `Bearer ${rider1Token}` } });
    await api.put(`/orders/${ord1Id}/status`, { status: "PICKED_UP" }, { headers: { Authorization: `Bearer ${rider1Token}` } });
    await api.put(`/orders/${ord1Id}/status`, { status: "OUT_FOR_DELIVERY" }, { headers: { Authorization: `Bearer ${rider1Token}` } });

    const custOrdView = await api.get(`/orders/${ord1Id}`, { headers: { Authorization: `Bearer ${customerToken}` } });
    const ordOtp = custOrdView.data.order.deliveryInfo.deliveryOtp;
    assert.ok(ordOtp && ordOtp.length === 4);

    // Rider view MUST strip deliveryOtp
    const riderOrdView = await api.get(`/orders/${ord1Id}`, { headers: { Authorization: `Bearer ${rider1Token}` } });
    assert.equal(riderOrdView.data.order.deliveryInfo.deliveryOtp, undefined, "Rider must not see customer delivery OTP");

    const delivRes = await api.post(
      `/orders/${ord1Id}/verify-otp`,
      { otp: ordOtp, cashCollected: true },
      { headers: { Authorization: `Bearer ${rider1Token}` } }
    );
    assert.equal(delivRes.status, 200);
    assert.equal(delivRes.data.order.status, "DELIVERED");
    assert.equal(delivRes.data.order.paymentStatus, "COMPLETED");

    const rider1Done = (await Partner.findOne({ partnerId: riderIds[0] }).lean<any>())!;
    assert.equal(rider1Done.activeJobCount, 0);
    assert.equal(rider1Done.completedJobs, 1);
    assert.equal(rider1Done.walletBalance, 35);
    console.log("✓ Test 5 passed: Full Booking & Delivery Order flows + OTP + COD + earnings + history");

    // ------------------------------------------------------------------
    // TEST 6: 5 Orders arriving at once & 3 Riders (maxActiveJobs=2 -> 6 total slots; concurrency flood)
    // ------------------------------------------------------------------
    const fiveOrders = await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        api.post(
          "/orders/checkout",
          {
            shopId: shop.shopId,
            items: [{ productId: product.id, quantity: 1 }],
            paymentMethod: "COD",
            deliveryAddress: { street: `Sector ${n}`, city: "Bhagalpur", pincode: "812001", phone: "9100000001", coordinates: [86.98, 25.24] },
            idempotencyKey: `flood_ord_${n}`,
          },
          { headers: { Authorization: `Bearer ${customerToken}` } }
        )
      )
    );
    const ordIds = fiveOrders.map((r) => {
      assert.equal(r.status, 201);
      return r.data.order.orderId as string;
    });
    assert.equal(new Set(ordIds).size, 5, "All 5 orders must have unique server IDs");

    await Promise.all(
      ordIds.map((oid) => api.put(`/orders/${oid}/approve`, {}, { headers: { Authorization: `Bearer ${adminToken}` } }))
    );

    // Dispatch all 5 concurrently across the 3 riders (2 -> rider0, 2 -> rider1, 1 -> rider2) AND fire an extra duplicate attempt on ordIds[0]
    const assignBatch = await Promise.all([
      api.post(`/orders/${ordIds[0]}/assign-partner`, { partnerId: riderIds[0] }, { headers: { Authorization: `Bearer ${adminToken}` } }),
      api.post(`/orders/${ordIds[1]}/assign-partner`, { partnerId: riderIds[0] }, { headers: { Authorization: `Bearer ${adminToken}` } }),
      api.post(`/orders/${ordIds[2]}/assign-partner`, { partnerId: riderIds[1] }, { headers: { Authorization: `Bearer ${adminToken}` } }),
      api.post(`/orders/${ordIds[3]}/assign-partner`, { partnerId: riderIds[1] }, { headers: { Authorization: `Bearer ${adminToken}` } }),
      api.post(`/orders/${ordIds[4]}/assign-partner`, { partnerId: riderIds[2] }, { headers: { Authorization: `Bearer ${adminToken}` } }),
      // Extra concurrent attempt targeting rider0 who already reaches maxActiveJobs=2:
      api.post(`/orders/${ordIds[4]}/assign-partner`, { partnerId: riderIds[0] }, { headers: { Authorization: `Bearer ${adminToken}` } }),
    ]);

    const batchOk = assignBatch.filter((r) => r.status === 200).length;
    const batch409 = assignBatch.filter((r) => r.status === 409).length;
    assert.equal(batchOk, 5, "Exactly 5 distinct orders assigned");
    assert.equal(batch409, 1, "6th competing over-capacity / duplicate request must be rejected with 409");

    const ridersFinal = await Partner.find({ partnerId: { $in: riderIds } }).lean<any[]>();
    let totalActiveAcrossRiders = 0;
    ridersFinal.forEach((rf) => {
      assert.ok(rf.activeJobCount <= rf.maxActiveJobs, `${rf.partnerId} exceeded maxActiveJobs`);
      totalActiveAcrossRiders += rf.activeJobCount;
    });
    assert.equal(totalActiveAcrossRiders, 5, "All 5 orders accounted for with zero loss and zero duplication");
    console.log("✓ Test 6 passed: 5 simultaneous orders & 3 riders respect capacity, zero loss, zero duplication");

    console.log("\n[Phase2 E2E] ALL 6 TEST SUITES PASSED SUCCESSFULLY!");
  } finally {
    for (const s of socketsToClose) {
      try {
        s.disconnect();
      } catch {}
    }
    await new Promise<void>((resolve) => io.close(() => resolve()));
    await mongoose.disconnect();
    await mongod.stop();
  }
}

runPhase2Tests().catch((err) => {
  console.error("[Phase2 E2E FAILED]:", err);
  process.exit(1);
});
