import { useEffect } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { AppState } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { io } from "socket.io-client";
import * as Updates from "expo-updates";
import AppErrorBoundary from "../src/components/common/AppErrorBoundary";
import { catalogKeys } from "../src/api/catalog";
import { apiClient } from "../src/api/apiClient";
import { useAuthStore } from "../src/store/useAuthStore";
import { registerForPushNotificationsAsync } from "../src/utils/notifications";
import "../global.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 2,
      refetchOnWindowFocus: false,
    },
  },
});

function CatalogSocketBridge() {
  const queryClient = useQueryClient();
  const token = useAuthStore((s) => s.token);
  const userId = useAuthStore((s) => s.user?.id || (s.user as any)?._id);

  // Register Expo Push Notification Token whenever user logs in or opens app
  useEffect(() => {
    if (!token) return;
    let active = true;
    (async () => {
      try {
        const pushToken = await registerForPushNotificationsAsync();
        if (pushToken && active) {
          await apiClient.post("/auth/push-token", { token: pushToken }).catch(() => {});
        }
      } catch {}
    })();
    return () => {
      active = false;
    };
  }, [token, userId]);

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

    socket.on("connect", refreshAll);
    socket.on("category:updated", () => scheduleInvalidation("categories"));
    socket.on("service:updated", () => scheduleInvalidation("categories"));
    socket.on("product:updated", () => scheduleInvalidation("products"));
    socket.on("banner:updated", () => scheduleInvalidation("banners"));
    socket.on("catalog_updated", refreshAll);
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
  }, [queryClient, token]);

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
