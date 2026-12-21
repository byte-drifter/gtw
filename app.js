(() => {
"use strict";
const ORIGIN="https://www.free4talk.com";
const $=id=>document.getElementById(id);
const state={me:null,role:null,participants:[],ready:false,players:[],turn:0,phase:"lobby",secretWord:null,wordSubmitted:false,ratings:{},myRating:null,scores:{},settings:{allowSelfRate:false},showScore:false,showSettings:false,turnOrder:"joined"};
const isHost=()=>state.role==="OWNER";
const myId=()=>String(state.me||"");
const ownerId=()=>state.participants.find(p=>p.role==="OWNER")?.id;
const participant=id=>state.participants.find(x=>String(x.id)===String(id))||null;
const playerName=id=>{const p=participant(id);return p?.name||p?.username||p?.displayName||("Player "+String(id).slice(-4));};
// Free4Talk serves the same profile avatar/name fragments used by its room UI.
function profileUrl(type,id,extra=""){
 return ORIGIN+"/external-app-client.html?type="+type+"&id="+encodeURIComponent(String(id))+extra;
}
function addAvatar(slot,id,size=42){
 slot.replaceChildren();slot.className="avatar-slot";
 if(!id){slot.textContent="?";return;}
 const frame=document.createElement("iframe");
 frame.src=profileUrl("avatar",id,"&width="+size+"px&height="+size+"px");
 frame.title=playerName(id)+" profile picture";frame.setAttribute("sandbox","allow-scripts allow-same-origin");frame.setAttribute("scrolling","no");
 frame.width=String(size);frame.height=String(size);slot.append(frame);
}
function addName(slot,id){
 slot.replaceChildren();
 if(!id){slot.textContent="Waiting…";return;}
 const frame=document.createElement("iframe");
 frame.src=profileUrl("name",id,"&fontSize=13px&color=%23262626&fontFamily=sans-serif&whiteSpace=nowrap&overflow=hidden&textOverflow=ellipsis&width=180px");
 frame.title=playerName(id);frame.setAttribute("sandbox","allow-scripts allow-same-origin");frame.setAttribute("scrolling","no");frame.width="180";frame.height="22";
 slot.append(frame);
}
const currentId=()=>state.players[state.turn]||null;
const currentName=()=>currentId()?playerName(currentId()):"—";
const isMyTurn=()=>String(currentId())===myId();
const send=(to,data)=>{if(to)window.parent.postMessage({cmd:"MESSAGE",protocol:"TCP",to,data},ORIGIN);};
const sendHost=data=>{if(isHost())return;send(ownerId(),data);};
const ids=()=>state.participants.map(p=>String(p.id)).filter(Boolean);
function status(s,ok=true){$("connection").textContent=s;$("connection").style.color=ok?"var(--green)":"var(--red)";}
function safePlayers(){return state.players.map(id=>({id:String(id),name:playerName(id)}));}
function publicState(){
 return {type:"GTW_STATE",players:state.players,turn:state.turn,phase:state.phase,wordSubmitted:state.wordSubmitted,ratings:state.ratings,scores:state.scores,settings:state.settings,turnOrder:state.turnOrder};
}
function broadcast(){if(!isHost())return;for(const id of ids())if(id!==myId())send(id,publicState());}
function privateWord(to){if(isHost()&&to)send(to,{type:"GTW_PRIVATE_WORD",word:state.secretWord||""});}
function refreshRoster(){
 if(!isHost())return;
 const list=ids();
 if(state.phase==="lobby"||state.phase==="finished"){
   state.players=list.filter(id=>state.participants.some(p=>String(p.id)===id));
   if(state.turn>=state.players.length)state.turn=0;
 }
}
function show(el,on){$(el).classList.toggle("hidden",!on);}
function render(){
 show("app",state.ready);show("setup",!state.ready);
 $("scoreToggle").textContent=state.showScore?"Hide scoreboard":"Scoreboard";
 $("settingsToggle").textContent=state.showSettings?"Hide settings":"Settings";
 show("settingsToggle",isHost());show("scorePanel",state.showScore);show("settingsPanel",isHost()&&state.showSettings);
 $("roundLabel").textContent=state.phase==="lobby"?"Not started":`Player ${Math.min(state.turn+1,state.players.length)} / ${state.players.length}`;
 const activeId=currentId();addAvatar($("currentAvatar"),activeId,52);addName($("currentPlayer"),activeId);
 $("turnCounter").textContent=state.players.length?`${state.turn+1} of ${state.players.length}`:"—";
 const phaseText={
 lobby:["GET READY","Waiting to start","The host will start when the room is ready."],
 word:["SECRET WORD","Choose your word","The selected player should submit a word only they can see."],
 clue:["GIVE CLUES","Describe your word","The word-owner gives spoken clues. Everyone else guesses aloud."],
 rate:["RATE THE ROUND","How good were the clues?","Everyone except the word-owner rates this round from 1 to 10."],
 finished:["GAME COMPLETE","All turns finished","The host can start another game."]
 }[state.phase]||["ROOM GAME","Guess the word",""];
 $("phaseEyebrow").textContent=phaseText[0];$("phaseTitle").textContent=phaseText[1];$("phaseHelp").textContent=phaseText[2];
 show("wordSubmitArea",state.phase==="word"&&isMyTurn());
 show("clueArea",state.phase==="clue");
 show("privateWordBox",state.phase==="clue"&&isMyTurn()&&!!state.secretWord);
 $("privateWord").textContent=state.secretWord||"";
 $("clueStatus").textContent=isMyTurn()?"Give clues aloud. Don't say the word, spell it, or use part of it.":`${currentName()} is giving clues. Try to guess aloud!`;
 show("guessControls",state.phase==="clue"&&isMyTurn());
 show("ratingArea",state.phase==="rate");
 show("betweenArea",state.phase==="finished");
 $("betweenText").textContent="Every player has had a turn. The scoreboard shows the room's ratings.";
 const rate=$("ratingButtons");rate.replaceChildren();
 const canRate=state.phase==="rate"&&(state.settings.allowSelfRate||!isMyTurn());
 for(let n=1;n<=10;n++){const b=document.createElement("button");b.textContent=n;b.className=state.myRating===n?"chosen":"";b.disabled=!canRate||state.myRating!==null;b.onclick=()=>submitRating(n);rate.append(b);}
 $("ratingStatus").textContent=state.myRating!==null?`Your rating: ${state.myRating}/10`:(canRate?"Choose one rating.":"The word-owner cannot rate their own turn.");
 const submitted=Object.keys(state.ratings).length;
 $("hostActions").classList.toggle("hidden",!isHost());
 show("startGame",isHost()&&state.phase==="lobby");
 show("nextTurn",isHost()&&state.phase==="rate"&&allRatingsIn());
 show("skipTurn",isHost()&&["word","clue"].includes(state.phase));
 $("startGame").disabled=state.players.length<2;
 renderScores();renderRoster();
}
function allRatingsIn(){
 const eligible=state.players.filter(id=>state.settings.allowSelfRate||String(id)!==String(currentId()));
 return eligible.every(id=>state.ratings[String(id)]!==undefined);
}
function renderScores(){
 const root=$("scoreRows");root.replaceChildren();
 const rows=Object.entries(state.scores).map(([id,s])=>({id,...s})).sort((a,b)=>(b.total/Math.max(1,b.count))-(a.total/Math.max(1,a.count))||b.count-a.count);
 if(!rows.length){const p=document.createElement("p");p.className="muted small";p.textContent="No ratings yet. Scores appear after the first completed turn.";root.append(p);return;}
 rows.forEach((r,i)=>{const row=document.createElement("div");row.className="score-row";const rank=document.createElement("div");rank.className="rank";rank.textContent="#"+(i+1);const avatar=document.createElement("div");addAvatar(avatar,r.id,38);const name=document.createElement("div");name.className="score-person";const nm=document.createElement("div");nm.className="score-name";addName(nm,r.id);const votes=document.createElement("div");votes.className="small muted";votes.textContent=`${r.count} vote${r.count===1?"":"s"}`;name.append(nm,votes);const val=document.createElement("div");val.className="score-value";val.textContent=(r.total/Math.max(1,r.count)).toFixed(1)+"/10";row.append(rank,avatar,name,val);root.append(row);});
}
function renderRoster(){
 const root=$("roster");root.replaceChildren();
 safePlayers().forEach((p,i)=>{const d=document.createElement("div");d.className="roster-item";const avatar=document.createElement("div");addAvatar(avatar,p.id,34);const info=document.createElement("div");info.className="roster-info";const nm=document.createElement("div");nm.className="roster-name";addName(nm,p.id);const meta=document.createElement("div");meta.className="small muted";meta.textContent=`Player ${i+1}${String(p.id)===String(currentId())?" · current turn":""}`;info.append(nm,meta);d.append(avatar,info);root.append(d);});
}
function start(){
 if(!isHost()||state.players.length<2)return;
 state.turn=0;state.phase="word";state.secretWord=null;state.wordSubmitted=false;state.ratings={};state.myRating=null;broadcast();render();
}
function submitWord(){
 const word=$("secretWord").value.trim().replace(/\s+/g," ").slice(0,50);
 if(!word||!isMyTurn()||state.phase!=="word")return;
 if(isHost())acceptWord(myId(),word);else sendHost({type:"GTW_WORD",word});
 $("secretWord").value="";
}
function acceptWord(from,word){
 if(!isHost()||String(from)!==String(currentId())||state.phase!=="word")return;
 const clean=String(word||"").trim().replace(/\s+/g," ").slice(0,50);if(!clean)return;
 state.secretWord=clean;state.wordSubmitted=true;state.phase="clue";
 if(String(from)!==myId())privateWord(from);
 broadcast();render();
}
function markGuessed(){
 if(!isMyTurn()||state.phase!=="clue")return;
 if(isHost())finishClue();else sendHost({type:"GTW_GUESSED"});
}
function finishClue(){
 if(!isHost()||state.phase!=="clue")return;
 state.phase="rate";state.ratings={};state.myRating=null;broadcast();render();
}
function submitRating(n){
 if(state.phase!=="rate"||state.myRating!==null||(!state.settings.allowSelfRate&&isMyTurn()))return;
 if(isHost())acceptRating(myId(),n);else sendHost({type:"GTW_RATE",rating:n});
}
function acceptRating(from,n){
 if(!isHost()||state.phase!=="rate"||!Number.isInteger(n)||n<1||n>10)return;
 if(!state.players.includes(String(from)))return;
 if(!state.settings.allowSelfRate&&String(from)===String(currentId()))return;
 if(state.ratings[String(from)]!==undefined)return;
 state.ratings[String(from)]=n;
 const id=String(currentId());const s=state.scores[id]||{total:0,count:0,name:playerName(id)};
 s.total+=n;s.count++;s.name=playerName(id);state.scores[id]=s;
 if(String(from)===myId())state.myRating=n;
 broadcast();render();
}
function nextTurn(){
 if(!isHost()||state.phase!=="rate"||!allRatingsIn())return;
 state.turn++;
 state.secretWord=null;state.wordSubmitted=false;state.myRating=null;state.ratings={};
 if(state.turn>=state.players.length){state.phase="finished";state.turn=Math.max(0,state.players.length-1);}
 else state.phase="word";
 broadcast();render();
}
function skipTurn(){
 if(!isHost()||!["word","clue"].includes(state.phase))return;
 state.secretWord=null;state.wordSubmitted=false;state.ratings={};state.myRating=null;
 state.turn++;
 if(state.turn>=state.players.length){state.phase="finished";state.turn=Math.max(0,state.players.length-1);}else state.phase="word";
 broadcast();render();
}
function handle(event){
 if(event.source!==window.parent||event.origin!==ORIGIN)return;
 const m=event.data;if(!m||typeof m!=="object")return;
 if(m.cmd==="ME"){state.me=m.data?.id;state.role=m.data?.role;status(isHost()?"Host session":"Joined session");}
 else if(m.cmd==="PARTICIPANT_LIST"){
   state.participants=Array.isArray(m.data)?m.data:[];
   if(isHost()){refreshRoster();broadcast();render();}
   else if(state.me)sendHost({type:"GTW_REQUEST"});
 }
 else if(m.cmd==="READY"){
   if(!state.me){$("fatal").textContent="Free4Talk did not provide a participant ID. Close and reopen the app.";show("fatal",true);return;}
   state.ready=true;
   if(isHost()){refreshRoster();state.scores={};}
   status(isHost()?"Host session ready":"Connected to host");render();
 }
 else if(m.cmd==="MESSAGE"){
   const d=m.data||{};
   if(isHost()){
     if(!state.participants.some(p=>String(p.id)===String(m.from)))return;
     if(d.type==="GTW_WORD")acceptWord(m.from,d.word);
     else if(d.type==="GTW_GUESSED"&&String(m.from)===String(currentId()))finishClue();
     else if(d.type==="GTW_RATE")acceptRating(String(m.from),Number(d.rating));
     else if(d.type==="GTW_REQUEST"){send(m.from,publicState());if(String(m.from)===String(currentId())&&state.secretWord)privateWord(m.from);}
   }else if(String(m.from)===String(ownerId())){
     if(d.type==="GTW_STATE"){
       const secret=state.secretWord;
       state.players=Array.isArray(d.players)?d.players.map(String):[];state.turn=Number(d.turn)||0;state.phase=d.phase||"lobby";state.wordSubmitted=!!d.wordSubmitted;state.ratings=d.ratings||{};state.scores=d.scores||{};state.settings=d.settings||{allowSelfRate:false};state.turnOrder=d.turnOrder||"joined";
       if(state.myRating===null&&d.ratings?.[myId()]!==undefined)state.myRating=d.ratings[myId()];
       render();
     }else if(d.type==="GTW_PRIVATE_WORD"&&isMyTurn()){state.secretWord=String(d.word||"");render();}
   }
 }
}
window.addEventListener("message",handle);
window.parent.postMessage({cmd:"READY"},ORIGIN);
$("scoreToggle").onclick=()=>{state.showScore=!state.showScore;render();};
$("settingsToggle").onclick=()=>{if(!isHost())return;state.showSettings=!state.showSettings;render();};
$("submitWord").onclick=submitWord;
$("secretWord").addEventListener("keydown",e=>{if(e.key==="Enter")submitWord();});
$("markGuessed").onclick=markGuessed;
$("startGame").onclick=()=>{if($("turnOrder").value==="random")state.players.sort(()=>Math.random()-.5);state.turnOrder=$("turnOrder").value;state.settings.allowSelfRate=$("allowSelfRate").checked;start();};
$("nextTurn").onclick=nextTurn;
$("skipTurn").onclick=skipTurn;
})();