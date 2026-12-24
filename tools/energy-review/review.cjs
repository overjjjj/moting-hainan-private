'use strict';
const path=require('node:path'),assert=require('node:assert/strict');
const dir=path.resolve(process.argv[2],'backend/field'),{summary}=require(path.join(dir,'energy.cjs'));
const H=3600000,B=Date.parse('2024-01-01T00:00:00+08:00');
function point(t,w,extra={}){return {kind:'power',source:'module-live',retained:false,time:B+t*H,method:'功率积分',valid:true,profile:'pf',side:'进线',range:'单机',meter:'M',binding:'b',uid:String(t),maxGap:3600,watts:w,...extra}}
function line(t,wh){return {kind:'meter',range:'单机',side:'进线',meter:'M',forward:true,binding:'b',time:B+t*H,wh,ref:'test',unit:'Wh',scale:1}}
const year=Array.from({length:366*24+1},(_,i)=>point(i,i%2?4200:2300))
for(const [period,date,N] of [['week','2024-02-29',7],['month','2024-02-29',29],['year','2024-02-29',366]]){
 const x=summary(year,{now:B+366*24*H,period,date}).selected;assert.equal(x.total,78*N);assert.equal(x.average,3.25);console.log(period,x.total,x.average)
}
function one(rows,m='自动',n=1){return summary(rows,{now:B+n*H,method:m,period:'day',date:'2024-01-01'}).selected}
let irregular=[point(0,1000),point(.25,3000),point(.75,5000),point(1,1000)];
assert.equal(one(irregular.reverse()).total,3.25);
assert.equal(one(irregular,'实测').total,null);
assert.equal(one([...irregular,line(0,100),line(1,100)]).total,0);
assert.equal(one([...irregular,line(0,100),line(1,5321)]).total,5.221);
assert.equal(one(irregular.map(v=>({...v,maxGap:1500}))).total,null);
assert.equal(one(irregular.map(v=>({...v,source:'replay'}))).total,null);
assert.equal(one(irregular.map(v=>({...v,side:'输出'}))).total,null);
let gap=one(year.slice(0,25).filter((v,i)=>i!==13),'自动',24);
assert.equal(gap.valid,22);assert.equal(gap.effective,3.25);assert.equal(gap.total,null);assert.equal(gap.average,null);
let mix=[point(0,2000),point(.5,2000,{method:'估算'}),point(1,2000,{method:'估算'})];
assert.equal(one(mix).total,null);
console.log('uneven sampling, method, 0, priority, gaps, replay, side, period coverage, partial combination OK');
