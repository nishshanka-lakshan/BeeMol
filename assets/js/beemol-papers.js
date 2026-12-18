/* PDF text is indexed on the SSH workstation. Send only a document ID with questions. */
(function(){
'use strict';
function init(panel){
 const $=id=>document.getElementById(id);
 const local=location.origin===window.BEEMOL_LAUNCHER_ORIGIN||location.origin===window.BEEMOL_LIVE_ORIGIN;
 if(!local)return ()=>{};
 panel.innerHTML=`<header><strong>Research papers</strong><button id="paperUpload">Upload PDFs</button></header>
 <input type="file" id="paperFiles" accept="application/pdf,.pdf" multiple hidden>
 <p>PDFs are sent over SSH to your workstation. BeeMol saves extracted text there and discards the PDF bytes. Select a paper, ask a specific question, then review the reply before saving it.</p>
 <div id="paperList"></div><p id="paperNotice" role="status"></p>`;
 const files=$('paperFiles'),notice=$('paperNotice'),selector=$('paperMode');
 async function request(action,body={},headers={'Content-Type':'application/json'}){
  const response=await fetch(window.BEEMOL_LAUNCHER_ORIGIN+'/api/local/'+action,{
   method:'POST',headers,body:body instanceof File?body:JSON.stringify(body),redirect:'error',cache:'no-store'});
  const data=await response.json();
  if(!response.ok)throw Error(data.error||'Restart the updated BeeMolAI helper.');
  return data;
 }
 function display(papers,selected){
  selector.replaceChildren(new Option('General chat',''),new Option('All papers','all'));
  selector.hidden=!papers.length;
  $('paperList').replaceChildren();
  for(const paper of papers){
   selector.add(new Option(paper.name,paper.id));
   const row=document.createElement('div'),ask=document.createElement('button'),remove=document.createElement('button');
   ask.textContent=paper.name+' · '+paper.readable+'/'+paper.pages+' pages with text';
   ask.onclick=()=>{
    selector.value=paper.id;
    $('aiTraining').close();$('aiQuestion').focus();
   };
   remove.textContent='Remove';
   remove.onclick=async()=>{
    if(!confirm('Remove indexed text for '+paper.name+'? Saved chats and examples will remain.'))return;
    try{display((await request('remove-paper',{id:paper.id})).papers,selector.value);}
    catch(e){notice.textContent=e.message;}
   };
   row.append(ask,remove);$('paperList').append(row);
  }
  selector.value=[...selector.options].some(o=>o.value===selected)?selected:'';
 }
 async function refresh(selected=selector.value){
  try{display((await request('papers')).papers,selected);}
  catch(error){display([], '');notice.textContent=error.message;}
 }
 $('paperUpload').onclick=()=>files.click();
 files.onchange=async()=>{
  const batch=Array.from(files.files),errors=[],ids=[];
  $('paperUpload').disabled=true;
  for(const file of batch){
   notice.textContent='Reading '+file.name+'…';
   try{
    if(file.size>24*1024*1024)throw Error('File exceeds 24 MiB.');
    const data=await request('pdf',file,{'Content-Type':'application/pdf','X-Paper-Name':encodeURIComponent(file.name)});
    ids.push(data.id);
   }catch(e){errors.push(file.name+' — '+e.message);}
  }
  files.value='';$('paperUpload').disabled=false;
  notice.textContent=errors.join(' ')||'Ready. Select a paper below or choose All papers in chat.';
  await refresh(ids.length>1?'all':ids[0]);
 };
 return refresh;
}
function sources(items){
 const details=document.createElement('details'),summary=document.createElement('summary');
 summary.textContent='PDF excerpts · '+items.map(s=>s.name+' p. '+s.page).join(' · ');
 details.append(summary);
 for(const item of items){
  const text=document.createElement('p');
  text.textContent=item.name+' · PDF page '+item.page+' — '+item.text;
  details.append(text);
 }
 return details;
}
window.BeeMolPapers={init,sources};
})();
