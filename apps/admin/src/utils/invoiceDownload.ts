import apiClient from "../api/apiClient";

/**
 * Downloads a GST Tax Invoice PDF directly from the authenticated backend endpoint
 * and triggers browser file save as `Invoice-<label>.pdf`.
 */
export async function downloadAdminInvoicePdf(
  kind: "ORDER" | "BOOKING",
  id: string,
  fileLabel?: string
): Promise<void> {
  if (!id) return;
  const path =
    kind === "ORDER"
      ? `/orders/${encodeURIComponent(id)}/invoice.pdf`
      : `/bookings/${encodeURIComponent(id)}/invoice.pdf`;

  const response = await apiClient.get(path, { responseType: "blob" });
  const blob = new Blob([response.data], { type: "application/pdf" });
  const blobUrl = window.URL.createObjectURL(blob);
  const safeName = String(fileLabel || id).replace(/[^A-Za-z0-9_-]/g, "_");
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = `Invoice-${safeName}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => window.URL.revokeObjectURL(blobUrl), 1500);
}
