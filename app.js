(() => {
  "use strict";
  const ORIGIN = "https://www.free4talk.com";
  const $ = id => document.getElementById(id);
  const state = {me:null, role:null, participants:[], ready:false, posts:[], locked:false, poll:null, votes:{}, myVote:null, ownerVoters:new Set(), ownerVoteById:{}, initialized:false};
  const isOwner = () => state.role === "OWNER";
  function setStatus(s, ok=true){ $("connection").textContent=s; $("connection").style.color=ok?"var(--green)":"var(--red)"; }
  function showFatal(s){ $("fatal").textContent=s; $("fatal").classList.remove("hidden"); }
  function send(to, data){
    if(!to) return;
    window.parent.postMessage({cmd:"MESSAGE",protocol:"TCP",to,data}, ORIGIN);
  }
  function guestIds(){ return state.participants.map(p=>p.id).filter(id=>id && id!==state.me); }
  function stateSnapshot(myVote=null){
    // Only aggregate vote totals are broadcast. Participant IDs and voter records stay owner-side.
    return {type:"QB_STATE",posts:state.posts,locked:state.locked,poll:state.poll,votes:state.votes,myVote};
  }
  function broadcast(){
    if(!isOwner()) return;
    for(const id of guestIds()) send(id,stateSnapshot(state.ownerVoters.has(id) ? state.ownerVoteById?.[id] ?? null : null));
  }
  function sendToOwner(data){
    const owner=state.participants.find(p=>p.role==="OWNER");
    if(owner && owner.id!==state.me) send(owner.id,data);
  }
  function render(){
    $("app").classList.remove("hidden"); $("setup").classList.add("hidden");
    $("hostTab").classList.toggle("hidden",!isOwner());
    $("togglePosts").textContent=state.locked?"Unlock submissions":"Lock submissions";
    $("submit").disabled=state.locked;
    $("submit").textContent=state.locked?"Submissions locked":"Post anonymously";
    $("postcount").textContent=state.posts.length+" posts";
    const posts=$("posts"); posts.replaceChildren();
    [...state.posts].forEach(post=>{
      const card=document.createElement("article"); card.className="post";
      const tag=document.createElement("span"); tag.className="tag"; tag.textContent=post.kind;
      const text=document.createElement("p"); text.textContent=post.text;
      const foot=document.createElement("div"); foot.className="postfoot";
      const anon=document.createElement("span"); anon.textContent="Anonymous";
      const pin=document.createElement("span"); pin.textContent=post.pinned?"★ Featured":"";
      foot.append(anon,pin); card.append(tag,text,foot); posts.append(card);
    });
    renderPoll();
  }
  function renderPoll(){
    const root=$("pollContent"); root.replaceChildren();
    if(!state.poll){root.textContent="The host hasn't started a poll yet.";return;}
    const q=document.createElement("p"); q.textContent=state.poll.question; q.style.fontWeight="700"; root.append(q);
    const total=state.poll.options.reduce((sum,_,i)=>sum+(Number(state.votes[i])||0),0);
    state.poll.options.forEach((opt,i)=>{
      const row=document.createElement("div"); row.className="pollopt";
      const b=document.createElement("button"); b.textContent=opt;
      b.disabled=state.poll.ended || state.myVote!==null;
      b.onclick=()=>vote(i); row.append(b); root.append(row);
      if(state.poll.showResults || state.poll.ended){
        const n=state.votes[i]||0, pct=total?Math.round(n/total*100):0;
        const count=document.createElement("div"); count.className="small muted"; count.textContent=n+" votes · "+pct+"%";
        const bar=document.createElement("div");bar.className="bar";const fill=document.createElement("span");fill.style.width=pct+"%";bar.append(fill);
        root.append(count,bar);
      }
    });
    if(state.poll.ended){const done=document.createElement("p");done.className="small muted";done.textContent="Poll ended · "+total+" votes";root.append(done);}
  }
  function vote(i){
    if(!state.poll || state.poll.ended) return;
    if(state.myVote!==null) return;
    if(isOwner()){
      state.myVote=i;
      state.votes[i]=(state.votes[i]||0)+1;
      state.ownerVoters.add(state.me);
      state.ownerVoteById[state.me]=i;
      broadcast();render();
    } else sendToOwner({type:"QB_VOTE",option:i});
  }
  function shuffled(a){
    const out=[...a];for(let i=out.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[out[i],out[j]]=[out[j],out[i]];}return out;
  }
  function handleMessage(event){
    if(event.source!==window.parent || event.origin!==ORIGIN) return;
    const m=event.data;if(!m || typeof m!=="object") return;
    if(m.cmd==="ME"){
      state.me=m.data?.id; state.role=m.data?.role;
      setStatus(state.role==="OWNER"?"Host session":"Joined session");
    } else if(m.cmd==="PARTICIPANT_LIST"){
      state.participants=Array.isArray(m.data)?m.data:[];
      if(isOwner()) broadcast();
      else if(state.me) sendToOwner({type:"QB_REQUEST_STATE"});
    } else if(m.cmd==="DISPLAY_MODE"){
      // The board has no audio output; no special action is required when minimized.
    } else if(m.cmd==="READY"){
      state.ready=true; state.initialized=true;
      if(!state.me) {showFatal("Free4Talk did not provide a participant ID. Please close and reopen the app.");return;}
      if(isOwner()){state.posts=[];state.locked=false;state.poll=null;state.votes={};state.myVote=null;state.ownerVoters=new Set();state.ownerVoteById={};}
      render(); setStatus(isOwner()?"Host session ready":"Connected to host");
    } else if(m.cmd==="MESSAGE"){
      const d=m.data||{};
      if(isOwner()){
        if(!state.participants.some(p=>p.id===m.from)) return;
        if(d.type==="QB_SUBMIT" && !state.locked && typeof d.text==="string"){
          const clean=d.text.trim().slice(0,500); if(!clean) return;
          const kind=["Thought","Question","Hot take"].includes(d.kind)?d.kind:"Thought";
          // Do not store or render sender IDs. The protocol's from field is used only for basic session validation.
          const delay=1200+Math.random()*3800;
          setTimeout(()=>{state.posts=shuffled([...state.posts,{id:crypto.randomUUID(),kind,text:clean,pinned:false}]);broadcast();render();},delay);
        } else if(d.type==="QB_VOTE" && state.poll && !state.poll.ended && Number.isInteger(d.option) && d.option>=0 && d.option<state.poll.options.length){
          if(state.ownerVoters.has(m.from))return;
          state.ownerVoters.add(m.from);
          state.ownerVoteById[m.from]=d.option;
          state.votes[d.option]=(state.votes[d.option]||0)+1;
          broadcast();render();
        } else if(d.type==="QB_REQUEST_STATE"){send(m.from,stateSnapshot(state.ownerVoteById[m.from] ?? null));}
      } else if(m.from===state.participants.find(p=>p.role==="OWNER")?.id && d.type==="QB_STATE"){
        state.posts=Array.isArray(d.posts)?d.posts:[];state.locked=!!d.locked;state.poll=d.poll||null;state.votes=d.votes||{};state.myVote=Number.isInteger(d.myVote)?d.myVote:null;render();
      }
    }
  }
  window.addEventListener("message",handleMessage);
  window.parent.postMessage({cmd:"READY"},ORIGIN);

  document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>{
    document.querySelectorAll("[data-tab]").forEach(x=>x.classList.toggle("active",x===b));
    ["wall","poll","host"].forEach(id=>$(id).classList.toggle("hidden",id!==b.dataset.tab));
  }));
  $("body").addEventListener("input",()=>{$("charcount").textContent=$("body").value.length+" / 500";});
  $("submit").onclick=()=>{
    const text=$("body").value.trim();if(!text||state.locked)return;
    const payload={type:"QB_SUBMIT",kind:$("kind").value,text};
    if(isOwner()){
      const delay=1200+Math.random()*3800;
      $("submit").disabled=true;
      setTimeout(()=>{state.posts=shuffled([...state.posts,{id:crypto.randomUUID(),kind:payload.kind,text:payload.text,pinned:false}]);broadcast();render();$("submit").disabled=state.locked;},delay);
    }else sendToOwner(payload);
    $("body").value="";$("charcount").textContent="0 / 500";
  };
  $("togglePosts").onclick=()=>{if(!isOwner())return;state.locked=!state.locked;broadcast();render();};
  $("clearPosts").onclick=()=>{if(!isOwner()||!confirm("Clear every post from this room board?"))return;state.posts=[];broadcast();render();};
  $("createPoll").onclick=()=>{
    if(!isOwner())return;
    const question=$("pollQuestion").value.trim();
    const options=$("pollOptions").value.split("\n").map(x=>x.trim()).filter(Boolean).slice(0,5);
    if(!question||options.length<2){alert("Add a question and at least two options.");return;}
    state.poll={question,options,ended:false,showResults:false};state.votes={};state.myVote=null;state.ownerVoters=new Set();state.ownerVoteById={};broadcast();render();
    document.querySelector('[data-tab="poll"]').click();
  };
  $("endPoll").onclick=()=>{if(!isOwner()||!state.poll)return;state.poll.ended=true;state.poll.showResults=true;broadcast();render();};
})();
