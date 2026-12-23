import { io } from "socket.io-client";

const socketURL = import.meta.env.VITE_API_URL?.replace("/api", "") || "http://localhost:5000";

export const socket = io(socketURL, {
  autoConnect: false,
  withCredentials: true,
  auth: callback => callback({ token: localStorage.getItem("campora_token") }),
});
