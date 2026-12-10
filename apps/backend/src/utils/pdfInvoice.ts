import crypto from "crypto";
import { getJwtSecret, getValidAuthSecrets } from "../config/env";

/**
 * Zero-dependency, standards-compliant PDF 1.4 GST Tax Invoice Generator.
 * Produces crisp A4 invoices with header banner, customer/partner metadata,
 * line-item table, and full GST/fee breakdown matching database totals 1-to-1.
 */

export interface PdfInvoiceLineItem {
  description: string;
  subText?: string;
  hsnOrSac?: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface PdfInvoiceData {
  invoiceNumber: string;
  referenceId: string;
  kind: "ORDER" | "BOOKING";
  issuedAt: Date | string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  sellerOrShopName: string;
  partnerName?: string;
  partnerPhone?: string;
  paymentMethod: string;
  paymentStatus: string;
  orderStatus: string;
  items: PdfInvoiceLineItem[];
  subtotal: number;
  addOnPrice?: number;
  discount?: number;
  deliveryFee?: number;
  packagingFee?: number;
  taxLabel: string;
  taxAmount: number;
  cgstAmount?: number;
  sgstAmount?: number;
  grandTotal: number;
}

const sanitizeAscii = (raw?: string | number | null): string => {
  const s = String(raw ?? "")
    .replace(/₹/g, "Rs. ")
    .replace(/•/g, "-")
    .replace(/—|–/g, "-")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s;
};

const pdfEscape = (raw: string): string => {
  return raw.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
};

const wrapLines = (text: string, maxChars: number): string[] => {
  const clean = sanitizeAscii(text);
  if (!clean) return [""];
  const words = clean.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= maxChars) {
      cur += ` ${w}`;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
};

const formatRs = (amount: number): string => {
  const n = Number(amount || 0);
  return `Rs. ${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
};

export function generateTaxInvoicePdf(data: PdfInvoiceData): Buffer {
  const ops: string[] = [];
  const pageW = 595;
  const left = 40;
  const right = 555;

  const setFillRgb = (r: number, g: number, b: number) => ops.push(`${r} ${g} ${b} rg`);
  const setStrokeRgb = (r: number, g: number, b: number) => ops.push(`${r} ${g} ${b} RG`);

  const drawText = (
    x: number,
    y: number,
    text: string,
    opts?: { size?: number; bold?: boolean; color?: [number, number, number]; alignRight?: boolean }
  ) => {
    const size = opts?.size ?? 10;
    const font = opts?.bold ? "F2" : "F1";
    const [r, g, b] = opts?.color ?? [0.06, 0.09, 0.16];
    const clean = sanitizeAscii(text);
    let drawX = x;
    if (opts?.alignRight) {
      // Approximate Helvetica glyph width (~0.52 * fontSize) for reliable right alignment
      const estW = clean.length * size * 0.51;
      drawX = Math.max(left, x - estW);
    }
    setFillRgb(r, g, b);
    ops.push(`BT /${font} ${size} Tf 1 0 0 1 ${drawX.toFixed(2)} ${y.toFixed(2)} Tm (${pdfEscape(clean)}) Tj ET`);
  };

  const drawRect = (x: number, y: number, w: number, h: number, fillRgb?: [number, number, number], strokeRgb?: [number, number, number]) => {
    if (fillRgb && strokeRgb) {
      setFillRgb(...fillRgb);
      setStrokeRgb(...strokeRgb);
      ops.push(`${x} ${y} ${w} ${h} re B`);
    } else if (fillRgb) {
      setFillRgb(...fillRgb);
      ops.push(`${x} ${y} ${w} ${h} re f`);
    } else if (strokeRgb) {
      setStrokeRgb(...strokeRgb);
      ops.push(`${x} ${y} ${w} ${h} re S`);
    }
  };

  const drawLine = (x1: number, y1: number, x2: number, y2: number, rgb: [number, number, number] = [0.85, 0.88, 0.92]) => {
    setStrokeRgb(...rgb);
    ops.push(`0.75 w ${x1} ${y1} m ${x2} ${y2} l S`);
  };

  // 1. Header Banner
  drawRect(0, 742, pageW, 100, [0.86, 0.15, 0.15]);
  drawText(left, 804, "INISHA CITY SERVICE PVT. LTD.", { size: 17, bold: true, color: [1, 1, 1] });
  drawText(left, 786, "Main Road, Kankarbagh, Patna, Bihar - 800020 | Helpline: +91 95078 60048", {
    size: 8.5,
    color: [1, 0.92, 0.92],
  });
  drawText(left, 770, "GSTIN: 10AAACI9876C1Z5 | Web: inishacityservice@gmail.com", {
    size: 8.5,
    color: [1, 0.92, 0.92],
  });
  drawText(right, 802, "TAX INVOICE", { size: 16, bold: true, color: [1, 1, 1], alignRight: true });
  drawText(right, 782, data.kind === "ORDER" ? "Marketplace Store Order" : "Doorstep Home Service", {
    size: 9,
    color: [1, 0.92, 0.92],
    alignRight: true,
  });

  // 2. Invoice Metadata Box
  let y = 720;
  drawRect(left, y - 58, right - left, 58, [0.97, 0.98, 0.99], [0.88, 0.9, 0.94]);
  const issuedDate = data.issuedAt ? new Date(data.issuedAt) : new Date();
  const formattedDate = Number.isNaN(issuedDate.getTime())
    ? sanitizeAscii(String(data.issuedAt))
    : issuedDate.toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });

  drawText(left + 12, y - 18, `Invoice No: ${data.invoiceNumber}`, { size: 9.5, bold: true });
  drawText(left + 12, y - 34, `Reference ID: ${data.referenceId}`, { size: 9 });
  drawText(left + 12, y - 49, `Issued: ${formattedDate}`, { size: 8.5, color: [0.35, 0.4, 0.48] });

  drawText(right - 12, y - 18, `Payment Method: ${data.paymentMethod}`, { size: 9.5, bold: true, alignRight: true });
  drawText(right - 12, y - 34, `Payment Status: ${data.paymentStatus}`, { size: 9, alignRight: true });
  drawText(right - 12, y - 49, `Order Status: ${data.orderStatus}`, { size: 8.5, color: [0.35, 0.4, 0.48], alignRight: true });

  // 3. Billed To & Fulfillment Info
  y -= 76;
  drawRect(left, y - 82, right - left, 82, [1, 1, 1], [0.88, 0.9, 0.94]);
  drawText(left + 12, y - 16, "BILLED TO (CUSTOMER)", { size: 8, bold: true, color: [0.45, 0.5, 0.58] });
  drawText(left + 12, y - 31, data.customerName || "Customer", { size: 10.5, bold: true });
  drawText(left + 12, y - 45, `Phone: ${data.customerPhone || "-"}`, { size: 9 });
  const addrLines = wrapLines(data.customerAddress || "Address not specified", 46).slice(0, 2);
  addrLines.forEach((line, idx) => {
    drawText(left + 12, y - 59 - idx * 12, line, { size: 8.5, color: [0.3, 0.35, 0.42] });
  });

  drawText(330, y - 16, "FULFILLED BY", { size: 8, bold: true, color: [0.45, 0.5, 0.58] });
  drawText(330, y - 31, data.sellerOrShopName || "Inisha City Service", { size: 10, bold: true });
  drawText(330, y - 45, `Partner: ${data.partnerName || "Not assigned"}`, { size: 9 });
  if (data.partnerPhone) {
    drawText(330, y - 59, `Partner Phone: ${data.partnerPhone}`, { size: 8.5, color: [0.3, 0.35, 0.42] });
  }

  // 4. Items Table Header
  y -= 104;
  drawRect(left, y - 24, right - left, 24, [0.06, 0.09, 0.16]);
  drawText(left + 10, y - 16, "ITEM / SERVICE DESCRIPTION", { size: 8.5, bold: true, color: [1, 1, 1] });
  drawText(325, y - 16, "HSN/SAC", { size: 8.5, bold: true, color: [1, 1, 1] });
  drawText(395, y - 16, "QTY", { size: 8.5, bold: true, color: [1, 1, 1] });
  drawText(470, y - 16, "RATE", { size: 8.5, bold: true, color: [1, 1, 1], alignRight: true });
  drawText(right - 10, y - 16, "AMOUNT", { size: 8.5, bold: true, color: [1, 1, 1], alignRight: true });

  y -= 28;
  const maxItems = Math.min(data.items.length, 14);
  for (let i = 0; i < maxItems; i++) {
    const it = data.items[i];
    const rowH = it.subText ? 30 : 22;
    if (i % 2 === 1) {
      drawRect(left, y - rowH + 6, right - left, rowH, [0.98, 0.985, 0.99]);
    }
    const descWrapped = wrapLines(it.description, 42)[0] || "Item";
    drawText(left + 10, y - 9, descWrapped, { size: 9, bold: true });
    if (it.subText) {
      drawText(left + 10, y - 20, wrapLines(it.subText, 48)[0], { size: 7.5, color: [0.45, 0.5, 0.58] });
    }
    drawText(325, y - 9, it.hsnOrSac || (data.kind === "BOOKING" ? "998713" : "996511"), { size: 8.5, color: [0.35, 0.4, 0.48] });
    drawText(400, y - 9, String(it.quantity), { size: 9 });
    drawText(470, y - 9, formatRs(it.unitPrice), { size: 8.5, alignRight: true });
    drawText(right - 10, y - 9, formatRs(it.totalPrice), { size: 9, bold: true, alignRight: true });
    drawLine(left, y - rowH + 6, right, y - rowH + 6);
    y -= rowH;
  }
  if (data.items.length > maxItems) {
    drawText(left + 10, y - 12, `...and ${data.items.length - maxItems} additional item(s)`, {
      size: 8.5,
      color: [0.45, 0.5, 0.58],
    });
    y -= 20;
  }

  // 5. Financial Totals Summary Box
  y -= 14;
  const boxX = 290;
  const boxW = right - boxX;
  const summaryRows: Array<{ label: string; value: string; bold?: boolean; highlight?: boolean }> = [
    { label: data.kind === "BOOKING" ? "Base Service Charge" : "Item Subtotal", value: formatRs(data.subtotal) },
  ];
  if (Number(data.addOnPrice || 0) > 0) {
    summaryRows.push({ label: "Add-ons & Extras", value: `+${formatRs(Number(data.addOnPrice))}` });
  }
  if (Number(data.discount || 0) > 0) {
    summaryRows.push({ label: "Coupon Discount", value: `-${formatRs(Number(data.discount))}` });
  }
  if (data.kind === "ORDER") {
    summaryRows.push({
      label: "Delivery Fee",
      value: Number(data.deliveryFee || 0) === 0 ? "FREE" : formatRs(Number(data.deliveryFee || 0)),
    });
  }
  if (Number(data.packagingFee || 0) > 0) {
    summaryRows.push({ label: "Packaging / Gift Fee", value: formatRs(Number(data.packagingFee || 0)) });
  }
  const cgst = data.cgstAmount !== undefined ? data.cgstAmount : Math.floor(Number(data.taxAmount || 0) / 2);
  const sgst = data.sgstAmount !== undefined ? data.sgstAmount : Number(data.taxAmount || 0) - cgst;
  if (Number(data.taxAmount || 0) > 0) {
    summaryRows.push({ label: `${data.taxLabel} (CGST + SGST)`, value: `${formatRs(Number(data.taxAmount))} (${formatRs(cgst)} + ${formatRs(sgst)})` });
  } else {
    summaryRows.push({ label: data.taxLabel, value: formatRs(0) });
  }

  const summaryH = summaryRows.length * 18 + 38;
  drawRect(boxX, y - summaryH, boxW, summaryH, [0.98, 0.985, 0.99], [0.85, 0.88, 0.92]);

  let rowY = y - 16;
  for (const r of summaryRows) {
    drawText(boxX + 12, rowY, r.label, { size: 8.5, color: [0.3, 0.35, 0.42] });
    drawText(right - 12, rowY, r.value, { size: 8.5, bold: true, alignRight: true });
    rowY -= 18;
  }

  drawLine(boxX + 10, rowY + 6, right - 10, rowY + 6, [0.75, 0.78, 0.84]);
  drawText(boxX + 12, rowY - 12, "GRAND TOTAL", { size: 11, bold: true, color: [0.06, 0.09, 0.16] });
  drawText(right - 12, rowY - 12, formatRs(data.grandTotal), { size: 12, bold: true, color: [0.86, 0.15, 0.15], alignRight: true });

  // 6. Footer
  drawLine(left, 68, right, 68);
  drawText(left, 52, "This is a computer-generated GST tax invoice and does not require a physical signature.", {
    size: 8,
    color: [0.45, 0.5, 0.58],
  });
  drawText(left, 39, "Thank you for choosing Inisha City Service Pvt. Ltd. | Support: +91 95078 60048", {
    size: 8,
    color: [0.45, 0.5, 0.58],
  });

  // Assemble valid PDF 1.4 object stream & xref table
  const streamBody = ops.join("\n");
  const streamLen = Buffer.byteLength(streamBody, "latin1");

  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n",
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
    `6 0 obj\n<< /Length ${streamLen} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
  ];

