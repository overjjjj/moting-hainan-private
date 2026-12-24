"""Independently reconcile browser downloads using only the Python standard library."""
import json, math, sys, zipfile
from pathlib import Path
from datetime import datetime, timedelta, timezone
from xml.etree import ElementTree as ET

folder=Path(sys.argv[1])
def stamp(t):
    return datetime.fromtimestamp(t/1000,timezone(timedelta(hours=8))).strftime('%Y-%m-%d %H:%M')
def read(book,i,strings):
    sheet=ET.fromstring(book.read(f'xl/worksheets/sheet{i}.xml'))
    assert not sheet.findall('.//{*}f')
    result={}
    for cell in sheet.findall('.//{*}c'):
        val=cell.findtext('{*}v')
        if val is None: continue
        typ=cell.get('t','n')
        assert typ in ['n','s']
        result[cell.get('r')]=strings[int(val)] if typ=='s' else float(val)
    return result
def equal(a,b,where):
    if isinstance(b,(int,float)):
        assert isinstance(a,float) and math.isclose(a,b,abs_tol=1e-10), (where,a,b)
    else:
        assert a==b,(where,a,b)
def check(name):
    data=json.loads((folder/(name+'.json')).read_text('utf8'))
    with zipfile.ZipFile(folder/(name+'.xlsx')) as book:
        assert book.testzip() is None
        assert not any('externalLinks' in f for f in book.namelist())
        xml=ET.fromstring(book.read('xl/sharedStrings.xml'))
        strings=[''.join(n.itertext()) for n in xml]
        assert not any(k in str(strings) for k in ['Bearer','隔离复核','隔离租户','测试塘','密码','token'])
        top,detail=[read(book,i,strings) for i in (1,2)]
    for addr,v in {'C4':data['id'],'E4':data['side'],'G4':data['method'],'C5':data['timezone'],'F5':stamp(data['cutoff']),'C6':stamp(data['selected']['begin']),'D6':stamp(data['selected']['end'])}.items():
        equal(top.get(addr),v,addr)
    for i,key in enumerate(['selected','today','yesterday','last24','week','lastWeek','month','year','cumulative'],8):
        v=data[key]
        for col,expected in zip('CDEFGHIJKLMNOP',[stamp(v['begin']),stamp(v['end']),v['valid'],v['expected'],v['kwh'],v['total'],v['average'],v['effective'],v['label'],*[s['kwh'] for s in v['sources'].values()],v['status']]):
            equal(top.get(col+str(i)),expected,(key,col))
    vals=[]
    for i,v in enumerate(data.get('hours',data['rows']),5):
        for col,expected in zip('BCDEFGHIJ',[stamp(v['begin']),stamp(v['end']),v['kwh'],v['method'] or None,v['reason'] or '完整',v.get('meter'),v.get('range'),'已修订' if v.get('revision') else None,next((b.get('profile') for b in v['basis'] if b['method']==v['method']),None)]):
            equal(detail.get(col+str(i)),expected,(i,col))
        if detail.get('D'+str(i)) is not None: vals.append(detail['D'+str(i)])
    equal(sum(vals) if vals else None,top.get('G8'),'sum')
    assert len(vals)==top['E8'] and len(data.get('hours',data['rows']))==top['F8']
    if name=='auto':
        assert detail['G5']=='000021' and detail['H5']=='=1+2'
        assert detail['D9']==0 and 'D10' not in detail and 'I8' not in top
    print('PASS',name,len(vals),top.get('G8'),data['method'])
for file in ['auto','meter','power','estimate','reference']:
    check(file)
if (folder/'full.xlsx').exists(): check('full')
