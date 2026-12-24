'use strict';
const {randomBytes,scryptSync,timingSafeEqual,createHash}=require('node:crypto');
const digest=x=>createHash('sha256').update(x).digest('hex');
function identity(db){
 db.exec('CREATE TABLE IF NOT EXISTS accounts(login TEXT PRIMARY KEY,salt TEXT,verifier BLOB,scope TEXT UNIQUE)');
 const sessions=new Map(),failed=new Map();
 function add(login,password,scope){
  if(typeof login!=='string'||!/^[-\w\u4e00-\u9fff]{2,48}$/.test(login)||typeof password!=='string'||password.length<12||password.length>128)throw Error('账号需 2–48 位，密码需 12–128 位');
  if(db.prepare('SELECT 1 FROM accounts WHERE login=?').get(login))throw Error('账号已存在，请使用新账号');
  const salt=randomBytes(16).toString('hex');
  db.prepare('INSERT INTO accounts VALUES(?,?,?,?)').run(login,salt,scryptSync(password,salt,32),scope);
 }
 function verify(name,password){
  const now=Date.now(),row=db.prepare('SELECT * FROM accounts WHERE login=?').get(name);
  if(!row||typeof password!=='string'||password.length>128)throw Error('登录失败');
  const f=failed.get(name);
  if(f?.until>now&&f.n>=5)throw Error('请稍后重试');
  if(!timingSafeEqual(row.verifier,scryptSync(password,row.salt,32))){
   failed.set(name,f?.until>now?{...f,n:f.n+1}:{until:now+300000,n:1});
   throw Error('登录失败');
  }
  failed.delete(name);
  return row;
 }
 function login(name,password){
  const now=Date.now(),row=verify(name,password);
  if(row.scope.startsWith('tech:'))throw Error('登录失败');
  for(const [k,s] of sessions)if(s.login===name||s.until<=now)sessions.delete(k);
  return {key:session(row.scope,now+3600000,name)};
 }
 function session(scope,until,login){
  const key=randomBytes(32).toString('hex');
  sessions.set(digest(key),{login,scope,until});
  return key;
 }
 function scope(key){
  const h=digest(key),session=sessions.get(h);
  if(!session)return h;
  if(session.until<=Date.now()){sessions.delete(h);throw Error('会话已过期')}
  return session.scope;
 }
 db.exec('CREATE TABLE IF NOT EXISTS technicians(login TEXT PRIMARY KEY,name TEXT UNIQUE,created INTEGER,disabled INTEGER)');
 function manage(op,x){
  if(op==='techList')return db.prepare('SELECT * FROM technicians ORDER BY created').all();
  if(op==='techDisable'){
   if(!db.prepare('UPDATE technicians SET disabled=? WHERE login=? AND disabled IS NULL').run(Date.now(),x.login).changes)throw Error('账号不存在或已停用');
   return {ok:true};
  }
  if(op!=='techAdd'||typeof x.name!=='string'||!x.name.trim()||x.name.length>100)throw Error('请填写技术员姓名');
  db.exec('BEGIN IMMEDIATE');
  try{
   add(x.login,x.password,'tech:'+randomBytes(16).toString('hex'));
   db.prepare('INSERT INTO technicians VALUES(?,?,?,NULL)').run(x.login,x.name.trim(),Date.now());
   db.exec('COMMIT');return {login:x.login};
  }catch(e){db.exec('ROLLBACK');throw Error(e.message.includes('UNIQUE')?'技术员姓名已登记':e.message)}
 }
 function sign(x,assigned){
  const t=db.prepare('SELECT * FROM technicians WHERE login=? AND disabled IS NULL').get(x.techLogin||'');
  if(!t)throw Error('请使用有效的独立技术员账号');
  const row=verify(t.login,x.techPassword);
  if(!row.scope.startsWith('tech:')||assigned&&assigned!==t.name)throw Error('请由本单指定技术员签认');
  return {login:t.login,by:t.name};
 }
 return {add,login,session,scope,manage,sign,logout:key=>sessions.delete(digest(key))};
}
module.exports={identity};
