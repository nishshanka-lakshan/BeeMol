/* Render assistant input files as inert text. Clipboard and downloads use the original source. */
(function(){
'use strict';
const formats=[
 ['Python','py','python python3 py pyscf'],
 ['ORCA','inp','orca inp'],
 ['Gaussian','gjf','gaussian gjf com'],
 ['XYZ','xyz','xyz'],
 ['OpenMolcas','input','openmolcas molcas input'],
 ['Bash','sh','bash sh shell'],
 ['JSON','json','json'],
 ['Input','txt','text txt plaintext']
];
function format(tag,source){
 const name=tag.toLowerCase().split(/\s/)[0].split('.').pop();
 const known=formats.find(([, ,names])=>names.split(' ').includes(name));
 if(!known||known[1]==='txt'){
  if(/^\s*(?:from\s+pyscf\b|import\s+pyscf\b|#!.*python|mol\s*=\s*gto\.)/m.test(source))return formats[0];
  if(/^\s*!.*\n[\s\S]*^\s*\*\s*xyz\b/im.test(source))return formats[1];
  if(/^\s*\d+\s*\n[^\n]*\n\s*[A-Z][a-z]?\s+[-+.\d]/.test(source))return formats[3];
 }
 return known||[tag.slice(0,32)||'Input','txt'];
}
function highlight(code,source,python){
 const tokens=python
  ? /'''[\s\S]*?(?:'''|$)|"""[\s\S]*?(?:"""|$)|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|#[^\n]*|\b(?:from|import|as|if|else|elif|for|in|while|return|def|class|with|try|except|raise|and|or|not|True|False|None)\b|\b[A-Za-z_]\w*(?=\.)|\b\d+(?:\.\d*)?(?:[eE][-+]?\d+)?\b/g
  : /"[^"\n]*"|^[ \t]*[!%&#][^\n]*|\b\d+(?:\.\d*)?(?:[eEdD][-+]?\d+)?\b/gm;
 let pos=0;
 for(const match of source.matchAll(tokens)){
  const token=match[0],span=document.createElement('span');
  code.append(source.slice(pos,match.index));
  span.className=/^['"]/.test(token)?'bm-string':/^\d/.test(token)?'bm-number':python&&token.startsWith('#')?'bm-comment':'bm-keyword';
  span.textContent=token;
  code.append(span);
  pos=match.index+token.length;
 }
 code.append(source.slice(pos));
}
function block(tag,source,number,streaming){
 const [language,ext]=format(tag,source);
 const panel=document.createElement('div'),bar=document.createElement('div');
 const label=document.createElement('span'),pre=document.createElement('pre'),code=document.createElement('code');
 panel.className='ai-file';bar.className='ai-file-bar';
 label.textContent=language;
 bar.append(label);
 function button(title,action){
  const b=document.createElement('button');
  b.type='button';b.textContent=title;b.disabled=streaming;
  b.onclick=()=>action(b);
  bar.append(b);
 }
 button('Copy code',async b=>{
  try{await navigator.clipboard.writeText(source);b.textContent='Copied';}
  catch{
   const range=document.createRange();range.selectNodeContents(code);
   const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);
   b.textContent='Selected — copy manually';
  }
  setTimeout(()=>{b.textContent='Copy code';},2200);
 });
 button('Download .'+ext,()=>{
  const a=document.createElement('a');
  a.download='input'+(number>1?'-'+number:'')+'.'+ext;
  a.href=URL.createObjectURL(new Blob([source],{type:'text/plain;charset=utf-8'}));
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
 });
 highlight(code,source,ext==='py');
 pre.append(code);panel.append(bar,pre);
 return panel;
}
function render(target,text,streaming=false){
 const output=document.createDocumentFragment();
 const fence=/^ {0,3}(`{3,}|~{3,})([^\r\n]*)\r?(?:\n|$)/gm;
 let start=0,opening=null,count=0;
 for(const marker of text.matchAll(fence)){
  if(!opening){
   output.append(text.slice(start,marker.index));
   opening=marker;start=marker.index+marker[0].length;
  }else if(marker[1].startsWith(opening[1])&&!marker[2].trim()){
   output.append(block(opening[2].trim(),text.slice(start,marker.index),++count,streaming));
   start=marker.index+marker[0].length;opening=null;
  }
 }
 if(opening)output.append(block(opening[2].trim(),text.slice(start),++count,streaming));
 else if(!count&&/^\s*(?:from\s+pyscf\b|import\s+pyscf\b|#!.*python)/.test(text))
  output.append(block('python',text,1,streaming));
 else output.append(text.slice(start));
 target.replaceChildren(output);
}
window.BeeMolCode={render};
})();
