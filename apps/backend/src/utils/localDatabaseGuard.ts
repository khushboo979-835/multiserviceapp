export function isLocalTestDatabase(uri?: string): boolean {
  if (!uri || !["development", "test"].includes(process.env.NODE_ENV || "")) {
    return false;
  }

  try {
    const parsed = new URL(uri);
    const databaseName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""))
      .split("/")[0]
      .toLowerCase();
    const localHost = ["localhost", "127.0.0.1", "::1"].includes(
      parsed.hostname.toLowerCase()
    );
    const safeName = /(^|[-_])(local|dev|test)([-_]|$)/.test(databaseName);

    return localHost && safeName && !/(prod|live|atlas)/i.test(databaseName);
  } catch {
    return false;
  }
}

export function assertLocalTestDatabase(uri?: string): string {
  if (!uri || !isLocalTestDatabase(uri)) {
    throw new Error(
      "Refusing database writes unless NODE_ENV is development/test and MongoDB is local with a local/dev/test database name."
    );
  }

  const parsed = new URL(uri);
  return decodeURIComponent(parsed.pathname.replace(/^\/+/, ""))
    .split("/")[0]
    .toLowerCase();
}
