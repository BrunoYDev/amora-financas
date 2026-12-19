const {project}=require('../../src/frontend/planning.js');
const {performance}=require('node:perf_hooks');
const today='2026-12-19';
const rows=Array.from({length:3000},(_,i)=>({id:'synthetic:'+i,source:'pluggy',a:-1000-i,kind:'Compra',cat:'Shopping',account:'Synthetic',date:'2026-'+String(1+i%12).padStart(2,'0')+'-'+String(1+i%18).padStart(2,'0'),status:'confirmado'}));
const data={today,rows,s:{bankSnapshot:{asof:today,accounts:[{name:'Synthetic',balance:1000000}]}}};
const entities=Array.from({length:30},(_,i)=>({id:'e'+i,kind:'commitment',payload:{amountRange:{min:1000,typical:2000,max:3000},paymentMethod:'cash',recurrence:{startDate:'2026-12-20',day:20,intervalMonths:1}}}));
const times=[];
for(let i=0;i<5;i++){const start=performance.now();const r=project(data,{entities,links:[]},{horizon:12});if(r.periods.length!==12||r.periods[0].obligations!==60000)throw Error('projection');times.push(Math.round(performance.now()-start));}
console.log(JSON.stringify({rows:rows.length,entities:entities.length,horizon:12,ms:times,rssMiB:Math.round(process.memoryUsage().rss/1048576)}));
