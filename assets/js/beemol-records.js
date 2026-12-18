/* Only the SSH workstation persists records. Legacy browser storage is read for migration. */
(function(){
'use strict';
let session=null, revision=null, examples=[], queue=Promise.resolve();
async function request(store,action,body={}){
 if(['scan','prepare','job-start','job-status','job-stop'].includes(action)){
  const status=await fetch(window.BEEMOL_LAUNCHER_ORIGIN+'/api/local/status',{cache:'no-store',redirect:'error'});
  const info=await status.json();
  if(!info.project_scan)throw Error('This helper predates Project data scanning. Restart BeeMolAI.app and log in again.');
  if(info.store!==store)throw Error('Reconnect to the workstation and reopen Chat.');
 }
 const response=await fetch(window.BEEMOL_LAUNCHER_ORIGIN+'/api/local/records',{
  method:'POST',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({store,action,revision,...body})
 });
 const data=await response.json();
 if(!response.ok)throw Error(data.error||'Workstation storage unavailable.');
 if(store!==session)throw Error('SSH session changed. Reload to verify your records.');
 if(data.revision!==undefined)revision=data.revision;
 return data;
}
function write(action,body={}){
 const store=session;
 const result=queue.then(async()=>{
  if(!store||store!==session||revision===null)throw Error('Connect to the workstation first.');
  const data=await request(store,action,body);
  if(body.examples)examples=body.examples;
  return data;
 });
 queue=result.catch(()=>{});
 return result;
}
function reset(){
 session=null;revision=null;examples=[];
 window.dispatchEvent(new Event('beemol-records-reset'));
}
async function open(store){
 reset();session=store;
 const data=await request(store,'read');
 examples=data.examples;
 window.dispatchEvent(new Event('beemol-records-ready'));
 return data.chats;
}
const key='beemol.training.v1', prefix='beemol.chat.v1.';
function legacyKeys(){
 try{return Object.keys(localStorage).filter(k=>k===key||k.startsWith(prefix));}
 catch{return [];}
}
async function migrate(){
 const store=session;
 const originals=legacyKeys().map(k=>[k,localStorage.getItem(k)]);
 const chats=[], merged=examples.slice();
 for(const [k,value] of originals){
  const record=JSON.parse(value);
  if(k===key){
   for(const item of record){
    const existing=merged.find(e=>e.question.trim().toLowerCase()===item.question.trim().toLowerCase());
    if(existing&&existing.answer!==item.answer)throw Error('Conflicting example. Resolve it on the workstation before moving browser data.');
    if(existing&&JSON.stringify(existing.sources||[])!==JSON.stringify(item.sources||[]))
     throw Error('Conflicting source references. Browser records kept.');
    if(!existing)merged.push(item);
   }
  }else chats.push(record);
 }
 await write('migrate',{chats,examples:merged});
 const check=await request(store,'read');
 if(JSON.stringify(check.examples)!==JSON.stringify(merged)||
    !chats.every(chat=>check.chats.some(c=>JSON.stringify(c)===JSON.stringify(chat))))
  throw Error('Verification failed. Browser records kept.');
 for(const [k,value] of originals)if(localStorage.getItem(k)===value)localStorage.removeItem(k);
 return check.chats;
}
window.BeeMolRecords={open,reset,write,migrate,legacyKeys,read:()=>examples.slice(),ready:()=>revision!==null};
})();
