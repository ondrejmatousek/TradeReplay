import {randomBytes,createHash,scrypt as scryptCallback,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {db} from './store.mjs';

const scrypt=promisify(scryptCallback),cookieName='__Host-tradereplay',ttl=7*86400000;
const digest=value=>createHash('sha256').update(value).digest('hex');
export const normalizeUsername=value=>String(value||'').trim().toLowerCase();
function schema(){db.exec(`CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,username TEXT NOT NULL UNIQUE,password_hash TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS login_sessions(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL,expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS login_session_expiry ON login_sessions(expires_at);`);}
export async function passwordHash(password,salt=randomBytes(16).toString('hex')){
  const hash=await scrypt(password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024});return `${salt}:${hash.toString('hex')}`;
}
async function matches(password,stored){const [salt,hex]=stored.split(':'),candidate=await passwordHash(password,salt);const value=Buffer.from(candidate.split(':')[1],'hex'),expected=Buffer.from(hex,'hex');return value.length===expected.length&&timingSafeEqual(value,expected);}
export async function createUser(username,password){
  username=normalizeUsername(username);
  if(!/^[a-z0-9][a-z0-9@._+-]{2,99}$/.test(username))throw new Error('Uživatelské jméno: 3–100 znaků, bez mezer (lze email).');
  if(typeof password!=='string'||password.length<12||Buffer.byteLength(password)>256)throw new Error('Heslo musí mít nejméně 12 znaků a nejvýše 256 bajtů.');
  schema();const id=randomBytes(16).toString('hex');
  db.prepare('INSERT INTO users VALUES (?,?,?,?)').run(id,username,await passwordHash(password),new Date().toISOString());return {id,username};
}
export function createAuth(env=process.env){
  if(![undefined,'local','production'].includes(env.TRADE_REPLAY_ENV))throw new Error('TRADE_REPLAY_ENV musí být local nebo production.');
  const required=env.TRADE_REPLAY_ENV==='production';
  if(!required)return {required:false,user:()=>null};
  let origin;try{origin=new URL(env.APP_ORIGIN);}catch{throw new Error('Nasazení vyžaduje APP_ORIGIN=https://tvoje-domena.');}
  if(origin.protocol!=='https:'||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)throw new Error('APP_ORIGIN musí být HTTPS origin bez cesty.');
  schema();
  const attempts=new Map();let inFlight=0;
  const cookie=(value,maxAge)=>`${cookieName}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
  function issueSession(userId,res){
    const user=db.prepare('SELECT id,username FROM users WHERE id=?').get(userId);
    if(!user)throw new Error('Účet nenalezen.');
    db.prepare('DELETE FROM login_sessions WHERE expires_at<=?').run(Date.now());
    const token=randomBytes(32).toString('hex');db.prepare('INSERT INTO login_sessions VALUES (?,?,?)').run(digest(token),user.id,Date.now()+ttl);
    res.setHeader('Set-Cookie',cookie(token,ttl/1000));return user;
  }
  return {
    required:true,origin:origin.origin,host:origin.host,
    issueSession,
    // Operator accounts created by the server administrator can manage shared
    // datasets. Public Google sign-ups can use the data and own private sessions.
    canManageData(user){return !!user&&!!db.prepare("SELECT id FROM users WHERE id=? AND password_hash<>''").get(user.id);},
    user(req){const raw=String(req.headers.cookie||'').split(';').map(c=>c.trim()).find(c=>c.startsWith(cookieName+'='));const token=raw?.slice(cookieName.length+1);if(!token||!/^[a-f0-9]{64}$/.test(token))return null;
      return db.prepare('SELECT users.id,users.username FROM login_sessions JOIN users ON users.id=login_sessions.user_id WHERE token_hash=? AND expires_at>?').get(digest(token),Date.now())||null;},
    async login(req,body,res){
      const username=normalizeUsername(body.username),password=body.password;
      if(typeof password!=='string'||Buffer.byteLength(password)>256||username.length>100)throw Object.assign(new Error('Nesprávné jméno nebo heslo.'),{status:401});
      const now=Date.now(),ip=req.socket.remoteAddress||'unknown',keys=[`ip:${ip}`,`user:${ip}:${username}`];
      for(const [key,value]of attempts)if(value.until<now)attempts.delete(key);
      if(keys.some((key,i)=>(attempts.get(key)?.count||0)>=(i?5:30))||attempts.size>10000)throw Object.assign(new Error('Příliš mnoho pokusů. Zkus to za 15 minut.'),{status:429});
      for(const key of keys){const a=attempts.get(key)||{count:0,until:now+15*60000};a.count++;attempts.set(key,a);}
      if(inFlight>=4)throw Object.assign(new Error('Přihlášení je zaneprázdněné. Zkus to za chvíli.'),{status:429});
      inFlight++;
      try{
      const user=db.prepare('SELECT * FROM users WHERE username=?').get(username);
      // Equal-cost derivation also for unknown accounts.
      const stored=user?.password_hash||('0'.repeat(32)+':'+ '0'.repeat(128));
      if(!await matches(password,stored)||!user)throw Object.assign(new Error('Nesprávné jméno nebo heslo.'),{status:401});
      attempts.delete(keys[1]);
      return issueSession(user.id,res);
      }finally{inFlight--;}
    },
    logout(req,res){const raw=String(req.headers.cookie||'').split(';').map(c=>c.trim()).find(c=>c.startsWith(cookieName+'='));if(raw)db.prepare('DELETE FROM login_sessions WHERE token_hash=?').run(digest(raw.slice(cookieName.length+1)));res.setHeader('Set-Cookie',cookie('',0));}
  };
}
