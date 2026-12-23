import axios from "axios";

const baseURL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

export const axiosInstance = axios.create({
  baseURL,
  withCredentials: true,
});

// Attach token from localStorage to every request as fallback
axiosInstance.interceptors.request.use((config) => {
  const token = localStorage.getItem("campora_token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

