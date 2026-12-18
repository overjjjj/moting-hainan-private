'use strict';
// Import only review and XML comparison logic from the pinned R3 source.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../../tools/drive-a-r3');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const catalog=require(path.join(root,'demo/dist/drive-a-catalog.js'));
const protocol=read('demo/dist/drive-a.js'),transfer=read('demo/dist/drive-a-transfer.js');
function part(s,from,to){
 const a=s.indexOf(from),b=s.indexOf(to,a);
 if(a<0||b<a)throw Error('R3 source changed: '+from);
 return s.slice(a,b);
}
const xml=read('tools/drive-a-acceptance/A-7.5kW.xml');
const code=[
 ';const reviewDriveA=(()=>{',
 'const catalog={hex:'+catalog.hex.toString()+',byAddress:new Map('+JSON.stringify([...catalog.byAddress].map(([a,{name,code}])=>[a,{name,code}]))+')},C=catalog;',
 part(protocol,'function check(','function config('),
 part(protocol,'function crc(','const split='),
 part(protocol,'function decode(','// Only adjacent'),
 part(protocol,'function parseReview(','function parseLog('),
 part(transfer,'const model=','const core='),
 'const xml='+JSON.stringify(xml)+';',
 fs.readFileSync(path.join(__dirname,'review-a.js'),'utf8'),
 'return renderA;})();'
].join('\n');
if(/simulator|navigator\.serial|function (request|plan|configure)\(/.test(code))throw Error('Unexpected R3 transport');
fs.appendFileSync(path.join(process.argv[2],'quick.js'),'\n'+code);
