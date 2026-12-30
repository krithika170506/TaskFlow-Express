const $=s=>document.querySelector(s);
const cols={todo:['To do','#5b4bf5'],doing:['In progress','#ff8c1a'],review:['Review','#d63ac8'],done:['Done','#12b886']};
let token=localStorage.token,S,pid,open=null,socket;
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
async function api(url,body,method){
  const r=await fetch('/api/'+url,{method:method||(body?'POST':'GET'),headers:{'Content-Type':'application/json',Authorization:token||''},body:body&&JSON.stringify(body)});
  const d=await r.json();
  if(!r.ok){if(r.status===401&&url!=='login'){logout();}else alert(d.error);throw d;}
  return d;
}
function logout(){localStorage.removeItem('token');token='';socket?.disconnect();$('#app').hidden=true;$('#dlg').close();$('#auth').hidden=false;}
async function start(){
  await load();$('#auth').hidden=true;$('#app').hidden=false;
  socket=io({auth:{token}});socket.on('changed',load);socket.on('note',load);socket.on('connect',load);
}
async function load(){S=await api('state');render();}
const project=()=>S.projects.find(p=>p.id===pid);
function render(){
  if(!project())pid=S.projects[0]?.id;
  const p=project(),all=S.tasks.filter(t=>t.project===pid),word=$('#search').value.toLowerCase(),today=new Date().toLocaleDateString('en-CA');
  $('#projects').innerHTML=S.projects.map(x=>`<button data-p="${x.id}" class="${x.id===pid?'on':''}">${esc(x.name)}</button>`).join('');
  $('#pname').textContent=p?p.name:'Create your first project';
  $('#people').innerHTML=p?p.members.map(m=>`<span class="av" title="${esc(m.name)}">${esc(m.name[0].toUpperCase())}</span>`).join(''):'';
  const done=all.filter(t=>t.status==='done').length,pc=all.length?Math.round(done/all.length*100):0;
  $('#progress i').style.width=pc+'%';$('#stat').textContent=`${done} of ${all.length} tasks done (${pc}%)`;
  const list=all.filter(t=>t.title.toLowerCase().includes(word)&&(!$('#onlyMine').checked||t.assignee===S.me.id));
  $('#board').innerHTML=p?Object.entries(cols).map(([k,[name,c]])=>{
    const ts=list.filter(t=>t.status===k);
    return `<div class="col" data-s="${k}" style="--c:${c}"><h3>${name}<span>${ts.length}</span></h3>${ts.map(t=>{
      const who=p.members.find(m=>m.id===t.assignee);
      return `<div class="task ${t.priority}" draggable="true" data-t="${t.id}"><b>${esc(t.title)}</b><small><span>${who?esc(who.name):'Unassigned'}</span>${t.due?`<span class="${t.due<today&&k!=='done'?'late':''}">Due ${esc(t.due)}</span>`:''}<span>${t.comments.length} comments</span></small></div>`;
    }).join('')}<button data-add="${k}">Add task</button></div>`;}).join(''):'';
  const un=S.notes.filter(n=>!n.read).length;$('#bell').textContent=`Alerts (${un})`;
  $('#notes').innerHTML=S.notes.map(n=>`<p>${n.read?'':'<b>New:</b> '}${esc(n.msg)}</p>`).join('')||'No alerts yet';
  if(open){const t=S.tasks.find(t=>t.id===open);if(t)comments(t);else{$('#dlg').close();open=null;}}
}
function comments(t){$('#comments').innerHTML=t.comments.map(c=>`<p><b>${esc(c.by)}</b>: ${esc(c.msg)}</p>`).join('')||'No comments yet';}
function edit(t,status){
  const f=$('#tf');f.reset();open=t?.id||null;
  f.status.innerHTML=Object.entries(cols).map(([k,[n]])=>`<option value="${k}">${n}</option>`).join('');
  f.assignee.innerHTML='<option value="">Unassigned</option>'+project().members.map(m=>`<option value="${m.id}">${esc(m.name)}</option>`).join('');
  if(t)for(const k of ['title','desc','status','priority','assignee','due'])f[k].value=t[k];else f.status.value=status;
  $('#del').hidden=$('#talk').hidden=!t;if(t)comments(t);$('#dlg').showModal();
}
$('#auth').onsubmit=async e=>{e.preventDefault();
  const d=await api(e.submitter.value,Object.fromEntries(new FormData(e.target)));
  token=localStorage.token=d.token;e.target.reset();start();};
$('#projects').onclick=e=>{if(e.target.dataset.p){pid=e.target.dataset.p;render();}};
$('#newP').onclick=async()=>{const name=prompt('Project name');if(name){const p=await api('projects',{name});pid=p.id;load();}};
$('#invite').onclick=async()=>{if(!pid)return;const email=prompt('Email of a registered teammate');if(email){await api(`projects/${pid}/members`,{email});load();}};
$('#board').onclick=e=>{
  const card=e.target.closest('.task');
  if(card)edit(S.tasks.find(t=>t.id===card.dataset.t));else if(e.target.dataset.add)edit(null,e.target.dataset.add);};
$('#board').ondragstart=e=>e.dataTransfer.setData('id',e.target.dataset.t);
$('#board').ondragover=e=>e.preventDefault();
$('#board').ondrop=async e=>{e.preventDefault();const c=e.target.closest('.col'),t=e.dataTransfer.getData('id');
  if(c&&t){await api('tasks/'+t,{status:c.dataset.s},'PUT');load();}};
$('#tf').onsubmit=async e=>{e.preventDefault();
  await api(open?'tasks/'+open:`projects/${pid}/tasks`,Object.fromEntries(new FormData(e.target)),open?'PUT':'POST');
  $('#dlg').close();load();};
$('#cf').onsubmit=async e=>{e.preventDefault();await api(`tasks/${open}/comments`,{msg:e.target.msg.value});e.target.reset();load();};
$('#del').onclick=async()=>{if(confirm('Delete this task?')){await api('tasks/'+open,null,'DELETE');$('#dlg').close();load();}};
$('#close').onclick=()=>$('#dlg').close();
$('#dlg').onclose=()=>open=null;
$('#search').oninput=$('#onlyMine').onchange=render;
$('#bell').onclick=async()=>{const n=$('#notes');n.hidden=!n.hidden;if(n.hidden){await api('notes/read',{});load();}};
$('#theme').onclick=()=>localStorage.dark=document.body.classList.toggle('dark')?'1':'';
$('#out').onclick=logout;
if(localStorage.dark)document.body.classList.add('dark');
if(token)start();else $('#auth').hidden=false;
