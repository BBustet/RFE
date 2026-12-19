"use strict";
const $=id=>document.getElementById(id);
const teaser=$("teaser"),reveal=$("reveal"),dialog=$("settings"),targetInput=$("target"),soundInput=$("sound");
const number=$("number"),eyebrow=$("eyebrow"),message=$("message"),footer=$("footer"),canvas=$("confetti");
const gauge=$("gauge"),gaugeTrack=$("gaugeTrack");
let state="teaser",target=null,sound=true,ctx=null,runId=0,confettiFrame=0,rollTimer=0;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function audioReady(){
 if(!sound)return;
 try{const AudioContext=window.AudioContext||window.webkitAudioContext;if(!AudioContext)return;ctx??=new AudioContext();if(ctx.state==="suspended")ctx.resume().catch(()=>{});}catch{}
}
function tone(freq,duration=.12,volume=.075,type="sine",delay=0){
 if(!sound||!ctx||ctx.state!=="running")return;
 const t=ctx.currentTime+delay,osc=ctx.createOscillator(),gain=ctx.createGain();
 osc.type=type;osc.frequency.value=freq;gain.gain.setValueAtTime(.001,t);gain.gain.exponentialRampToValueAtTime(volume,t+.012);gain.gain.exponentialRampToValueAtTime(.001,t+duration);osc.connect(gain);gain.connect(ctx.destination);osc.start(t);osc.stop(t+duration+.01);
}
function drum(){
 if(!sound||!ctx||ctx.state!=="running")return;
 const length=Math.floor(ctx.sampleRate*.115),buffer=ctx.createBuffer(1,length,ctx.sampleRate),samples=buffer.getChannelData(0);
 for(let i=0;i<length;i++)samples[i]=(Math.random()*2-1)*Math.exp(-i/(length*.21));
 const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain();src.buffer=buffer;filter.type="bandpass";filter.frequency.value=1250;filter.Q.value=.7;gain.gain.value=.18;src.connect(filter);filter.connect(gain);gain.connect(ctx.destination);src.start();
}
function stopRoll(){clearInterval(rollTimer);rollTimer=0}
function updateCount(num,final=false){
 number.textContent=num;
 // Fixed scale until the reveal avoids revealing any information about the final result.
 const max=final?Math.max(120,Math.ceil(num/20)*20):120;
 gaugeTrack.style.setProperty("--fill",100*Math.min(num,max)/max+"%");
 gaugeTrack.style.setProperty("--goal",10000/max+"%");
 gaugeTrack.setAttribute("aria-valuemax",String(max));
 gaugeTrack.setAttribute("aria-valuenow",String(num));
}
function setScene(style,num,top,headline,bottom=""){
 reveal.className="scene reveal "+style;
 gauge.hidden=style==="countdown";
 if(style==="countdown"){number.textContent=num}else{updateCount(num,style==="won"||style==="finish")}
 eyebrow.textContent=top;message.textContent=headline;footer.textContent=bottom;
}
function showSettings(){if(state!=="teaser"||dialog.open)return;targetInput.value=target??"";soundInput.checked=sound;dialog.showModal();targetInput.focus()}
$("settingsForm").addEventListener("submit",e=>{e.preventDefault();const n=Number(targetInput.value);if(!Number.isInteger(n)||n<1||n>9999)return;target=n;sound=soundInput.checked;audioReady();dialog.close();document.activeElement?.blur()});
async function fullscreen(){try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{}}
$("fullscreen").addEventListener("click",fullscreen);
async function start(){
 if(target===null){showSettings();return}
 audioReady();const id=++runId;state="countdown";teaser.hidden=true;reveal.hidden=false;
 for(let n=5;n>=1;n--){if(id!==runId)return;setScene("countdown",n,"Die Auflösung","Es geht los!");tone(190+n*25,.18,.1,"triangle");await sleep(1000)}
 if(id!==runId)return;
 await countUp(id);
}
async function countUp(id){
 state="counting";const end=Math.min(99,target-1);setScene("",0,"Passive Mitglieder","");
 stopRoll();if(sound)rollTimer=setInterval(drum,88);
 // First phase: fast numbers, slowing as the final six approach.
 const near=Math.max(0,end-6);const duration=near===0?0:Math.min(8500,Math.max(2600,near*78));
 await new Promise(resolve=>{let startTime=null;function tick(ts){if(id!==runId){resolve();return}startTime??=ts;const p=duration===0?1:Math.min(1,(ts-startTime)/duration);updateCount(Math.floor(near*(1-Math.pow(1-p,1.65))));if(p<1)requestAnimationFrame(tick);else resolve()}requestAnimationFrame(tick)});
 for(let n=near+1;n<=end;n++){if(id!==runId)return;await sleep(430+(n-near)*175);if(id!==runId)return;updateCount(n);tone(240+(n-near)*35,.1,.05,"triangle")}
 if(id!==runId)return;stopRoll();state="pause";setScene("pause",end,"Passive Mitglieder","Haben wir es geschafft?");
}
function finale(){
 if(state!=="pause")return;state="final";const won=target>=100;
 setScene(won?"won":"finish",target,"Passive Mitglieder",won?"MISSION ERFÜLLT!":"DANKE FÜR EURE UNTERSTÜTZUNG!",won?"Wette gewonnen! Gemeinsam haben wir es geschafft.":"Gemeinsam haben wir viel erreicht.");
 if(won){[261.63,329.63,392,523.25].forEach((f,i)=>tone(f,.32,.11,"triangle",i*.13));[392,523.25,659.25].forEach(f=>tone(f,.75,.055,"triangle",.65));confetti()}
 else {tone(261.63,.45,.08,"triangle");tone(329.63,.45,.07,"triangle",.25)}
}
function confetti(){
 cancelAnimationFrame(confettiFrame);if(matchMedia("(prefers-reduced-motion:reduce)").matches)return;
 const c=canvas.getContext("2d");if(!c)return;const dpr=Math.min(devicePixelRatio||1,2),w=canvas.clientWidth,h=canvas.clientHeight;canvas.width=w*dpr;canvas.height=h*dpr;c.setTransform(dpr,0,0,dpr,0,0);
 const colors=["#082e50","#245b86","#9ba6b0","#dce2e7","#5c798e","#bec7cf"];
 const pieces=Array.from({length:220},()=>({x:Math.random()*w,y:-Math.random()*h*1.1,v:2+Math.random()*4.2,s:6+Math.random()*12,a:Math.random()*Math.PI,drift:(Math.random()-.5)*2.7,color:colors[Math.floor(Math.random()*colors.length)]}));
 let origin=null;function frame(ts){origin??=ts;const elapsed=ts-origin;c.clearRect(0,0,w,h);for(const p of pieces){p.y+=p.v;p.x+=p.drift;p.a+=.07;c.save();c.translate(p.x,p.y);c.rotate(p.a);c.fillStyle=p.color;c.fillRect(-p.s/2,-p.s/4,p.s,p.s*.5);c.restore()}
 if(elapsed<12000&&state==="final"&&pieces.some(p=>p.y<h+p.s))confettiFrame=requestAnimationFrame(frame);else c.clearRect(0,0,w,h)}
 confettiFrame=requestAnimationFrame(frame);
}
function reset(){++runId;stopRoll();cancelAnimationFrame(confettiFrame);canvas.getContext("2d")?.clearRect(0,0,canvas.width,canvas.height);state="teaser";reveal.hidden=true;teaser.hidden=false}
function advance(){audioReady();if(state==="teaser")start();else if(state==="pause")finale()}
document.addEventListener("keydown",e=>{
 if(dialog.open||e.repeat||e.ctrlKey||e.metaKey||e.altKey)return;
 const key=e.key.toLowerCase();
 if(key===" "||key==="enter"){e.preventDefault();advance()}
 else if(key==="s"){e.preventDefault();showSettings()}
 else if(key==="f"){e.preventDefault();fullscreen()}
 else if(key==="m"){sound=!sound;if(sound)audioReady()}
 else if(key==="r"){e.preventDefault();reset()}
});
$("stage").addEventListener("click",()=>{if(!dialog.open)advance()});
