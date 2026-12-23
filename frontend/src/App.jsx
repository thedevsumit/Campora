import { useEffect, lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

import "./App.css";
import { userAuthStore } from "./store/useAuthStore";
import SignUpPage from "./components/SignUp";
import { ToastContainer } from "react-toastify";
const HomePage = lazy(() => import("./components/HomePage"));
import LoginPage from "./components/LoginPage";
import ForgotPassword from "./components/ForgotPassword";
const ClubsPage = lazy(() => import("./components/ClubPage"));
const ClubDetailsPage = lazy(() => import("./components/ClubDetailsPage"));
const ProfilePage = lazy(() => import("./components/Profile"));
const UserProfilePage = lazy(() => import("./components/UserProfilePage"));
const ChatRequestsPage = lazy(() => import("./pages/ChatRequestsPage"));
const ChatInboxPage = lazy(() => import("./pages/ChatInboxPage"));
const PrivateChatPage = lazy(() => import("./pages/PrivateChatPage"));
const ClubAdminDashboard = lazy(() => import("./components/ClubAdminDashboard"));
const ClubGroupChatPage = lazy(() => import("./pages/ClubGroupChatPage"));
const EventsPage = lazy(() => import("./components/EventsPage"));
const CreateClubPage = lazy(() => import("./components/CreateClubPage"));
const AdminDashboard = lazy(() => import("./pages/AdminDashboard"));
const AnalyticsDashboard = lazy(() => import("./pages/AnalyticsDashboard"));
const ResourceBookingPage = lazy(() => import("./pages/ResourceBookingPage"));
const NotificationsPage = lazy(() => import("./pages/NotificationsPage"));
const FeedPage = lazy(() => import("./pages/FeedPage"));
import NotFoundPage from "./components/NotFoundPage";


function App() {
  const { checkAuth, authUser, isCheckingAuth } = userAuthStore();

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  if (isCheckingAuth && !authUser) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 dark:bg-slate-900">
        <div className="w-12 h-12 border-4 border-indigo-200 border-t-indigo-600 rounded-full animate-spin" />
        <p className="mt-4 text-gray-600 dark:text-gray-400 font-medium">Loading Campora...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-slate-900 text-gray-900 dark:text-gray-100 transition-colors duration-300">
      <BrowserRouter>
        <ToastContainer position="top-right" autoClose={3000} />
        <Suspense fallback={<div className="min-h-screen grid place-items-center">Loading page…</div>}>
        <Routes>
          <Route
            path="/home"
            element={authUser ? <HomePage /> : <Navigate to="/login" />}
          />
          <Route
            path="/"
            element={authUser ? <HomePage /> : <Navigate to="/signup" />}
          />
          <Route
            path="/events"
            element={authUser ? <EventsPage /> : <Navigate to="/login" />}
          />
          <Route
            path="/login"
            element={!authUser ? <LoginPage /> : <Navigate to="/" />}
          />
          <Route
            path="/signup"
            element={!authUser ? <SignUpPage /> : <Navigate to="/" />}
          />
          <Route
            path="/forgot-password"
            element={!authUser ? <ForgotPassword /> : <Navigate to="/" />}
          />
          <Route
            path="/clubs"
            element={authUser ? <ClubsPage /> : <Navigate to="/login" />}
          />
          <Route
            path="/create-club"
            element={authUser ? <CreateClubPage /> : <Navigate to="/login" />}
          />
          <Route
            path="/clubs/:clubId/admin"
            element={
              authUser ? <ClubAdminDashboard /> : <Navigate to="/login" />
            }
          />
          <Route
            path="/profile"
            element={authUser ? <ProfilePage /> : <Navigate to="/login" />}
          />
          <Route
            path="/clubs/:clubId"
            element={authUser ? <ClubDetailsPage /> : <Navigate to="/login" />}
          />
          <Route
            path="/profile/:userId"
            element={authUser ? <UserProfilePage /> : <Navigate to="/login" />}
          />
          <Route
            path="/chat/requests"
            element={authUser ? <ChatRequestsPage /> : <Navigate to="/login" />}
          />
          <Route
            path="/chat"
            element={authUser ? <ChatInboxPage /> : <Navigate to="/login" />}
          />
          <Route
            path="/chat/:userId"
            element={authUser ? <PrivateChatPage /> : <Navigate to="/login" />}
          />
          <Route
            path="/clubs/:clubId/chat"
            element={authUser ? <ClubGroupChatPage /> : <Navigate to="/login" />}
          />
          <Route
            path="/admin/dashboard"
            element={
              authUser?.role === "superAdmin" ? (
                <AdminDashboard />
              ) : (
                <Navigate to="/" />
              )
            }
          />
          <Route
            path="/analytics"
            element={
              authUser?.role === "superAdmin" || authUser?.userRole === "admin" ? (
                <AnalyticsDashboard />
              ) : (
                <Navigate to="/" />
              )
            }
          />
          <Route
            path="/resources"
            element={authUser ? <ResourceBookingPage /> : <Navigate to="/login" />}
          />
          <Route
            path="/notifications"
            element={authUser ? <NotificationsPage /> : <Navigate to="/login" />}
          />
          <Route
            path="/feed"
            element={authUser ? <FeedPage /> : <Navigate to="/login" />}
          />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
        </Suspense>
      </BrowserRouter>
    </div>
  );
}

export default App;
