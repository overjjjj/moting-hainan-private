const test=require('node:test'),assert=require('node:assert/strict');
const {voltages}=require('./frames.cjs');
const a='01030413bd00006e93',b='01030413c200005f4b';
test('two valid reports and a one-word reply',()=>{
 assert.deepEqual(voltages(a+'0103020003f845'+b),[[5053,0],[5058,0]]);
 assert.deepEqual(voltages('0103020063f86d'),[]);
});
test('no partial acceptance or cross-message reconstruction',()=>{
 for(const hex of [a+'00',a.slice(0,-2),a+b.slice(0,-2)+'00','02030413bd00006e93','abcd',a.repeat(60)])
  assert.throws(()=>voltages(hex));
});
