const express = require("express");
const { protectIdentity } = require("../middleware/auth.middleware");
const Notification = require("../models/notification.model");

const router = express.Router();

// Get user's notifications
router.get("/", protectIdentity, async (req, res) => {
  try {
    const { unreadOnly } = req.query;
    const page = Math.max(1, Math.min(10000, Number.parseInt(req.query.page, 10) || 1));
    const limit = Math.max(1, Math.min(100, Number.parseInt(req.query.limit, 10) || 20));
    const filter = { recipient: req.user._id };
    if (unreadOnly === "true") filter.isRead = false;
    // The history page and its exact count are independent. Run both in
    // parallel rather than paying for a second serial database round trip.
    // Lean keeps read-only results as plain objects, avoiding hydration costs.
    const [notifications, total] = await Promise.all([
      Notification.find(filter)
        .populate("sender", "fullName profilePic")
        .populate("relatedClub", "clubName")
        .populate("relatedEvent", "title")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean()
        .exec(),
      Notification.countDocuments(filter).exec(),
    ]);
    // Preserve schema default values for old rows written before a field
    // existed. The hydrated implementation supplied these defaults as well.
    for (const notification of notifications) {
      Notification.applyDefaults(notification);
      if (notification.sender && notification.sender.profilePic === undefined) {
        notification.sender.profilePic = "";
      }
    }
    return res.status(200).json({ notifications, total, page, pages: Math.ceil(total / limit) });
  } catch (error) {
    console.error("getNotifications error:", error);
    return res.status(500).json({ message: "Server error" });
  }
});

// Get unread count
router.get("/unread-count", protectIdentity, async (req, res) => {
  try {
    const count = await Notification.countDocuments({ recipient: req.user._id, isRead: false });
    return res.status(200).json({ count });
  } catch (error) {
    console.error("getUnreadCount error:", error);
    return res.status(500).json({ message: "Server error" });
  }
});

// Mark as read
router.put("/:notifId/read", protectIdentity, async (req, res) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.notifId, recipient: req.user._id },
      { isRead: true, readAt: new Date() },
      { new: true }
    );
    if (!notification) return res.status(404).json({ message: "Notification not found" });
    return res.status(200).json({ message: "Marked as read", notification });
  } catch (error) {
    console.error("markAsRead error:", error);
    return res.status(500).json({ message: "Server error" });
  }
});

// Mark all as read
router.put("/read-all", protectIdentity, async (req, res) => {
  try {
    await Notification.updateMany(
      { recipient: req.user._id, isRead: false },
      { isRead: true, readAt: new Date() }
    );
    return res.status(200).json({ message: "All notifications marked as read" });
  } catch (error) {
    console.error("markAllAsRead error:", error);
    return res.status(500).json({ message: "Server error" });
  }
});

// Clear all notifications - MUST come before /:notifId route
router.delete("/clear-all", protectIdentity, async (req, res) => {
  try {
    const result = await Notification.deleteMany({ recipient: req.user._id });
    console.log(`Cleared ${result.deletedCount} notifications for user ${req.user._id}`);
    return res.status(200).json({
      message: "All notifications cleared",
      deletedCount: result.deletedCount
    });
  } catch (error) {
    console.error("clearAllNotifications error:", error);
    return res.status(500).json({ message: "Server error" });
  }
});

// Delete single notification - MUST come after /clear-all
router.delete("/:notifId", protectIdentity, async (req, res) => {
  try {
    const notification = await Notification.findOneAndDelete({ _id: req.params.notifId, recipient: req.user._id });
    if (!notification) return res.status(404).json({ message: "Notification not found" });
    return res.status(200).json({ message: "Notification deleted" });
  } catch (error) {
    console.error("deleteNotification error:", error);
    return res.status(500).json({ message: "Server error" });
  }
});

// Notifications are emitted by trusted server-side workflows only.
module.exports = router;
