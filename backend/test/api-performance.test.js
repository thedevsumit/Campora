const {test}=require("node:test");
const assert=require("node:assert/strict");
const mongoose=require("mongoose");
const jwt=require("jsonwebtoken");
const {performance}=require("node:perf_hooks");
const uri=process.env.MONGO_TEST_URI;

test("HTTP notification history before/after compound index", {skip:!uri,timeout:90000},async()=>{
  if(!/^mongodb:\/\/(localhost|127\.0\.0\.1)(:\d+)?(?:\/|$)/.test(uri)) throw Error("Test URI must use localhost");
  process.env.JWT_SECRET="http-performance-test-not-production";
  process.env.NODE_ENV="test";
  const User=require("../src/models/user.model");
  const Notification=require("../src/models/notification.model");
  const {server,io}=require("../src/index");
  await mongoose.connect(uri,{dbName:"campora_api_bench_"+Date.now()});
  try{
    await Promise.all(Object.values(mongoose.models).map(m=>m.init()));
    const user=await User.create({email:"benchmark@example.invalid",fullName:"Synthetic benchmark user",password:"synthetic-only"});
    const other=Array.from({length:300},()=>new mongoose.Types.ObjectId());
    const rows=50000, targetRows=10000;
    await Notification.collection.insertMany(Array.from({length:rows},(_,i)=>({recipient:i%5===0?user._id:other[i%300],type:"system",title:"Synthetic",message:"HTTP benchmark",isRead:false,createdAt:new Date(1700000000000+i*1000)})));
    await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
    const base=`http://127.0.0.1:${server.address().port}`;
    const auth=jwt.sign({userId:user._id},process.env.JWT_SECRET);
    const http=async()=>{
      const start=performance.now();
      const r=await fetch(base+"/api/notifications?limit=20",{headers:{authorization:"Bearer "+auth}});
      assert.equal(r.status,200);
      const data=await r.json();
      assert.equal(data.total,targetRows);
      assert.equal(data.notifications.length,20);
      return performance.now()-start;
    };
    const setIndex=hidden=>mongoose.connection.db.command({collMod:Notification.collection.collectionName,index:{name:"recipient_1_createdAt_-1",hidden}});
    const trials={baseline:[],optimized:[]};
    // Alternate four blocks to reduce warm-up and ordering bias; retain preexisting indexes.
    for(const mode of ["baseline","optimized","optimized","baseline"]){
      await setIndex(mode==="baseline");
      for(let i=0;i<5;i++)await http();
      for(let i=0;i<15;i++)trials[mode].push(await http());
    }
    await setIndex(false);
    const mean=a=>a.reduce((a,b)=>a+b,0)/a.length;
    const before=mean(trials.baseline),after=mean(trials.optimized);
    console.log(JSON.stringify({benchmark:"HTTP GET /api/notifications?limit=20",dataset:"synthetic",rows,targetRows,requestsPerVariant:30,method:"Hide only new recipient+createdAt index versus enabled; identical endpoint and fixture",baselineMeanMs:before,optimizedMeanMs:after,observedImprovementPercent:100*(before-after)/before,rawTrialsMs:trials}));
  }finally{
    await new Promise(resolve=>io.close(resolve));
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
