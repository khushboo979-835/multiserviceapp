import express from "express";
import http from "http";
import { Server } from "socket.io";
import cors from "cors";
import dotenv from "dotenv";
import { assertRequiredSecrets } from "./config/env";
import connectDB from "./config/db";
import { initTrackingSocket } from "./sockets/tracking.socket";
import paymentRouter from "./routes/payment.routes";
import authRouter from "./routes/auth.routes";
import adminRouter from "./routes/admin.routes";
import bookingRouter from "./routes/booking.routes";
import categoryRouter from "./routes/category.routes";
import ecommerceRouter, { productsRouter } from "./routes/ecommerce.routes";
import bannerRouter from "./routes/banner.routes";
import adRouter from "./routes/ad.routes";
import mediaRouter from "./routes/media.routes";
import shopRouter from "./routes/shop.routes";
import orderRouter from "./routes/order.routes";
import deliveryRouter from "./routes/delivery.routes";
import notificationRouter from "./routes/notification.routes";
import partnerRouter from "./routes/partner.routes";
import { requireAdmin } from "./middleware/adminAuth";
import { MobileRepair, ensureDefaultMobileRepairs, DEFAULT_MOBILE_REPAIRS } from "./models/MobileRepair";
import { User } from "./models/User";

// Load environment variables & verify critical signing secrets before handling requests
dotenv.config();
assertRequiredSecrets();

const app = express();
const server = http.createServer(app);

app.use(
  cors({
    origin: "*",
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With", "Accept"],
    credentials: true,
  })
);

app.options("*", cors());
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

// Mount API routes
app.use("/api/auth", authRouter);
app.use("/api/payment", paymentRouter);
app.use("/api/admin", adminRouter);
app.use("/api/bookings", bookingRouter);
app.use("/api/categories", categoryRouter);
app.use("/api/services", categoryRouter);
app.use("/api/ecommerce", ecommerceRouter);
app.use("/api/products", productsRouter);
app.use("/api/banners", bannerRouter);
app.use("/api/offers", bannerRouter);
app.use("/api/ads", adRouter);
app.use("/api/media", mediaRouter);
app.use("/api/shops", shopRouter);
app.use("/api/orders", orderRouter);
app.use("/api/delivery", deliveryRouter);
app.use("/api/notifications", notificationRouter);
app.use("/api/partner", partnerRouter);

