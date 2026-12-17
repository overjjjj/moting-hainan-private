'use strict';
// Keep the original layouts, mapping their text sizes to the field UI scale.
module.exports=function typeScale(css,monitor=false){
 return css.replace(/(font(?:-size)?:\s*(?:(?:bold|\d00) )?)(?:clamp\((\d+)px,[^)]+\)|(\d+)px|\.7em)/g,(_,prefix,min,px)=>{
  const size=Number(min||px||14);
  if(monitor)return prefix+(size<15?14:size<22?18:size<32?24:40)+'px';
  return prefix+(size<14?12:size<16?14:size<20?16:20)+'px';
 });
};
