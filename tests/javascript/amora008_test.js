const assert=require("node:assert/strict"), fs=require("node:fs"),path=require("node:path");
const source=fs.readFileSync(path.join(__dirname,"../../src/frontend/ui.js"),"utf8");
const notices=[],D={s:{}},navigator={onLine:true},document={querySelector:()=>null};
let refreshBusy=false,pollRefresh,reply;
const feedback=text=>notices.push(text),api=async()=>reply,load=async()=>{},showProgress=()=>{};
const refresh=eval('"use strict";'+source.slice(source.indexOf("let manualTicket"),source.indexOf("function noticeStatus"))+";refresh");
async function run(){
  reply={configured:true,running:false};
  await refresh("wake");
  assert.equal(notices.length,0);
  for(const [error,changed,expected] of [["",true,/atualizados/],["",false,/Nenhuma novidade/],["Acesso vencido",false,/vencido/]]){
    reply={configured:true,running:true,ticket:"new",manual:{ticket:"old",error:"anterior"}};
    await refresh("sync");
    assert.equal(notices.length,0);
    reply={configured:true,running:false,manual:{ticket:"new",error,changed}};
    await refresh("progress");
    assert.match(notices.pop(),expected);
    await refresh("progress");
    assert.equal(notices.length,0);
  }
  reply={configured:false};
  await refresh("sync");
  assert.match(notices.pop(),/Conecte/);
  navigator.onLine=false;
  await refresh("sync");
  assert.match(notices.pop(),/Sem internet/);
  console.log("AMORA-008 avisos OK");
}
run().catch(e=>{console.error(e);process.exitCode=1});
