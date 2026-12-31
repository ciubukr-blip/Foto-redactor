module.exports=async({js,shot,log,P,wait,win})=>{
 const ev=async(t,x,y,o={})=>win.webContents.sendInputEvent({type:t,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1,...o});
 const drag=async(a,b,n=8)=>{await ev('mouseMove',...a);await ev('mouseDown',...a);for(let i=1;i<=n;i++){await ev('mouseMove',a[0]+(b[0]-a[0])*i/n,a[1]+(b[1]-a[1])*i/n,{buttons:1,modifiers:['leftButtonDown']});await wait(40);}await ev('mouseUp',...b);await wait(250);};
 const at=(u,v)=>js(`const r=$('#stage').getBoundingClientRect(),p=uvToScr(${u},${v});return [r.left+p[0],r.top+p[1]]`);
 const px=()=>js(`const M=eng.measure(D().im,D().edit);window.pxAt=(u,v)=>{const o=uvToOut(D().im,D().edit.geo,u,v),f=outSize(D().im,D().edit.geo),i=((o[1]/f[1]*M.h|0)*M.w+(o[0]/f[0]*M.w|0))*4;return [...M.d.slice(i,i+3)]};return [pxAt(.3,.15),pxAt(.8,.35),pxAt(.7,.9)]`);
 await js(`await openFile(${JSON.stringify(P+'/CanonM50.CR3')})`); await wait(500); const p0=await px(); log('base',JSON.stringify(p0));
 // colour control point on the sky via real mouse input
 await js(`setTool('colorcp')`); let a=await at(.3,.15); await ev('mouseDown',...a); await ev('mouseUp',...a); await wait(300);
 log('cp', await js(`return JSON.stringify(D().edit.steps[0].enh[0].p.pts)`));
 // drag brightness knob down (arm 2): X=x+12+43, Y=y+37
 await drag([a[0]+55,a[1]+37],[a[0]+20,a[1]+37]); await drag([a[0]+55,a[1]+71],[a[0]+90,a[1]+71]);
 log('cp2', await js(`const q=D().edit.steps[0].enh[0].p.pts[0];return JSON.stringify([q.B,q.C,q.S])`), JSON.stringify(await px())); await shot('3cp');
 await js(`S.show.mask=2;render()`); await shot('3mask'); await js(`S.show.mask=0;render()`);
 // step with gradient + brush selection
 await js(`addEnh('satwarm');curStep().enh[0].p.warm=100;setTool('linear')`); await drag(await at(.5,.98),await at(.5,.6)); log('grad',await js(`return JSON.stringify([curStep().sel.base,curStep().sel.layers.length])`));
 await js(`S.o.size=8;S.o.add=true;setTool('brush')`); await drag(await at(.7,.3),await at(.9,.3)); log('brush',await js(`return JSON.stringify([curStep().sel.layers.length,curStep().sel.layers[1]?.pts.length])`)); await js(`S.show.mask=1;render()`); await shot('3overlay'); await js(`S.show.mask=0;setTool('select')`);
 log('after grad',JSON.stringify(await px()));
 for(const k of ['levels','autolev','dlight','lch','colbal','boost','gauss','highpass','usm','nr','effect','grain','crange','colorize','bw','conbri']) { const r=await js(`const n=D().edit.steps.length;addEnh('${k}');${k==='lch'?'curStep().enh[0].p.v[0][0]=40;':''}${k==='levels'?'curStep().enh[0].p.c.rgb.pts=[[0,0],[.5,.65],[1,1]];':''}${k==='colbal'||k==='conbri'?'curStep().enh[0].p.bri=40;':''}const b=eng.measure(D().im,{...D().edit,steps:D().edit.steps.slice(0,-1)}).d.slice(),M=eng.measure(D().im,D().edit);let s=0,bad=0;for(let i=0;i<b.length;i++)s+=Math.abs(b[i]-M.d[i]);const e=eng.gl.getError();hist('undo','redo');return [(s/b.length).toFixed(2),e,D().edit.steps.length===n]`); log(' ',k,JSON.stringify(r)); }
};
