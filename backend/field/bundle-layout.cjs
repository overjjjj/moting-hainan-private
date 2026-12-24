'use strict';
const fs=require('node:fs'),path=require('node:path');
const demo=name=>fs.readFileSync(path.resolve(__dirname,'../../demo/dist',name),'utf8');
const typeScale=require('./type-scale.cjs');
const write=(name,s)=>fs.writeFileSync(path.join(process.argv[2],name),name.endsWith('.css')?typeScale(s):s);
for(const name of ['registry.css','app.css','worker.css'])write(name,fs.readFileSync(path.join(process.argv[2],name),'utf8'));
const app=demo('app.js'),admin=demo('admin.js'),mini=demo('mini.js');
function slice(source,start,end){
 const a=source.indexOf(start),b=source.indexOf(end,a);
 if(a<0||b<0)throw Error('请核对原版页面 '+start);
 return source.slice(a,b);
}
const shell=slice(app,"container.innerHTML='<div class=\"shell","if(globalThis.Admin)").replace(/<div class="sidebar-foot">.*?<\/div><\/div>(?=<\/aside>)/,'');
write('layout.js',`
const E=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const icon=(name,n=18)=>'<i data-lucide="'+E(name)+'" width="'+n+'" height="'+n+'"></i>';
const I=icon,ui={},App={icon,ui};
${slice(app,'const nav=','App.render=')}
function shell(container){${shell}}
${slice(admin,'const head=','const badgeLease')}
${slice(admin,'function table(','const field=').replace('暂无符合条件的记录','暂无记录').replace('<span>调整筛选条件或新增业务记录。</span>','')}
${slice(admin,'function stat(','function overview')}
const unread=()=>0;
${slice(mini,'function bottom()', 'function empty(')}
`);
write('lucide.min.js',demo('lucide.min.js'));
write('maintenance.js',fs.readFileSync(path.join(process.argv[2],'maintenance.js'),'utf8').replaceAll(' · ',' '));
const css=demo('style.css')+'\n'+demo('admin-light.css')+`
#powerSetup fieldset{border:0;margin:0;padding:0;min-width:0}
#powerSetup fieldset:not([hidden]){display:contents}
#powerSetup td{overflow-wrap:anywhere}
#energyView{color:#141b27;font-variant-numeric:tabular-nums}
#energyView .row{display:flex;flex-wrap:wrap;gap:12px;margin-bottom:16px}
#energyView .field{min-width:0;flex:1 1 128px}
#energyView :is(input,select){width:100%;min-height:40px;padding:8px;border:1px solid #d3dae5;border-radius:8px;background:white;color:inherit}
.energySources{display:flex;flex-wrap:wrap;gap:6px 16px}
.energySources span{white-space:nowrap}
.energyGrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(138px,1fr));gap:12px;margin:16px 0}
@media(min-width:900px){#admin-root .energyGrid{grid-template-columns:repeat(4,minmax(0,1fr))}}
.energyGrid>div{display:grid;gap:6px;padding:12px;background:#f3f7fc;border-radius:10px}
.energyGrid small,.energyGrid span{color:#495970;font-size:13px}
.energyLine{display:grid;grid-template-columns:auto 1fr auto;gap:8px;align-items:center;padding:10px 0;border-bottom:1px solid #e5ebf2;font-size:14px}
.energyLine progress{width:100%;height:10px;accent-color:#175cc8}
.energyResult details summary{cursor:pointer;list-style:none}
.energyResult p{overflow-wrap:anywhere}
`;
write('console.css',css+`
#archive{display:block;width:100%;flex:1;border:0}
#admin-root:has(iframe){display:flex;flex-direction:column;height:calc(100dvh - 68px)}
#admin-root:has(iframe)>.row{padding:10px 3% 0}
#admin-root .page-head :is(p,.eyebrow):empty{display:none}
#admin-root .panel{border-radius:16px}
#admin-root .panel .btn,#details fieldset{border-radius:8px}
#details h2{font-size:16px}
body[data-product-view=admin]{font-size:14px}
body[data-product-view=admin] .app-top>b{font-size:16px}
body[data-product-view=admin] .app-top>span{margin-left:auto;color:#455368}
#admin-root:has(iframe){padding:0;max-width:none}
#admin-root{min-width:0;width:100%}
.metric-grid>button{border:0;background:white;text-align:left;padding:0;font:inherit;color:inherit;cursor:pointer}
.metric-grid>button:hover{background:#f2f7ff}
.metric-grid>button+button{border-left:1px solid #dbe2ea}
.quick-grid .btn{min-height:60px}
#feedback:empty{display:none}
pre{white-space:pre-wrap;overflow-wrap:anywhere}
#resolve .table-wrap{grid-column:1/-1}
#geoStatus td:first-child,#alerts td:first-child{overflow-wrap:anywhere}
#geoStatus h2,#alerts h2{margin:16px 0}
textarea{width:100%;min-height:80px;background:white;color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:12px}
#details{padding:20px;margin-top:18px}
#details form{display:grid;grid-template-columns:repeat(auto-fit,minmax(185px,1fr));align-items:end;gap:14px;border-top:1px solid var(--line);margin-block:14px}
#details form label:has(textarea),#details [data-op=handle] label:has([name=event]){grid-column:1/-1}
#details [data-op=handle] .btn{align-self:end}
#details form label{min-width:0}
#details form{padding-top:16px}
#details [hidden],#decision [hidden]{display:none!important}
#details :is(input,select,textarea),#decision :is(input,button){border-radius:8px}
#details :is(input:not([type=checkbox]),select,.btn){min-height:40px}
#details fieldset{min-width:0;padding:12px}
#details input[type=checkbox]{vertical-align:middle;margin:0 6px 0 0}
#details label:has(input[type=checkbox]){line-height:1.6}
#details h2{margin:20px 0 12px}
#details .table-wrap{border-radius:10px}
#decision{width:min(410px,92vw);padding:24px;border:0;border-radius:16px;color:var(--ink);background:white}
#decision::backdrop{background:#10223d66}
#decision h2{font-size:20px;margin:0}
#decision p{font-size:14px;line-height:1.6;overflow-wrap:anywhere;color:#475569}
#decision .row{justify-content:flex-end;margin-top:20px}
#decision .btn{min-width:86px}
#view>.empty{gap:14px;padding:18px;min-height:0}
#admin-root td .empty{min-height:0;padding:14px;gap:6px}
#admin-root td .empty svg{display:none}
#details form.panel-body{padding-inline:0}
#details .field{margin:0}
#details [data-op=grant] label:has([name=geo]){display:flex;align-items:center;min-height:40px}
#details [data-op=grant] label[hidden]{display:none}
#details .panel-head{padding-inline:0}
#admin-root .row{flex-wrap:wrap}
#details p{color:var(--muted);line-height:1.7}
#details input:not([type=checkbox]),#details select{min-width:0;width:100%}
#details fieldset{border:1px solid var(--line);grid-column:1/-1}
#details fieldset label{margin-right:18px}
#details .table-wrap{overflow:auto}
#feedback{overflow-wrap:anywhere;color:#894800;padding:8px}
`);
write('mobile.css',css+'\n'+demo('mini.css')+`
body .mini-stage{display:block;padding:0;min-height:100dvh;max-width:520px;margin:auto}
.mini-tabbar{position:fixed;bottom:0;width:100%;max-width:520px;padding-bottom:max(8px,env(safe-area-inset-bottom))}
#content{padding:18px 14px 100px;overflow-wrap:anywhere}
#content .mini-welcome{margin:0 0 14px}
#content input{max-width:100%;min-width:0}
#content :is(input,.btn,select){border-radius:8px;min-height:42px}
#content :is(.field,form){min-width:0}
#connection:not(:empty),#scanError:not(:empty){padding:12px 16px;color:#854100;background:#fff3db;font-size:14px}
#content .panel+.panel{margin-top:12px}
#content .device-detail .panel+.panel{margin-top:0}
#content .mini-search input{min-height:0}
#content [hidden]{display:none!important}
#content .alert-card b{color:#a33b11}
#content .alert-card p{line-height:1.65}
#content .alert-card{border-left:4px solid #1255bc;margin:12px 0}
#content .alert-card .btn{min-height:48px;margin-right:10px}
#content .alert-card .read{color:#505d6c}
#content details{margin:16px 0}
#content form{display:grid;gap:10px;margin:12px 0}
#content{font:14px/1.5 "Microsoft YaHei",sans-serif;color:#111827}
#content h2{font-size:20px}
.account-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}
#content #notice:empty{display:none}
#content #notice:not(:empty){background:#f1f5fa;padding:12px;border-radius:8px}
#content h3{font-size:16px;margin:0}
#content .mini-welcome h2{padding-right:54px}
#content .mini-device-title :is(h3,span),#content .mini-state{white-space:normal;overflow-wrap:anywhere}
#content .mini-state{max-width:40%;line-height:1.4}
#content .mini-device-foot{padding:8px 0 0;margin-top:8px}
#content .mini-device-place{margin:10px 0}
#content .mini-device-card,#content .panel{padding:14px 16px;border-radius:16px}
#content .mini-device-symbol{border-radius:8px}
#content .device-detail{display:grid;gap:12px;margin-top:12px}
#content .device-detail .mini-device-card{cursor:default;transform:none;border-color:var(--line)}
#content .readings{margin:0;font-variant-numeric:tabular-nums}
#content .readings>div{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:4px 0}
#content .readings dt{color:#475569;flex:none;max-width:40%}
#content .readings dd{margin:0;text-align:right;font-weight:600}
#content .readings small{font-size:12px;font-weight:400;color:#475569}
#content .device-detail h3+dl{margin-top:6px}
#content .device-detail .alert-card{margin:0}
#content .entry{display:grid;gap:14px;padding:12vh 12px;text-align:center;justify-items:stretch}
#content .entry .mini-device-symbol{justify-self:center;width:52px;height:52px;background:#eaf2ff;border-radius:16px}
#content .entry h2{margin:2px 0 16px}
#content .btn{min-height:44px;font-size:14px;font-weight:600}
#content .field-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px}
#content .field-head span,#content .locked{font-size:12px;color:#425974}
#content .steps{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;margin-bottom:10px}
#content .steps span{background:#f1f5fa;color:#455773;text-align:center;font-size:12px;border-radius:7px;padding:8px 0}
#content .steps .done{color:#00634c;background:#e7f7f1}
#content .device-detail .btn{width:100%;margin-top:10px}
#content .device-detail p{margin:8px 0 0}
#content .device-detail p:empty{display:none}
#content .readings dd{min-width:0;overflow-wrap:anywhere}
#content .device-detail [data-link]{font-weight:600}
#content details summary{padding:10px 0;font-size:16px;font-weight:600}
#content .field input{font-size:16px}
#content .device-detail .panel{box-shadow:none}
#content .mini-device-foot span{font-variant-numeric:tabular-nums}
`);
