const {test} = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const {io: client} = require("socket.io-client");
const uri=process.env.MONGO_TEST_URI;
test("MongoDB-backed synthetic campus, RBAC, registration race and notifications", {skip: !uri, timeout: 90000}, async () => {
  // Never use a production database; this suite uses a unique disposable name.
  if (!/^mongodb:\/\/(localhost|127\.0\.0\.1)(:\d+)?(?:\/|$)/.test(uri)) throw Error("Test URI must use localhost");
  process.env.JWT_SECRET="integration-secret-not-for-production";
  process.env.NODE_ENV="test";
  const User=require("../src/models/user.model");
  const Club=require("../src/models/club.model");
  const Event=require("../src/models/event.model");
  const Notification=require("../src/models/notification.model");
  const {app,server,io}=require("../src/index");
  const sendNotification=require("../src/lib/sendNotification");
  const sockets=[];
  await mongoose.connect(uri,{dbName:"campora_test_"+Date.now()});
  try {
    await Promise.all(Object.values(mongoose.models).map(model=>model.init()));
    const users=await User.insertMany(Array.from({length:300},(_,i)=>({fullName:"Synthetic Student "+i,email:`student${i}@example.invalid`,password:"synthetic-fixture",userRole:"participant"})));
    const clubs=await Club.insertMany(Array.from({length:10},(_,i)=>({clubName:"Synthetic Club "+i,description:"Integration fixture",createdBy:users[i]._id,status:"approved",members:[{user:users[i]._id,role:"admin"},{user:users[i+10]._id,role:"moderator"},{user:users[i+20]._id,role:"member"}]})));
    assert.equal(await User.countDocuments(),300);
    assert.equal(await Club.countDocuments(),10);
    const event=await Event.create({club:clubs[0]._id,leadClub:clubs[0]._id,title:"Synthetic event",description:"Fixture",status:"approved",startDate:new Date(Date.now()+86400000),maxParticipants:3});
    await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
    const base=`http://127.0.0.1:${server.address().port}`;
    const token=u=>jwt.sign({userId:u._id},process.env.JWT_SECRET);
    const request=(path,user,method="GET",body)=>fetch(base+path,{method,headers:{authorization:"Bearer "+token(user),"content-type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});
    assert.equal((await request(`/api/events/${event._id}/complete`,users[40],"PUT",{})).status,403);
    assert.equal((await request(`/api/clubs/admin/${clubs[0]._id}/members/${users[20]._id}`,users[10],"PATCH",{role:"admin"})).status,403);
    assert.equal((await request(`/api/clubs/admin/${clubs[0]._id}/members/${users[20]._id}`,users[0],"PATCH",{role:"moderator"})).status,200);
    const race=await Promise.all(users.slice(40,60).map(u=>request(`/api/events/${event._id}/register`,u,"POST",{})));
    assert.equal(race.filter(r=>r.status===200).length,3);
    assert.equal((await Event.findById(event._id)).registrations.length,3);
    const response=await request("/api/events",users[40]);
    const {events}=await response.json();
    assert.equal(events[0].registeredCount,3);
    assert.equal(events[0].registrations,undefined);
    await Promise.all(users.slice(0,60).map(u=>new Promise((resolve,reject)=>{
      const socket=client(base,{auth:{token:token(u)},transports:["websocket"],forceNew:true,reconnection:false,timeout:5000});
      sockets.push(socket);
      socket.once("connect",resolve);socket.once("connect_error",reject);
    })));
    assert.equal(io.engine.clientsCount,60);
    const target=sockets[0];
    const received=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error("notification deadline")),5000);target.once("receiveNotification",msg=>{clearTimeout(timer);resolve(msg);});});
    await sendNotification({app,recipient:users[0]._id,sender:users[1]._id,type:"system",title:"Synthetic notification",message:"Integration proof"});
    assert.equal((await received).title,"Synthetic notification");
    assert.equal(await Notification.countDocuments({recipient:users[0]._id}),1);
    assert.equal((await (await request("/api/notifications/unread-count", users[0])).json()).count,1);
    console.log(JSON.stringify({syntheticUsers:300,syntheticClubs:10,concurrentAuthenticatedSockets:60,registrationRace:{attempted:20,accepted:3},persistedNotifications:1}));
  } finally {
    sockets.forEach(s=>s.close());
    await new Promise(resolve=>io.close(resolve));
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
