'use strict';
// Local tangent plane in metres. All vertices share the approved point's CRS.
function xy(p,o){
 const scale=6371000*Math.PI/180;
 return [(p.lon-o.lon)*scale*Math.cos(o.lat*Math.PI/180),(p.lat-o.lat)*scale];
}
function cross(a,b,c){return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])}
function polygonDistance(p,shape){
 const q=xy(p,shape),v=shape.vertices.map(a=>xy(a,shape));
 let inside=false,min=Infinity;
 for(let i=0;i<v.length;i++){
  const [x,y]=v[i],[u,w]=v[(i+1)%v.length],dx=u-x,dy=w-y;
  const t=Math.max(0,Math.min(1,((q[0]-x)*dx+(q[1]-y)*dy)/(dx*dx+dy*dy)));
  min=Math.min(min,Math.hypot(q[0]-x-t*dx,q[1]-y-t*dy));
  if((y>q[1])!==(w>q[1])&&q[0]<x+(q[1]-y)*dx/dy)inside=!inside;
 }
 return inside?-min:min;
}
function polygon(x){
 const a=x.vertices;
 if(!Array.isArray(a)||a.length<3||a.length>100)throw Error('请按边界顺序填写 3 至 100 个顶点');
 const vertices=a.map(({lat,lon})=>{
  if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)throw Error('顶点无效');
  return {lat,lon};
 });
 const v=vertices.map(p=>xy(p,x)),n=v.length;
 for(let i=0;i<n;i++){
  const a=v[i],b=v[(i+1)%n];
  if(Math.hypot(...a)>20000||Math.abs(cross(a,b,v[(i+2)%n]))<1e-6)throw Error('顶点超出场区、重复或相邻三点共线');
  for(let j=i+2;j<n;j++){
   if(!i&&j===n-1)continue;
   const c=v[j],d=v[(j+1)%n];
   if([0,1].some(k=>Math.max(a[k],b[k])<Math.min(c[k],d[k])||Math.max(c[k],d[k])<Math.min(a[k],b[k])))continue;
   if(cross(a,b,c)*cross(a,b,d)<=0&&cross(c,d,a)*cross(c,d,b)<=0)throw Error('围栏边界交叉或重叠');
  }
 }
 if(polygonDistance(x,{...x,vertices})>=-Math.max(20,x.limit,x.accuracy))throw Error('参考点必须在围栏内且留足精度缓冲');
 return vertices;
}
module.exports={polygon,polygonDistance};
