'use strict';
const assert=require('node:assert/strict'),test=require('node:test'),net=require('node:net');
const dir=require('node:path').resolve(process.argv[2],'backend/field')+'/';
test('公共监听只订阅，过滤保留和错主题，禁止写入、检测和业务统计',async t=>{
 const socket=new (require('node:events').EventEmitter)(),sent=[];
 socket.write=b=>sent.push(b[0]);socket.setTimeout=()=>{};socket.destroy=()=>{};
 const connect=t.mock.method(net,'connect',()=>socket);
 const s=require(dir+'store.cjs').create(':memory:',require(dir+'book.json'));
 try{
  const id='CHECK-C',d=await s.act('quick',{id,tenant:'甲',assigned:true,customer:'客户',farm:'场',tech:'陈工',address:'塘',vendor:'C',version:'1.0',confirm:true,serial:'S',name:'隔离电机',drive:'D',gateway:'G',station:'1',format:'8N1',baud:'9600'});
  const {isf,capture}=s.extra;
  const view=()=>isf.admin('isfView',{id});
  const config={id,ver:d.ver,sole:true,format:'standard',port:8883};
  assert.throws(()=>isf.admin('isfOpen',{...config,host:'test.mosquitto.org'}),/公共测试/);
  assert.throws(()=>isf.admin('isfOpen',{...config,host:'tenant.emqx.io'}),/账号/);
  isf.admin('isfOpen',{id,ver:d.ver,listenOnly:true,topic:'up',heartbeat:'HB',host:'example.invalid',port:1885});
  assert.deepEqual(connect.mock.calls[0].arguments[0],{host:'example.invalid',port:1885});
  isf.admin('isfClose',{id});
  socket.removeAllListeners();
  isf.admin('isfOpen',{id,ver:d.ver,listenOnly:true,topic:'up',heartbeat:'HB'});
  assert.deepEqual(connect.mock.calls[1].arguments[0],{host:'test.mosquitto.org',port:1883});
  socket.emit('connect');
  const feed=hex=>socket.emit('data',Buffer.from(hex,'hex'));
  feed('200200009003000100');
  assert(view().monitor.ready);
  feed('31060002757048423006000278784842');
  assert.equal(view().monitor.count,0);
  feed('3006000275');feed('7048423006000275704842');
  assert(view().monitor.count>=1);
  const bytes=[1,3,4,19,235,0,0];let crc=65535;
  for(const b of bytes){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?40961:0)}
  socket.emit('data',Buffer.from([48,13,0,2,117,112,...bytes,crc&255,crc>>8]));
  assert.equal(view().monitor.voltage.bus,509.9);
  assert.equal(capture.reading(d),null);
  assert.equal(capture.list(id)[0].summary,null);
  assert.throws(()=>isf.request('x',{}, {id,action:'start'}));
  assert.throws(()=>isf.admin('isfApprove',{id,confirm:true}));
  isf.admin('isfClose',{id});
  assert.deepEqual(sent,[16,130]);
 }finally{s.close()}
});
