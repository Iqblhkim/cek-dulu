'use strict';
/* Rate limit in-memory per IP (per instance serverless: best-effort, bukan
   pengganti WAF). Melindungi kuota API upstream dari abuse sederhana. */
const buckets=new Map();
function clientIp(req){const x=req.headers&&req.headers['x-forwarded-for'];if(x)return String(x).split(',')[0].trim();return (req.socket&&req.socket.remoteAddress)||'?'}
function rateLimited(req,limit,windowMs=60000){
 const now=Date.now(),key=clientIp(req);
 const arr=(buckets.get(key)||[]).filter(t=>now-t<windowMs);arr.push(now);
 if(buckets.size>5000)buckets.clear();
 buckets.set(key,arr);return arr.length>limit;
}
module.exports={rateLimited,clientIp};
