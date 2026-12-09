import { useEffect } from "react";
import { Stack, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { AppState, Vibration } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { io } from "socket.io-client";
import * as Updates from "expo-updates";
import * as Notifications from "expo-notifications";
import AppErrorBoundary from "../src/components/common/AppErrorBoundary";
import { catalogKeys } from "../src/api/catalog";
import { apiClient } from "../src/api/apiClient";
import { useAuthStore } from "../src/store/useAuthStore";
import {
  registerForPushNotificationsAsync,
  sendNewJobDispatchNotification,
} from "../src/utils/notifications";
import "../global.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 2,
      refetchOnWindowFocus: false,
    },
  },
});

const PARTNER_ROLES = new Set([
  "PROVIDER",
  "TECHNICIAN",
  "INISHA_DELIVERY",
  "SHOP_DELIVERY",
  "DELIVERY",
]);

function CatalogSocketBridge() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const token = useAuthStore((s) => s.token);
  const userId = useAuthStore((s) => s.user?.id || (s.user as any)?._id);
  const userRole = String(useAuthStore((s) => s.user?.role || "")).toUpperCase();

  // Register Expo Push Notification Token whenever user logs in or brings app to foreground
  useEffect(() => {
    if (!token) return;
    let active = true;
    const syncPushToken = async () => {
      try {
        const pushToken = await registerForPushNotificationsAsync();
        if (pushToken && active) {
          await apiClient.post("/auth/push-token", { token: pushToken }).catch(() => {});
        }
      } catch {}
    };
    syncPushToken();
    const appStateSub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void syncPushToken();
      }
    });
    return () => {
      active = false;
      appStateSub.remove();
    };
  }, [token, userId]);

  // Handle tapping a push notification (route Partner straight to Dashboard offer or Customer to tracker)
  useEffect(() => {
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      try {
        const data: any = response?.notification?.request?.content?.data || {};
        const type = String(data?.type || data?.event || "").toUpperCase();
        const kind = String(data?.kind || "").toUpperCase();
        const refId = String(data?.referenceId || data?.bookingId || data?.orderId || "");
        if (
          PARTNER_ROLES.has(userRole) ||
          type.includes("ASSIGNED") ||
          type === "NEW_JOB_DISPATCH"
        ) {
          router.replace("/(provider)/(tabs)/dashboard");
        } else if (kind === "BOOKING" && refId) {
          router.push(`/(customer)/track-booking/${encodeURIComponent(refId)}`);
        } else if (kind === "ORDER" && refId) {
          router.push(`/(customer)/track-order/${encodeURIComponent(refId)}`);
        }
      } catch {}
    });
    return () => {
      subscription.remove();
    };
  }, [router, userRole]);

  useEffect(() => {
    const socketUrl = process.env.EXPO_PUBLIC_SOCKET_URL || "https://multiserviceapp-4pdw.onrender.com";
    const socket = io(socketUrl, {
      auth: token ? { token } : undefined,
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: Infinity,
    });
    const pendingInvalidations = new Map<string, ReturnType<typeof setTimeout>>();
    const scheduleInvalidation = (name: keyof typeof catalogKeys) => {
      const existing = pendingInvalidations.get(name);
      if (existing) clearTimeout(existing);
      pendingInvalidations.set(name, setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: catalogKeys[name] });
        pendingInvalidations.delete(name);
      }, 60));
    };
    const refreshAll = () => {
      scheduleInvalidation("categories");
      scheduleInvalidation("products");
      scheduleInvalidation("banners");
    };

    const handleGlobalPartnerDispatch = (jobData: any) => {
      if (!jobData || !PARTNER_ROLES.has(userRole)) return;
      try {
        Vibration.vibrate([0, 400, 200, 400, 200, 600]);
      } catch {}
      if (jobData.kind === "ORDER" || jobData.orderNumber || jobData.orderId) {
        const riderEarn = Number(jobData.riderEarning ?? jobData.partnerEarning ?? jobData.pricing?.deliveryFee ?? 35);
        const orderAmt = Number(jobData.pricing?.total ?? jobData.amountToCollect ?? 0);
        void sendNewJobDispatchNotification(
          jobData.orderNumber || jobData.orderId || "ORDER",
          `Delivery: ${jobData.shopName || "Order"}`,
          riderEarn,
          jobData.customerName,
          orderAmt
        ).catch(() => {});
      } else {
        const partnerEarn = Number(jobData?.pricing?.providerEarnings ?? jobData?.earnings ?? jobData?.partnerEarning ?? 0);
        const bookingAmt = Number(jobData?.pricing?.finalAmount ?? jobData?.amount ?? 0);
        void sendNewJobDispatchNotification(
          jobData?.bookingId || jobData?.id || "DISPATCH",
          jobData?.serviceTitle || jobData?.serviceName || "New Doorstep Service",
          partnerEarn,
          jobData?.customerName,
          bookingAmt
        ).catch(() => {});
      }
      try {
        router.replace("/(provider)/(tabs)/dashboard");
      } catch {}
    };

    socket.on("connect", () => {
      refreshAll();
      if (token && PARTNER_ROLES.has(userRole)) {
        socket.emit("partner:join-room");
      }
    });
    socket.on("category:updated", () => scheduleInvalidation("categories"));
    socket.on("service:updated", () => scheduleInvalidation("categories"));
    socket.on("product:updated", () => scheduleInvalidation("products"));
    socket.on("banner:updated", () => scheduleInvalidation("banners"));
    socket.on("catalog_updated", refreshAll);

    if (token && PARTNER_ROLES.has(userRole)) {
      socket.on("partner:job-assigned", handleGlobalPartnerDispatch);
      socket.on("job:dispatch", handleGlobalPartnerDispatch);
      socket.on("partner:booking:assigned", handleGlobalPartnerDispatch);
      socket.on("order:assigned", (orderData: any) =>
        handleGlobalPartnerDispatch({ ...orderData, kind: "ORDER" })
      );
      socket.on("partner:notification", (notif: any) => {
        if (notif && (notif.type === "ORDER_ASSIGNED" || notif.type === "BOOKING_ASSIGNED")) {
          handleGlobalPartnerDispatch({
            kind: notif.kind,
            orderNumber: notif.referenceId,
            orderId: notif.entityId,
            bookingId: notif.referenceId,
            serviceTitle: notif.title,
            customerName: notif.customerName,
            partnerEarning: notif.amount,
            amount: notif.amount,
          });
        }
      });
    }

    const appStateSubscription = AppState.addEventListener("change", (state) => {
      if (state === "active") refreshAll();
    });

    return () => {
      appStateSubscription.remove();
      pendingInvalidations.forEach(clearTimeout);
      pendingInvalidations.clear();
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [queryClient, router, token, userRole]);

  return null;
}

