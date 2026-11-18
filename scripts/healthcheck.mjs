import http from 'node:http';
const host=process.env.TRADE_REPLAY_ENV==='production'?new URL(process.env.APP_ORIGIN).host:`127.0.0.1:${process.env.PORT||4173}`;
const request=http.get({hostname:'127.0.0.1',port:Number(process.env.PORT||4173),path:'/api/health',headers:{Host:host},timeout:4000},response=>{
  response.resume();response.once('end',()=>process.exit(response.statusCode===200?0:1));
});
request.on('timeout',()=>request.destroy(new Error('Health timeout')));request.on('error',()=>process.exit(1));
