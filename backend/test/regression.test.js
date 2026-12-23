const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const { io: client } = require("socket.io-client");
process.env.JWT_SECRET = "local-regression-test-secret-not-for-production";
process.env.NODE_ENV = "test";
const User = require("../src/models/user.model");
const Club = require("../src/models/club.model");
const { app, server, io, onlineUsers } = require("../src/index");
const { interval, overlaps } = require("../src/middleware/bookingConflict.middleware");
const user = { _id: new mongoose.Types.ObjectId(), role: "student", userRole: "participant" };
const another = { _id: new mongoose.Types.ObjectId(), role: "student", userRole: "participant" };
const originalFind = User.findById;
const originalExists = Club.exists;
let base;
const token = id => jwt.sign({ userId: id.toString() }, process.env.JWT_SECRET);
const request = (path, options = {}) => fetch(base + path, options);
before(async () => {
  User.findById = id => ({ select: async () => [user, another].find(u => u._id.toString() === id.toString()) });
  Club.exists = async query => query["members.user"].toString() === user._id.toString();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  User.findById = originalFind;
  Club.exists = originalExists;
  await new Promise(resolve => io.close(resolve));
});
test("expired, forged and URL tokens fail with 401", async () => {
  assert.equal((await request("/api/auth/check")).status, 401);
  assert.equal((await request("/api/auth/check?token=" + token(user._id))).status, 401);
  const expired = jwt.sign({userId: user._id}, process.env.JWT_SECRET, {expiresIn: -1});
  assert.equal((await request("/api/auth/check", {headers:{authorization:"Bearer " + expired}})).status, 401);
  assert.equal((await request("/api/auth/check", {headers:{authorization:"Bearer forged"}})).status, 401);
  assert.equal((await request("/api/auth/check", {headers:{authorization:"Bearer " + token(user._id)}})).status, 200);
});
test("forged notification API removed; cross-origin mutation denied", async () => {
  assert.equal((await request("/api/notifications/send", {method:"POST", headers:{"content-type":"application/json"}, body:"{}"})).status, 404);
  assert.equal((await request("/api/auth/logout", {method:"POST", headers:{origin:"https://untrusted.example"}})).status, 403);
});
test("four platform authorization levels fail closed", async () => {
  const {checkPermission} = require("../src/middleware/rbac.middleware");
  for (const [role,userRole,pass] of [["superAdmin","participant",true],["student","admin",true],["student","organizer",false],["student","participant",false],["student","invalid",false]]) {
    let allowed = false, status = 0;
    await checkPermission("analytics:view")({user:{role,userRole}}, {status(code){status=code;return this;},json(){}}, () => {allowed=true;});
    assert.equal(allowed,pass); if (!pass) assert.equal(status,403);
  }
});
test("booking intervals reject invalid by-day and timed overlaps", () => {
  const a = interval({date:"2027-01-01",startTime:"10:00",endTime:"11:00"});
  assert.equal(overlaps(a, interval({date:"2027-01-01",startTime:"11:00",endTime:"12:00"})),false);
  assert.equal(overlaps(a, interval({date:"2027-01-01",startTime:"10:30",endTime:"12:00"})),true);
  assert.equal(overlaps(a, interval({date:"2027-01-01",dateTo:"2027-01-02"})),true);
  assert.equal(interval({date:"2027-01-01",startTime:"12:00",endTime:"11:00"}),null);
  assert.equal(interval({date:"not a date"}),null);
});
const connect = auth => new Promise((resolve,reject) => {
  const socket=client(base,{transports:["websocket"], auth, forceNew:true,reconnection:false,timeout:5000});
  socket.once("connect",()=>resolve(socket));
  socket.once("connect_error",err=>{socket.close();reject(err);});
});
test("60 concurrent authenticated WebSockets, targeted delivery and rejected spoofing", async () => {
  await assert.rejects(connect({token:"invalid"}));
  const started = performance.now();
  const sockets = await Promise.all(Array.from({length:60},(_,i)=>connect({token:token(i === 59 ? another._id : user._id)})));
  try {
    assert.equal(io.engine.clientsCount,60);
    assert.equal(onlineUsers.get(user._id.toString()).size,59);
    const received = sockets.slice(0,59).map(socket=>new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error("notification timed out")),3000);
      socket.once("receiveNotification", msg=>{clearTimeout(timer);resolve(msg);});
    }));
    let leaked = false;
    sockets[59].on("receiveNotification",()=>{leaked=true;});
    sockets[59].emit("join", user._id.toString());
    io.to(user._id.toString()).emit("receiveNotification",{type:"system",title:"synthetic test"});
    const payloads=await Promise.all(received);
    assert.equal(payloads.length,59);
    await new Promise(resolve=>setTimeout(resolve,100));
    assert.equal(leaked,false);
    const club = new mongoose.Types.ObjectId().toString();
    sockets[0].emit("joinClub",club);
    sockets[59].emit("joinClub",club);
    await new Promise(resolve=>setTimeout(resolve,100));
    assert.equal(io.sockets.adapter.rooms.get("club_"+club)?.size,1);
    console.log(JSON.stringify({syntheticConcurrentSockets:60,authorizedDeliveries:59,unauthorizedDeliveries:0,elapsedMs:Math.round(performance.now()-started),identityStore:"mocked"}));
  } finally {sockets.forEach(socket=>socket.close());}
});
test("announcement audiences cannot expose member-only or expired updates", () => {
  const {canViewAnnouncement}=require("../src/lib/clubVisibility");
  const club={createdBy:user._id,members:[{user:user._id}],followers:[another._id]};
  assert.equal(canViewAnnouncement(club,{audience:"members"},another),false);
  assert.equal(canViewAnnouncement(club,{audience:"followers"},another),true);
  assert.equal(canViewAnnouncement(club,{audience:"all",expiresAt:new Date(Date.now()-1000)},user),false);
});
