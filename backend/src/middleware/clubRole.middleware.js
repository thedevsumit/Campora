const Club = require("../models/club.model");

const checkClubRole = (allowedRoles) => {
  return async (req, res, next) => {
    const { clubId } = req.params;
    const userId = req.user._id;

    const club = await Club.findById(clubId);

    if (!club || !club.isActive) return res.status(404).json({ message: "Club not found" });

    const member = club.members.find(
      (m) => m.user.toString() === userId.toString(),
    );

    const role = req.user.role === "superAdmin" || club.createdBy.toString() === userId.toString() ? "admin" : member?.role;
    if (!allowedRoles.includes(role)) {
      return res.status(403).json({
        message: "You do not have permission",
      });
    }

    req.club = club;
    req.clubRole = role;
    next();
  };
};

module.exports = checkClubRole;
