const Club = require("../models/club.model");
const mongoose = require("mongoose");
module.exports = async (clubId, userId) => {
  if (!mongoose.isObjectIdOrHexString(clubId)) return false;
  return Boolean(await Club.exists({ _id: clubId, isActive: true, status: "approved", "members.user": userId }));
};
