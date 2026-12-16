// Empty Web Push. The phone supplies the text locally.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const dir = process.argv[2];
const file = path.join(dir, "push-private.pem");
const pubFile = path.join(dir, "push-public");
if (!fs.existsSync(file)) {
  const {privateKey} = crypto.generateKeyPairSync("ec",{namedCurve:"prime256v1"});
  fs.writeFileSync(file, privateKey.export({type:"pkcs8",format:"pem"}),{mode:0o600,flag:"wx"});
}
const secret = crypto.createPrivateKey(fs.readFileSync(file));
const {x,y} = crypto.createPublicKey(secret).export({format:"jwk"});
const pub = Buffer.concat([Buffer.from([4]),Buffer.from(x,"base64url"),Buffer.from(y,"base64url")]).toString("base64url");
if (!fs.existsSync(pubFile) || fs.readFileSync(pubFile,"utf8")!==pub)
  fs.writeFileSync(pubFile,pub,{mode:0o600});
const enc = o => Buffer.from(JSON.stringify(o)).toString("base64url");
function headers(origin) {
  const head=enc({typ:"JWT",alg:"ES256"});
  const body=enc({aud:origin,exp:Math.floor(Date.now()/1000)+3600,sub:"https://"+(process.env.AMORA_HOST||"localhost")+"/"});
  const sig=crypto.sign("sha256",Buffer.from(head+"."+body),{key:secret,dsaEncoding:"ieee-p1363"}).toString("base64url");
  return {Authorization:"vapid t="+head+"."+body+"."+sig+", k="+pub, TTL:"21600",Urgency:"normal",Topic:"amora"};
}
async function send(url) {
  try {
    const u = new URL(url);
    if(!["https://fcm.googleapis.com","https://updates.push.services.mozilla.com","https://web.push.apple.com"].includes(u.origin))return 0;
    const r=await fetch(url,{method:"POST",headers:headers(u.origin),redirect:"error",signal:AbortSignal.timeout(10000)});
    return r.status;
  } catch { return 0; }
}
if(process.argv[3]==="send"){
 const targets=JSON.parse(fs.readFileSync(0,"utf8"));
 Promise.all(targets.map(send)).then(s=>console.log(JSON.stringify(s)));
}
