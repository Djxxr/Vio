const DIR=process.env.BENCH_DIR||require('os').tmpdir()+'/vio-bench';
// makes a profile past the welcome screen: node prep.cjs <bin> <ud>
const {spawn}=require('child_process'),fs=require('fs');const C=require('./cdp.cjs');const [,,bin,ud]=process.argv;fs.rmSync(ud,{recursive:true,force:true});fs.mkdirSync(ud,{recursive:true});
const p=spawn(bin,['--remote-debugging-port=9777','--no-sandbox'],{env:{...process.env,XDG_CONFIG_HOME:ud},stdio:'ignore',detached:true});
(async()=>{const t=await C.find(9777,/dist\/index\.html/);const c=await C.attach(t);for(let i=0;i<60;i++){await C.sleep(500);if(await c.ev("(()=>{const b=document.querySelector('.onb-skip');b?.click();return !!b})()"))break}await C.sleep(2500);await c.ev('window.close()');await C.sleep(2500);try{process.kill(-p.pid)}catch{}console.log('prep ok');process.exit()})();
