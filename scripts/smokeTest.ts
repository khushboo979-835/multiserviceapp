/**
 * Read-only production smoke tests against deployed Render backend.
 * Zero DB mutations; safe to run repeatedly after every deploy.
 *
 * Usage:
 *   npx ts-node scripts/smokeTest.ts [baseUrl]
 */
const BASE_URL = (process.argv[2] || "https://multiserviceapp-4pdw.onrender.com").replace(/\/+$/, "");

interface CheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

async function httpJson(path: string, init: RequestInit = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  try {
    const res = await fetch(`${BASE_URL}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init.headers || {}),
      },
      signal: controller.signal,
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text.slice(0, 200) };
    }
    return { status: res.status, json };
  } finally {
    clearTimeout(timeout);
  }
}

async function run() {
  const results: CheckResult[] = [];
  const record = (name: string, passed: boolean, detail: string) => {
    results.push({ name, passed, detail });
    console.log(`${passed ? "PASS" : "FAIL"} | ${name} | ${detail}`);
  };

  console.log(`[SmokeTest] Target: ${BASE_URL}`);

  // 1. Health check
  {
    const { status, json } = await httpJson("/api/health");
    const ok = status === 200 && json?.success === true && json?.status === "ONLINE";
    record("GET /api/health", ok, `status=${status}, db=${json?.database || "?"}`);
  }

  // 2. ServiceArea areas list
  {
    const { status, json } = await httpJson("/api/serviceability/areas");
    const areas = Array.isArray(json?.areas) ? json.areas : [];
    const sultanganj = areas.find((a: any) => a?.areaId === "area_sultanganj_bhagalpur_bihar");
    const ok = status === 200 && Boolean(sultanganj) && Array.isArray(sultanganj?.wards) && sultanganj.wards.length === 26;
    record(
      "GET /api/serviceability/areas",
      ok,
      `status=${status}, areas=${areas.length}, sultanganjWards=${sultanganj?.wards?.length ?? 0}`
    );
  }

  // 3. Serviceability positive check (Sultanganj Ward 13)
  {
    const { status, json } = await httpJson("/api/serviceability/check", {
      method: "POST",
      body: JSON.stringify({
        lat: 25.2412,
        lng: 86.7376,
        state: "Bihar",
        district: "Bhagalpur",
        block: "Sultanganj",
        city: "Sultanganj",
        wardNumber: 13,
        pincode: "813213",
      }),
    });
    const ok = status === 200 && json?.serviceable === true;
    record("POST /api/serviceability/check (Sultanganj Ward 13)", ok, `status=${status}, serviceable=${json?.serviceable}`);
  }

  // 4. Serviceability negative check (Bhagalpur outside 7km radius & Patna)
  {
    const { status, json } = await httpJson("/api/serviceability/check", {
      method: "POST",
      body: JSON.stringify({ lat: 25.2425, lng: 86.9842 }),
    });
    const ok = status === 200 && json?.serviceable === false;
    record("POST /api/serviceability/check (Bhagalpur outside radius)", ok, `status=${status}, serviceable=${json?.serviceable}`);
  }
  {
    const { status, json } = await httpJson("/api/serviceability/check", {
      method: "POST",
      body: JSON.stringify({ lat: 25.60, lng: 85.14 }),
    });
    const ok = status === 200 && json?.serviceable === false;
    record("POST /api/serviceability/check (Patna unserviceable)", ok, `status=${status}, serviceable=${json?.serviceable}`);
  }

  // 5. Public catalog endpoints
  for (const [path, countKey] of [
    ["/api/catalog/categories", "categories"],
    ["/api/catalog/services", "services"],
    ["/api/catalog/shops", "shops"],
    ["/api/catalog/products", "products"],
  ] as const) {
    const { status, json } = await httpJson(path);
    const arr = Array.isArray(json?.[countKey]) ? json[countKey] : [];
    const ok = status === 200 && json?.success === true && Array.isArray(json?.[countKey]);
    record(`GET ${path}`, ok, `status=${status}, count=${arr.length}`);
  }

  // 6. Legacy Play Store 1.1.0 endpoints remain healthy
  for (const path of ["/api/categories", "/api/shops", "/api/products"]) {
    const { status, json } = await httpJson(path);
    const ok = status === 200 && (json?.success === true || Array.isArray(json));
    record(`GET ${path} (1.1.0 compat)`, ok, `status=${status}`);
  }

  // 7. Auth guards block unauthenticated access
  {
    const { status } = await httpJson("/api/admin/dashboard");
    const ok = status === 401;
    record("GET /api/admin/dashboard (unauth -> 401)", ok, `status=${status}`);
  }
  {
    const { status } = await httpJson("/api/orders/checkout", { method: "POST", body: JSON.stringify({}) });
    const ok = status === 401;
    record("POST /api/orders/checkout (unauth -> 401)", ok, `status=${status}`);
  }
  {
    const { status } = await httpJson("/api/bookings", { method: "POST", body: JSON.stringify({}) });
    const ok = status === 401;
    record("POST /api/bookings (unauth -> 401)", ok, `status=${status}`);
  }

  const failed = results.filter((r) => !r.passed);
  console.log(`\n[SmokeTest] Summary: ${results.length - failed.length}/${results.length} PASSED, ${failed.length} FAILED.`);
  if (failed.length > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error("[SmokeTest] Fatal error:", err);
  process.exit(1);
});
