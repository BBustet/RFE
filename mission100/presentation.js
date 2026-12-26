"use strict";
const $=id=>document.getElementById(id);
const teaser=$("teaser"),reveal=$("reveal"),dialog=$("settings"),targetInput=$("target"),soundInput=$("sound");
const number=$("number"),eyebrow=$("eyebrow"),message=$("message"),footer=$("footer"),canvas=$("confetti");
const gauge=$("gauge"),gaugeTrack=$("gaugeTrack");
let state="teaser",target=null,liveTarget=null,rehearsal=false,sound=true,ctx=null,runId=0,confettiFrame=0,rollTimer=0,heartTimer=0,musicBus=null,musicStep=0,songBuffer=null,songSource=null,songGain=null,songLoad=0;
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
// Original trailer-style suspense score: pedal bass, short bowed-string figures,
// dark brass-like accents and increasing dissonance instead of a lounge arpeggio.
function musicNote(bus,freq,duration,volume,type="sine",attack=.04,cutoff=1200,slide=0,detune=0){
 if(!ctx||ctx.state!=="running"||!sound||!bus)return;
 const t=ctx.currentTime,osc=ctx.createOscillator(),gain=ctx.createGain(),filter=ctx.createBiquadFilter();
 osc.type=type;osc.frequency.setValueAtTime(freq,t);osc.detune.value=detune;
 if(slide)osc.frequency.exponentialRampToValueAtTime(slide,t+duration*.85);
 filter.type="lowpass";filter.frequency.value=cutoff;filter.Q.value=.55;
 gain.gain.setValueAtTime(.0001,t);gain.gain.exponentialRampToValueAtTime(volume,t+attack);
 gain.gain.exponentialRampToValueAtTime(.0001,t+duration);
 osc.connect(filter);filter.connect(gain);gain.connect(bus);osc.start(t);osc.stop(t+duration+.01);
}
function suspenseTick(){
 if(!sound||!musicBus||!ctx||ctx.state!=="running")return;
 const count=Math.max(0,displayedNumber||0),intensity=state==="bonus"?.92:Math.min(count/99,1);
 const step=musicStep++,beat=step%8,bar=Math.floor(step/8)%4;
 const root=[73.42,73.42,69.30,73.42][bar],upper=[146.83,155.56,146.83,207.65][bar];
 // Deep, emphatic pulse, with longer low sustained orchestral-style tones on downbeats.
 if(beat===0||beat===4){
  musicNote(musicBus,root/2,.67,.22,"sine",.025,550,root/2*.93);
  musicNote(musicBus,root,.42,.12,"triangle",.04,450);
 }
 if(beat===0){
  musicNote(musicBus,root,1.9,.10,"sawtooth",.23,320+intensity*180,0,-6);
  musicNote(musicBus,upper,1.86,.063,"sawtooth",.28,560+intensity*420,0,6);
  if(count>=75||state==="bonus")musicNote(musicBus,upper*2,1.92,.025+intensity*.025,"sawtooth",.7,1400,upper*2*1.03,7);
 }
 // Short, urgent string ostinato, anchored on a single repeated note.
 const accents=[1,0,1,.65,1,0,.8,.65];
 if(accents[beat]){
  const motif=(bar===3&&beat>=6)?207.65:(beat===3?155.56:146.83);
  musicNote(musicBus,motif,.22,(.035+intensity*.035)*accents[beat],"sawtooth",.022,1000+intensity*1300,0,-4);
  musicNote(musicBus,motif,.23,(.025+intensity*.018)*accents[beat],"triangle",.022,1150,0,5);
 }
 if(intensity>.7&&(beat===2||beat===6)){
  musicNote(musicBus,root*2,.21,.045,"sawtooth",.025,800+intensity*1000);
  musicNote(musicBus,root*2*1.05946,.28,.022,"sawtooth",.035,1200);
 }
 // Slowly intensify the darkness and volume as the goal approaches.
 musicBus.gain.setTargetAtTime(.33+intensity*.17,ctx.currentTime,.25);
}
function stopRoll(){
 clearInterval(rollTimer);rollTimer=0;
 if(musicBus&&ctx){const bus=musicBus;musicBus=null;try{bus.gain.cancelScheduledValues(ctx.currentTime);bus.gain.setTargetAtTime(.0001,ctx.currentTime,.045);setTimeout(()=>{try{bus.disconnect()}catch{}},250)}catch{}}
}
function startRoll(){
 if(rollTimer)return;
 if(ctx&&sound){musicBus=ctx.createGain();musicBus.gain.value=.33;musicBus.connect(ctx.destination);}
 musicStep=0;suspenseTick();rollTimer=setInterval(suspenseTick,235);
}
function stopSong(){if(songSource){try{songSource.stop()}catch{}songSource=null}if(songGain){try{songGain.disconnect()}catch{}songGain=null}}
function playSong(){
 if(!sound||!ctx||ctx.state!=="running"||!songBuffer)return false;
 const offset=Number($("songStart").value),length=Number($("songLength").value);
 if(!Number.isFinite(offset)||offset<0||offset>=songBuffer.duration||!Number.isFinite(length)||length<=0)return false;
 stopSong();
 const duration=Math.min(length,songBuffer.duration-offset),source=ctx.createBufferSource(),gain=ctx.createGain(),t=ctx.currentTime;
 source.buffer=songBuffer;source.connect(gain);gain.connect(ctx.destination);
 gain.gain.setValueAtTime(.62,t);gain.gain.setValueAtTime(.62,t+Math.max(0,duration-.35));gain.gain.linearRampToValueAtTime(0,t+duration);
 songSource=source;songGain=gain;
 source.onended=()=>{if(songSource===source){songSource=null;songGain=null}try{gain.disconnect()}catch{}};
 source.start(t,offset,duration);return true;
}
$("songFile").addEventListener("change",async()=>{
 const ticket=++songLoad,file=$("songFile").files[0];stopSong();songBuffer=null;
 if(!file){$("songStatus").textContent="Keine Musikdatei ausgewählt.";return}
 $("songStatus").textContent="Datei wird geladen …";
 try{
  const AC=window.AudioContext||window.webkitAudioContext;if(!AC)throw Error("Audio nicht verfügbar");
  ctx??=new AC();const decoded=await ctx.decodeAudioData(await file.arrayBuffer());if(ticket!==songLoad)return;
  songBuffer=decoded;$("songStart").max=Math.max(0,Math.floor(decoded.duration*10-1)/10);
  $("songStatus").textContent=file.name+" · "+Math.round(decoded.duration)+" Sekunden · bereit";
 }catch{if(ticket===songLoad)$("songStatus").textContent="Datei konnte nicht gelesen werden. Bitte eine MP3- oder WAV-Datei verwenden."}
});
$("songPreview").addEventListener("click",async()=>{
 sound=soundInput.checked;if(!sound){$("songStatus").textContent="Bitte zuerst Ton aktivieren.";return}
 audioReady();if(ctx?.state==="suspended")try{await ctx.resume()}catch{}
 if(!playSong())$("songStatus").textContent="Bitte eine passende Audiodatei und gültige Startposition auswählen.";
});
$("songStop").addEventListener("click",stopSong);
function heartbeat(){tone(58,.18,.26,"sine");tone(48,.17,.19,"sine",.2)}
function stopHeart(){clearInterval(heartTimer);heartTimer=0}
function startHeart(){stopHeart();heartbeat();heartTimer=setInterval(heartbeat,1120)}
function victorySound(){if(playSong())return;[261.63,329.63,392,523.25].forEach((f,i)=>tone(f,.32,.11,"triangle",i*.13));[392,523.25,659.25].forEach(f=>tone(f,.75,.055,"triangle",.65))}
// Odometer-style digit wheels. Each place advances independently, including 9 -> 0.
let displayedNumber=0, wheels=new Map();
const wheelRows=130, wheelInset=.275;
function positionWheel(w,index,instant=false){
 const track=w.track;
 if(instant)track.style.transition="none";
 track.style.transform="translate3d(0,"+(wheelInset-index)+"em,0)";
 if(instant){void track.offsetHeight;track.style.transition=""}
 w.index=index;
}
function makeWheel(place,digit,quotient){
 const el=document.createElement("span"),track=document.createElement("span");
 el.className="digit-wheel";el.setAttribute("aria-hidden","true");track.className="digit-track";
 const frag=document.createDocumentFragment();
 for(let i=0;i<wheelRows;i++){const row=document.createElement("span");row.className="digit-row";row.textContent=i%10;frag.appendChild(row)}
 track.appendChild(frag);el.appendChild(track);
 const w={el,track,index:10+digit,quotient};positionWheel(w,10+digit,true);wheels.set(place,w);return w;
}
function renderNumber(num,mode="wheel",animate=true){
 num=Math.max(0,Math.floor(num));displayedNumber=num;
 number.setAttribute("aria-label",String(num));
 if(mode==="plain"){wheels.clear();number.classList.remove("wheel-number");number.textContent=String(num);return}
 if(!number.classList.contains("wheel-number")){number.textContent="";number.classList.add("wheel-number");wheels.clear()}
 const places=String(num).length;
 for(const [place,w] of wheels)if(place>=places){w.el.remove();wheels.delete(place)}
 for(let place=places-1;place>=0;place--){
  const quotient=Math.floor(num/10**place),digit=quotient%10;
  let w=wheels.get(place);
  if(!w){w=makeWheel(place,digit,quotient);const next=wheels.get(place-1);if(next)number.insertBefore(w.el,next.el);else number.appendChild(w.el);continue}
  if(quotient===w.quotient)continue;
  const delta=quotient-w.quotient;
  if(!animate||delta<0||matchMedia("(prefers-reduced-motion:reduce)").matches){positionWheel(w,10+digit,true)}
  else{
   const advance=delta>10?(delta%10||10):delta;
   if(w.index+advance>=wheelRows-2)positionWheel(w,10+(w.index%10),true);
   positionWheel(w,w.index+advance);
  }
  w.quotient=quotient;
 }
}
function updateCount(num,final=false){
 renderNumber(num,"wheel",state==="counting"||state==="bonus");
 // Additional prompts are tied to the moving count, not to a timer or pause.
 if(state==="counting"&&!reveal.className.includes("milestone")){
  const hint=num>=94&&num<=98?"Entscheidungsmoment!":num>=60&&num<=70?"Jetzt gibt es kein Zurück mehr …":num>=20&&num<=35?"Das Ziel rückt näher!":"";
  if(message.textContent!==hint)message.textContent=hint;
 }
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
 if(style==="countdown"){renderNumber(num,"plain",false)}else{updateCount(num,style==="won"||style==="finish"||style==="bonus")}
 eyebrow.textContent=top;message.textContent=headline;footer.textContent=bottom;
}
function showSettings(){if(state!=="teaser"||dialog.open)return;targetInput.value=liveTarget??"";soundInput.checked=sound;dialog.showModal();targetInput.focus()}
function configure(n,test){
 stopSong();target=n;rehearsal=test;if(!test)liveTarget=n;sound=soundInput.checked;
 $("rehearsalBadge").hidden=!test;audioReady();dialog.close();document.activeElement?.blur();
}
$("settingsForm").addEventListener("submit",e=>{e.preventDefault();const n=Number(targetInput.value);if(!Number.isInteger(n)||n<1||n>9999)return;configure(n,false)});
$("demo").addEventListener("click",()=>{const input=$("demoTarget");if(!input.reportValidity()||!input.value)return;const n=Number(input.value);if(!Number.isInteger(n)||n<1||n>9999)return;configure(n,true)});
async function fullscreen(){try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{}}
$("fullscreen").addEventListener("click",fullscreen);
async function start(){
 if(target===null){showSettings();return}
 audioReady();const id=++runId;state="countdown";teaser.hidden=true;reveal.hidden=false;
 for(let n=5;n>=1;n--){if(id!==runId)return;setScene("countdown",n,"Die Auflösung","Es geht los!");tone(190+n*25,.18,.1,"triangle");await sleep(1000)}
 if(id!==runId)return;
 await countUp(id);
}
async function animateCount(from,to,duration,id,finalScale=false){
 if(to===from){updateCount(to,finalScale);return}
 await new Promise(resolve=>{let startTime=null;function tick(ts){if(id!==runId){resolve();return}startTime??=ts;const p=duration===0?1:Math.min(1,(ts-startTime)/duration);updateCount(from+Math.floor((to-from)*(1-Math.pow(1-p,1.45))),finalScale);if(p<1)requestAnimationFrame(tick);else resolve()}requestAnimationFrame(tick)});
}
async function countUp(id){
 state="counting";const end=Math.min(99,target-1);setScene("",0,"Passive Mitglieder","");
 startRoll();let current=0;
 const milestones=[{value:50,text:"Halbzeit!",pause:2000},{value:75,text:"Wir kommen näher!",pause:2000},{value:90,text:"Jetzt wird es ernst …",pause:3000}];
 for(const m of milestones){
  if(m.value>end)break;
  await animateCount(current,m.value,m.value===50?3500:m.value===75?2400:2200,id);
  if(id!==runId)return;current=m.value;setScene("milestone",current,"Passive Mitglieder",m.text);
  await sleep(m.pause);if(id!==runId)return;setScene("",current,"Passive Mitglieder","");startRoll();
 }
 const near=Math.max(current,end-6);if(near>current)await animateCount(current,near,Math.min(3500,Math.max(800,(near-current)*80)),id);
 if(id!==runId)return;
 for(let n=near+1;n<=end;n++){if(id!==runId)return;await sleep(430+(n-near)*175);if(id!==runId)return;updateCount(n)}
 if(id!==runId)return;stopRoll();state="pause";setScene("pause",end,"Passive Mitglieder","Haben wir es geschafft?");startHeart();
}
function finale(){
 if(state!=="pause")return;stopHeart();const won=target>=100;
 if(won){
  state=target>100?"firstWin":"final";
  setScene("won",100,"Passive Mitglieder","MISSION ERFÜLLT!",target>100?"Wette gewonnen!":"Wette gewonnen! Gemeinsam haben wir es geschafft.");
  victorySound();confetti();
 }else{
  state="final";setScene("finish",target,"Passive Mitglieder","DANKE FÜR EURE UNTERSTÜTZUNG!","Gemeinsam haben wir viel erreicht.");
  tone(261.63,.45,.08,"triangle");tone(329.63,.45,.07,"triangle",.25);
 }
}
async function bonus(){
 if(state!=="firstWin")return;
 state="bonus";const id=runId;stopSong();clearConfetti();setScene("bonus",100,"Passive Mitglieder","Aber das war noch nicht alles …");
 startRoll();await sleep(2400);if(id!==runId)return;
 setScene("",100,"Passive Mitglieder","");
 if(target<=112){for(let n=101;n<=target;n++){await sleep(600);if(id!==runId)return;updateCount(n,true)}}
 else {await animateCount(100,target,4000,id,true)}
 if(id!==runId)return;stopRoll();state="final";
 setScene("won",target,"Passive Mitglieder","MISSION ERFÜLLT!","100 % Zusammenhalt.");victorySound();confetti();
}
function clearConfetti(){cancelAnimationFrame(confettiFrame);canvas.getContext("2d")?.clearRect(0,0,canvas.width,canvas.height)}
function closing(){
 if(state!=="final")return;state="closing";clearConfetti();reveal.hidden=true;
 $("closingResult").textContent=target>=100?"MISSION ERFÜLLT!":"DANKE FÜR EURE UNTERSTÜTZUNG!";
 $("closingCount").textContent=target;
 $("closingUnity").textContent=(target===1?"Passives Mitglied":"Passive Mitglieder")+". 100 % Zusammenhalt.";
 $("closing").hidden=false;
}
function confetti(){
 cancelAnimationFrame(confettiFrame);if(matchMedia("(prefers-reduced-motion:reduce)").matches)return;
 const c=canvas.getContext("2d");if(!c)return;const dpr=Math.min(devicePixelRatio||1,2),w=canvas.clientWidth,h=canvas.clientHeight;canvas.width=w*dpr;canvas.height=h*dpr;c.setTransform(dpr,0,0,dpr,0,0);
 const colors=["#082e50","#245b86","#9ba6b0","#dce2e7","#5c798e","#bec7cf"];
 const pieces=Array.from({length:220},()=>({x:Math.random()*w,y:-Math.random()*h*1.1,v:2+Math.random()*4.2,s:6+Math.random()*12,a:Math.random()*Math.PI,drift:(Math.random()-.5)*2.7,color:colors[Math.floor(Math.random()*colors.length)]}));
 let origin=null;function frame(ts){origin??=ts;const elapsed=ts-origin;c.clearRect(0,0,w,h);for(const p of pieces){p.y+=p.v;p.x+=p.drift;p.a+=.07;c.save();c.translate(p.x,p.y);c.rotate(p.a);c.fillStyle=p.color;c.fillRect(-p.s/2,-p.s/4,p.s,p.s*.5);c.restore()}
 if(elapsed<12000&&(state==="final"||state==="firstWin")&&pieces.some(p=>p.y<h+p.s))confettiFrame=requestAnimationFrame(frame);else c.clearRect(0,0,w,h)}
 confettiFrame=requestAnimationFrame(frame);
}
function reset(){++runId;stopRoll();stopHeart();stopSong();clearConfetti();state="teaser";reveal.hidden=true;$("closing").hidden=true;teaser.hidden=false}
function advance(){audioReady();if(state==="teaser")start();else if(state==="pause")finale();else if(state==="firstWin")bonus();else if(state==="final")closing()}
document.addEventListener("keydown",e=>{
 if(dialog.open||e.repeat||e.ctrlKey||e.metaKey||e.altKey)return;
 const key=e.key.toLowerCase();
 if(key===" "||key==="enter"){e.preventDefault();advance()}
 else if(key==="s"){e.preventDefault();showSettings()}
 else if(key==="f"){e.preventDefault();fullscreen()}
 else if(key==="m"){sound=!sound;if(!sound){stopRoll();stopSong()}else{audioReady();if(state==="counting"||state==="bonus")startRoll()}}
 else if(key==="r"){e.preventDefault();reset()}
});
$("stage").addEventListener("click",()=>{if(!dialog.open)advance()});

const touchSettings=$("touchSettings");
if(touchSettings)touchSettings.addEventListener("click",e=>{e.stopPropagation();showSettings()});
document.querySelector(".touch-controls")?.addEventListener("click",e=>e.stopPropagation());
