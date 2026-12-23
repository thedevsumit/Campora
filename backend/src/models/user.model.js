const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, trim: true, lowercase: true },
    fullName: { type: String, required: true },
    about: {
      type: String,
      required: false,
      default: "This user hasn't added a about yet. Clubs are better when people know who you are!",
    },
    password: { type: String, required: true, select: false },
    profilePic: { type: String, default: "" },
    dept: { type: String, default: "" },
    year: { type: String, default: "" },
    role: {
      type: String,
      enum: ["student", "superAdmin"],
      default: "student",
    },
    userRole: {
      type: String,
      enum: ["participant", "organizer", "admin"],
      default: "participant",
    },
    joinedClubs: [{ type: mongoose.Schema.Types.ObjectId, ref: "Club" }],
    followedClubs: [{ type: mongoose.Schema.Types.ObjectId, ref: "Club" }],
    googleId: { type: String, unique: true, sparse: true },
  },
  { timestamps: true },
);

module.exports = mongoose.model("User", userSchema);
