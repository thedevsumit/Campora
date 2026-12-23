import { create } from "zustand";
import { axiosInstance } from "../lib/axios";
import { socket } from "../lib/socket";
import { userAuthStore } from "./useAuthStore";
import { toast } from "react-toastify";
const rejoin = () => { const clubId = useClubChatStore.getState().activeClubId; if (clubId) socket.emit("joinClub", clubId); };

export const useClubChatStore = create((set, get) => ({
  activeClubId: null,
  messages: [],
  loading: false,

  /* ================= SET ACTIVE CLUB ================= */
  setActiveClub: (clubId) => {
    const prevClub = get().activeClubId;

    if (prevClub) {
      socket.emit("leaveClub", prevClub);
    }

    socket.emit("joinClub", clubId);

    set({ activeClubId: clubId, messages: [] });
    socket.off("connect", rejoin);
    socket.on("connect", rejoin);
  },

  /* ================= FETCH MESSAGES ================= */
  fetchMessages: async (clubId) => {
    set({ loading: true });

    try {
      const res = await axiosInstance.get(`/clubs/${clubId}/messages`);

      if (get().activeClubId === clubId) set(state => ({
        messages: [...new Map([...(res.data.messages ?? []), ...state.messages].map(msg => [msg._id, msg])).values()], loading: false,
      }));
    } catch (err) {
      console.error("❌ fetch club messages error", err);
      set({ loading: false });
    }
  },

  /* ================= SEND MESSAGE ================= */
  sendMessage: async (content) => {
    if (!content.trim()) return;

    const { activeClubId } = get();
    const { authUser } = userAuthStore.getState();

    if (!activeClubId) return;

    const tempId = `temp-${crypto.randomUUID()}`;

    // optimistic message
    const tempMessage = {
      _id: tempId,
      club: activeClubId,
      sender: {
        _id: authUser._id,
        fullName: authUser.fullName,
        profilePic: authUser.profilePic,
      },
      content,
      createdAt: new Date(),
    };

    set((state) => ({
      messages: [...state.messages, tempMessage],
    }));

    try {
      const { data } = await axiosInstance.post(`/clubs/${activeClubId}/messages`, { content });
      if (get().activeClubId === activeClubId) set(state => ({ messages: [...state.messages.filter(m => m._id !== tempId && m._id !== data.message._id), data.message] }));
    } catch (err) {
      if (get().activeClubId === activeClubId) set(state => ({messages: state.messages.filter(m => m._id !== tempId)}));
      toast.error(err.response?.data?.message || "Message failed to send");
    }
  },

  /* ================= SOCKET LISTENER ================= */
  listenToClubMessages: () => {
    socket.off("receiveClubMessage");

    socket.on("receiveClubMessage", (message) => {
      const { activeClubId } = get();

      // normalize clubId comparison
      const msgClubId =
        typeof message.club === "object"
          ? message.club._id?.toString()
          : message.club?.toString();

      if (msgClubId !== activeClubId) return;

      set((state) => {
        // prevent duplicates
        if (state.messages.some((m) => m._id === message._id)) {
          return state;
        }

        return { messages: [...state.messages, message] };
      });
    });
  },

  /* ================= CLEANUP ================= */
  clearClubChat: () => {
    const clubId = get().activeClubId;
    if (clubId) {
      socket.emit("leaveClub", clubId);
    }

    socket.off("connect", rejoin);
    socket.off("receiveClubMessage");
    set({
      activeClubId: null,
      messages: [],
    });
  },
}));
