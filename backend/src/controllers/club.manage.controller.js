const Club = require("../models/club.model");
const User = require("../models/user.model");

// ✅ 1️⃣ Add Member (Admin + Moderator)
exports.addMember = async (req, res) => {
  try {
    const { userId, role } = req.body;
    const club = req.club;
    if (!["admin", "moderator", "member"].includes(role || "member")) return res.status(400).json({ message: "Invalid role" });
    if (req.clubRole !== "admin" && role && role !== "member") return res.status(403).json({ message: "Only admins may assign elevated roles" });
    if (!await User.exists({ _id: userId })) return res.status(404).json({ message: "User not found" });

    const alreadyMember = club.members.find(
      (m) => m.user.toString() === userId,
    );

    if (alreadyMember) {
      return res.status(400).json({
        message: "User is already a member",
      });
    }

    club.members.push({
      user: userId,
      role: role || "member",
    });

    await club.save();
    await User.updateOne({ _id: userId }, { $addToSet: { joinedClubs: club._id } });

    res.status(200).json({
      message: "Member added successfully",
    });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

// ✅ 2️⃣ Remove Member (Kick)
exports.removeMember = async (req, res) => {
  try {
    const { userId } = req.body;
    const club = req.club;

    const targetMember = club.members.find((m) => m.user.toString() === userId);

    if (!targetMember) {
      return res.status(404).json({
        message: "Member not found",
      });
    }

    if (club.createdBy.toString() === userId || (req.clubRole !== "admin" && targetMember.role !== "member")) return res.status(403).json({ message: "Cannot remove this member" });
    // Prevent moderator from removing admin
    if (targetMember.role === "admin" && req.user._id.toString() !== userId) {
      return res.status(403).json({
        message: "Cannot remove admin",
      });
    }

    club.members = club.members.filter((m) => m.user.toString() !== userId);

    await club.save();
    await User.updateOne({ _id: userId }, { $pull: { joinedClubs: club._id } });
    req.app.get("io")?.in(userId).socketsLeave("club_" + club._id);

    res.status(200).json({
      message: "Member removed successfully",
    });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

// ✅ 3️⃣ Update Role (Admin Only)
exports.updateRole = async (req, res) => {
  try {
    const { userId, newRole } = req.body;
    const club = req.club;

    if (!["moderator", "member", "admin"].includes(newRole)) {
      return res.status(400).json({
        message: "Invalid role",
      });
    }

    const member = club.members.find((m) => m.user.toString() === userId);

    if (!member) {
      return res.status(404).json({
        message: "Member not found",
      });
    }

    if (club.createdBy.toString() === userId) return res.status(403).json({ message: "Cannot change owner role" });
    member.role = newRole;

    await club.save();

    res.status(200).json({
      message: "Role updated successfully",
    });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

// ✅ 4️⃣ Get Club Members
exports.getMembers = async (req, res) => {
  try {
    const club = await Club.findById(req.params.clubId).populate(
      "members.user",
      "fullName profilePic",
    );

    if (!club) {
      return res.status(404).json({
        message: "Club not found",
      });
    }

    res.status(200).json(club.members);
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};
