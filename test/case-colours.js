module.exports=async({js,shot,log,P,wait})=>{
 // colour fidelity of the REAL gpu output vs camera jpeg, all brands
 for (const f of ['SonyA7IV.ARW','SonyA7III.ARW','CanonR3.CR3','CanonR8.CR3','NikonD810.NEF','NikonD4.NEF','CanonM50.CR3']) {
  const r = await js(`const p=${JSON.stringify(P+'/'+f)};const t=performance.now();await openFile(p);const ms=Math.round(performance.now()-t);const d=D();if(!d?.im)return 'FAILED '+$('#msg').textContent;
   const b=await api.decode(p),n=new DataView(b.buffer,b.byteOffset).getUint32(0,true),m=d.im.meta,j=await jpegPixels(b.slice(4+n,4+n+m.thumbLen));
   const M=eng.measure(d.im,newEdit(0));// sensor orientation
   const c=new OffscreenCanvas(M.w,M.h),x=c.getContext('2d');const s=new OffscreenCanvas(j.width,j.height);s.getContext('2d').putImageData(j,0,0);x.imageSmoothingQuality='high';x.drawImage(s,0,0,M.w,M.h);const J=x.getImageData(0,0,M.w,M.h).data;const e=[];
   for(let y=8;y<M.h-8;y+=3)for(let X=8;X<M.w-8;X+=3){const i=(y*M.w+X)*4;const a=jsLab([M.d[i]/255,M.d[i+1]/255,M.d[i+2]/255]),q=jsLab([J[i]/255,J[i+1]/255,J[i+2]/255]);e.push(100*Math.hypot(a[0]-q[0],a[1]-q[1],a[2]-q[2]));}
   e.sort((a,b)=>a-b);const out=[ms+'ms',d.im.w+'x'+d.im.h,'median dE',e[e.length>>1].toFixed(2),'p90',e[e.length*.9|0].toFixed(2),'wb',d.im.wb0.t].join(' ');return out;`);
  log(f, r); await shot('c_'+f); await js('await closeDoc(D(),true)');
 }
};