  const header = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const parts: string[] = [header];
  const offsets: number[] = [0];
  let cursor = Buffer.byteLength(header, "latin1");

  for (const obj of objects) {
    offsets.push(cursor);
    parts.push(obj);
    cursor += Buffer.byteLength(obj, "latin1");
  }

  const xrefOffset = cursor;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  parts.push(xref, trailer);
  return Buffer.from(parts.join(""), "latin1");
}

export function signInvoiceDownloadToken(params: {
  kind: "ORDER" | "BOOKING";
  refId: string;
  userId: string;
  role: string;
  ttlSeconds?: number;
}): string {
  const headerB64 = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    scope: "INVOICE",
    kind: params.kind,
    refId: params.refId,
    uid: params.userId,
    role: params.role,
    iat: now,
    exp: now + (params.ttlSeconds ?? 300),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getJwtSecret())
    .update(`${headerB64}.${payloadB64}`)
    .digest("base64url");
  return `${headerB64}.${payloadB64}.${sig}`;
}

export function verifyInvoiceDownloadToken(
  token: string,
  expectedKind: "ORDER" | "BOOKING",
  candidateIds: string[]
): { uid: string; role: string } | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sig] = parts;
    const secrets = getValidAuthSecrets();
    for (const secret of secrets) {
      const expectedSig = crypto
        .createHmac("sha256", secret)
        .update(`${headerB64}.${payloadB64}`)
        .digest("base64url");
      if (sig === expectedSig) {
        const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
        const now = Math.floor(Date.now() / 1000);
        if (payload.exp && payload.exp < now) return null;
        if (payload.scope !== "INVOICE" || payload.kind !== expectedKind) return null;
        if (!candidateIds.includes(String(payload.refId))) return null;
        return { uid: String(payload.uid || ""), role: String(payload.role || "CUSTOMER") };
      }
    }
    return null;
  } catch {
    return null;
  }
}
