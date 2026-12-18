(function(){
'use strict';
const A=globalThis.DriveA;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
// Only passive mode is suitable for the integrated gateway. The separate
// exclusive reader will only transmit pre-defined 03H requests.
class SerialSession {
  constructor(port,settings,onGroup,onError){
    this.port=port;
    this.settings=A.config(settings);
    this.onGroup=onGroup;
    this.onError=onError;
    this.bytes=[];
    this.closed=false;
  }
  async open(exclusive=false){
    const {baudRate,parity,stopBits}=this.settings;
    await this.port.open({baudRate,parity,stopBits,dataBits:8,flowControl:'none'});
    this.opened=true;
    if(this.closed){await this.port.close();this.opened=false;return;}
    this.reader=this.port.readable.getReader();
    this.exclusive=exclusive;
    this.pump();
    if(exclusive){
      await delay(2500);
      if(!this.closed) this.poll().catch(e=>this.fail(e));
    }
  }
  fail(e){
    if(!this.closed){ this.onError(e.message); this.close(); }
  }
  async pump(){
    try{
      while(!this.closed){
        const {value,done}=await this.reader.read();
        if(done) throw Error('串口数据流已结束');
        if(!value?.length) continue;
        if(this.exclusive&&!this.pending) throw Error('检测到其他总线活动，已停止主动读取');
        if(this.bytes.length+value.length>1024) throw Error('接收流未分帧，已断开');
        this.bytes.push(...value);
        clearTimeout(this.timer);
        this.timer=setTimeout(()=>this.flush(),100);
      }
    }catch(e){this.fail(e);}
  }
  flush(){
    if(this.closed)return;
    const bytes=this.bytes;
    this.bytes=[];
    if(!this.exclusive) return this.onGroup(bytes,Date.now());
    const p=this.pending;
    if(!p) return this.fail(Error('收到非预期数据'));
    this.pending=null;
    clearTimeout(p.timer);
    this.onGroup([...p.q,...bytes],Date.now(),true);
    try{ A.decode(p.q,bytes);p.resolve(); }catch(e){p.reject(e);}
  }
  async poll(){
    const addresses=[...A.metrics.keys(),...A.params.keys()];
    let n=0;
    while(!this.closed){
      const q=this.motorQueued?A.motorRequest(this.settings.station):A.request(this.settings.station,addresses[n++%addresses.length]);
      this.motorQueued=false;
      const writer=this.port.writable.getWriter();
      try{
        await new Promise((resolve,reject)=>{
          const timer=setTimeout(()=>reject(Error('读取超时，已停止轮询')),1000);
          this.pending={q,timer,resolve,reject};
          writer.write(q).catch(reject);
        });
      }finally{writer.releaseLock();}
      await delay(300);
    }
  }
  queueMotorRead(){
    if(this.closed||!this.exclusive||!this.reader||this.motorQueued)return false;
    this.motorQueued=true;
    return true;
  }
  async close(){
    if(this.closed)return;
    this.closed=true;
    clearTimeout(this.timer);
    if(this.pending){
      clearTimeout(this.pending.timer);
      this.pending.reject(Error('读取已取消'));
      this.pending=null;
    }
    try{await this.reader?.cancel();}catch{}
    this.reader?.releaseLock();
    if(this.opened){
      try{await this.port.close();}catch{}
      this.opened=false;
    }
  }
}
globalThis.DriveASerial=SerialSession;
})();
