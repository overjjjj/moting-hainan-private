const {words}=require('../isf.cjs');

// A single MQTT message may contain several complete RTU replies.
// Only 2-word replies match the automatic voltage report template.
function voltages(hex,station=1){
 if(!/^(?:[a-f0-9]{2}){7,512}$/i.test(hex))throw Error('invalid message');
 const data=Buffer.from(hex,'hex'), readings=[];
 for(let at=0;at<data.length;){
  const offset=data[at+2]===0?4:3, size=data[at+offset-1];
  if(![2,4,14].includes(size))throw Error('unsupported length');
  const end=at+offset+size+2;
  if(end>data.length)throw Error('truncated frame');
  const values=words(data.subarray(at,end).toString('hex').match(/../g).join('-'),size/2,station);
  if(size===4)readings.push(values);
  at=end;
 }
 return readings;
}
module.exports={voltages};
