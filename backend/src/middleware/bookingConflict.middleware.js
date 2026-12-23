const Booking = require("../models/booking.model");
const mongoose = require("mongoose");
const DAY = 86400000;
const MAX_SPAN = 366 * DAY;
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const toDay = value => {
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) : NaN;
};
const toMin = v => Number(v.slice(0, 2)) * 60 + Number(v.slice(3));
function interval(slot) {
  if (!slot || !slot.date) return null;
  const start = toDay(slot.date), end = toDay(slot.dateTo || slot.date);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || end - start > MAX_SPAN) return null;
  if (!slot.startTime && !slot.endTime) return [start, end + DAY];
  if (start !== end || !timePattern.test(slot.startTime || "") || !timePattern.test(slot.endTime || "")) return null;
  const a = start + toMin(slot.startTime) * 60000, b = end + toMin(slot.endTime) * 60000;
  return a < b ? [a, b] : null;
}
const overlaps = (a, b) => a[0] < b[1] && b[0] < a[1];

// Serialize writes per resource on a single server instance. Horizontal replicas
// require a database-backed transaction/lock; see deployment documentation.
const locks = new Map();
async function lockResource(req, res, next) {
  const key = req.body?.resource;
  if (!mongoose.isObjectIdOrHexString(key)) return res.status(400).json({ message: "Invalid resource" });
  const previous = locks.get(key) || Promise.resolve();
  let release;
  const current = new Promise(resolve => { release = resolve; });
  locks.set(key, current);
  await previous;
  const unlock = () => { if (locks.get(key) === current) locks.delete(key); release(); };
  if (res.destroyed) return unlock();
  res.once("finish", unlock);
  res.once("close", unlock);
  next();
}

async function checkBookingConflicts(req, res, next) {
  try {
    const { resource, slots } = req.body;
    if (!mongoose.isObjectIdOrHexString(resource) || !Array.isArray(slots) || !slots.length || slots.length > 31)
      return res.status(400).json({ message: "Valid resource and 1–31 slots required" });
    const requested = slots.map(interval);
    if (requested.some(a => !a) || requested.some((a, i) => requested.slice(i + 1).some(b => overlaps(a, b))))
      return res.status(400).json({ message: "Invalid or overlapping requested slots" });
    const earliest = new Date(Math.min(...requested.map(a => a[0])) - DAY);
    const latest = new Date(Math.max(...requested.map(a => a[1])));
    const candidates = await Booking.find({
      resource, status: { $in: ["approved", "pending"] },
      slots: { $elemMatch: { date: { $lte: latest }, $or: [{ date: { $gte: earliest } }, { dateTo: { $gte: earliest } }] } },
    }).select("slots").lean();
    if (candidates.some(booking => booking.slots.some(slot => {
      const existing = interval(slot);
      return existing && requested.some(a => overlaps(a, existing));
    }))) return res.status(409).json({ message: "The requested time is already booked" });
    next();
  } catch (error) { next(error); }
}

module.exports = { checkBookingConflicts, lockResource, interval, overlaps };
