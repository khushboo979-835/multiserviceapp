import React from "react";
import { useLocalSearchParams } from "expo-router";
import RolePortalLogin, { PortalLoginMode } from "../../src/components/auth/RolePortalLogin";

export default function ProviderLoginScreen() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const normalized: PortalLoginMode =
    mode === "RIDER" ? "RIDER" : mode === "SHOP" ? "SHOP" : "PARTNER";
  return <RolePortalLogin initialMode={normalized} />;
}
