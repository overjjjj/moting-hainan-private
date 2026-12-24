'use strict';
const $=k=>document.getElementById(k);
const key=location.hash.slice(1)||sessionStorage.work;
if(key){sessionStorage.work=key;history.replaceState(null,'','/')}
let job,busy=false;
const photos={};
async function compress(file){
 const img=new Image(),url=URL.createObjectURL(file);
 try{
  img.src=url;await img.decode();
  const c=document.createElement('canvas'),scale=Math.min(1,1440/Math.max(img.width,img.height));
  c.width=Math.round(img.width*scale);c.height=Math.round(img.height*scale);
  c.getContext('2d').drawImage(img,0,0,c.width,c.height);
  return c.toDataURL('image/jpeg',.8).split(',')[1];
 }finally{URL.revokeObjectURL(url)}
}
async function request(op,slot,file){
 if(busy)return;
 busy=true;$('error').textContent='';$('actions').setAttribute('aria-busy','true');
 const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),25000);
 try{
  const location=op==='detect'?await new Promise(resolve=>{
   if(!navigator.geolocation)return resolve(null);
   setTimeout(()=>resolve(null),5000);
   navigator.geolocation.getCurrentPosition(({coords,timestamp})=>resolve({lat:coords.latitude,lon:coords.longitude,accuracy:coords.accuracy,time:Math.floor(timestamp),crs:'WGS84'}),()=>resolve(null),{timeout:4500,maximumAge:0,enableHighAccuracy:true});
  }):undefined;
  const jpeg=file?await compress(file):undefined;
  const r=await fetch('/work',{method:'POST',signal:abort.signal,headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({op,slot,jpeg,location,ver:job?.ver})});
  const data=await r.json();
  if(!r.ok)throw Error(data.error||'请重新扫码');
  if(data.reviewed){
   delete sessionStorage.work;
   if(data.access){
    sessionStorage.access=data.access;sessionStorage.targetJob=data.id;
    window.location.replace('/mobile');
   }else{
    $('name').textContent='安装已复核';$('steps').replaceChildren();$('error').textContent='';
    $('actions').innerHTML='<aside>未授权手机调试</aside>';
   }
   return;
  }
  job=data;
  if(slot)photos[slot]=jpeg;
  if(op==='get')for(const k of ['motor','cabinet'])photos[k]=data[k+'Image'];
  draw();
 }catch(e){
  $('error').textContent=e instanceof TypeError||e.name==='AbortError'?'连接中断，请连接现场 Wi-Fi 后刷新任务。':e.message;
  if(!job)$('name').textContent='暂时无法打开';
  $('actions').innerHTML='<button id="retry">刷新任务</button>';
  $('retry').onclick=()=>request('get');
 }finally{clearTimeout(timer);busy=false;$('actions').removeAttribute('aria-busy')}
}
function draw(){
 const {name,id,place,checked,motor,cabinet,done,issue}=job;
 $('name').textContent=name;$('place').textContent=place+'　'+id;
 $('mode').textContent='设备只读';
 const ready=motor&&cabinet;
 const rows=[['扫码',true,'任务已匹配'],['检测',checked,checked?('未检测到故障'):'请核对设备名称'],['拍照',ready,(+motor + +cabinet)+' / 2 张已保存'],['完成安装',done,done?'待复核':ready?'请核对照片后提交':'拍齐两张后提交']];
 $('steps').innerHTML=rows.map(([label,ok,tip],i)=>'<section class="'+(ok?'ok':rows.findIndex(a=>!a[1])===i?'now':'')+'"><i>'+(ok?'✓':i+1)+'</i><div><b>'+label+'</b><small>'+tip+'</small></div></section>').join('');
 $('error').textContent=issue||(checked&&!job.located?'定位待补，请技术员复核':'');
 const actions=$('actions');actions.replaceChildren();
 if(done){
  const status=document.createElement('aside');
  status.textContent=job.number?'等待技术员复核　配对号 '+job.number:'安装已提交';
  actions.append(status);
  if(job.number)setTimeout(()=>request('get'),2000);
  return;
 }
 if(checked)for(const [slot,title] of [['motor','电机全景'],['cabinet','控制柜外观']]){
  const label=document.createElement('label');
  if(job[slot]){
   const img=document.createElement('img');img.src='data:image/jpeg;base64,'+photos[slot];label.append(img);label.className='saved';
  }
  label.append((job[slot]?'重拍':'拍摄')+title);
  const input=document.createElement('input');input.type='file';input.accept='image/*';input.setAttribute('capture','environment');input.id=slot;
  input.onchange=()=>{if(input.files[0])request('photo',slot,input.files[0])};
  label.append(input);actions.append(label);
 }
 if(!checked||ready){
  const button=document.createElement('button');button.textContent=checked?'完成安装':'一键检测';
  button.onclick=()=>request(checked?'finish':'detect');actions.append(button);
 }
}
request('get');
