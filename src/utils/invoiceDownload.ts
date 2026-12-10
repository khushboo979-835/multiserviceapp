import { Linking, Alert } from "react-native";
import { apiClient } from "../api/apiClient";

/**
 * Requests a short-lived signed invoice PDF download URL from the backend
 * and opens it in the device's PDF viewer / browser downloader (no .aab rebuild needed).
 */
export async function downloadInvoicePdf(kind: "ORDER" | "BOOKING", id: string): Promise<boolean> {
  if (!id) return false;
  const endpoint =
    kind === "ORDER"
      ? `/orders/${encodeURIComponent(id)}/invoice-token`
      : `/bookings/${encodeURIComponent(id)}/invoice-token`;

  try {
    const res = await apiClient.post(endpoint);
    const url = res.data?.downloadUrl;
    if (!res.data?.success || !url) {
      throw new Error(res.data?.message || "Could not prepare PDF invoice link.");
    }
    await Linking.openURL(url);
    return true;
  } catch (err: any) {
    Alert.alert(
      "Invoice Download Failed",
      err?.response?.data?.message || err?.message || "Unable to download PDF invoice right now."
    );
    return false;
  }
}
