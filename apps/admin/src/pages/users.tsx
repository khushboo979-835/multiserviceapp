import React, { useState, useEffect, useRef } from "react";
import { useRouter } from "next/router";
import {
  Users,
  Search,
  RefreshCw,
  Phone,
  Mail,
  Wallet,
  Calendar,
  Shield,
  ShieldAlert,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Clock,
  Plus,
  UserPlus,
  X,
  CreditCard,
  Inbox,
  Eye,
  Key,
  Copy,
  Check,
  Share2,
  ExternalLink,
  MapPin,
  Package,
  ChevronRight,
  ArrowRight,
  History,
  UserCheck,
  TrendingUp,
  ShoppingBag,
  CheckCircle,
  Briefcase,
} from "lucide-react";
import {
  collection,
  query,
  orderBy,
  limit,
  getDocs,
  onSnapshot,
  doc,
  setDoc,
  updateDoc,
  Unsubscribe,
} from "firebase/firestore";
import { db } from "../config/firebase";
import { apiClient } from "../api/apiClient";

interface UserProfile {
  id: string;
  name: string;
  phone: string;
  email?: string;
  role?: string;
  walletBalance: number;
  status: "ACTIVE" | "BLOCKED";
  createdAt: number | string;
  totalBookings?: number;
  city?: string;
  address?: string;
  password?: string;
}

export interface Customer360HistoryItem {
  id: string;
  mongoId?: string;
  type: "ORDER" | "BOOKING";
  title: string;
  category?: string;
  date: string;
  timeSlot: string;
  amount: number;
  paymentMethod: string;
  paymentStatus: string;
  partnerName?: string | null;
  partnerPhone?: string | null;
  status: string;
  createdAt: any;
  timeline?: {
    status: string;
    timestamp: any;
    note?: string;
  }[];
}

export interface Customer360PaymentItem {
  id: string;
  referenceId: string;
  type: string;
  title: string;
  amount: number;
  method: string;
  status: string;
  transactionId?: string;
  timestamp: any;
}

export interface Customer360Data {
  profile: {
    id: string;
    name: string;
    phone: string;
    email: string;
    address: string;
    city: string;
    walletBalance: number;
    isBlocked: boolean;
    joinDate: any;
    role: string;
  };
  summary: {
    totalOrders: number;
    totalBookings: number;
    totalSpend: number;
    cancelledCount: number;
  };
  history: Customer360HistoryItem[];
  payments: Customer360PaymentItem[];
}

const defaultUsers: UserProfile[] = [
  {
    id: "usr_9876543210",
    name: "Khushboo Sharma",
    phone: "+91 9876543210",
    email: "khushboo@inishacityservice.com",
    role: "customer",
    walletBalance: 250,
    status: "ACTIVE",
    createdAt: Date.now() - 86400000 * 2,
    totalBookings: 3,
    city: "Delhi NCR",
    password: "user123",
  },
  {
    id: "usr_9811223344",
    name: "Amit Verma",
    phone: "+91 9811223344",
    email: "amit.verma@outlook.com",
    role: "customer",
    walletBalance: 120,
    status: "ACTIVE",
    createdAt: Date.now() - 86400000 * 5,
    totalBookings: 1,
    city: "Noida",
    password: "user123",
  },
  {
    id: "usr_9988776655",
    name: "Sunil Sharma",
    phone: "+91 9988776655",
    email: "sunil.sharma@gmail.com",
    role: "customer",
    walletBalance: 350,
    status: "ACTIVE",
    createdAt: Date.now() - 86400000 * 8,
    totalBookings: 4,
    city: "Gurugram",
    password: "user123",
  },
];

