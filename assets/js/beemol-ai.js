/* Dedicated BeeMol chat workspace. Chat history is local to this browser origin. */
(function(){
'use strict';
function init(){
 const $=id=>document.getElementById(id);
 const workspace=document.createElement('section');
 workspace.id='aiWorkspace';workspace.className='hidden';workspace.setAttribute('aria-label','BeeMolAI chat workspace');
 workspace.innerHTML=`<aside class="ai-sidebar"><h2>BeeMolAI</h2>
 <button id="aiNew">+ New chat</button><nav id="aiChatList" aria-label="Conversations"></nav><button id="aiClear">Clear chats</button>
 <div id="aiLocal" hidden><span id="aiStatus" role="status"></span>
 <label id="aiLogin">SSH username<input id="aiUsername" autocomplete="off" spellcheck="false" maxlength="64" placeholder="Configured username"><small id="aiHost"></small></label>
 <div id="aiPrompt" hidden><label for="aiSecret" id="aiChallenge"></label><input type="password" id="aiSecret" autocomplete="off" spellcheck="false"><button id="aiAnswer">Continue</button></div>
 <button id="aiConnect">Log in via SSH</button><button id="aiDisconnect">Disconnect</button>
 <select id="aiModel" aria-label="Installed model"></select></div>
</aside>
 <div class="ai-main"><header class="ai-header"><div><strong>BeeMol research assistant</strong><small id="aiState">Connect your model for AI explanations</small></div>
</header>
 <div id="aiMessages" role="log" aria-label="Chat messages" aria-live="polite"></div>
 <form id="aiComposer"><label class="ai-sr" for="aiQuestion">Message BeeMolAI</label><textarea id="aiQuestion" rows="3" placeholder="Ask about your molecular data or calculation results…"></textarea><div class="ai-actions"><button id="aiTrain" type="button">Train BeeMolAI</button><button id="aiCancel" type="button" disabled>Stop</button><button id="aiExport" type="button">Download chat</button><button id="aiSend" type="submit">Send ↑</button></div><p id="aiError" role="status"></p></form></div>`;
 document.body.append(workspace);
 const teach=window.BeeMolTraining.init(workspace);
 let chats=[],current=null,busy=false,controller=null;
 const prefix='beemol.chat.v1.';
 function saveChat(chat){
  if(!chat?.messages.length)return;
  try{localStorage.setItem(prefix+chat.id,JSON.stringify(chat));}
  catch{$('aiError').textContent='Browser storage unavailable or full. Download this chat to keep it.';}
 }
 function restoreChats(){
  try{
   for(const key of Object.keys(localStorage).filter(k=>k.startsWith(prefix)).sort().reverse()){
    const chat=JSON.parse(localStorage.getItem(key));
    if(chat&&key===prefix+chat.id&&Array.isArray(chat.messages))chats.push(chat);
   }
  }catch{$('aiError').textContent='Some saved chats could not be read.';}
  if(chats.length){current=chats[0];render();}else newChat();
 }
 $('aiClear').onclick=()=>{
  if(busy||!confirm('Delete all BeeMolAI chats saved for this site in this browser?'))return;
  try{
   for(const key of Object.keys(localStorage))if(key.startsWith(prefix))localStorage.removeItem(key);
  }catch{$('aiError').textContent='Could not clear browser storage.';return;}
  chats=[];current=null;newChat();
 };
 window.addEventListener('storage',event=>{
  if(event.newValue!==null||(event.key!==null&&!event.key.startsWith(prefix)))return;
  chats=chats.filter(chat=>event.key!==null&&prefix+chat.id!==event.key);
  if(!chats.includes(current)){
   controller?.abort();
   current=chats[0];
   if(!current&&!busy)newChat();
   else if(current)render();
  }
 });
 function newChat(){if(busy)return;current={id:Date.now()+'-'+Math.random(),title:'New chat',messages:[]};chats.unshift(current);render();}
 function render(){
  $('aiClear').disabled=busy||!chats.some(chat=>chat.messages.length);
  $('aiChatList').replaceChildren();
  for(const chat of chats){const b=document.createElement('button');b.textContent=chat.title;b.className=chat===current?'active':'';b.disabled=busy;b.onclick=()=>{current=chat;render();};$('aiChatList').append(b);}
  $('aiMessages').replaceChildren();
  if(!current.messages.length){const welcome=document.createElement('div');welcome.className='ai-welcome';welcome.innerHTML='<h1>What would you like to analyze?</h1><p>Ask about your loaded data, compare sampled autocorrelation peaks, or ask a chemistry question.</p>';for(const q of ['Summarize my autocorrelation datasets.','What can these sampled maxima tell me?','Explain the limitations of this analysis.']){const b=document.createElement('button');b.textContent=q;b.onclick=()=>{$('aiQuestion').value=q;$('aiQuestion').focus();};welcome.append(b);}$('aiMessages').append(welcome);}
  for(const [index,m] of current.messages.entries()){const row=document.createElement('article');row.className='ai-message '+m.role;const title=document.createElement('strong');title.textContent=m.role==='user'?'You':m.saved?'BeeMolAI · Saved answer':'BeeMolAI';const text=document.createElement('div');text.className='ai-message-text';if(m.role==='assistant'&&!m.failed)window.BeeMolCode.render(text,m.content);
   else text.textContent=m.content;
   row.append(title,text);
   const prior=current.messages[index-1];
   if(!busy&&m.role==='assistant'&&!m.failed&&prior?.role==='user'){
    const correct=document.createElement('button');
    correct.textContent='Correct response';
    correct.className='ai-correct';
    correct.onclick=()=>teach(prior.content,m.content,answer=>{
     m.content=answer;m.saved=true;
     delete m.evidence;delete m.model;
     saveChat(current);render();
    });
    row.append(correct);
   }
   $('aiMessages').append(row);
  }
  $('aiMessages').scrollTop=$('aiMessages').scrollHeight;
 }
 function open(){if(typeof stopOrbitalAnimation==='function')stopOrbitalAnimation();if(typeof arrangeOrbitalWorkspace==='function')arrangeOrbitalWorkspace(true);document.querySelector('main.container')?.classList.add('hidden');for(const id of ['orbitalWorkspace','analysisWorkspace','waterBoxWorkspace'])$(id)?.classList.add('hidden');workspace.classList.remove('hidden');if(supported)refresh();$('aiQuestion').focus();}
 function close(){workspace.classList.add('hidden');document.querySelector('main.container')?.classList.remove('hidden');}
 // Add an AI control directly after every existing Analysis control.
 const anchors = [...document.querySelectorAll('button')]
  .filter(button =>
    !button.closest('#aiWorkspace') &&
    (
      button.id === 'analysisOpen' ||
      button.textContent.trim() === 'Analysis'
    )
  );
 
 for(const [i,anchor]of anchors.entries()){const b=document.createElement('button');b.type='button';b.textContent='Chat';b.id=i===0?'aiOpen':'aiOpen'+i;b.onclick=open;anchor.after(b);}
 if(!anchors.length){const b=document.createElement('button');b.textContent='Chat';b.onclick=open;document.querySelector('.top-actions')?.append(b);}

 const launcher=location.origin===window.BEEMOL_LAUNCHER_ORIGIN;
 const liveServer=!launcher&&location.origin===window.BEEMOL_LIVE_ORIGIN;
 const gateway=liveServer?window.BEEMOL_LAUNCHER_ORIGIN:'';
 const supported=launcher||liveServer;
 const model=$('aiModel');
 $('aiLocal').hidden=!supported;
 $('aiState').textContent=supported?'BeeMolAI via SSH':'Open your local BeeMol installation to use BeeMolAI.';
 let status={}, pending=false, requestId, speed='';
 let challengeId, answered, initialized=false;
 const secret=$('aiSecret');
 function promptUI(){
  if(!initialized&&status.host){
   $('aiUsername').value=status.username||'';
   $('aiHost').textContent=status.host;
   initialized=true;
  }
  $('aiUsername').disabled=pending||!!status.connected;
  const challenge=status.challenge;
  const id=challenge?.id;
  $('aiPrompt').hidden=!id||id===answered;
  if(id!==challengeId){
   challengeId=id;
   secret.value='';
   $('aiChallenge').textContent=challenge?.text||'';
   if(id&&id!==answered)secret.focus();
  }
 }
 $('aiAnswer').onclick=async()=>{
  if(!challengeId||answered===challengeId)return;
  answered=challengeId;
  const task=control('answer',{id:challengeId,response:secret.value});
  secret.value='';
  $('aiPrompt').hidden=true;
  try{await task;}catch(error){answered=null;$('aiError').textContent=error.message;}
  await refresh();
 };
 secret.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('aiAnswer').click();}};
 window.addEventListener('pagehide',()=>{secret.value='';if(busy&&current)saveChat(current);});
 function controls(){
  promptUI();
  const ready=status.connected && ['Connected','Error'].includes(status.state);
  $('aiSend').disabled=busy||!ready||pending||!status.verified||model.value!==status.verified;
  $('aiConnect').disabled=busy||pending||status.state==='Connected';
  $('aiDisconnect').disabled=!pending&&!status.connected;
  model.hidden=!ready||status.models.length<2&&status.models.includes(status.model);
  model.disabled=busy||pending||!ready;
  $('aiStatus').textContent=[status.state||'Disconnected',
   status.state==='Authentication required'&&!status.challenge?'Waiting for SSH…':'',
   status.connected?status.model:'',status.connected?status.gpu:'',speed].filter(Boolean).join(' · ');
  $('aiStatus').classList.toggle('online',status.state==='Connected');
 }
 async function control(action,body){
  const response=await fetch(gateway+'/api/local/'+action,{redirect:'error',cache:'no-store',
   ...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  const result=await response.json();
  if(!response.ok)throw Error(result.error);
  return result;
 }
 async function refresh(){
  try{
   status=await control('status');
   const names=status.models.includes(status.model)?status.models:[status.model,...status.models];
   if(JSON.stringify(names)!==JSON.stringify([...model.options].map(o=>o.value))){
    const value=model.value||status.model;
    model.replaceChildren(...names.map(name=>new Option(name,name)));
    if(names.includes(value))model.value=value;
   }
   if(!pending)model.value=status.model;
  }catch{status={state:liveServer?'Open BeeMolAI.app and check live_origin in your private settings.':'Connection lost'};}
  controls();
 }
 for(const action of ['Connect','Disconnect','Load']){
  const target=action==='Load'?model:$('ai'+action);
  target[action==='Load'?'onchange':'onclick']=async()=>{
   if(action==='Connect')status.state='Connecting';
   if(action==='Disconnect')secret.value='';
   pending=true;speed='';$('aiError').textContent='';controls();
   try{
    status=await control(action.toLowerCase(),action==='Connect'?{username:$('aiUsername').value.trim()}:action==='Load'?{model:model.value}:{});
    model.value=status.model;
   }catch(error){$('aiError').textContent=error instanceof TypeError?'Open BeeMolAI.app in your BeeMol folder.':error.message;}
   finally{pending=false;await refresh();}
  };
 }
 if(supported)setInterval(()=>{if(!workspace.classList.contains('hidden'))refresh();},1200);
 async function stream(response,chat){
  const reply={role:'assistant',content:'',model:status.model};
  chat.messages.push(reply);render();
  const box=$('aiMessages'), text=box.lastElementChild.querySelector('.ai-message-text');
  let buffer='';
  try{
   const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
   while(true){
    const chunk=await reader.read();
    if(chunk.done)throw Error('Stream interrupted. Check SSH or generation timeout.');
    buffer+=chunk.value;
    const lines=buffer.split('\n');buffer=lines.pop();
    for(const line of lines){
     const event=JSON.parse(line);
     if(event.error)throw Error(event.error);
     if(event.evidence)reply.evidence=event.evidence;
     if(event.message?.content){
      reply.content+=event.message.content;
      window.BeeMolCode.render(text,reply.content,true);box.scrollTop=box.scrollHeight;
     }
     if(event.done){
      if(event.eval_duration&&event.eval_count)speed=(event.eval_count*1e9/event.eval_duration).toFixed(1)+' tok/s';
      $('aiState').textContent='BeeMolAI · '+reply.model;
      return;
     }
    }
   }
  }catch(error){reply.failed=true;throw error;}
 }
 $('aiNew').onclick=newChat;
 $('aiCancel').onclick=()=>{
  controller?.abort();
  control('cancel',{id:requestId}).catch(()=>{});
 };
 $('aiExport').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(current,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='beemol-chat.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 $('aiQuestion').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('aiComposer').requestSubmit();}};
 $('aiComposer').onsubmit=async e=>{
 e.preventDefault();if(busy||$('aiSend').disabled)return;const question=$('aiQuestion').value.trim();if(!question)return;
 let timer;const chat=current;
 try{
  const history=chat.messages.filter(m=>!m.failed).map(m=>({role:m.role,content:m.content})).slice(-8);
  chat.messages.push({role:'user',content:question});if(chat.title==='New chat')chat.title=question.slice(0,44);$('aiQuestion').value='';
  const saved=window.BeeMolTraining.exact(question);
  if(saved!==undefined){
   chat.messages.push({role:'assistant',content:saved,saved:true});
   $('aiError').textContent='';
   $('aiState').textContent='Saved answer · No new calculation';
   speed='';
   return;
  }
  const datasets=window.BeeMolAnalysis?.getDatasets?.().filter(d=>d.visible)||[];
  busy=true;controller=new AbortController();controls();
  requestId=crypto.randomUUID();speed='';
  timer=setTimeout(()=>$('aiCancel').click(),(status.timeout+15)*1000);$('aiSend').disabled=true;$('aiNew').disabled=true;$('aiCancel').disabled=false;$('aiError').textContent='';$('aiState').textContent='Analyzing…';saveChat(chat);render();
   $('aiState').textContent='Generating response';
   const response=await fetch(gateway+'/api/analyze',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({provider:'beemolai',model:model.value,id:requestId,question,datasets,history,context:window.BeeMolTraining.context(question)}),signal:controller.signal});
   if(!response.ok)throw Error((await response.json()).error);
   await stream(response,chat);
 }catch(error){const message=error.name==='AbortError'?'Generation stopped or timed out.':error.message;chat.messages.push({role:'assistant',content:message,failed:true});$('aiError').textContent=message;$('aiState').textContent='Request did not complete';}
 finally{clearTimeout(timer);busy=false;if(chats.includes(chat))saveChat(chat);if(!current)newChat();$('aiSend').disabled=false;$('aiNew').disabled=false;$('aiCancel').disabled=true;render();controls();refresh();}
 };
 restoreChats();controls();window.BeeMolAI={open,close};
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