export default function RootLayout() {
  const { isUpdatePending } = Updates.useUpdates();

  useEffect(() => {
    if (isUpdatePending && !__DEV__) {
      Updates.reloadAsync().catch(() => {});
    }
  }, [isUpdatePending]);

  useEffect(() => {
    // Eagerly pre-warm backend to eliminate cold-start delay for OTP and live catalog
    const apiUrl = process.env.EXPO_PUBLIC_API_URL || "https://multiserviceapp-4pdw.onrender.com/api";
    fetch(`${apiUrl}/health`).catch(() => {});

    let checking = false;
    // Check and apply live Over-The-Air updates automatically
    async function checkAndApplyUpdates() {
      if (checking) return;
      checking = true;
      try {
        if (!__DEV__ && Updates.isEnabled) {
          const update = await Updates.checkForUpdateAsync();
          if (update.isAvailable) {
            await Updates.fetchUpdateAsync();
            await Updates.reloadAsync();
          }
        }
      } catch {
        // Silently continue if offline or already fetching
      } finally {
        checking = false;
      }
    }
    checkAndApplyUpdates();

    const appStateSub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") {
        checkAndApplyUpdates();
      }
    });

    return () => {
      appStateSub.remove();
    };
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AppErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <CatalogSocketBridge />
          <SafeAreaProvider>
            <StatusBar style="light" />
            <Stack
              initialRouteName="index"
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: "#0f172a" },
                animation: "slide_from_right",
              }}
            >
              <Stack.Screen name="index" options={{ headerShown: false }} />
              <Stack.Screen name="(auth)" options={{ headerShown: false }} />
              <Stack.Screen name="(customer)" options={{ headerShown: false }} />
              <Stack.Screen name="(product)" options={{ headerShown: false }} />
              <Stack.Screen name="product/[id]" options={{ headerShown: false }} />
              <Stack.Screen name="shop/[id]" options={{ headerShown: false }} />
              <Stack.Screen name="explore" options={{ headerShown: false }} />
              <Stack.Screen name="track-booking/[id]" options={{ headerShown: false }} />
              <Stack.Screen name="track-order/[id]" options={{ headerShown: false }} />
              <Stack.Screen name="(provider)" options={{ headerShown: false }} />
              <Stack.Screen name="(shop)" options={{ headerShown: false }} />
              <Stack.Screen name="+not-found" options={{ headerShown: false }} />
            </Stack>
          </SafeAreaProvider>
        </QueryClientProvider>
      </AppErrorBoundary>
    </GestureHandlerRootView>
  );
}
