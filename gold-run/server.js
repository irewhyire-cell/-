const express = require('express');
const crypto = require('crypto');
const path = require('path');
const app = express();
const PORT = process.env.PORT || 10000;
const PASSWORD = process.env.GAME_PASSWORD;
const SECRET = process.env.SESSION_SECRET;
const GAME_FILE = path.join(__dirname, 'index.html');
if (!PASSWORD || !SECRET) {
  console.error('GAME_PASSWORD and SESSION_SECRET must be configured.');
  process.exit(1);
}
app.disable('x-powered-by');
app.use(express.json({limit:'2kb'}));
const attempts = new Map();
const COOKIE = 'goldrun_auth';
const SESSION_MS = 12 * 60 * 60 * 1000;
function sign(exp) {
  return crypto.createHmac('sha256', SECRET).update(String(exp)).digest('hex');
}
function validSession(req) {
  const raw = (req.headers.cookie || '').split(';').map(v=>v.trim()).find(v=>v.startsWith(COOKIE+'='));
  if (!raw) return false;
  const token = decodeURIComponent(raw.slice(COOKIE.length+1));
  const [exp, sig] = token.split('.');
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < Date.now()) return false;
  const expected = sign(exp);
  const a = Buffer.from(sig, 'hex'), b = Buffer.from(expected, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a,b);
}
function requireLogin(req,res,next) {
  if (validSession(req)) return next();
  return res.status(401).sendFile(path.join(__dirname,'login.html'));
}
app.get('/health',(req,res)=>res.json({ok:true,service:'goldrun'}));
app.post('/login',(req,res)=>{
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const recent = (attempts.get(ip)||[]).filter(t=>now-t<15*60*1000);
  if (recent.length >= 8) return res.status(429).json({ok:false,message:'잠시 후 다시 시도해 주세요.'});
  recent.push(now); attempts.set(ip,recent);
  const candidate = String(req.body?.password ?? '');
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(PASSWORD).digest();
  if (!crypto.timingSafeEqual(a,b)) return res.status(401).json({ok:false,message:'비밀번호가 맞지 않습니다.'});
  attempts.delete(ip);
  const exp = String(Date.now()+SESSION_MS);
  const token = exp+'.'+sign(exp);
  res.setHeader('Set-Cookie', COOKIE+'='+encodeURIComponent(token)+'; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age='+(SESSION_MS/1000));
  res.json({ok:true});
});
app.post('/logout',(req,res)=>{
  res.setHeader('Set-Cookie',COOKIE+'=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0');
  res.json({ok:true});
});
app.get('/',(req,res)=>{
  if(validSession(req)) return res.sendFile(GAME_FILE);
  return res.sendFile(path.join(__dirname,'login.html'));
});
app.get('/index.html',requireLogin,(req,res)=>res.sendFile(GAME_FILE));
app.use((req,res,next)=>{
  if (req.path === '/login.html') return res.sendFile(path.join(__dirname,'login.html'));
  if (!validSession(req)) return res.status(401).sendFile(path.join(__dirname,'login.html'));
  next();
});
app.use(express.static(__dirname,{index:false, dotfiles:'deny'}));
app.listen(PORT,'0.0.0.0',()=>console.log('Gold Run protected server listening on '+PORT));
