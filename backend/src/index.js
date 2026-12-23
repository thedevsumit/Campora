require("dotenv").config();
const express = require("express");
const connectDB = require("./lib/db");
const { authRoutes } = require("./routes/auth.route");
const clubRoutes = require("./routes/club.route");
const userRoutes = require("./routes/user.route");
const cookieParser = require("cookie-parser");
const cors = require("cors");
const passport = require("passport");
const { initializePassport } = require("./lib/passport");

const chatRouter = require("./routes/chatRequest.route");
const privateRouter = require("./routes/privateChat.route");

const { eventRoutes } = require("./routes/event.route");
const roleRouter = require("./routes/role.route");
const profileRouter = require("./routes/profile.route");
const resourceRouter = require("./routes/resource.route");
const bookingRouter = require("./routes/booking.route");
const notificationRouter = require("./routes/notification.route");
const analyticsRouter = require("./routes/analytics.route");
const chatRoomRouter = require("./routes/chatRoom.route");

const http = require("http");
const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");
const User = require("./models/user.model");
const isClubMember = require("./lib/isClubMember");
const protectRoute = require("./middleware/auth.middleware");
const adminRouter = require("./routes/admin.route");
const clubManageRoutes = require("./routes/club.manage.routes");
const { scheduleMidnightRender } = require("./lib/scheduler");


// Check online status for given user IDs


const isProd = process.env.NODE_ENV === "production";
const FRONTEND_URL = isProd
  ? (process.env.FRONTEND_URL_PRODUCTION || "https://campora-8kb0.onrender.com")
  : "http://localhost:5173";

const allowedOrigins = isProd ? [FRONTEND_URL] : ["http://localhost:5173", "http://localhost:5174", "http://127.0.0.1:5173", "http://127.0.0.1:5174"];
const app = express();
app.set("trust proxy", isProd ? 1 : false);
app.use(cookieParser());
app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  }),
);
app.use(express.json({ limit: "1mb" }));
app.disable("x-powered-by");
app.use((req, res, next) => {
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method) && req.headers.origin && !allowedOrigins.includes(req.headers.origin)) {
    return res.status(403).json({ message: "Origin not allowed" });
  }
  next();
});

initializePassport(passport);
app.use(passport.initialize());
app.post("/api/users/online-status", protectRoute, (req, res) => {
  const { userIds } = req.body;
  if (!Array.isArray(userIds) || userIds.length > 100 || userIds.some(id => typeof id !== "string"))
    return res.status(400).json({ message: "userIds array required" });
  const result = userIds.map((id) => ({
    userId: id,
    isOnline: onlineUsers.has(id) && onlineUsers.get(id).size > 0,
  }));
  res.json({ result });
});
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/chat", chatRouter);
app.use("/api/chats", privateRouter);
app.use("/api/clubs", clubRoutes);
app.use("/api/clubs", require("./routes/clubChat.route"));
app.use("/api/events", eventRoutes);
app.use("/api/roles", roleRouter);
app.use("/api/profiles", profileRouter);
app.use("/api/resources", resourceRouter);
app.use("/api/bookings", bookingRouter);
app.use("/api/notifications", notificationRouter);
app.use("/api/analytics", analyticsRouter);
app.use("/api/chatrooms", chatRoomRouter);
app.use("/api/admin", adminRouter);
app.use("/api/clubs", clubManageRoutes);
app.use("/api/feed", require("./routes/feed.route"));

// Error handling middleware
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status >= 400 && err.status < 500 ? err.status : err.name === "CastError" || err.name === "ValidationError" || err.name === "MulterError" ? 400 : 500;
  res.status(status).json({ message: status === 500 ? "Internal server error" : "Invalid request" });
});

app.get("/", (req, res) => { res.send({ msg: "Server is Live!" }); });
app.get("/api/health", (req, res) => {
  const ready = require("mongoose").connection.readyState === 1;
  res.status(ready ? 200 : 503).json({ status: ready ? "ok" : "unavailable" });
});

const server = http.createServer(app);
const io = new Server(server, {
  allowRequest: (req, callback) => callback(null, !req.headers.origin || allowedOrigins.includes(req.headers.origin)),
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST"],
    credentials: true,
  },
});

// Track online users: Map<userId, Set<socketId>>
const onlineUsers = new Map();

io.use(async (socket, next) => {
  try {
    const entry = (socket.handshake.headers.cookie || "")
      .split(";").map(value => value.trim()).find(value => value.startsWith("token="));
    const token = socket.handshake.auth?.token || (entry ? decodeURIComponent(entry.slice(6)) : null);
    if (!token || !process.env.JWT_SECRET) return next(new Error("Unauthorized"));
    const { userId } = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
    const user = await User.findById(userId).select("_id");
    if (!user) return next(new Error("Unauthorized"));
    socket.data.userId = user._id.toString();
    next();
  } catch {
    next(new Error("Unauthorized"));
  }
});

io.on("connection", (socket) => {
  const userId = socket.data.userId;
  socket.join(userId);
  socket.join("notifications_" + userId);
  if (!onlineUsers.has(userId)) onlineUsers.set(userId, new Set());
  onlineUsers.get(userId).add(socket.id);
  if (onlineUsers.get(userId).size === 1) io.emit("userStatus", { userId, status: "online" });

  socket.on("joinClub", async (clubId) => {
    try {
      if (await isClubMember(clubId, userId)) socket.join("club_" + clubId);
    } catch {}
  });
  socket.on("leaveClub", (clubId) => { socket.leave("club_" + clubId); });

  socket.on("disconnect", () => {
    const sockets = onlineUsers.get(userId);
    if (sockets) {
      sockets.delete(socket.id);
      if (sockets.size === 0) {
        onlineUsers.delete(userId);
        io.emit("userStatus", { userId, status: "offline" });
      }
    }
  });
});

app.set("io", io);

async function start() {
  if (!process.env.JWT_SECRET || !process.env.MONGO_DB) throw new Error("JWT_SECRET and MONGO_DB are required");
  await connectDB();
  server.listen(process.env.PORT || 5000, "0.0.0.0", () => scheduleMidnightRender(io));
}
if (require.main === module) start().catch(err => { console.error("Startup failed:", err.message); process.exitCode = 1; });
module.exports = { app, server, io, onlineUsers, start };
