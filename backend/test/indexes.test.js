const {test}=require("node:test");
const assert=require("node:assert/strict");
const mongoose=require("mongoose");
const {performance}=require("node:perf_hooks");
const uri=process.env.MONGO_TEST_URI;
test("notification history index: controlled scan vs indexed query", {skip:!uri,timeout:90000},async()=>{
  if(!/^mongodb:\/\/(localhost|127\.0\.0\.1)(:\d+)?(?:\/|$)/.test(uri)) throw Error("Test URI must use localhost");
  const Notification=require("../src/models/notification.model");
  await mongoose.connect(uri,{dbName:"campora_bench_"+Date.now()});
  try{
    await Notification.init();
    const recipients=Array.from({length:300},()=>new mongoose.Types.ObjectId());
    await Notification.collection.insertMany(Array.from({length:30000},(_,i)=>({recipient:recipients[i%300],type:"system",title:"Synthetic",message:"Benchmark row",isRead:false,createdAt:new Date(1700000000000+i*1000)})));
    const query=hint=>Notification.find({recipient:recipients[0]}).sort({createdAt:-1}).limit(20).hint(hint).lean();
    const scan={$natural:1}, indexed={recipient:1,createdAt:-1};
    const [a,b]=await Promise.all([query(scan).explain("executionStats"),query(indexed).explain("executionStats")]);
    assert.equal(a.executionStats.nReturned,b.executionStats.nReturned);
    assert.ok(b.executionStats.totalDocsExamined<a.executionStats.totalDocsExamined);
    const trials={scan:[],indexed:[]};
    for(let i=0;i<3;i++){await query(scan);await query(indexed);}
    for(let i=0;i<20;i++){
      for(const [name,hint] of (i%2?[["indexed",indexed],["scan",scan]]:[["scan",scan],["indexed",indexed]])){
        const start=performance.now();await query(hint);trials[name].push(performance.now()-start);
      }
    }
    const mean=a=>a.reduce((sum,x)=>sum+x,0)/a.length;
    const before=mean(trials.scan),after=mean(trials.indexed);
    console.log(JSON.stringify({dataset:"synthetic",rows:30000,operation:"MongoDB notification-history query (not whole API)",trials:20,scanDocs:a.executionStats.totalDocsExamined,indexedDocs:b.executionStats.totalDocsExamined,scanMeanMs:before,indexedMeanMs:after,observedImprovementPercent:100*(before-after)/before,rawTrialsMs:trials}));
  }finally{await mongoose.connection.dropDatabase();await mongoose.disconnect();}
});
