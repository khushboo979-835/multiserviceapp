import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.resolve(__dirname, "../../.env") });
dotenv.config();

const MIN_SECRET_LENGTH = 16;

const readSecret = (key: "JWT_SECRET" | "ADMIN_JWT_SECRET"): string => {
  const value = process.env[key]?.trim();
  if (!value || value.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `[StartupSecurity] Missing or weak required environment variable: ${key} (minimum ${MIN_SECRET_LENGTH} characters).`
    );
  }
  return value;
};

export const assertRequiredSecrets = (): void => {
  readSecret("JWT_SECRET");
  readSecret("ADMIN_JWT_SECRET");
};

export const getJwtSecret = (): string => readSecret("JWT_SECRET");

export const getAdminJwtSecret = (): string => readSecret("ADMIN_JWT_SECRET");

export const getValidAuthSecrets = (): string[] => {
  const list = [process.env.ADMIN_JWT_SECRET?.trim(), process.env.JWT_SECRET?.trim()].filter(
    (s): s is string => typeof s === "string" && s.length >= MIN_SECRET_LENGTH
  );
  return Array.from(new Set(list));
};
