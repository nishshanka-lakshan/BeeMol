/* The workstation checks file hashes again before starting the selected run. */
(function(){
'use strict';
function init(panel,dialog){
 panel.innerHTML=`<p id="jobState" role="status" aria-live="polite"></p>
 <p id="jobNotice" role="status"></p>
 <div id="jobSetup" hidden><p id="setupStatus" role="status"></p>
 <button type="button" id="setupStart">Set up training</button></div>
 <div id="jobItems" role="group" aria-label="Input and output files"></div>
 <p id="jobSelection"></p>
 <div class="job-actions"><button id="jobStart" disabled>Start training</button>
 <button id="jobStop" disabled>Stop training</button></div>`;
 const $=id=>panel.querySelector('#'+id),list=$('jobItems'),notice=$('jobNotice'),state=$('jobState');
 let batch,statusKnown,active,timer,working,stopping,version=0;
 function controls(){
  const selected=[...list.querySelectorAll('input:checked')];
  const groups=new Set(selected.map(input=>input.dataset.group));
  const locked=working||!!active;
  for(const input of list.querySelectorAll('input'))input.disabled=locked;
  $('jobStart').disabled=locked||!batch||!statusKnown||groups.size<2||!!batch.missing?.length;
  $('jobStop').disabled=working||!active||stopping;
  $('jobSelection').textContent=batch&&!active?
   selected.length+' selected'+(groups.size<2?' · Choose at least two independent calculations for training and validation.':''):'';
 }
 list.onchange=controls;
 function display(status){
  active=['Starting','Training'].includes(status.state)?status.run:null;
  if(!active)stopping=false;
  const {step,total}=status;
  const progress=Number.isInteger(step)&&step>=0&&Number.isInteger(total)&&total>0&&step<=total
   ?` · ${Math.round(100*step/total)}% · Step ${step} of ${total}`:'';
  const messages={
   Starting:'Starting training · 0%',
   Training:'Training in progress'+progress,
   Complete:'Training complete · 100%. The adapter was saved on the workstation. Your active model is unchanged.',
   Failed:'Training failed. '+(status.error||'Check the workstation training log.'),
   Interrupted:'Training was interrupted. Check the workstation training log.',
   Stopped:'Training stopped.'
  };
  state.dataset.state=status.state;
  state.textContent=stopping?'Stop requested. Waiting for the current step to finish.':messages[status.state]||'';
  state.hidden=!state.textContent;
  statusKnown=true;
  controls();
 }
 async function poll(token){
  clearTimeout(timer);
  try{
   const status=await BeeMolRecords.write('job-status');
   if(token!==version)return;
   display(status);
  }catch(error){
   if(token!==version)return;
   statusKnown=false;state.hidden=false;state.dataset.state='Failed';
   state.textContent='Cannot verify training status. '+error.message;
   controls();
  }
  if(token===version&&(active||!statusKnown))timer=setTimeout(()=>poll(token),5000);
 }
 let setupTimer;
 async function checkSetup(token,start=false){
  clearTimeout(setupTimer);
  $('setupStart').disabled=true;
  try{
   const info=await BeeMolRecords.write(start?'setup-start':'setup-status');
   if(token!==version)return;
   if(info.ready){
    batch.missing=[];
    notice.textContent='Training environment and base checkpoint found.';
    $('jobSetup').hidden=true;controls();return;
   }
   const running=start||info.busy;
   $('setupStatus').textContent=info.state==='Failed'?
    'Setup failed. '+(info.reason||'Check training/private/setup-1.5b.log') :
    running?info.state+'…':'Install the training tools and Qwen2.5-Coder-1.5B-Instruct on your workstation. Allow at least 15 GiB of free space.';
   $('setupStart').hidden=!!running;
   $('setupStart').disabled=!!running;
   if(running)setupTimer=setTimeout(()=>checkSetup(token),5000);
  }catch(error){
   if(token!==version)return;
   $('setupStatus').textContent=error.message;
   $('setupStart').hidden=false;
   $('setupStart').disabled=false;
  }
 }
 $('setupStart').onclick=()=>{
  if(confirm('Install the isolated training environment and download Qwen2.5-Coder-1.5B-Instruct to the SSH workstation? This will not start training.'))checkSetup(version,true);
 };
 async function refresh(){
  clearTimeout(setupTimer);
  $('jobSetup').hidden=true;
  const token=++version;
  batch=null;active=null;statusKnown=false;working=false;stopping=false;
  list.replaceChildren();notice.textContent='Finding input and output files…';
  state.hidden=true;controls();
  await poll(token);
  if(token!==version)return;
  let kinds=['project_data','inputs','outputs'];
  try{
   let data;
   try{data=await BeeMolRecords.write('scan',{kinds});}
   catch(error){
    if(!error.message.includes('Create training/project_data'))throw error;
    kinds=['inputs','outputs'];
    data=await BeeMolRecords.write('scan',{kinds});
   }
   if(token!==version)return;
   batch={kinds,scan:data.scan,missing:data.missing};
   notice.textContent=data.items.length?'Select input and output files':'No supported files found in the workstation training folders.';
   if(data.missing?.length)notice.textContent+=' · Setup needed: '+data.missing.map(file=>'training/'+file).join(', ');
   if(data.missing?.length){
    $('jobSetup').hidden=false;
    checkSetup(token);
   }
   for(const item of data.items){
    const label=document.createElement('label'),input=document.createElement('input');
    input.type='checkbox';input.value=item.id;input.dataset.group=item.group;
    label.append(input,item.source);
    list.append(label);
   }
   for(const reason of data.skipped){
    const skipped=document.createElement('p');skipped.textContent='Skipped '+reason;list.append(skipped);
   }
   controls();
  }catch(error){if(token===version)notice.textContent=error.message;}
 }
 async function submit(action,payload){
  const token=version;
  working=true;controls();
  try{
   const result=await BeeMolRecords.write(action,payload);
   if(token!==version)return;
   if(action==='job-start')display(result);
   else stopping=true;
   await poll(token);
  }catch(error){if(token===version)notice.textContent=error.message;}
  finally{if(token===version){working=false;controls();}}
 }
 $('jobStart').onclick=()=>{
  if($('jobStart').disabled)return;
  const selected=[...list.querySelectorAll('input:checked')].map(input=>input.value);
  return submit('job-start',{kinds:batch.kinds,scan:batch.scan,selected,approved:true});
 };
 $('jobStop').onclick=()=>{
  if(!$('jobStop').disabled)return submit('job-stop',{run:active});
 };
 dialog.addEventListener('close',()=>{version++;clearTimeout(setupTimer);clearTimeout(timer);list.replaceChildren();});
 return {refresh};
}
window.BeeMolJobs={init};
})();
