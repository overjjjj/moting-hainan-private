const $=s=>document.querySelector(s);
const key=location.hash.slice(1)||sessionStorage.getItem('pilot');
if(key){sessionStorage.setItem('pilot',key);history.replaceState(null,'','/')}
async function api(route,body){
 const r=await fetch('/api/v1'+route,{method:body?'POST':'GET',body,headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(4000)});
 const data=await r.json();
 if(!r.ok)throw Error(data?.error||'请重新打开本次启动的链接');
 return data;
}
function stamp(t){
 return new Date(t+28800000).toISOString().slice(5,19).replace('T',' ');
}
function node(tag,text){
 const n=document.createElement(tag);n.textContent=text;return n;
}
function value(k,v){
 if(v==null)return '暂无读数';
 if(k==='state')return ['未知','正转','反转','停机'][v]||'未知 '+v;
 if(k==='fault')return v===0?'0':v+' · 待核实';
 return v;
}
let version=0;
async function update(){
 const seq=++version;
 try{
  const {user,devices,metrics,status,access}=await api('/overview');
  if(seq!==version)return;
  document.body.className=user;
  $('#title').textContent={monitor:'运行监控',mini:'我的电机',admin:'设备管理'}[user];
  $('#status').textContent=status;
  $('form').hidden=!!devices.length||user!=='mini';
  $('section').hidden=!devices.length;
  if(!devices.length)return;
  const d=devices[0],route='/devices/'+d.device_id;
  if(!$('#metric').length)for(const m of metrics.slice(0,5))$('#metric').add(new Option(m.name+' · '+m.unit,m.id));
  const sec=+$('#sec').value;
  const [state,rows,log]=await Promise.all([api(route+'/state'),access.history?api(route+'/trend?sec='+sec+'&metric='+$('#metric').value):[],access.audit?api('/audit'):[]]);
  if(seq!==version)return;
  $('#name').textContent=d.device_name+'　'+d.device_id;
  $('#description').textContent=(user==='admin'?d.channel_id+' · 站号 '+d.station+' · 区县待登记　':'')+(state?'最后接收 '+stamp(state.received):'等待助手记录');
  $('#cards').replaceChildren(...metrics.map(m=>{
   const card=node('div',m.name+(m.unit==='原值'||m.unit==='V'?' / '+m.unit:''));
   card.append(node('strong',value(m.id,state?.values[m.id])),node('small',state?.times[m.id]?stamp(state.times[m.id]):'—'));
   return card;
  }));
  $('article').hidden=!access.history;
  $('aside').hidden=!access.audit;
  $('#log').replaceChildren(...log.map(r=>node('p',stamp(r.occurred_at)+'　'+({local:'本机',mini:'扫码用户',admin:'管理员',monitor:'监控员'}[r.actor_id]||r.actor_id)+'　'+r.action+'　'+r.entity_id.split('/').at(-1))));
  const max=Math.max(1,...rows.map(r=>r.avg_value));
  const end=rows.at(-1)?.bucket_at;
  const visible=rows.filter(r=>end-r.bucket_at<120*sec*1000);
  $('#chart').replaceChildren();
  if(visible.length){
   for(let t=visible[0].bucket_at;t<=end;t+=sec*1000){
    const row=visible.find(r=>r.bucket_at===t),bar=node('i','');
    bar.style.height=row?Math.max(1,row.avg_value/max*100)+'%':'0';
    bar.title=stamp(t)+'　'+(row?row.avg_value.toFixed(2):'缺测');
    $('#chart').append(bar);
   }
  }
  $('tbody').replaceChildren(...visible.reverse().map(r=>{
   const tr=node('tr','');
   for(const v of [stamp(r.bucket_at),r.min_value,+r.avg_value.toFixed(2),r.max_value,r.sample_count])tr.append(node('td',v));
   return tr;
  }));
 }catch(e){
  if(seq===version){$('section').hidden=true;$('form').hidden=true;$('#status').textContent='数据服务暂不可用 · '+e.message}
 }
}
$('form').onsubmit=async e=>{
 e.preventDefault();
 try{await api('/scans',$('input').value);await update()}catch(err){$('#msg').textContent=err.message}
};
$('#sec').onchange=$('#metric').onchange=update;
if(key){update();setInterval(update,5000)}
