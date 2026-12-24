'use strict';
const {createHash,randomUUID}=require('node:crypto');
const hash=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex');
function issue(store,{id,ver,by},brief=false){
 const d=store.get(id);
 if(ver!==undefined&&ver!==d.ver)throw Error('档案版本已变化，请刷新后核对');
 if(typeof by!=='string'||!by.trim()||by.length>100)throw Error('请登记导出人');
 const pack=store.pack(id);
 if(pack.runs.some(r=>!r.closed))throw Error('请先封存本台采集轮次再导出');
 const uid=randomUUID(),at=Date.now();
 const day=new Date(at+28800000).toISOString().slice(0,10);
 const meta={uid,day,version:d.ver,scope:brief?'脱敏摘要':'内部原件',result:'待现场核验'};
 const count=kind=>pack.evidence.filter(e=>e.kind===kind).length;
 const events=pack.location.events;
 // Only fixed labels, numbers and booleans may leave the internal record.
 const index={
  A01:{已绑定:!!d.b},A02:{已生成标识:!!d.code},A03:{采样数:pack.samples.length},
  A04:{照片数:pack.photos.length,已提交:!!d.work?.done},A05:{已复核:!!d.review},
  A06:{同屏见证:'另附截图'},A07:{授权数:count('grant'),撤销数:count('revoke')},
  A08:{过期与恢复:'另附截图'},A09:{有手机安装点:!!d.work?.installation,审批数:count('approve')},
  A10:{位置记录数:count('position')},A11:{越界数:events.length,确认数:events.filter(e=>e.ackAt).length,恢复数:events.filter(e=>e.recovered).length,迁移数:events.filter(e=>e.migratedAt).length},
  A12:{断网补报:'另附日志'},A13:{外网:'另验'},A14:{微信:'另验'},A15:{控制:'需现场确认',手机申请:count('手机调试申请'),现场确认:count('现场确认'),结果待核:pack.evidence.filter(e=>e.kind==='现场调试'&&e.result?.includes('未知')).length},
  A16:pack.runs.filter(r=>!r.heartbeatOnly&&!r.commission).map(r=>({工况:r.stage,观察完整:r.closed>=r.end,最低CSQ:r.summary?.min??null,中位CSQ:r.summary?.median??null,
   未知99:r.summary?.unknown??null,超时:r.summary?.timeout??null,应收:r.summary?.expected??null,实收:r.summary?.received??null,
   回传率:r.summary?.rate??null,漏报:r.summary?.missed??null,超额:r.summary?.extra??null,重复:r.summary?.duplicates??null,超计划:r.summary?.overrun??false,结果:r.summary?.result??'待复验',
   最大空窗秒:r.summary?.gapSeconds??null,恢复秒:r.summary?.reconnectSeconds??null,未核包:r.unverified,来源:r.source??'未知',模块深度:r.moduleDepth??'',覆土:r.cover??'',天线:r.antennaPosition??'',运营商:r.carrier??r.operator??'',SIM:r.simId??'',照片编号:r.photoRefs??'',日志编号:r.logRef??''}))
 };
 const result=brief?{meta,index}:{...pack,meta:{...meta,at,by:by.trim()},index};
 if(!brief)delete result.job.code;
 result.sha256=hash(result);
 store.extra.recordExport(id,by,{uid,at,scope:meta.scope,sha256:result.sha256});
 return result;
}
module.exports={issue};
if(require.main===module){
 try{
  const {sha256,...body}=JSON.parse(require('node:fs').readFileSync(process.argv[2],'utf8'));
  if(!body.meta?.uid||!body.index||hash(body)!==sha256)throw Error();
  console.log('内容摘要一致',body.meta.uid,sha256);
 }catch{console.error('校验失败，请核对第六批单台证据文件');process.exitCode=1}
}


