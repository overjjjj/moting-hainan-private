import json,sys,math,hashlib,zipfile
from pathlib import Path
from datetime import timezone,timedelta,datetime
import openpyxl
p=Path(sys.argv[1])
def tm(t):return datetime.fromtimestamp(t/1000,timezone(timedelta(hours=8))).strftime('%Y-%m-%d %H:%M')
def check(a,b):
 if isinstance(b,(int,float)): assert type(a) in (int,float) and math.isclose(a,b,abs_tol=1e-8), (a,b)
 else:assert a==b,(a,b)
A=3.8*math.sqrt(3)
profiles={'auto':[5.25,4,A*.8,A*.75,0,None],'meter':[5.25]+[None]*5,'power':[4,4,None,None,0,None],'estimate':[None,None,A*.8,None,None,None],'reference':[None,None,None,A*.75,None,None]}
profiles['full']=[4]*24
for name,test in profiles.items():
 file=p/(name+'.xlsx');w=openpyxl.load_workbook(file,data_only=False)
 assert not w._external_links
 assert all(c.data_type!='f' for sh in w for row in sh for c in row)
 q=json.loads(file.with_suffix('.json').read_text(encoding='utf-8-sig'))
 s=w['汇总'];d=w['明细']
 for addr,k in [('C4','id'),('E4','side'),('G4','method'),('C5','timezone')]:check(s[addr].value,q[k])
 check(s['F5'].value,tm(q['cutoff']))
 check(s['C6'].value,tm(q['selected']['begin']));check(s['D6'].value,tm(q['selected']['end']))
 expected={'选定周期':'selected','今日':'today','昨日':'yesterday','近 24 小时':'last24','本周':'week','上周':'lastWeek','本月':'month','本年':'year','累计':'cumulative'}
 for i in range(8,17):
  v=q[expected[s.cell(i,2).value]]
  for k,field in enumerate([tm(v['begin']),tm(v['end']),v['valid'],v['expected'],v['kwh'],v['total'],v['average'],v['effective'],v['label'],*[v['sources'][m]['kwh'] for m in ['实测','功率积分','估算','参考估算']],v['status']],3):check(s.cell(i,k).value,field)
 assert len(q['rows'])==len(test)
 for i,(row,num) in enumerate(zip(q['rows'],test),5):
  check(d.cell(i,2).value,tm(row['begin']));check(d.cell(i,3).value,tm(row['end']))
  check(d.cell(i,4).value,num);check(row['kwh'],num)
  check(d.cell(i,5).value or '',row.get('method') or '')
  if num==None:assert d.cell(i,6).value
 valid=[a for a in test if a!=None];check(s['G8'].value,sum(valid));check(s['J8'].value,sum(valid)/len(valid))
 if name!='full':assert s['H8'].value==s['I8'].value==None
 else: assert s['H8'].value==96 and s['I8'].value==4
 if name=='auto':
  assert d['G5'].value=='000021' and d['G5'].data_type=='s'
  assert d['H5'].value=='=1+2' and d['H5'].data_type=='s'
  assert q['rows'][0]['revision'] and json.loads((p/'before.json').read_text(encoding='utf8'))['rows'][0]['kwh']==4
 print(name,len(valid),round(sum(valid),6),round(sum(valid)/len(valid),6),'PASS',hashlib.sha256(file.read_bytes()).hexdigest()[:12])
print('6 xlsx / 54 summary rows / 54 hourly rows OK')
