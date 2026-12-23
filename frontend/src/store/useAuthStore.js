import { create } from "zustand";
import { axiosInstance } from "../lib/axios";
import { toast } from "react-toastify";
import { socket } from "../lib/socket";
import { useNotificationStore } from "./useNotificationStore";
import playBellSound from "../lib/notificationSound";

const TOKEN_KEY = "campora_token";

export const userAuthStore = create((set, get) => ({
  authUser: null,
  isSigningUp: false,
  isLoggingIn: false,
  isUpdatingProfile: false,
  isCheckingAuth: true,

  /* ================= SOCKET HELPERS ================= */
  connectSocket: () => {
    const { authUser } = get();
    if (!authUser?._id) return;

    if (socket.connected) {
      return;
    }

    // Register global listeners once; page listeners are managed by their own effects.
    if (get().socketListenersReady) { socket.connect(); return; }
    set({ socketListenersReady: true });

    socket.on("receiveNotification", (notification) => {
      const { isBellOpen, addNotification } = useNotificationStore.getState();
      addNotification(notification);
      if (!isBellOpen) playBellSound();
    });

    socket.on("connect", () => {
      useNotificationStore.getState().fetchUnreadCount();
    });
    socket.connect();

    console.log("🟢 Socket connected & joined:", authUser._id);
  },

  disconnectSocket: () => {
    socket.disconnect();
  },

  /* ================= AUTH ================= */
  checkAuth: async () => {
    set({ isCheckingAuth: true });
    try {
      // Set Authorization header from localStorage as default for all requests
      const storedToken = localStorage.getItem(TOKEN_KEY);
      if (storedToken) {
        axiosInstance.defaults.headers.common.Authorization = `Bearer ${storedToken}`;
      }

      const resp = await axiosInstance.get("/auth/check");
      set({ authUser: resp.data });
      get().connectSocket();
    } catch (error) {
      if (error.response?.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        delete axiosInstance.defaults.headers.common.Authorization;
        get().disconnectSocket();
        set({ authUser: null });
      }
    } finally {
      set({ isCheckingAuth: false });
    }
  },

  loginAuth: async (data) => {
    set({ isLoggingIn: true });
    try {
      const resp = await axiosInstance.post("/auth/login", data);
      const { token, ...userData } = resp.data;
      if (token) {
        localStorage.setItem(TOKEN_KEY, token);
        axiosInstance.defaults.headers.common.Authorization = `Bearer ${token}`;
      }
      set({ authUser: userData });
      toast.success("Logged in successfully!");
      get().connectSocket();
    } catch (error) {
      const msg = error.response?.data?.msg || "Login failed";
      toast.error(msg);
    } finally {
      set({ isLoggingIn: false });
    }
  },

  signupAuth: async (data) => {
    set({ isSigningUp: true });
    try {
      const resp = await axiosInstance.post("/auth/signup", data);
      const { token, ...userData } = resp.data;
      if (token) {
        localStorage.setItem(TOKEN_KEY, token);
        axiosInstance.defaults.headers.common.Authorization = `Bearer ${token}`;
      }
      set({ authUser: userData });
      toast.success("Account created successfully!");
      get().connectSocket();
      return true;
    } catch (error) {
      const msg = error.response?.data?.msg || "Signup failed";
      toast.error(msg);
      return false;
    } finally {
      set({ isSigningUp: false });
    }
  },

  logout: async () => {
    try {
      await axiosInstance.post("/auth/logout");
    } catch (error) {
      // Ignore logout errors
    } finally {
      localStorage.removeItem(TOKEN_KEY);
      delete axiosInstance.defaults.headers.common.Authorization;
      get().disconnectSocket();
      useNotificationStore.setState({ notifications: [], unreadCount: 0, total: 0, currentPage: 1, lastClearedAt: null, isBellOpen: false });
      set({ authUser: null });
      toast.success("Logged out successfully!");
    }
  },

  /* ================= PROFILE ================= */
  updateProfile: async (data) => {
    try {
      const formData = new FormData();
      Object.keys(data).forEach((key) => {
        if (data[key]) formData.append(key, data[key]);
      });

      const res = await axiosInstance.patch("/users/me", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });

      set({ authUser: res.data.user });
      toast.success("Profile updated");
    } catch (err) {
      console.error(err);
      toast.error("Failed to update profile");
    }
  },
}));
