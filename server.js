const express=require('express'),http=require('http'),fs=require('fs'),crypto=require('crypto');
const {Server}=require('socket.io');
const app=express(),srv=http.createServer(app),io=new Server(srv);
const FILE=__dirname+'/data.json';
const db=fs.existsSync(FILE)?JSON.parse(fs.readFileSync(FILE)):{users:[],projects:[],tasks:[],notes:[],sessions:{}};
const save=()=>fs.writeFileSync(FILE,JSON.stringify(db));
const id=()=>crypto.randomUUID();
const hash=(p,s)=>crypto.scryptSync(p,s,32).toString('hex');
const pub=u=>({id:u.id,name:u.name,email:u.email});
const text=(v,n=200)=>String(v||'').trim().slice(0,n);
app.use(express.json());app.use(express.static(__dirname+'/public'));

function session(u){const t=id();db.sessions[t]=u.id;save();return{token:t,user:pub(u)};}
app.post('/api/register',(q,r)=>{
  const name=text(q.body.name,40),email=text(q.body.email).toLowerCase(),pw=String(q.body.password||'');
  if(!name||!email.includes('@')||pw.length<6)return r.status(400).json({error:'Enter a name, email and 6+ character password'});
  if(db.users.some(u=>u.email===email))return r.status(400).json({error:'Email already registered'});
  const salt=id(),u={id:id(),name,email,salt,pw:hash(pw,salt)};db.users.push(u);r.json(session(u));
});
app.post('/api/login',(q,r)=>{
  const u=db.users.find(u=>u.email===text(q.body.email).toLowerCase());
  if(!u||u.pw!==hash(String(q.body.password||''),u.salt))return r.status(401).json({error:'Wrong email or password'});
  r.json(session(u));
});
app.use('/api',(q,r,next)=>{
  q.user=db.users.find(u=>u.id===db.sessions[q.headers.authorization]);
  q.user?next():r.status(401).json({error:'Please log in'});
});
const mine=u=>db.projects.filter(p=>p.members.includes(u));
function notify(user,msg){const n={id:id(),user,msg,at:Date.now(),read:false};db.notes.push(n);io.to(user).emit('note');}
function changed(p){save();p.members.forEach(m=>io.to(m).emit('changed'));}

app.get('/api/state',(q,r)=>{
  const ps=mine(q.user.id);
  r.json({me:pub(q.user),
    projects:ps.map(p=>({...p,members:p.members.map(m=>pub(db.users.find(u=>u.id===m)))})),
    tasks:db.tasks.filter(t=>ps.some(p=>p.id===t.project)),
    notes:db.notes.filter(n=>n.user===q.user.id).slice(-15).reverse()});
});
app.post('/api/notes/read',(q,r)=>{db.notes.forEach(n=>{if(n.user===q.user.id)n.read=true});save();r.json({});});
app.post('/api/projects',(q,r)=>{
  const name=text(q.body.name,60);if(!name)return r.status(400).json({error:'Project name needed'});
  const p={id:id(),name,owner:q.user.id,members:[q.user.id]};db.projects.push(p);changed(p);r.json(p);
});
app.post('/api/projects/:pid/members',(q,r)=>{
  const p=mine(q.user.id).find(p=>p.id===q.params.pid),u=db.users.find(u=>u.email===text(q.body.email).toLowerCase());
  if(!p||!u)return r.status(404).json({error:'No user with that email. Ask them to register first.'});
  if(!p.members.includes(u.id)){p.members.push(u.id);notify(u.id,`${q.user.name} added you to ${p.name}`);changed(p);}
  r.json({});
});
function fields(b,p){return{title:text(b.title,100),desc:text(b.desc,1000),due:text(b.due,10),
  priority:['low','medium','high'].includes(b.priority)?b.priority:'medium',
  status:['todo','doing','review','done'].includes(b.status)?b.status:'todo',
  assignee:p.members.includes(b.assignee)?b.assignee:''};}
function find(q){const t=db.tasks.find(t=>t.id===q.params.tid);const p=t&&mine(q.user.id).find(p=>p.id===t.project);return p?{t,p}:null;}
function tell(t,by){if(t.assignee&&t.assignee!==by.id)notify(t.assignee,`${by.name} assigned you "${t.title}"`);}
app.post('/api/projects/:pid/tasks',(q,r)=>{
  const p=mine(q.user.id).find(p=>p.id===q.params.pid),f=p&&fields(q.body,p);
  if(!f||!f.title)return r.status(400).json({error:'Task title needed'});
  const t={id:id(),project:p.id,comments:[],...f};db.tasks.push(t);tell(t,q.user);changed(p);r.json(t);
});
app.put('/api/tasks/:tid',(q,r)=>{
  const x=find(q);if(!x)return r.status(404).json({error:'Task not found'});
  const old=x.t.assignee,f=fields({...x.t,...q.body},x.p);
  if(!f.title)return r.status(400).json({error:'Task title needed'});
  Object.assign(x.t,f);if(old!==x.t.assignee)tell(x.t,q.user);changed(x.p);r.json(x.t);
});
app.delete('/api/tasks/:tid',(q,r)=>{
  const x=find(q);if(!x)return r.status(404).json({error:'Task not found'});
  db.tasks.splice(db.tasks.indexOf(x.t),1);changed(x.p);r.json({});
});
app.post('/api/tasks/:tid/comments',(q,r)=>{
  const x=find(q),msg=text(q.body.msg,500);if(!x||!msg)return r.status(400).json({error:'Write a comment'});
  x.t.comments.push({by:q.user.name,msg,at:Date.now()});
  if(x.t.assignee&&x.t.assignee!==q.user.id)notify(x.t.assignee,`${q.user.name} commented on "${x.t.title}"`);
  changed(x.p);r.json({});
});
io.use((s,next)=>{s.uid=db.sessions[s.handshake.auth.token];s.uid?next():next(new Error('auth'));});
io.on('connection',s=>s.join(s.uid));
srv.listen(process.env.PORT||3000,()=>console.log('Open http://localhost:'+(process.env.PORT||3000)));
