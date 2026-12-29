import { create } from "zustand";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { SavedAddress, User } from "../types";
import { apiClient } from "../api/apiClient";
import { useAuthStore } from "./useAuthStore";
import { checkAreaServiceability } from "../api/serviceability";

const STORAGE_KEY_PREFIX = "@inisha_saved_addresses_";

export interface ServiceabilityState {
  checked: boolean;
  checking: boolean;
  serviceable: boolean;
  error: string | null;
  area: {
    areaId: string;
    state: string;
    district: string;
    block: string;
    city: string;
    pincodes: string[];
    radiusKm: number;
    distanceKm?: number;
  } | null;
  message: string;
}

function getStorageKey(user: User | null): string {
  const identifier = user?.id || user?.phoneNumber?.replace(/\D/g, "") || "guest";
  return `${STORAGE_KEY_PREFIX}${identifier}`;
}

async function syncToBackend(savedAddresses: SavedAddress[], activeAddr?: SavedAddress | null) {
  try {
    const authState = useAuthStore.getState();
    const user = authState.user;

    const payload: any = { savedAddresses };
    if (activeAddr) {
      payload.address = activeAddr.formattedAddress;
      payload.city = activeAddr.city || user?.city || "Sultanganj";
    }

    authState.updateUser(payload);

    if (activeAddr) {
      await Promise.all([
        AsyncStorage.setItem("@user_delivery_address", activeAddr.formattedAddress),
        AsyncStorage.setItem("@user_selected_city", activeAddr.city || "Sultanganj"),
        ...(typeof activeAddr.latitude === "number" && typeof activeAddr.longitude === "number"
          ? [AsyncStorage.setItem("@user_delivery_coords", JSON.stringify([activeAddr.longitude, activeAddr.latitude]))]
          : []),
      ]);
    }

    if (user) {
      await apiClient
        .put("/auth/profile", {
          userId: user.id,
          phone: user.phoneNumber,
          phoneNumber: user.phoneNumber,
          ...payload,
        })
        .catch(() => {});
    }
  } catch {}
}

interface AddressStoreState {
  savedAddresses: SavedAddress[];
  activeAddressId: string | null;
  loadedForUserId: string | null;
  serviceability: ServiceabilityState;

  initAddresses: (user: User | null) => Promise<void>;
  getActiveAddress: () => SavedAddress | null;
  addAddress: (addr: Omit<SavedAddress, "id">) => Promise<SavedAddress>;
  updateAddress: (id: string, updates: Partial<SavedAddress>) => Promise<void>;
  deleteAddress: (id: string) => Promise<void>;
  setDefaultAddress: (id: string) => Promise<void>;
  selectActiveAddress: (addr: SavedAddress) => Promise<void>;
  verifyServiceability: (input: {
    lat?: number;
    lng?: number;
    pincode?: string;
    state?: string;
    district?: string;
    block?: string;
    city?: string;
    wardNumber?: number;
  }) => Promise<boolean>;
  markLocationUnverified: (message?: string) => void;
  clearAddressStore: () => void;
}

const DEFAULT_SERVICEABILITY: ServiceabilityState = {
  checked: false,
  checking: false,
  serviceable: true,
  error: null,
  area: null,
  message: "",
};