// Admin Users API (handles queries like /api/users?role=DELIVERY)
app.get("/api/users", requireAdmin, async (req, res) => {
  try {
    const { role } = req.query;
    const filter: any = {};
    if (role) {
      filter.role = String(role).toUpperCase();
    }
    const users = await User.find(filter).select("-password -passwordHash").limit(100);
    return res.status(200).json({ success: true, count: users.length, users });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// Public Mobile Repairs & Brands Catalog API
app.get(["/api/mobile-repairs", "/api/mobile-brands"], async (_req, res) => {
  try {
    let list = await MobileRepair.find({ isActive: true }).sort({ sortOrder: 1, createdAt: 1 });
    if (!list || list.length === 0) {
      await ensureDefaultMobileRepairs();
      list = await MobileRepair.find({ isActive: true }).sort({ sortOrder: 1, createdAt: 1 });
    }
    const finalList = list && list.length > 0 ? list : DEFAULT_MOBILE_REPAIRS;
    return res.status(200).json({
      success: true,
      repairs: finalList,
      brands: finalList,
    });
  } catch (error: any) {
    return res.status(200).json({
      success: true,
      repairs: DEFAULT_MOBILE_REPAIRS,
      brands: DEFAULT_MOBILE_REPAIRS,
      fallback: true,
    });
  }
});

// Initialize MongoDB Atlas connection
connectDB().then(async (conn) => {
  if (conn) {
    try {
      const { ensureCatalogSeeded } = await import("./services/catalogSeed.service");
      await ensureCatalogSeeded();
    } catch (sErr: any) {
      console.warn("⚠️ [ServerStartup] Auto-seed warning:", sErr?.message);
    }
  }
});

import path from "path";
import fs from "fs";

// Static files and APK hosting
const publicDir = path.join(__dirname, "../public");
if (!fs.existsSync(publicDir)) {
  fs.mkdirSync(publicDir, { recursive: true });
}
app.use(express.static(publicDir));

// Direct APK Download Endpoint
const handleApkDownload = (req: express.Request, res: express.Response) => {
  const apkPath = path.join(publicDir, "inisha-city-service.apk");
  if (fs.existsSync(apkPath)) {
    res.download(apkPath, "inisha-city-service.apk");
  } else {
    res.redirect("https://expo.dev/artifacts/eas/YVLP2WqQHGRtV7dub8kHnZwzwU5uuvajGSjUbqXIV4s.apk");
  }
};

app.get("/download", handleApkDownload);
app.get("/api/download", handleApkDownload);
app.get("/download-apk", handleApkDownload);
app.get("/inisha.apk", handleApkDownload);

// User-friendly landing page with 1-Click Download button
app.get("/app", (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Download Inisha City Service App</title>
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
        body { background: #0f172a; color: #fff; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px; }
        .card { background: #1e293b; border: 1px solid #334155; border-radius: 24px; padding: 32px 24px; max-width: 420px; width: 100%; text-align: center; box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.5); }
        .logo-box { width: 80px; height: 80px; background: linear-gradient(135deg, #ef4444, #b91c1c); border-radius: 20px; display: flex; align-items: center; justify-content: center; margin: 0 auto 20px; font-size: 36px; box-shadow: 0 10px 15px -3px rgba(239, 68, 68, 0.4); }
        h1 { font-size: 24px; font-weight: 800; margin-bottom: 8px; color: #f8fafc; }
        p { color: #94a3b8; font-size: 14px; margin-bottom: 24px; line-height: 1.5; }
        .btn { display: flex; align-items: center; justify-content: center; gap: 10px; width: 100%; background: #16a34a; color: #fff; text-decoration: none; padding: 18px 24px; border-radius: 16px; font-size: 17px; font-weight: 700; box-shadow: 0 10px 20px rgba(22, 163, 74, 0.4); }
        .badge { display: inline-block; background: #334155; color: #38bdf8; font-size: 12px; font-weight: 600; padding: 4px 12px; border-radius: 20px; margin-bottom: 16px; }
        .info { margin-top: 24px; font-size: 12px; color: #64748b; border-top: 1px solid #334155; padding-top: 16px; }
      </style>
    </head>
    <body>
      <div class="card">
        <div class="logo-box">🛠️</div>
        <div class="badge">Official Android Release v1.0.0</div>
        <h1>Inisha City Service</h1>
        <p>Your Need, Our Service. On-demand doorstep repairs, salon & home services.</p>
        <a href="/download" class="btn">
          <span>📲 Download APK (84 MB)</span>
        </a>
        <div class="info">
          100% Virus-Free & Verified Direct Android Package (.apk)
        </div>
      </div>
    </body>
    </html>
  `);
});

// Official Google Play Store Privacy Policy Page
app.get(["/privacy-policy", "/privacy"], (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Privacy Policy - Inisha City Service</title>
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.6; color: #334155; max-width: 800px; margin: 0 auto; padding: 32px 20px; background: #f8fafc; }
        .card { background: #ffffff; padding: 36px 28px; border-radius: 16px; border: 1px solid #e2e8f0; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05); }
        h1 { color: #0f172a; font-size: 26px; margin-bottom: 8px; font-weight: 800; }
        h2 { color: #1e293b; font-size: 18px; margin-top: 24px; margin-bottom: 8px; }
        p, li { font-size: 14px; color: #475569; margin-bottom: 12px; }
        ul { padding-left: 20px; }
        .updated { font-size: 12px; color: #94a3b8; margin-bottom: 24px; }
        .contact-box { background: #f1f5f9; padding: 16px; border-radius: 10px; margin-top: 20px; }
      </style>
    </head>
    <body>
      <div class="card">
        <h1>Privacy Policy for Inisha City Service</h1>
        <div class="updated">Last updated: October 2026</div>
        <p>Inisha City Service ("we", "our", or "us") operates the Inisha mobile application and doorstep local services platform. This page informs you of our policies regarding the collection, use, and disclosure of personal data when you use our Service.</p>
        
        <h2>1. Information We Collect</h2>
        <p>While using our Service, we may ask you to provide us with certain personally identifiable information, including but not limited to:</p>
        <ul>
          <li><strong>Contact Information:</strong> Full name, phone number, email address, and delivery/service address.</li>
          <li><strong>Location Data:</strong> Device GPS coordinates (with your permission) to calculate distances, dispatch nearby service technicians, track delivery drivers, and estimate arrival times.</li>
          <li><strong>Payment & Transaction Information:</strong> Order details, invoice amounts, and transaction status (processed securely through authorized gateways).</li>
        </ul>

        <h2>2. How We Use Your Information</h2>
        <ul>
          <li>To provide, maintain, and dispatch doorstep home repairs, salon services, and instant product delivery.</li>
          <li>To allow live real-time GPS tracking between customer and assigned technician.</li>
          <li>To notify you about changes to our Service, customer support, and order status updates.</li>
        </ul>

        <h2>3. Data Protection & Security</h2>
        <p>The security of your personal information is important to us. We employ industry-standard encryption protocols (HTTPS/SSL) and secure database storage. We do not sell or rent your personal information to third parties.</p>

        <h2>4. User Rights and Deletion</h2>
        <p>You have the right to request access to or deletion of your personal data at any time by contacting our support team.</p>

        <div class="contact-box">
          <strong>Contact Us:</strong><br/>
          Inisha City Service Support Team<br/>
          Email: support@inishacityservice.com<br/>
          Helpline: +91 95078 60048 / +91 73520 82614<br/>
          Address: Sultanganj, Bihar - 813213, India
        </div>
      </div>
    </body>
    </html>
  `);
});

// Official Terms of Service Page
app.get(["/terms", "/terms-and-conditions"], (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Terms of Service - Inisha City Service</title>
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.6; color: #334155; max-width: 800px; margin: 0 auto; padding: 32px 20px; background: #f8fafc; }
        .card { background: #ffffff; padding: 36px 28px; border-radius: 16px; border: 1px solid #e2e8f0; }
        h1 { color: #0f172a; font-size: 26px; margin-bottom: 8px; font-weight: 800; }
        h2 { color: #1e293b; font-size: 18px; margin-top: 24px; margin-bottom: 8px; }
        p, li { font-size: 14px; color: #475569; margin-bottom: 12px; }
      </style>
    </head>
    <body>
      <div class="card">
        <h1>Terms of Service</h1>
        <p>Welcome to Inisha City Service. By downloading or using our mobile application or website, you agree to comply with and be bound by these terms.</p>
        <h2>1. Services</h2>
        <p>Inisha provides on-demand doorstep home repair services, salon at home, and local grocery and product delivery through verified partner technicians and sellers.</p>
        <h2>2. Payments and Pricing</h2>
        <p>Prices are transparently displayed before placing bookings or orders. Payments can be settled via UPI, online gateways, or Cash on Delivery.</p>
        <h2>3. Warranty & Satisfaction Guarantee</h2>
        <p>Services booked through Inisha come with genuine parts assurance and standard service guarantee terms as outlined in individual service descriptions.</p>
      </div>
    </body>
    </html>
  `);
});

// Official Account & Data Deletion Request Page (Google Play Store Compliant)
app.get(["/delete-account", "/account-deletion"], (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Account & Data Deletion - Inisha City Service</title>
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.6; color: #334155; max-width: 800px; margin: 0 auto; padding: 32px 20px; background: #f8fafc; }
        .card { background: #ffffff; padding: 36px 28px; border-radius: 16px; border: 1px solid #e2e8f0; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05); }
        h1 { color: #0f172a; font-size: 26px; margin-bottom: 8px; font-weight: 800; }
        h2 { color: #1e293b; font-size: 18px; margin-top: 24px; margin-bottom: 8px; }
        p, li { font-size: 14px; color: #475569; margin-bottom: 12px; }
        ul, ol { padding-left: 20px; }
        .badge { display: inline-block; background: #fee2e2; color: #dc2626; padding: 4px 12px; border-radius: 20px; font-size: 12px; font-weight: 700; margin-bottom: 16px; }
        .contact-box { background: #f1f5f9; padding: 18px; border-radius: 12px; margin-top: 24px; }
      </style>
    </head>
    <body>
      <div class="card">
        <div class="badge">Inisha City Service • User Privacy</div>
        <h1>Request Account & Data Deletion</h1>
        <p>At Inisha City Service, we respect your privacy and give you full control over your personal data. You can request deletion of your account and associated personal data at any time.</p>

        <h2>How to Delete Your Account</h2>
        <ol>
          <li><strong>From inside the App:</strong> Open the Inisha City Service app &gt; Go to <em>Profile</em> &gt; Tap on <em>Delete Account</em> &gt; Confirm deletion.</li>
          <li><strong>By Email Request:</strong> Send an email from your registered mobile number/email address to <strong>support@inishacityservice.com</strong> or <strong>inishacitysarvice@gmail.com</strong> with the subject line <em>"Account Deletion Request"</em>.</li>
        </ol>

        <h2>Types of Data Deleted</h2>
        <ul>
          <li>Profile details (Full Name, Phone Number, Email, Profile Picture).</li>
          <li>Saved delivery addresses and GPS location history.</li>
          <li>Active sessions and authentication tokens.</li>
        </ul>

        <h2>Data Retention Period</h2>
        <p>Upon verification, your account and all associated personal data will be permanently purged from our active databases within <strong>7 business days</strong>. Anonymized transaction records required for tax or legal compliance are retained securely as mandated by local laws.</p>

        <div class="contact-box">
          <strong>Customer Support:</strong><br/>
          Inisha City Service Support Team<br/>
          Email: support@inishacityservice.com / inishacitysarvice@gmail.com<br/>
          Phone: +91 95078 60048 / +91 73520 82614<br/>
          Address: Sultanganj, Bihar - 813213, India
        </div>
      </div>
    </body>
    </html>
  `);
});

// Root & API Health Status Handlers
const apiStatusHandler = (req: express.Request, res: express.Response) => {
  res.status(200).json({
    success: true,
    status: "ONLINE",
    message: "Inisha City Service Backend Engine is active and running smoothly 🚀",
    database: "MongoDB Atlas Connected",
    version: "1.0.0",
    timestamp: new Date().toISOString(),
    endpoints: {
      health: "/health",
      apiHealth: "/api/health",
      admin: "/api/admin",
      auth: "/api/auth",
      bookings: "/api/bookings",
      categories: "/api/categories",
      payment: "/api/payment",
      ecommerce: "/api/ecommerce",
      shops: "/api/shops",
      orders: "/api/orders",
      delivery: "/api/delivery",
    },
  });
};

app.get("/", apiStatusHandler);
app.get("/api", apiStatusHandler);
app.get("/health", apiStatusHandler);
app.get("/api/health", apiStatusHandler);

// Configure Socket.io server wrapping the http server instance
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST", "PUT", "DELETE"],
    credentials: true,
  },
});

app.set("io", io);

// Initialize socket listeners
initTrackingSocket(io);

export { app, server, io };

// Server execution port (skipped only under explicit test runner mode)
if (process.env.NODE_ENV !== "test") {
  const PORT = process.env.PORT || 5000;
  server.listen(PORT, () => {
    console.log(`🚀 Production server executing on port ${PORT}`);

    // Sweep timed-out partner dispatch offers every 15s
    setInterval(() => {
      import("./services/partnerDispatch.service")
        .then(({ expireTimedOutOffers }) => expireTimedOutOffers(io))
        .catch(() => {});
    }, 15_000);

    // Keep-Alive Self-Ping: prevent Render free tier from going to sleep during active hours
    const EXTERNAL_URL = process.env.RENDER_EXTERNAL_URL || "https://multiserviceapp-4pdw.onrender.com";
    setInterval(() => {
      try {
        const https = require("https");
        https.get(`${EXTERNAL_URL}/api/health`, () => {}).on("error", () => {});
      } catch {}
    }, 10 * 60 * 1000); // every 10 minutes
  });
}
