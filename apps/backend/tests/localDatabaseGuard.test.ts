import assert from "node:assert/strict";
import { assertLocalTestDatabase, isLocalTestDatabase } from "../src/utils/localDatabaseGuard";

const originalNodeEnv = process.env.NODE_ENV;

try {
  process.env.NODE_ENV = "development";
  assert.equal(isLocalTestDatabase("mongodb://127.0.0.1:27017/multiservice_local"), true);
  assert.equal(isLocalTestDatabase("mongodb://127.0.0.1:27017/multiservice_prod"), false);
  assert.equal(isLocalTestDatabase("mongodb+srv://example.invalid/multiservice_test"), false);
  assert.equal(assertLocalTestDatabase("mongodb://localhost:27017/multiservice_test"), "multiservice_test");

  process.env.NODE_ENV = "production";
  assert.equal(isLocalTestDatabase("mongodb://localhost:27017/multiservice_test"), false);
  assert.throws(() => assertLocalTestDatabase("mongodb://localhost:27017/multiservice_test"));

  console.log("Local database guard tests passed.");
} finally {
  if (originalNodeEnv === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = originalNodeEnv;
  }
}