export const useAddressStore = create<AddressStoreState>((set, get) => ({
  savedAddresses: [],
  activeAddressId: null,
  loadedForUserId: null,
  serviceability: DEFAULT_SERVICEABILITY,

  initAddresses: async (user) => {
    const key = getStorageKey(user);
    try {
      let list: SavedAddress[] = [];
      if (user?.savedAddresses && Array.isArray(user.savedAddresses) && user.savedAddresses.length > 0) {
        list = user.savedAddresses;
        await AsyncStorage.setItem(key, JSON.stringify(list)).catch(() => {});
      } else {
        const stored = await AsyncStorage.getItem(key);
        if (stored) {
          list = JSON.parse(stored);
        }
      }

      const storedActiveId = await AsyncStorage.getItem(`${key}_active`);
      const defaultAddr =
        list.find((a) => a.id === storedActiveId) || list.find((a) => a.isDefault) || list[0] || null;

      set({
        savedAddresses: list,
        activeAddressId: defaultAddr ? defaultAddr.id : null,
        loadedForUserId: user?.id || "guest",
      });
    } catch {
      set({ savedAddresses: [], activeAddressId: null, loadedForUserId: user?.id || "guest" });
    }
  },

  getActiveAddress: () => {
    const { savedAddresses, activeAddressId } = get();
    return (
      savedAddresses.find((a) => a.id === activeAddressId) ||
      savedAddresses.find((a) => a.isDefault) ||
      savedAddresses[0] ||
      null
    );
  },

  verifyServiceability: async (input) => {
    set((prev) => ({
      serviceability: { ...prev.serviceability, checking: true, error: null },
    }));
    try {
      const res = await checkAreaServiceability(input);
      set({
        serviceability: {
          checked: true,
          checking: false,
          serviceable: res.serviceable,
          error: null,
          area: res.area,
          message: res.message,
        },
      });
      return res.serviceable;
    } catch (err: any) {
      set((prev) => ({
        serviceability: {
          ...prev.serviceability,
          checked: true,
          checking: false,
          serviceable: prev.serviceability.checked ? prev.serviceability.serviceable : false,
          error: err?.response?.data?.message || err?.message || "Could not verify delivery area.",
        },
      }));
      return get().serviceability.serviceable;
    }
  },

  markLocationUnverified: (message) => {
    set({
      serviceability: {
        checked: true,
        checking: false,
        serviceable: false,
        error: null,
        area: null,
        message: message || "Select your delivery area or enable GPS to check availability.",
      },
    });
  },

  addAddress: async (addrInput) => {
    const user = useAuthStore.getState().user;
    const key = getStorageKey(user);
    const current = get().savedAddresses;

    const shouldBeDefault = addrInput.isDefault || current.length === 0;
    const newAddr: SavedAddress = {
      ...addrInput,
      id: `addr_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      isDefault: shouldBeDefault,
    };

    const nextList = shouldBeDefault
      ? [newAddr, ...current.map((a) => ({ ...a, isDefault: false }))]
      : [newAddr, ...current];

    set({ savedAddresses: nextList, activeAddressId: newAddr.id });
    await AsyncStorage.setItem(key, JSON.stringify(nextList)).catch(() => {});
    await AsyncStorage.setItem(`${key}_active`, newAddr.id).catch(() => {});
    await syncToBackend(nextList, newAddr);
    void get().verifyServiceability({
      lat: newAddr.latitude,
      lng: newAddr.longitude,
      pincode: newAddr.pincode,
      state: newAddr.state,
      district: newAddr.district,
      block: newAddr.block,
      city: newAddr.city,
      wardNumber: newAddr.wardNumber,
    });
    return newAddr;
  },

  updateAddress: async (id, updates) => {
    const user = useAuthStore.getState().user;
    const key = getStorageKey(user);
    const current = get().savedAddresses;

    let nextList = current.map((a) => (a.id === id ? { ...a, ...updates } : a));
    if (updates.isDefault) {
      nextList = nextList.map((a) => ({ ...a, isDefault: a.id === id }));
    }

    const updated = nextList.find((a) => a.id === id) || null;
    set({ savedAddresses: nextList });
    await AsyncStorage.setItem(key, JSON.stringify(nextList)).catch(() => {});
    await syncToBackend(nextList, get().activeAddressId === id ? updated : null);
  },

  deleteAddress: async (id) => {
    const user = useAuthStore.getState().user;
    const key = getStorageKey(user);
    const nextList = get().savedAddresses.filter((a) => a.id !== id);
    const currentActive = get().activeAddressId;
    const nextActive = currentActive === id ? nextList[0]?.id || null : currentActive;

    if (nextList.length > 0 && !nextList.some((a) => a.isDefault)) {
      nextList[0].isDefault = true;
    }

    set({ savedAddresses: nextList, activeAddressId: nextActive });
    await AsyncStorage.setItem(key, JSON.stringify(nextList)).catch(() => {});
    if (nextActive) {
      await AsyncStorage.setItem(`${key}_active`, nextActive).catch(() => {});
    }
    const nextActiveObj = nextList.find((a) => a.id === nextActive) || null;
    await syncToBackend(nextList, nextActiveObj);
  },

  setDefaultAddress: async (id) => {
    const user = useAuthStore.getState().user;
    const key = getStorageKey(user);
    const nextList = get().savedAddresses.map((a) => ({ ...a, isDefault: a.id === id }));
    const target = nextList.find((a) => a.id === id) || null;
    set({ savedAddresses: nextList, activeAddressId: id });
    await AsyncStorage.setItem(key, JSON.stringify(nextList)).catch(() => {});
    await AsyncStorage.setItem(`${key}_active`, id).catch(() => {});
    await syncToBackend(nextList, target);
  },

  selectActiveAddress: async (addr) => {
    const user = useAuthStore.getState().user;
    const key = getStorageKey(user);
    set({ activeAddressId: addr.id });
    await AsyncStorage.setItem(`${key}_active`, addr.id).catch(() => {});
    await syncToBackend(get().savedAddresses, addr);
    void get().verifyServiceability({
      lat: addr.latitude,
      lng: addr.longitude,
      pincode: addr.pincode,
      state: addr.state,
      district: addr.district,
      block: addr.block,
      city: addr.city,
      wardNumber: addr.wardNumber,
    });
  },

  clearAddressStore: () => {
    set({
      savedAddresses: [],
      activeAddressId: null,
      loadedForUserId: null,
      serviceability: DEFAULT_SERVICEABILITY,
    });
  },
}));
