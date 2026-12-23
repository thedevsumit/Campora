import { create } from "zustand";
import { axiosInstance } from "../lib/axios";
import { toast } from "react-toastify";
import { socket } from "../lib/socket";
import { useNotificationStore } from "./useNotificationStore";
import playBellSound from "../lib/notificationSound";
import { consumeGoogleCallback } from "../lib/googleOAuth";

const TOKEN_KEY = "campora_token";
let authCheckPromise = null;

function storeSession({ token, ...userData }) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
    axiosInstance.defaults.headers.common.Authorization = `Bearer ${token}`;
  }
  return userData;
}

export const userAuthStore = create((set, get) => ({
  authUser: null,
  isSigningUp: false,
  isLoggingIn: false,
  isUpdatingProfile: false,
  isCheckingAuth: true,
  pendingGoogleLink: null,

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
  checkAuth: () => {
    // React StrictMode may mount twice; share the same in-flight check so
    // the OAuth exchange consumes the callback code exactly once.
    if (authCheckPromise) return authCheckPromise;
    set({ isCheckingAuth: true });
    authCheckPromise = (async () => {
      try {
        const callback = consumeGoogleCallback();
        if (callback) {
          try {
            if (callback.error) throw new Error("Invalid OAuth callback");
            if (callback.link) {
              localStorage.removeItem(TOKEN_KEY);
              delete axiosInstance.defaults.headers.common.Authorization;
              get().disconnectSocket();
              set({ authUser: null, pendingGoogleLink: { code: callback.code, verifier: callback.verifier } });
              return;
            }
            const { data } = await axiosInstance.post("/auth/google/exchange", callback);
            if (!data.token || !data._id) throw new Error("Invalid OAuth response");
            get().disconnectSocket();
            set({ authUser: storeSession(data) });
            get().connectSocket();
            toast.success("Signed in with Google!");
            return;
          } catch {
            toast.error("Google sign-in could not be completed. Please try again.");
          }
        }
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
    })().finally(() => { authCheckPromise = null; });
    return authCheckPromise;
  },

  cancelGoogleLink: () => set({ pendingGoogleLink: null }),

  linkGoogleAccount: async (password) => {
    const pending = get().pendingGoogleLink;
    if (!pending || get().isLoggingIn || !password) return;
    set({ isLoggingIn: true });
    try {
      const { data } = await axiosInstance.post("/auth/google/exchange", { ...pending, password });
      if (!data.token || !data._id) throw new Error("Invalid OAuth response");
      get().disconnectSocket();
      set({ authUser: storeSession(data) });
      get().connectSocket();
      toast.success("Google account linked. Signed in successfully!");
    } catch {
      toast.error("Unable to link Google. Start Google sign-in again and confirm your Campora password.");
    } finally {
      set({ isLoggingIn: false, pendingGoogleLink: null });
    }
  },

  loginAuth: async (data) => {
    set({ isLoggingIn: true });
    try {
      const resp = await axiosInstance.post("/auth/login", data);
      set({ authUser: storeSession(resp.data) });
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
      set({ authUser: storeSession(resp.data) });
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
    } catch {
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
