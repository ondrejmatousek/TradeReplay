import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import http from 'node:http';

test('Google login: PKCE, nonce, CSRF binding, replay rejection, private signup and explicit account linking',async()=>{
  const root=await mkdtemp(join(tmpdir(),'tradereplay-google-'));process.env.TRADE_REPLAY_DATA_DIR=root;
  const {db}=await import('../server/store.mjs'),{createAuth,createUser}=await import('../server/auth.mjs'),{createGoogleAuth}=await import('../server/google-auth.mjs');
  const {createApp}=await import('../server/index.mjs');
  const env={TRADE_REPLAY_ENV:'production',APP_ORIGIN:'https://replay.example',GOOGLE_CLIENT_ID:'test-client',GOOGLE_CLIENT_SECRET:'test-secret'};
  const auth=createAuth(env);
  const alice=await createUser('alice','Alice test password 123!'),bob=await createUser('bob','Bob test password 123!');
  let parameters,payload={},verified=0,app;
  const client={
    generateAuthUrl(options){parameters=options;return 'https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({...options,scope:options.scope.join(' ')});},
    async getToken({code,codeVerifier,redirect_uri}){assert.equal(redirect_uri,env.APP_ORIGIN+'/api/auth/google/callback');assert.equal(createHash('sha256').update(codeVerifier).digest('base64url'),parameters.code_challenge);return {tokens:{id_token:code}};},
    async verifyIdToken({idToken,audience}){verified++;assert.equal(audience,env.GOOGLE_CLIENT_ID);if(idToken==='bad-signature')throw new Error('Invalid JWT');return {getPayload:()=>({sub:'google-1',email:'person@gmail.com',email_verified:true,nonce:parameters.nonce,...payload})};}
  };
  const google=createGoogleAuth({env,auth,client});
  const response=()=>({headers:{},setHeader(k,v){this.headers[k]=v;},getHeader(k){return this.headers[k];}});
  const req=cookie=>({headers:{cookie}});
  const start=(user,loginCookie)=>{const res=response();const url=new URL(google.start(req(loginCookie),res,user));return {state:url.searchParams.get('state'),cookie:res.getHeader('Set-Cookie').split(';')[0],res,url};};
  const finish=(flow,code='good',cookie=flow.cookie)=>google.finish(req(cookie),response(),new URL(env.APP_ORIGIN+'/api/auth/google/callback?'+new URLSearchParams({state:flow.state,code})));
  try{
    assert.equal(createGoogleAuth({env:{},auth:{required:false}}).enabled,false);
    assert.equal(createGoogleAuth({env:{},auth}).enabled,false);
    assert.throws(()=>createGoogleAuth({env:{GOOGLE_CLIENT_ID:'x'},auth}),/GOOGLE_CLIENT/);
    let f=start();assert.match(f.res.getHeader('Set-Cookie'),/Secure; HttpOnly; SameSite=Lax/);assert.equal(parameters.code_challenge_method,'S256');assert.deepEqual(parameters.scope,['openid','email','profile']);
    await assert.rejects(()=>finish(f,'good','__Host-tradereplay-google='+'a'.repeat(64)));
    const first=await finish(f);assert.notEqual(first.id,alice.id);assert.notEqual(first.id,bob.id);assert.equal(first.username,'person@gmail.com');assert.equal(verified,1);
    assert.equal(auth.canManageData(first),false);assert.equal(auth.canManageData(alice),true);
    await assert.rejects(()=>finish(f));
    f=start();payload={email:'renamed@gmail.com'};assert.equal((await finish(f)).id,first.id);payload={};
    for(const badPayload of [{nonce:'wrong'},{email_verified:false},{sub:''}]){f=start();payload=badPayload;await assert.rejects(()=>finish(f));}payload={};
    f=start();await assert.rejects(()=>finish(f,'bad-signature'));
    f=start();db.prepare('UPDATE google_flows SET expires_at=0 WHERE state_hash=?').run(createHash('sha256').update(f.state).digest('hex'));await assert.rejects(()=>finish(f));
    const ar=response();auth.issueSession(alice.id,ar);const aliceCookie=ar.getHeader('Set-Cookie').split(';')[0];
    f=start(alice,aliceCookie);payload={sub:'google-alice',email:'alice@gmail.com'};assert.equal((await finish(f)).id,alice.id);
    f=start(bob,aliceCookie);await assert.rejects(()=>finish(f)); // initiating session belongs to Alice
    const br=response();auth.issueSession(bob.id,br);const bobCookie=br.getHeader('Set-Cookie').split(';')[0];
    f=start(bob,bobCookie);await assert.rejects(()=>finish(f)); // subject already belongs to Alice
    f=start(bob,bobCookie);payload={sub:'google-bob',email:'bob@gmail.com'};auth.logout(req(bobCookie),response());await assert.rejects(()=>finish(f));
    assert.equal(db.prepare('SELECT count(*) AS n FROM google_identities WHERE user_id=?').get(bob.id).n,0);
    payload={sub:'another-google',email:'alice'};f=start();await assert.rejects(()=>finish(f));
    // A matching email/username alone must not grant access to a password account.
    const emailAccount=await createUser('same@gmail.com','Another test password 123!');payload={sub:'new-google',email:'same@gmail.com'};f=start();assert.notEqual((await finish(f)).id,emailAccount.id);
    payload={sub:'http-google',email:'http@gmail.com'};
    app=await createApp({authEnv:env,googleClient:client});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
    const request=(path,{method='GET',cookie,origin=env.APP_ORIGIN}={})=>new Promise((resolve,reject)=>{const request=http.request({hostname:'127.0.0.1',port:app.server.address().port,path,method,headers:{Host:'replay.example',Origin:origin,...(cookie?{Cookie:cookie}:{})}},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString()}));});request.on('error',reject);request.end(method==='POST'?'{}':undefined);});
    const status=await request('/api/auth');assert.equal(JSON.parse(status.body).google,true);
    assert.equal((await request('/api/auth/google/link',{method:'POST'})).status,401);
    assert.equal((await request('/api/auth/google/link',{method:'POST',cookie:aliceCookie,origin:'https://evil.example'})).status,403);
    const begun=await request('/api/auth/google/start');assert.equal(begun.status,302);const state=new URL(begun.headers.location).searchParams.get('state');
    const callback=await request('/api/auth/google/callback?state='+state+'&code=good',{cookie:begun.headers['set-cookie'][0].split(';')[0]});assert.equal(callback.status,303);assert.equal(callback.headers.location,'/');assert.equal(callback.headers['set-cookie'].length,2);assert.match(callback.headers['set-cookie'][0],/SameSite=Strict/);
    const publicCookie=callback.headers['set-cookie'][0].split(';')[0];
    assert.equal(JSON.parse((await request('/api/auth',{cookie:publicCookie})).body).canManageData,false);
    assert.equal((await request('/api/import',{method:'POST',cookie:publicCookie})).status,403);
    assert.equal((await request('/api/import/ohlc',{method:'POST',cookie:publicCookie})).status,403);
    const failed=await request('/api/auth/google/callback?state=bad&code=bad');assert.equal(failed.status,303);assert.equal(failed.headers.location,'/?authError=google');assert.ok(!failed.body.includes('test-secret'));
  }finally{if(app)await app.close();db.close();await rm(root,{recursive:true,force:true});}
});