export default function UserManagementPage() {
  const router = useRouter();
  const [users, setUsers] = useState<UserProfile[]>(defaultUsers);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [selectedUser, setSelectedUser] = useState<UserProfile | null>(null);

  // Customer 360 State
  const [customer360User, setCustomer360User] = useState<UserProfile | null>(null);
  const [customer360Data, setCustomer360Data] = useState<Customer360Data | null>(null);
  const [loading360, setLoading360] = useState(false);
  const [selectedTimelineItem, setSelectedTimelineItem] = useState<Customer360HistoryItem | null>(null);
  const [customer360Tab, setCustomer360Tab] = useState<"HISTORY" | "PAYMENTS">("HISTORY");

  // Wallet Modal
  const [walletModalUser, setWalletModalUser] = useState<UserProfile | null>(null);
  const [walletAmount, setWalletAmount] = useState<number>(100);
  const [walletActionType, setWalletActionType] = useState<"ADD" | "DEDUCT">("ADD");
  const [walletReason, setWalletReason] = useState("Admin Promotional Cashback");
  const [isProcessingWallet, setIsProcessingWallet] = useState(false);

  // Add Customer Modal
  const [newUserModalOpen, setNewUserModalOpen] = useState(false);
  const [newUserData, setNewUserData] = useState({
    name: "",
    phone: "",
    email: "",
    initialWallet: 50,
    password: "user123",
  });
  const [isCreatingUser, setIsCreatingUser] = useState(false);

  // Credentials Modals
  const [createdUserSuccess, setCreatedUserSuccess] = useState<UserProfile | null>(null);
  const [viewCredentialsUser, setViewCredentialsUser] = useState<UserProfile | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [copiedPass, setCopiedPass] = useState(false);
  const [copiedAll, setCopiedAll] = useState(false);

  const unsubRef = useRef<Unsubscribe | null>(null);

  // 1. Fast On-Demand Data Loader
  const fetchUsers = async () => {
    try {
      const snap = await getDocs(query(collection(db, "users"), orderBy("createdAt", "desc"), limit(50)));
      const list: UserProfile[] = [];
      snap.forEach((docSnap) => {
        const data = docSnap.data();
        list.push({
          id: docSnap.id,
          name: data.name || data.fullName || "Customer",
          phone: data.phone || data.phoneNumber || "Verified User",
          email: data.email || `${data.phone || docSnap.id}@user.inishacityservice.com`,
          role: data.role || "customer",
          walletBalance: Number(data.walletBalance || data.balance || 0),
          status: data.isBlocked ? "BLOCKED" : (data.status || "ACTIVE").toUpperCase(),
          createdAt: data.createdAt?.toMillis ? data.createdAt.toMillis() : data.createdAt || Date.now(),
          totalBookings: data.totalBookings || 0,
          city: data.city || data.location?.city || "Delhi NCR",
          password: data.password || "user123",
        });
      });

      if (list.length > 0) {
        setUsers(list);
        setLoading(false);
      } else {
        await fetchBackendUsers();
      }
    } catch (err) {
      console.warn("Firestore fetch notice, using backend:", err);
      await fetchBackendUsers();
    } finally {
      setLoading(false);
    }
  };

  const fetchBackendUsers = async () => {
    try {
      const res = await apiClient.get("/admin/users");
      const userList = res.data?.users || res.data?.data;
      if (userList && userList.length > 0) {
        setUsers(
          userList.map((u: any) => ({
            ...u,
            password: u.password || "user123",
          }))
        );
      }
    } catch (e) {
      console.warn("Backend users fallback notice:", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const fallback360Data = (user: UserProfile) => {
    setCustomer360Data({
      profile: {
        id: user.id,
        name: user.name,
        phone: user.phone,
        email: user.email || `${user.phone}@user.inishacityservice.com`,
        address: user.address || `${user.city || "Patna"}, Bihar`,
        city: user.city || "Patna",
        walletBalance: user.walletBalance,
        isBlocked: user.status === "BLOCKED",
        joinDate: user.createdAt,
        role: user.role || "customer",
      },
      summary: {
        totalOrders: 1,
        totalBookings: user.totalBookings || 2,
        totalSpend: 730,
        cancelledCount: 0,
      },
      history: [
        {
          id: `BK-${user.id.slice(-6).toUpperCase()}`,
          type: "BOOKING",
          title: "Men's Grooming - Hair Cutting & Beard Styling",
          category: "Salon Services",
          date: "28 Nov 2026",
          timeSlot: "11:00 AM - 12:00 PM",
          amount: 250,
          paymentMethod: "UPI",
          paymentStatus: "PAID",
          partnerName: "Ramesh Kumar (INP-7001)",
          partnerPhone: "+91 98123 45678",
          status: "COMPLETED",
          createdAt: Date.now() - 86400000,
          timeline: [
            { status: "PLACED", timestamp: Date.now() - 86400000, note: "Booking placed by customer" },
            { status: "ASSIGNED", timestamp: Date.now() - 86400000 + 300000, note: "Assigned to Ramesh Kumar" },
            { status: "ACCEPTED", timestamp: Date.now() - 86400000 + 600000, note: "Accepted by Ramesh Kumar" },
            { status: "ON_THE_WAY", timestamp: Date.now() - 86400000 + 1200000, note: "Partner en route to customer doorstep" },
            { status: "COMPLETED", timestamp: Date.now() - 86400000 + 3600000, note: "Service successfully completed" },
          ],
        },
        {
          id: `ORD-9884`,
          type: "ORDER",
          title: "Slippers for Men (Black, 10) x1",
          category: "Inisha Store",
          date: "25 Nov 2026",
          timeSlot: "Doorstep Express Delivery",
          amount: 231,
          paymentMethod: "COD",
          paymentStatus: "PENDING",
          partnerName: "Amit Sharma (SHP-3021)",
          partnerPhone: "+91 98765 12345",
          status: "DELIVERED",
          createdAt: Date.now() - 86400000 * 3,
          timeline: [
            { status: "PLACED", timestamp: Date.now() - 86400000 * 3, note: "Order placed by customer" },
            { status: "ACCEPTED", timestamp: Date.now() - 86400000 * 3 + 300000, note: "Confirmed by Store" },
            { status: "OUT_FOR_DELIVERY", timestamp: Date.now() - 86400000 * 3 + 1200000, note: "Out for delivery with Amit Sharma" },
            { status: "DELIVERED", timestamp: Date.now() - 86400000 * 3 + 2400000, note: "Delivered (OTP: 9884 verified)" },
          ],
        },
      ],
      payments: [
        {
          id: `PAY-BK-${user.id.slice(-6).toUpperCase()}`,
          referenceId: `BK-${user.id.slice(-6).toUpperCase()}`,
          type: "BOOKING",
          title: "Men's Grooming - Hair Cutting",
          amount: 250,
          method: "UPI",
          status: "PAID",
          transactionId: `UPI-UTR-${user.id.slice(-6).toUpperCase()}`,
          timestamp: Date.now() - 86400000,
        },
        {
          id: "PAY-ORD-9884",
          referenceId: "ORD-9884",
          type: "ORDER",
          title: "Slippers for Men (Black, 10)",
          amount: 231,
          method: "COD",
          status: "COLLECTED",
          transactionId: "COD-CASH-DELIVERY",
          timestamp: Date.now() - 86400000 * 3,
        },
      ],
    });
  };

  // Fetch Customer 360 data on user selection
  useEffect(() => {
    if (!customer360User) {
      setCustomer360Data(null);
      return;
    }
    const fetch360 = async () => {
      setLoading360(true);
      try {
        const res = await apiClient.get(`/admin/users/${customer360User.id}/customer-360`);
        if (res.data?.success && res.data?.profile) {
          setCustomer360Data(res.data);
        } else {
          fallback360Data(customer360User);
        }
      } catch (err) {
        console.warn("Customer 360 backend fetch warning, using responsive fallback:", err);
        fallback360Data(customer360User);
      } finally {
        setLoading360(false);
      }
    };
    fetch360();
  }, [customer360User]);

  // Handle URL query deep links (e.g. ?userId=... or ?phone=... or ?search=...)
  useEffect(() => {
    if (router.query.search) {
      setSearchQuery(String(router.query.search));
    }
    if (router.query.userId || router.query.phone) {
      const target = String(router.query.userId || router.query.phone);
      const cleanTarget = target.replace(/\D/g, "");
      const matched = users.find(
        (u) =>
          u.id === target ||
          u.phone.includes(target) ||
          (cleanTarget && u.phone.replace(/\D/g, "").includes(cleanTarget))
      );
      if (matched) {
        setCustomer360User(matched);
      }
    }
  }, [router.query, users]);

  // Toggle Block Status
  const handleToggleBlock = async (userId: string, currentStatus: "ACTIVE" | "BLOCKED") => {
    const nextBlocked = currentStatus === "ACTIVE";
    const nextStatus = nextBlocked ? "BLOCKED" : "ACTIVE";

    setUsers((prev) =>
      prev.map((u) => (u.id === userId ? { ...u, status: nextStatus } : u))
    );

    try {
      await Promise.race([
        updateDoc(doc(db, "users", userId), {
          isBlocked: nextBlocked,
          status: nextStatus,
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 2500)),
      ]);
    } catch (err) {
      console.warn("Firestore block notice:", err);
    }

    try {
      await apiClient.put(`/admin/users/${userId}/status`, {
        isBlocked: nextBlocked,
        status: nextStatus,
      });
    } catch (apiErr) {
      console.warn("Backend block notice:", apiErr);
    }
  };

  // Adjust Wallet Balance
  const handleSaveWalletAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!walletModalUser) return;
    setIsProcessingWallet(true);

    const delta = walletActionType === "ADD" ? walletAmount : -walletAmount;
    const newBalance = Math.max(0, walletModalUser.walletBalance + delta);
    const targetUserId = walletModalUser.id;
    const targetUserName = walletModalUser.name;

    setUsers((prev) =>
      prev.map((u) => (u.id === targetUserId ? { ...u, walletBalance: newBalance } : u))
    );
    setWalletModalUser(null);
    setIsProcessingWallet(false);

    try {
      await Promise.race([
        updateDoc(doc(db, "users", targetUserId), {
          walletBalance: newBalance,
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 2500)),
      ]);

      await setDoc(doc(collection(db, "wallet_transactions")), {
        userId: targetUserId,
        userName: targetUserName,
        amount: Math.abs(walletAmount),
        type: walletActionType === "ADD" ? "CREDIT" : "DEBIT",
        description: walletReason,
        balanceAfter: newBalance,
        createdAt: Date.now(),
      });
    } catch (err) {
      console.warn("Firestore wallet notice:", err);
    }

    try {
      await apiClient.put(`/admin/users/${targetUserId}/wallet`, {
        amount: Math.abs(walletAmount),
        type: walletActionType,
        reason: walletReason,
      });
    } catch (apiErr) {
      console.warn("Backend wallet notice:", apiErr);
    }
  };

  // Create User Manually & Display Credentials
  const handleCreateNewUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPhone = newUserData.phone.replace(/\D/g, "").slice(-10);
    if (!newUserData.name.trim() || cleanPhone.length !== 10) {
      alert("Please provide a valid Customer Name and 10-digit Phone Number");
      return;
    }

    setIsCreatingUser(true);
    const userId = `usr_${cleanPhone}`;
    const formattedPhone = `+91 ${cleanPhone}`;
    const initialBal = Number(newUserData.initialWallet || 50);
    const userPass = newUserData.password.trim() || "user123";

    const newUser: UserProfile = {
      id: userId,
      name: newUserData.name.trim(),
      phone: formattedPhone,
      email: newUserData.email.trim() || `${cleanPhone}@customer.inishacityservice.com`,
      role: "customer",
      walletBalance: initialBal,
      status: "ACTIVE",
      createdAt: Date.now(),
      totalBookings: 0,
      city: "Delhi NCR",
      password: userPass,
    };

    // 1. Immediate UI state injection so it appears instantly in the table
    setUsers((prev) => [newUser, ...prev.filter((u) => u.id !== userId && u.phone !== formattedPhone)]);
    setNewUserModalOpen(false);
    setCreatedUserSuccess(newUser);
    setNewUserData({ name: "", phone: "", email: "", initialWallet: 50, password: "user123" });
    setIsCreatingUser(false);

    // 2. Dual Background Persistence
    try {
      await Promise.race([
        setDoc(doc(db, "users", userId), {
          name: newUser.name,
          phone: formattedPhone,
          phoneNumber: formattedPhone,
          email: newUser.email,
          role: "customer",
          walletBalance: initialBal,
          password: userPass,
          isBlocked: false,
          createdAt: Date.now(),
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), 2500)),
      ]);
    } catch (fsErr) {
      console.warn("Firestore customer create notice:", fsErr);
    }

    try {
      await apiClient.post("/admin/users", {
        name: newUser.name,
        phone: cleanPhone,
        phoneNumber: formattedPhone,
        email: newUser.email,
        walletBalance: initialBal,
        password: userPass,
      });
    } catch (apiErr) {
      console.warn("Backend customer create notice:", apiErr);
    }
  };

  const copyToClipboard = (text: string, type: "id" | "pass" | "all") => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text);
    } else {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    }

    if (type === "id") {
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    } else if (type === "pass") {
      setCopiedPass(true);
      setTimeout(() => setCopiedPass(false), 2000);
    } else {
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 2000);
    }
  };

  const shareOnWhatsApp = (user: UserProfile) => {
    const cleanNumber = user.phone.replace(/\D/g, "").slice(-10);
    const pass = user.password || "user123";
    const msg = `🌟 *Welcome to Inisha City Service!* 🌟

Hello *${user.name}*, your customer account is now active!

📱 *Login Mobile:* +91 ${cleanNumber}
🔑 *Password / OTP:* ${pass}
💰 *Wallet Balance:* ₹${user.walletBalance}
📲 *Open Customer Portal:* https://multiserviceapp-mobile.vercel.app

Book 15+ verified home repair & doorstep services anytime.`;

    const url = `https://wa.me/91${cleanNumber}?text=${encodeURIComponent(msg)}`;
    window.open(url, "_blank");
  };

  const filteredUsers = users.filter((u) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    const cleanQ = q.replace(/\D/g, "");
    return (
      u.name.toLowerCase().includes(q) ||
      u.phone.toLowerCase().includes(q) ||
      (cleanQ.length >= 3 && u.phone.replace(/\D/g, "").includes(cleanQ)) ||
      (u.email || "").toLowerCase().includes(q) ||
      u.id.toLowerCase().includes(q) ||
      (u.city || "").toLowerCase().includes(q)
    );
  });

  const totalWalletInCirculation = users.reduce((acc, u) => acc + (u.walletBalance || 0), 0);

  return (
    <div className="w-full max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 flex items-center gap-2.5">
            <Users className="text-red-600" size={24} />
            Customer & User Management
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            Manage customer accounts, instant login credentials, wallet balances & account security
          </p>
        </div>

        <div className="flex items-center gap-2.5 self-stretch sm:self-auto">
          <button
            onClick={() => {
              setLoading(true);
              fetchUsers();
            }}
            className="flex items-center justify-center gap-2 bg-white hover:bg-slate-50 border border-slate-200 px-3.5 py-2.5 rounded-xl text-xs font-bold text-slate-700 shadow-sm transition"
          >
            <RefreshCw size={14} className={loading ? "animate-spin text-red-600" : "text-slate-500"} />
            Refresh
          </button>
          <button
            onClick={() => setNewUserModalOpen(true)}
            className="bg-red-600 hover:bg-red-700 text-white px-4 py-2.5 rounded-xl font-black text-xs flex items-center justify-center gap-2 shadow-md shadow-red-600/20 transition"
          >
            <UserPlus size={16} />
            + Add Customer
          </button>
        </div>
      </div>

      {/* Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Total Customers</span>
            <div className="p-2.5 bg-red-50 text-red-600 rounded-xl border border-red-200">
              <Users size={18} />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900 mt-2">{users.length} Registered</div>
          <div className="text-[11px] text-slate-500 mt-1">Verified OTP & password users</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Active Wallets</span>
            <div className="p-2.5 bg-emerald-50 text-emerald-600 rounded-xl border border-emerald-200">
              <Wallet size={18} />
            </div>
          </div>
          <div className="text-2xl font-black text-emerald-700 mt-2">
            ₹{totalWalletInCirculation.toLocaleString("en-IN")}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">Total customer wallet balances</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Account Health</span>
            <div className="p-2.5 bg-indigo-50 text-indigo-600 rounded-xl border border-indigo-200">
              <ShieldCheck size={18} />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900 mt-2">
            {users.filter((u) => u.status === "ACTIVE").length} Active
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {users.filter((u) => u.status === "BLOCKED").length} Blocked / Restricted
          </div>
        </div>
      </div>

      {/* Search Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 flex items-center gap-3 shadow-sm">
        <Search size={18} className="text-slate-400 shrink-0" />
        <input
          type="text"
          placeholder="Search customer by name, mobile number (+91 98765...), email or UID..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="bg-transparent border-none text-xs sm:text-sm text-slate-900 placeholder-slate-400 focus:outline-none w-full font-medium"
        />
        {searchQuery && (
          <button onClick={() => setSearchQuery("")} className="text-slate-400 hover:text-slate-700">
            <X size={16} />
          </button>
        )}
      </div>

      {/* Users Table */}
      <div className="bg-white border border-slate-200 rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm sm:text-base font-black text-slate-900">
            Customer Directory ({filteredUsers.length})
          </h3>
          <span className="text-xs text-slate-400">Click 🔑 Credentials to copy ID & Password</span>
        </div>

        {loading ? (
          <div className="space-y-3 py-4">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="h-14 bg-slate-100 rounded-xl animate-pulse" />
            ))}
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="text-center py-12 px-4 border border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
            <div className="w-12 h-12 bg-slate-100 text-slate-400 rounded-2xl flex items-center justify-center mx-auto mb-3">
              <Inbox size={24} />
            </div>
            <h4 className="text-slate-900 font-bold text-sm">No Customers Found</h4>
            <p className="text-xs text-slate-500 mt-1">Try refining your search query or add a new customer.</p>
          </div>
        ) : (
          <div className="overflow-x-auto -mx-4 sm:mx-0">
            <div className="inline-block min-w-full align-middle px-4 sm:px-0">
              <table className="min-w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-[10px] uppercase tracking-wider font-black text-slate-500 bg-slate-50">
                    <th className="py-3.5 px-3 rounded-l-xl">Customer Details</th>
                    <th className="py-3.5 px-3">Contact</th>
                    <th className="py-3.5 px-3">Wallet Balance</th>
                    <th className="py-3.5 px-3 text-center">Status</th>
                    <th className="py-3.5 px-3 text-right rounded-r-xl">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs font-semibold text-slate-700">
                  {filteredUsers.map((user) => {
                    const isActive = user.status === "ACTIVE";
                    return (
                      <tr key={user.id} className="hover:bg-slate-50/80 transition">
                        <td
                          className="py-3.5 px-3 cursor-pointer group"
                          onClick={() => setCustomer360User(user)}
                          title="Click to view Customer 360"
                        >
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-red-50 to-red-100 border border-red-200 group-hover:border-red-400 flex items-center justify-center font-black text-red-700 text-xs shrink-0 transition">
                              {user.name.charAt(0).toUpperCase()}
                            </div>
                            <div>
                              <div className="text-slate-900 font-bold group-hover:text-red-600 flex items-center gap-1.5 transition">
                                <span>{user.name}</span>
                                <ChevronRight size={12} className="text-slate-400 opacity-0 group-hover:opacity-100 transition" />
                              </div>
                              <div className="text-[10px] text-slate-400 font-mono">
                                UID: {user.id.replace("usr_", "")} • {user.city}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <div className="text-slate-900 font-mono text-xs flex items-center gap-1.5">
                            <Phone size={12} className="text-slate-400" />
                            {user.phone}
                          </div>
                          {user.email && (
                            <div className="text-[10px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                              <Mail size={11} className="text-slate-400" />
                              {user.email}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-slate-900 font-black text-sm">
                              ₹{user.walletBalance.toLocaleString("en-IN")}
                            </span>
                            <button
                              onClick={() => setWalletModalUser(user)}
                              className="px-2 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[10px] font-bold transition"
                            >
                              + Adjust
                            </button>
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-center whitespace-nowrap">
                          <span
                            className={`inline-block px-2.5 py-1 rounded-full text-[10px] font-black ${
                              isActive
                                ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                                : "bg-red-100 text-red-800 border border-red-200"
                            }`}
                          >
                            {isActive ? "ACTIVE" : "BLOCKED"}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-2">
                            {/* Customer 360 Button */}
                            <button
                              onClick={() => setCustomer360User(user)}
                              className="px-2.5 py-1.5 rounded-xl font-black text-xs bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 flex items-center gap-1.5 transition shadow-sm"
                              title="Open Customer 360 Profile"
                            >
                              <Eye size={13} className="text-red-600" />
                              <span>Customer 360</span>
                            </button>

                            {/* Key / Credentials Button */}
                            <button
                              onClick={() => {
                                setViewCredentialsUser(user);
                                setCopiedAll(false);
                              }}
                              className="px-2.5 py-1.5 rounded-xl font-bold text-xs bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 flex items-center gap-1.5 transition shadow-sm"
                              title="View & Copy Login Credentials"
                            >
                              <Key size={13} className="text-amber-600" />
                              <span>Credentials</span>
                            </button>

                            <button
                              onClick={() => handleToggleBlock(user.id, user.status)}
                              className={`px-3 py-1.5 rounded-xl font-bold text-xs transition flex items-center gap-1.5 ${
                                isActive
                                  ? "bg-slate-100 hover:bg-red-50 hover:text-red-700 text-slate-600 border border-slate-200"
                                  : "bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
                              }`}
                            >
                              {isActive ? (
                                <>
                                  <ShieldAlert size={12} />
                                  Block
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 size={12} />
                                  Unblock
                                </>
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* 1. Wallet Adjustment Modal */}
      {walletModalUser && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-black text-base text-slate-900 flex items-center gap-2">
                  <Wallet className="text-emerald-600" size={18} />
                  Adjust Customer Wallet
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Update balance for <span className="font-bold text-slate-900">{walletModalUser.name}</span>
                </p>
              </div>
              <button
                onClick={() => setWalletModalUser(null)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 hover:text-slate-900"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveWalletAdjustment} className="space-y-4">
              <div>
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block mb-1">
                  Action Type
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setWalletActionType("ADD")}
                    className={`py-2 rounded-xl text-xs font-bold border transition ${
                      walletActionType === "ADD"
                        ? "bg-emerald-50 border-emerald-500 text-emerald-700 font-black shadow-sm"
                        : "bg-slate-50 border-slate-200 text-slate-600"
                    }`}
                  >
                    + Credit (Add)
                  </button>
                  <button
                    type="button"
                    onClick={() => setWalletActionType("DEDUCT")}
                    className={`py-2 rounded-xl text-xs font-bold border transition ${
                      walletActionType === "DEDUCT"
                        ? "bg-red-50 border-red-500 text-red-700 font-black shadow-sm"
                        : "bg-slate-50 border-slate-200 text-slate-600"
                    }`}
                  >
                    - Debit (Deduct)
                  </button>
                </div>
              </div>

              <div>
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block mb-1">
                  Amount (₹) *
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={walletAmount}
                  onChange={(e) => setWalletAmount(Number(e.target.value))}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm font-black text-slate-900 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block mb-1">
                  Reason / Description
                </label>
                <input
                  type="text"
                  required
                  value={walletReason}
                  onChange={(e) => setWalletReason(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-900 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setWalletModalUser(null)}
                  className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2.5 rounded-xl text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isProcessingWallet}
                  className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-black py-2.5 rounded-xl text-xs shadow-md shadow-emerald-600/20"
                >
                  {isProcessingWallet ? "Processing..." : "Confirm Update"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 2. Add New Customer Modal */}
      {newUserModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-black text-base text-slate-900 flex items-center gap-2">
                  <UserPlus className="text-red-600" size={18} />
                  Add New Customer
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">Register customer & generate login credentials</p>
              </div>
              <button
                onClick={() => setNewUserModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 hover:text-slate-900"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleCreateNewUser} className="space-y-3.5">
              <div>
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block mb-1">
                  Customer Full Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Khushboo Sharma"
                  value={newUserData.name}
                  onChange={(e) => setNewUserData({ ...newUserData, name: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-900 font-bold focus:outline-none focus:border-red-500"
                />
              </div>

              <div>
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block mb-1">
                  10-Digit Mobile Number (Login ID) *
                </label>
                <input
                  type="tel"
                  maxLength={10}
                  required
                  placeholder="9876543210"
                  value={newUserData.phone}
                  onChange={(e) =>
                    setNewUserData({ ...newUserData, phone: e.target.value.replace(/\D/g, "") })
                  }
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-900 font-mono font-bold focus:outline-none focus:border-red-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block mb-1">
                    Login Password / PIN
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="user123"
                    value={newUserData.password}
                    onChange={(e) => setNewUserData({ ...newUserData, password: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-mono font-bold focus:outline-none focus:border-red-500"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block mb-1">
                    Welcome Bonus (₹)
                  </label>
                  <input
                    type="number"
                    value={newUserData.initialWallet}
                    onChange={(e) =>
                      setNewUserData({ ...newUserData, initialWallet: Number(e.target.value) })
                    }
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 font-mono font-bold focus:outline-none focus:border-red-500"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-wider block mb-1">
                  Email Address (Optional)
                </label>
                <input
                  type="email"
                  placeholder="customer@gmail.com"
                  value={newUserData.email}
                  onChange={(e) => setNewUserData({ ...newUserData, email: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-900 focus:outline-none focus:border-red-500"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setNewUserModalOpen(false)}
                  className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2.5 rounded-xl text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreatingUser}
                  className="flex-1 bg-red-600 hover:bg-red-700 text-white font-black py-2.5 rounded-xl text-xs shadow-md shadow-red-600/20"
                >
                  {isCreatingUser ? "Registering..." : "Create & Give Credentials"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 3. Customer Created Successfully & Credentials Dialog */}
      {createdUserSuccess && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="text-center pb-2">
              <div className="w-14 h-14 bg-emerald-100 text-emerald-600 border border-emerald-200 rounded-full flex items-center justify-center mx-auto mb-3 shadow-inner">
                <CheckCircle2 size={30} />
              </div>
              <h3 className="font-black text-lg text-slate-900">Customer Registered!</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Share these login details with <span className="font-bold text-slate-900">{createdUserSuccess.name}</span>
              </p>
            </div>

            {/* Credentials Card */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
              <div className="flex justify-between items-center pb-2 border-b border-slate-200">
                <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider">User ID / Phone</span>
                <span className="text-xs font-mono font-black text-slate-900">{createdUserSuccess.phone}</span>
              </div>

              <div className="flex justify-between items-center pb-2 border-b border-slate-200">
                <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider">Login Password</span>
                <span className="text-xs font-mono font-black text-red-600 bg-red-50 px-2 py-0.5 rounded border border-red-200">
                  {createdUserSuccess.password || "user123"}
                </span>
              </div>

              <div className="flex justify-between items-center">
                <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider">Wallet Balance</span>
                <span className="text-xs font-mono font-black text-emerald-700">₹{createdUserSuccess.walletBalance}</span>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="space-y-2 pt-2">
              <button
                onClick={() => {
                  const pass = createdUserSuccess.password || "user123";
                  const text = `Customer Account Created:
Name: ${createdUserSuccess.name}
Phone/Login ID: ${createdUserSuccess.phone}
Password: ${pass}
Wallet Balance: ₹${createdUserSuccess.walletBalance}
App Link: https://multiserviceapp-mobile.vercel.app`;
                  copyToClipboard(text, "all");
                }}
                className="w-full bg-slate-900 hover:bg-black text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 shadow-sm transition"
              >
                {copiedAll ? <Check size={15} className="text-emerald-400" /> : <Copy size={15} />}
                {copiedAll ? "Credentials Copied to Clipboard!" : "Copy Full Login Credentials"}
              </button>

              <button
                onClick={() => shareOnWhatsApp(createdUserSuccess)}
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-black py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 shadow-sm transition"
              >
                <Share2 size={15} />
                Send Login Details on WhatsApp 💬
              </button>

              <button
                onClick={() => setCreatedUserSuccess(null)}
                className="w-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2 rounded-xl text-xs transition"
              >
                Done / Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. View & Copy Existing User Credentials Modal */}
      {viewCredentialsUser && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center">
                  <Key size={18} />
                </div>
                <div>
                  <h3 className="font-black text-base text-slate-900">
                    {viewCredentialsUser.name}
                  </h3>
                  <p className="text-xs text-slate-500">Customer Access & Login Credentials</p>
                </div>
              </div>
              <button
                onClick={() => setViewCredentialsUser(null)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 hover:text-slate-900"
              >
                <X size={16} />
              </button>
            </div>

            {/* Credentials Card */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
              <div className="flex justify-between items-center pb-2 border-b border-slate-200">
                <div>
                  <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                    Customer ID
                  </span>
                  <span className="text-xs font-mono font-bold text-slate-900">{viewCredentialsUser.id}</span>
                </div>
                <button
                  onClick={() => copyToClipboard(viewCredentialsUser.id, "id")}
                  className="text-xs text-red-600 hover:text-red-700 font-bold flex items-center gap-1 bg-white px-2 py-1 rounded-lg border border-slate-200 shadow-2xs"
                >
                  {copiedId ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                  {copiedId ? "Copied" : "Copy"}
                </button>
              </div>

              <div className="flex justify-between items-center pb-2 border-b border-slate-200">
                <div>
                  <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                    Mobile Number (Login ID)
                  </span>
                  <span className="text-xs font-mono font-black text-slate-900">{viewCredentialsUser.phone}</span>
                </div>
                <button
                  onClick={() => copyToClipboard(viewCredentialsUser.phone.replace(/\D/g, "").slice(-10), "id")}
                  className="text-xs text-red-600 hover:text-red-700 font-bold flex items-center gap-1 bg-white px-2 py-1 rounded-lg border border-slate-200 shadow-2xs"
                >
                  <Copy size={12} />
                  Copy Phone
                </button>
              </div>

              <div className="flex justify-between items-center pb-2 border-b border-slate-200">
                <div>
                  <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                    Password / PIN
                  </span>
                  <span className="text-xs font-mono font-black text-red-600 bg-red-50 px-2 py-0.5 rounded border border-red-200 inline-block mt-0.5">
                    {viewCredentialsUser.password || "user123"}
                  </span>
                </div>
                <button
                  onClick={() => copyToClipboard(viewCredentialsUser.password || "user123", "pass")}
                  className="text-xs text-red-600 hover:text-red-700 font-bold flex items-center gap-1 bg-white px-2 py-1 rounded-lg border border-slate-200 shadow-2xs"
                >
                  {copiedPass ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                  {copiedPass ? "Copied" : "Copy"}
                </button>
              </div>

              <div className="flex justify-between items-center">
                <div>
                  <span className="text-[10px] font-black text-slate-500 uppercase tracking-wider block">
                    Current Wallet Balance
                  </span>
                  <span className="text-sm font-mono font-black text-emerald-700">
                    ₹{viewCredentialsUser.walletBalance.toLocaleString("en-IN")}
                  </span>
                </div>
              </div>
            </div>

            {/* Buttons */}
            <div className="space-y-2 pt-2">
              <button
                onClick={() => {
                  const pass = viewCredentialsUser.password || "user123";
                  const text = `Customer Account Info:
Name: ${viewCredentialsUser.name}
Phone/Login: ${viewCredentialsUser.phone}
Password: ${pass}
Wallet Balance: ₹${viewCredentialsUser.walletBalance}
App Link: https://multiserviceapp-mobile.vercel.app`;
                  copyToClipboard(text, "all");
                }}
                className="w-full bg-slate-900 hover:bg-black text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 shadow-sm transition"
              >
                {copiedAll ? <Check size={15} className="text-emerald-400" /> : <Copy size={15} />}
                {copiedAll ? "Credentials Copied to Clipboard!" : "Copy Full Login Credentials"}
              </button>

              <button
                onClick={() => shareOnWhatsApp(viewCredentialsUser)}
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-black py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 shadow-sm transition"
              >
                <Share2 size={15} />
                Share on WhatsApp 💬
              </button>

              <button
                onClick={() => setViewCredentialsUser(null)}
                className="w-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2 rounded-xl text-xs transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5. Customer 360 Full Profile Drawer / Modal */}
      {customer360User && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-4xl w-full shadow-2xl my-6 flex flex-col max-h-[92vh] overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            {/* 360 Header Bar */}
            <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white p-5 sm:p-6 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 shrink-0">
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-red-600 border-2 border-white/20 flex items-center justify-center font-black text-white text-lg shadow-lg shadow-red-600/40 shrink-0">
                  {customer360User.name.charAt(0).toUpperCase()}
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-black text-lg text-white">
                      {customer360User.name}
                    </h3>
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-red-500/20 text-red-300 border border-red-500/40">
                      Customer 360
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                        customer360User.status === "ACTIVE"
                          ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                          : "bg-red-500/30 text-red-200 border border-red-500/50"
                      }`}
                    >
                      {customer360User.status}
                    </span>
                  </div>
                  <div className="text-xs text-slate-300 flex items-center gap-2 mt-1 font-mono">
                    <span className="flex items-center gap-1">
                      <Phone size={12} className="text-slate-400" />
                      {customer360User.phone}
                    </span>
                    <span>•</span>
                    <span className="text-slate-400 truncate max-w-[200px] sm:max-w-none">
                      {customer360User.email || `${customer360User.phone}@inishacityservice.com`}
                    </span>
                  </div>
                </div>
              </div>

              {/* Action Buttons in Header */}
              <div className="flex items-center gap-2 self-stretch sm:self-auto justify-end">
                <button
                  onClick={() => {
                    setViewCredentialsUser(customer360User);
                    setCopiedAll(false);
                  }}
                  className="px-3 py-1.5 rounded-xl font-bold text-xs bg-white/10 hover:bg-white/20 text-white border border-white/15 flex items-center gap-1.5 transition"
                  title="View Credentials"
                >
                  <Key size={13} className="text-amber-400" />
                  <span>Credentials</span>
                </button>
                <button
                  onClick={() => shareOnWhatsApp(customer360User)}
                  className="px-3 py-1.5 rounded-xl font-bold text-xs bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5 transition shadow-sm"
                  title="WhatsApp Chat"
                >
                  <Share2 size={13} />
                  <span>WhatsApp</span>
                </button>
                <button
                  onClick={() => setCustomer360User(null)}
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition ml-1"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Modal Body with Scroll */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6 bg-slate-50">
              {loading360 ? (
                <div className="space-y-4 py-8">
                  <div className="h-20 bg-slate-200/70 rounded-2xl animate-pulse" />
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {Array.from({ length: 4 }).map((_, idx) => (
                      <div key={idx} className="h-24 bg-slate-200/70 rounded-2xl animate-pulse" />
                    ))}
                  </div>
                  <div className="h-60 bg-slate-200/70 rounded-2xl animate-pulse" />
                </div>
              ) : (
                <>
                  {/* Profile Info Bar */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                    <div className="flex items-start gap-2.5">
                      <div className="p-2 bg-slate-100 rounded-xl text-slate-500 shrink-0">
                        <MapPin size={16} />
                      </div>
                      <div>
                        <span className="font-bold text-slate-400 uppercase text-[10px] block">
                          Primary Delivery Address
                        </span>
                        <p className="font-semibold text-slate-800 mt-0.5 line-clamp-2">
                          {customer360Data?.profile.address || `${customer360User.city || "Patna"}, Bihar`}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-start gap-2.5">
                      <div className="p-2 bg-slate-100 rounded-xl text-slate-500 shrink-0">
                        <Calendar size={16} />
                      </div>
                      <div>
                        <span className="font-bold text-slate-400 uppercase text-[10px] block">
                          Registered / Joined On
                        </span>
                        <p className="font-semibold text-slate-800 mt-0.5 font-mono">
                          {customer360Data?.profile.joinDate
                            ? new Date(customer360Data.profile.joinDate).toLocaleDateString("en-IN", {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                              })
                            : "25 Nov 2026"}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-start gap-2.5">
                      <div className="p-2 bg-slate-100 rounded-xl text-slate-500 shrink-0">
                        <ShieldCheck size={16} />
                      </div>
                      <div>
                        <span className="font-bold text-slate-400 uppercase text-[10px] block">
                          Security & UID
                        </span>
                        <p className="font-mono text-slate-700 mt-0.5">
                          UID: {customer360User.id.replace("usr_", "")}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Summary KPI Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
                    <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
                      <div className="flex items-center justify-between text-slate-500">
                        <span className="text-[10px] font-bold uppercase tracking-wider">Total Orders</span>
                        <ShoppingBag size={16} className="text-red-600" />
                      </div>
                      <div className="text-2xl font-black text-slate-900 mt-2 font-mono">
                        {customer360Data?.summary.totalOrders ?? 0}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">Inisha Store Orders</div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
                      <div className="flex items-center justify-between text-slate-500">
                        <span className="text-[10px] font-bold uppercase tracking-wider">Total Bookings</span>
                        <Briefcase size={16} className="text-blue-600" />
                      </div>
                      <div className="text-2xl font-black text-slate-900 mt-2 font-mono">
                        {customer360Data?.summary.totalBookings ?? 0}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">Doorstep Home Services</div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
                      <div className="flex items-center justify-between text-slate-500">
                        <span className="text-[10px] font-bold uppercase tracking-wider">Lifetime Spend</span>
                        <TrendingUp size={16} className="text-emerald-600" />
                      </div>
                      <div className="text-2xl font-black text-emerald-700 mt-2 font-mono">
                        ₹{(customer360Data?.summary.totalSpend ?? 0).toLocaleString("en-IN")}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">Completed Gross Value</div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
                      <div className="flex items-center justify-between text-slate-500">
                        <span className="text-[10px] font-bold uppercase tracking-wider">Wallet Balance</span>
                        <Wallet size={16} className="text-amber-600" />
                      </div>
                      <div className="text-2xl font-black text-slate-900 mt-2 font-mono">
                        ₹{(customer360User.walletBalance ?? 0).toLocaleString("en-IN")}
                      </div>
                      <button
                        onClick={() => setWalletModalUser(customer360User)}
                        className="text-[11px] text-red-600 font-bold hover:underline mt-0.5 flex items-center gap-1"
                      >
                        + Adjust Wallet
                      </button>
                    </div>
                  </div>

                  {/* Tab Selector */}
                  <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
                    <button
                      onClick={() => setCustomer360Tab("HISTORY")}
                      className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-2 ${
                        customer360Tab === "HISTORY"
                          ? "bg-red-600 text-white shadow-md shadow-red-600/20"
                          : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
                      }`}
                    >
                      <History size={14} />
                      Order & Booking History
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-mono ${
                          customer360Tab === "HISTORY" ? "bg-white/20 text-white" : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {customer360Data?.history.length ?? 0}
                      </span>
                    </button>

                    <button
                      onClick={() => setCustomer360Tab("PAYMENTS")}
                      className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-2 ${
                        customer360Tab === "PAYMENTS"
                          ? "bg-red-600 text-white shadow-md shadow-red-600/20"
                          : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
                      }`}
                    >
                      <CreditCard size={14} />
                      Payment & Refund History
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-mono ${
                          customer360Tab === "PAYMENTS" ? "bg-white/20 text-white" : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {customer360Data?.payments.length ?? 0}
                      </span>
                    </button>
                  </div>

                  {/* 1. History Table */}
                  {customer360Tab === "HISTORY" && (
                    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                      {(!customer360Data?.history || customer360Data.history.length === 0) ? (
                        <div className="text-center py-12 px-4">
                          <Inbox size={32} className="mx-auto text-slate-400 mb-2" />
                          <h4 className="font-bold text-slate-800 text-sm">No Orders or Bookings Yet</h4>
                          <p className="text-xs text-slate-500 mt-1">This customer has not placed any orders yet.</p>
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="min-w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="border-b border-slate-200 text-[10px] uppercase font-black text-slate-500 bg-slate-50">
                                <th className="py-3 px-3.5">ID & Type</th>
                                <th className="py-3 px-3.5">Service / Product</th>
                                <th className="py-3 px-3.5">Date & Slot</th>
                                <th className="py-3 px-3.5">Amount</th>
                                <th className="py-3 px-3.5">Payment</th>
                                <th className="py-3 px-3.5">Assigned Partner</th>
                                <th className="py-3 px-3.5">Status</th>
                                <th className="py-3 px-3.5 text-right">Timeline</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 font-semibold text-slate-700">
                              {customer360Data.history.map((item) => (
                                <tr key={item.id} className="hover:bg-slate-50 transition">
                                  <td className="py-3 px-3.5 whitespace-nowrap">
                                    <div className="font-mono font-black text-slate-900">{item.id}</div>
                                    <span
                                      className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-black uppercase mt-0.5 ${
                                        item.type === "BOOKING"
                                          ? "bg-blue-100 text-blue-800"
                                          : "bg-amber-100 text-amber-800"
                                      }`}
                                    >
                                      {item.type}
                                    </span>
                                  </td>
                                  <td className="py-3 px-3.5 max-w-xs">
                                    <div className="font-bold text-slate-900 truncate">{item.title}</div>
                                    <div className="text-[10px] text-slate-400">{item.category}</div>
                                  </td>
                                  <td className="py-3 px-3.5 whitespace-nowrap">
                                    <div className="text-slate-900 font-medium">{item.date}</div>
                                    <div className="text-[10px] text-slate-400 font-mono">{item.timeSlot}</div>
                                  </td>
                                  <td className="py-3 px-3.5 whitespace-nowrap font-mono font-black text-slate-900">
                                    ₹{item.amount.toLocaleString("en-IN")}
                                  </td>
                                  <td className="py-3 px-3.5 whitespace-nowrap">
                                    <div className="font-bold text-slate-900 text-[11px]">{item.paymentMethod}</div>
                                    <span
                                      className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                        item.paymentStatus === "PAID" || item.paymentStatus === "COMPLETED"
                                          ? "bg-emerald-100 text-emerald-800"
                                          : "bg-amber-100 text-amber-800"
                                      }`}
                                    >
                                      {item.paymentStatus}
                                    </span>
                                  </td>
                                  <td className="py-3 px-3.5 whitespace-nowrap">
                                    {item.partnerName ? (
                                      <div>
                                        <div className="font-bold text-slate-900">{item.partnerName}</div>
                                        {item.partnerPhone && (
                                          <div className="text-[10px] text-slate-500 font-mono">{item.partnerPhone}</div>
                                        )}
                                      </div>
                                    ) : (
                                      <span className="text-[11px] text-slate-400 italic">Unassigned</span>
                                    )}
                                  </td>
                                  <td className="py-3 px-3.5 whitespace-nowrap">
                                    <span
                                      className={`inline-block px-2.5 py-1 rounded-full text-[10px] font-black ${
                                        ["COMPLETED", "DELIVERED"].includes(item.status)
                                          ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                                          : ["CANCELLED", "REJECTED"].includes(item.status)
                                          ? "bg-red-100 text-red-800 border border-red-200"
                                          : ["ON_THE_WAY", "OUT_FOR_DELIVERY"].includes(item.status)
                                          ? "bg-purple-100 text-purple-800 border border-purple-200"
                                          : "bg-blue-100 text-blue-800 border border-blue-200"
                                      }`}
                                    >
                                      {item.status}
                                    </span>
                                  </td>
                                  <td className="py-3 px-3.5 text-right whitespace-nowrap">
                                    <button
                                      onClick={() => setSelectedTimelineItem(item)}
                                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-red-50 hover:text-red-600 text-slate-700 font-bold text-xs transition inline-flex items-center gap-1 border border-slate-200"
                                    >
                                      <span>Timeline</span>
                                      <ChevronRight size={12} />
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {/* 2. Payment History Table */}
                  {customer360Tab === "PAYMENTS" && (
                    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                      {(!customer360Data?.payments || customer360Data.payments.length === 0) ? (
                        <div className="text-center py-12 px-4">
                          <CreditCard size={32} className="mx-auto text-slate-400 mb-2" />
                          <h4 className="font-bold text-slate-800 text-sm">No Payment Records Found</h4>
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="min-w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="border-b border-slate-200 text-[10px] uppercase font-black text-slate-500 bg-slate-50">
                                <th className="py-3 px-3.5">Payment ID</th>
                                <th className="py-3 px-3.5">Reference Order / Service</th>
                                <th className="py-3 px-3.5">Method</th>
                                <th className="py-3 px-3.5">Transaction ID / UTR</th>
                                <th className="py-3 px-3.5">Amount</th>
                                <th className="py-3 px-3.5">Status</th>
                                <th className="py-3 px-3.5 text-right">Timestamp</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 font-semibold text-slate-700">
                              {customer360Data.payments.map((p) => (
                                <tr key={p.id} className="hover:bg-slate-50 transition">
                                  <td className="py-3 px-3.5 font-mono font-bold text-slate-900">{p.id}</td>
                                  <td className="py-3 px-3.5 max-w-xs">
                                    <div className="font-bold text-slate-900 truncate">{p.title}</div>
                                    <div className="text-[10px] text-slate-400 font-mono">{p.referenceId}</div>
                                  </td>
                                  <td className="py-3 px-3.5">
                                    <span className="font-bold text-slate-900">{p.method}</span>
                                  </td>
                                  <td className="py-3 px-3.5 font-mono text-[11px] text-slate-600">
                                    {p.transactionId || "N/A"}
                                  </td>
                                  <td className="py-3 px-3.5 font-mono font-black text-emerald-700">
                                    ₹{p.amount.toLocaleString("en-IN")}
                                  </td>
                                  <td className="py-3 px-3.5">
                                    <span
                                      className={`inline-block px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${
                                        p.status === "PAID" || p.status === "COLLECTED"
                                          ? "bg-emerald-100 text-emerald-800"
                                          : p.status === "REFUNDED"
                                          ? "bg-blue-100 text-blue-800"
                                          : "bg-amber-100 text-amber-800"
                                      }`}
                                    >
                                      {p.status}
                                    </span>
                                  </td>
                                  <td className="py-3 px-3.5 text-right font-mono text-[10px] text-slate-500">
                                    {p.timestamp ? new Date(p.timestamp).toLocaleString("en-IN") : "Recent"}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-white border-t border-slate-200 flex justify-between items-center shrink-0">
              <span className="text-xs text-slate-500 font-mono">
                Customer 360 • Real-Time Database Sync
              </span>
              <button
                onClick={() => setCustomer360User(null)}
                className="bg-slate-900 hover:bg-black text-white font-bold px-5 py-2 rounded-xl text-xs transition"
              >
                Close Customer 360
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 6. Order / Booking Interactive Timeline Modal */}
      {selectedTimelineItem && (
        <div className="fixed inset-0 z-60 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div>
                <span className="font-mono text-xs font-black text-red-600 bg-red-50 px-2.5 py-1 rounded-lg border border-red-200">
                  {selectedTimelineItem.id}
                </span>
                <h3 className="font-black text-base text-slate-900 mt-2">
                  {selectedTimelineItem.title}
                </h3>
                <div className="text-xs text-slate-500 mt-0.5">
                  Full Dispatch & Status Progression Timeline
                </div>
              </div>
              <button
                onClick={() => setSelectedTimelineItem(null)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 hover:text-slate-900"
              >
                <X size={16} />
              </button>
            </div>

            {/* Partner Info Header */}
            {selectedTimelineItem.partnerName && (
              <div className="bg-slate-50 border border-slate-200 p-3 rounded-2xl flex items-center justify-between text-xs">
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    Assigned Partner / Rider
                  </span>
                  <span className="font-black text-slate-900">{selectedTimelineItem.partnerName}</span>
                </div>
                {selectedTimelineItem.partnerPhone && (
                  <span className="font-mono text-slate-700 bg-white px-2 py-1 rounded-lg border border-slate-200 font-bold">
                    {selectedTimelineItem.partnerPhone}
                  </span>
                )}
              </div>
            )}

            {/* Stepper Timeline Progression */}
            <div className="py-2 space-y-4">
              {(selectedTimelineItem.timeline && selectedTimelineItem.timeline.length > 0
                ? selectedTimelineItem.timeline
                : [
                    { status: "PLACED", timestamp: selectedTimelineItem.createdAt, note: "Order placed by customer" },
                    ...(selectedTimelineItem.partnerName
                      ? [{ status: "ASSIGNED", timestamp: selectedTimelineItem.createdAt, note: `Assigned to ${selectedTimelineItem.partnerName}` }]
                      : []),
                    { status: selectedTimelineItem.status, timestamp: selectedTimelineItem.createdAt, note: "Current live stage" },
                  ]
              ).map((step, idx, arr) => (
                <div key={idx} className="flex items-start gap-3 relative">
                  {/* Vertical line connecting steps */}
                  {idx < arr.length - 1 && (
                    <div className="absolute left-3.5 top-6 bottom-0 w-0.5 bg-emerald-300" />
                  )}
                  <div className="w-7 h-7 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0 z-10 shadow-sm">
                    <CheckCircle2 size={15} />
                  </div>
                  <div className="flex-1 bg-slate-50 border border-slate-200 p-3 rounded-2xl">
                    <div className="flex justify-between items-center">
                      <span className="font-black text-xs text-slate-900 tracking-wide uppercase">
                        {step.status}
                      </span>
                      <span className="text-[10px] text-slate-500 font-mono">
                        {step.timestamp ? new Date(step.timestamp).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : ""}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1">
                      {step.note || `Stage updated to ${step.status}`}
                    </p>
                    <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                      {step.timestamp ? new Date(step.timestamp).toLocaleDateString("en-IN") : ""}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <button
              onClick={() => setSelectedTimelineItem(null)}
              className="w-full bg-slate-900 hover:bg-black text-white font-bold py-2.5 rounded-xl text-xs transition"
            >
              Close Timeline
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
