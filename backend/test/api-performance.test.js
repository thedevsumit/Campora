const { test } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const { performance } = require("node:perf_hooks");
const uri = process.env.MONGO_TEST_URI;

// This handler is a frozen copy of the previous history implementation,
// mounted only on the disposable integration-test server. The optimized
// variant goes through the actual production route.
function mountLegacyHistory(app, protectRoute, Notification) {
  app.get("/api/benchmark-legacy-notifications", protectRoute, async (req, res) => {
    const { unreadOnly } = req.query;
    const page = Math.max(1, Math.min(10000, Number.parseInt(req.query.page, 10) || 1));
    const limit = Math.max(1, Math.min(100, Number.parseInt(req.query.limit, 10) || 20));
    const filter = { recipient: req.user._id };
    if (unreadOnly === "true") filter.isRead = false;
    const notifications = await Notification.find(filter)
      .populate("sender", "fullName profilePic")
      .populate("relatedClub", "clubName")
      .populate("relatedEvent", "title")
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(parseInt(limit));
    const total = await Notification.countDocuments(filter);
    return res.status(200).json({ notifications, total, page: parseInt(page), pages: Math.ceil(total / limit) });
  });
}

test("HTTP notification history: old index plan, indexed legacy and optimized route",
  { skip: !uri, timeout: 90000 }, async () => {
  if (!/^mongodb:\/\/(localhost|127\.0\.0\.1)(:\d+)?(?:\/|$)/.test(uri)) {
    throw Error("Test URI must use localhost");
  }
  process.env.JWT_SECRET = "http-performance-test-not-production";
  process.env.NODE_ENV = "test";
  const User = require("../src/models/user.model");
  const Notification = require("../src/models/notification.model");
  const Club = require("../src/models/club.model");
  const Event = require("../src/models/event.model");
  const protectRoute = require("../src/middleware/auth.middleware");
  const { app, server, io } = require("../src/index");
  mountLegacyHistory(app, protectRoute, Notification);
  await mongoose.connect(uri, { dbName: "campora_api_bench_" + Date.now() });
  try {
    await Promise.all(Object.values(mongoose.models).map(model => model.init()));
    const user = await User.create({
      email: "benchmark@example.invalid", fullName: "Synthetic benchmark user", password: "synthetic-only",
    });
    const other = Array.from({ length: 300 }, () => new mongoose.Types.ObjectId());
    const rows = 50000, targetRows = 10000;
    // Keep the same deterministic fixture as the earlier index-only benchmark.
    await Notification.collection.insertMany(Array.from({ length: rows }, (_, i) => ({
      recipient: i % 5 === 0 ? user._id : other[i % 300],
      type: "system",
      title: "Synthetic",
      message: "HTTP benchmark",
      isRead: false,
      createdAt: new Date(1700000000000 + i * 1000),
    })));
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const auth = jwt.sign({ userId: user._id }, process.env.JWT_SECRET);
    const http = async (path, credentials = auth) => {
      const start = performance.now();
      const response = await fetch(base + path, { headers: { authorization: "Bearer " + credentials } });
      const data = await response.json();
      return { elapsed: performance.now() - start, status: response.status, data };
    };

    const paths = {
      baseline: "/api/benchmark-legacy-notifications",
      indexedLegacy: "/api/benchmark-legacy-notifications",
      optimized: "/api/notifications",
    };
    const setIndex = hidden => mongoose.connection.db.command({
      collMod: Notification.collection.collectionName,
      index: { name: "recipient_1_createdAt_-1", hidden },
    });
    const measuredPath = "?limit=20";
    await setIndex(false);
    // Verify complete response parity (including schema defaults) before timing.
    const expected = await http(paths.indexedLegacy + measuredPath);
    assert.equal(expected.status, 200);
    assert.equal(expected.data.total, targetRows);
    assert.equal(expected.data.notifications.length, 20);
    const actual = await http(paths.optimized + measuredPath);
    assert.equal(actual.status, expected.status);
    assert.deepEqual(actual.data, expected.data);

    // Fully counterbalance block order so no variant always benefits from
    // running first or last. Warm each block; every timed request reads the
    // same authenticated user's page of the same immutable fixture.
    const schedules = [
      ["baseline", "indexedLegacy", "optimized"],
      ["indexedLegacy", "optimized", "baseline"],
      ["optimized", "baseline", "indexedLegacy"],
      ["optimized", "indexedLegacy", "baseline"],
      ["baseline", "optimized", "indexedLegacy"],
      ["indexedLegacy", "baseline", "optimized"],
    ];
    const trials = { baseline: [], indexedLegacy: [], optimized: [] };
    const sample = async mode => {
      const result = await http(paths[mode] + measuredPath);
      assert.equal(result.status, 200);
      assert.deepEqual(result.data, expected.data);
      return result.elapsed;
    };
    try {
      for (const order of schedules) {
        for (const mode of order) {
          await setIndex(mode === "baseline");
          for (let i = 0; i < 3; i++) await sample(mode);
          for (let i = 0; i < 10; i++) trials[mode].push(await sample(mode));
        }
      }
    } finally {
      await setIndex(false);
    }
    const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
    const quantile = (values, q) => [...values].sort((a, b) => a - b)[Math.ceil(q * values.length) - 1];
    const stats = Object.fromEntries(Object.entries(trials).map(([mode, values]) => [
      mode, { meanMs: mean(values), medianMs: quantile(values, 0.5), p95Ms: quantile(values, 0.95) },
    ]));
    const reduction = (before, after) => 100 * (before - after) / before;
    console.log(JSON.stringify({
      benchmark: "HTTP GET notification history (authenticated; same response)",
      dataset: "synthetic", rows, targetRows, requestsPerVariant: trials.baseline.length,
      method: "Baseline: serial hydrated handler, hide only recipient+createdAt; indexedLegacy: same handler, index enabled; optimized: production identity-only auth, parallel lean handler and index enabled. Counterbalanced blocks with warm-up.",
      baselineMeanMs: stats.baseline.meanMs,
      indexedLegacyMeanMs: stats.indexedLegacy.meanMs,
      optimizedMeanMs: stats.optimized.meanMs,
      observedImprovementPercent: reduction(stats.baseline.meanMs, stats.optimized.meanMs),
      codeOnlyImprovementPercent: reduction(stats.indexedLegacy.meanMs, stats.optimized.meanMs),
      indexOnlyImprovementPercent: reduction(stats.baseline.meanMs, stats.indexedLegacy.meanMs),
      stats,
      rawTrialsMs: trials,
    }));

    // Independently check the optimized route on populated and mixed-read
    // records (outside the timed fixture) and on pagination/auth boundaries.
    const sender = await User.create({ email: "sender@example.invalid", fullName: "Sender", password: "synthetic-only" });
    const club = await Club.create({ clubName: "Fixture Club", description: "Fixture", createdBy: sender._id });
    const event = await Event.create({ title: "Fixture Event", description: "Fixture", club: club._id });
    await Notification.create({
      recipient: user._id, sender: sender._id, relatedClub: club._id, relatedEvent: event._id,
      type: "system", title: "Populated fixture", message: "Read", isRead: true,
    });
    await Notification.create({
      recipient: sender._id, title: "Other recipient only", type: "system", message: "Never returned",
    });
    for (const suffix of ["?limit=20", "?page=2&limit=7", "?unreadOnly=true&limit=5", "?page=-1&limit=0"]) {
      const oldResponse = await http(paths.indexedLegacy + suffix);
      const newResponse = await http(paths.optimized + suffix);
      assert.equal(newResponse.status, 200);
      assert.deepEqual(newResponse.data, oldResponse.data);
      assert.ok(newResponse.data.notifications.every(n => n.recipient === user._id.toString()));
      assert.ok(newResponse.data.notifications.every(n => n.title !== "Other recipient only"));
    }
    const newest = (await http(paths.optimized + "?limit=1")).data.notifications[0];
    assert.equal(newest.sender.fullName, "Sender");
    assert.equal(newest.sender.password, undefined);
    assert.equal(newest.relatedClub.clubName, "Fixture Club");
    assert.equal(newest.relatedEvent.title, "Fixture Event");
    assert.equal((await http(paths.optimized, "invalid-token")).status, 401);
    const removedAccountToken = jwt.sign({ userId: new mongoose.Types.ObjectId() }, process.env.JWT_SECRET);
    assert.equal((await http(paths.optimized, removedAccountToken)).status, 401);
  } finally {
    if (server.listening) await new Promise(resolve => io.close(resolve));
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
