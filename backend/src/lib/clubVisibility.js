function canViewAnnouncement(club, announcement, viewer) {
  const id = viewer._id.toString();
  const same = value => (value?._id || value)?.toString() === id;
  if (announcement.expiresAt && new Date(announcement.expiresAt) <= new Date()) return false;
  if (viewer.role === "superAdmin" || same(club.createdBy)) return true;
  const member = club.members?.some(m => same(m.user));
  const follower = club.followers?.some(same);
  return announcement.audience === "all" || (announcement.audience === "members" && member) || (announcement.audience === "followers" && follower);
}
module.exports = { canViewAnnouncement };
