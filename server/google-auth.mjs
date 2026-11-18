import {randomBytes,createHash} from 'node:crypto';
import {OAuth2Client,CodeChallengeMethod} from 'google-auth-library';
import {db} from './store.mjs';

const hash=v=>createHash('sha256').update(v).digest('hex');
const flowCookie='__Host-tradereplay-google';
const cookieValue=(req,name)=>String(req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(name+'='))?.slice(name.length+1)||'';
const bad=()=>Object.assign(new Error('Google přihlášení se nezdařilo. Zkus to znovu.'),{status:400});
const browserCookie=(v,age)=>`${flowCookie}=${v}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}`;

export function createGoogleAuth({env,auth,client:providedClient}){
  if(!auth.required)return {enabled:false};
  const id=env.GOOGLE_CLIENT_ID,secret=env.GOOGLE_CLIENT_SECRET;
  if(!id&&!secret)return {enabled:false};
  if(!id||!secret)throw new Error('Google vyžaduje GOOGLE_CLIENT_ID i GOOGLE_CLIENT_SECRET.');
  const redirect=auth.origin+'/api/auth/google/callback';
  const client=providedClient||new OAuth2Client({clientId:id,clientSecret:secret,redirectUri:redirect,transporterOptions:{timeout:15000}});
  db.exec(`CREATE TABLE IF NOT EXISTS google_identities(subject TEXT PRIMARY KEY,user_id TEXT NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS google_flows(state_hash TEXT PRIMARY KEY,browser_hash TEXT NOT NULL,nonce TEXT NOT NULL,verifier TEXT NOT NULL,expires_at INTEGER NOT NULL,link_user_id TEXT,link_session_hash TEXT);`);
  return {
    enabled:true,
    start(req,res,linkUser=null){
      db.prepare('DELETE FROM google_flows WHERE expires_at<=?').run(Date.now());
      if(db.prepare('SELECT count(*) AS n FROM google_flows').get().n>=2000)throw Object.assign(new Error('Přihlášení je zaneprázdněné. Zkus to později.'),{status:429});
      const state=randomBytes(32).toString('hex'),browser=randomBytes(32).toString('hex'),nonce=randomBytes(32).toString('hex'),verifier=randomBytes(48).toString('base64url');
      const challenge=createHash('sha256').update(verifier).digest('base64url');
      const linkToken=linkUser?cookieValue(req,'__Host-tradereplay'):'';
      if(linkUser&&!linkToken)throw bad();
      db.prepare('INSERT INTO google_flows VALUES (?,?,?,?,?,?,?)').run(hash(state),hash(browser),nonce,verifier,Date.now()+600000,linkUser?.id||null,linkToken?hash(linkToken):null);
      res.setHeader('Set-Cookie',browserCookie(browser,600));
      return client.generateAuthUrl({scope:['openid','email','profile'],state,nonce,prompt:'select_account',code_challenge:challenge,code_challenge_method:CodeChallengeMethod.S256});
    },
    async finish(req,res,url){
      const state=url.searchParams.get('state')||'',code=url.searchParams.get('code')||'',browser=cookieValue(req,flowCookie);
      if(!/^[a-f0-9]{64}$/.test(state)||!/^[a-f0-9]{64}$/.test(browser))throw bad();
      const flow=db.prepare('SELECT * FROM google_flows WHERE state_hash=?').get(hash(state));
      if(!flow||flow.expires_at<=Date.now()||flow.browser_hash!==hash(browser))throw bad();
      db.prepare('DELETE FROM google_flows WHERE state_hash=?').run(hash(state));
      if(url.searchParams.has('error')||!code||code.length>4096)throw bad();
      const {tokens}=await client.getToken({code,codeVerifier:flow.verifier,redirect_uri:redirect});
      if(!tokens.id_token)throw bad();
      const ticket=await client.verifyIdToken({idToken:tokens.id_token,audience:id});
      const p=ticket.getPayload();
      if(!p||p.nonce!==flow.nonce||p.email_verified!==true||typeof p.email!=='string'||!p.email.includes('@')||p.email.length>254||typeof p.sub!=='string'||!p.sub||p.sub.length>255)throw bad();
      const identity=db.prepare('SELECT user_id FROM google_identities WHERE subject=?').get(p.sub);
      let userId=identity?.user_id;
      // Linking is initiated only by an authenticated same-origin POST. The
      // initiating password/Google session must still be valid at callback time.
      if(flow.link_user_id){
        const login=db.prepare('SELECT user_id FROM login_sessions WHERE token_hash=? AND expires_at>?').get(flow.link_session_hash,Date.now());
        if(login?.user_id!==flow.link_user_id)throw bad();
        if(identity&&identity.user_id!==flow.link_user_id)throw bad();
        const existing=db.prepare('SELECT subject FROM google_identities WHERE user_id=?').get(flow.link_user_id);
        if(existing&&existing.subject!==p.sub)throw bad();
        userId=flow.link_user_id;
        if(!identity)db.prepare('INSERT INTO google_identities VALUES (?,?)').run(p.sub,userId);
      }else if(!identity){
        // Never merge accounts by email alone. New Google identities receive an
        // empty private workspace; existing users can explicitly link instead.
        userId=randomBytes(16).toString('hex');
        let username=p.email.toLowerCase();
        if(db.prepare('SELECT id FROM users WHERE username=?').get(username))username='google-'+randomBytes(12).toString('hex');
        db.exec('BEGIN IMMEDIATE');
        try{
          db.prepare('INSERT INTO users VALUES (?,?,?,?)').run(userId,username,'',new Date().toISOString());
          db.prepare('INSERT INTO google_identities VALUES (?,?)').run(p.sub,userId);db.exec('COMMIT');
        }catch(error){db.exec('ROLLBACK');throw error;}
      }
      const user=auth.issueSession(userId,res),loginCookie=res.getHeader('Set-Cookie');
      res.setHeader('Set-Cookie',[loginCookie,browserCookie('',0)]);return user;
    },
    clear(res){res.setHeader('Set-Cookie',browserCookie('',0));}
  };
}
