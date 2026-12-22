import { CONFIG } from './config.js?v=20261123b';

const root = document.getElementById('app');
document.title = '捷旭醫療｜現場綁定';
const style = document.createElement('style');
style.textContent = `
body{margin:0;background:#edf4f7;color:#183552;font:17px/1.6 system-ui,sans-serif}
#app{max-width:460px;margin:auto;padding:24px 18px 48px;box-sizing:border-box}
#app main{background:white;border-radius:22px;padding:23px 20px;box-shadow:0 8px 28px #123b6810}
#app header{color:#165769;font-size:15px;font-weight:700;margin:0 4px 18px}
#app h1{font-size:25px;line-height:1.4;margin:12px 0}
#app p{margin:12px 0;overflow-wrap:anywhere}
#app small{font-size:14px;color:#536b82}
#app button{font:inherit;font-weight:700;border:0;border-radius:14px;min-height:52px;width:100%;padding:12px 8px;margin-top:12px;background:#08695d;color:white;cursor:pointer}
#app button.secondary{background:#edf4f7;color:#194d68}
#app .tag{font-size:14px;color:#09685d;background:#ddf6ef;padding:5px 10px;border-radius:8px}
#app .code{display:block;overflow-wrap:anywhere;font-size:16px;user-select:all;-webkit-user-select:all;background:#eef5f8;padding:12px;border-radius:10px}
`;
document.head.append(style);
let uid = '';
let timer;
function screen(step,title,detail){
  root.innerHTML='<header>捷旭醫療　｜　員工現場綁定</header><main></main>';
  if(step) add('span', step, 'tag');
  add('h1',title);
  add('p',detail);
}
function add(tag,text,cls=''){
  const el=document.createElement(tag);
  el.className=cls;
  el.textContent=text;
  root.querySelector('main').append(el);
  return el;
}
function button(text,fn,secondary=false){
  const el=add('button',text,secondary?'secondary':'');
  el.onclick=fn;
  return el;
}
function finish(){
  clearTimeout(timer);
  uid='';
  screen('', '已隱藏識別碼','請等內勤確認 Odoo 已儲存，再從捷旭官方帳號開啟業務功能。');
  add('small','若曾複製識別碼，請避免貼到其他聊天室。');
  if(window.liff?.isInClient()) button('回到 LINE',()=>window.liff.closeWindow());
  button('重新開始',()=>location.reload(),true);
}
function manual(){
  screen('2 / 3　交給內勤','長按下方文字複製','請只貼到已確認的內勤私人聊天室，請勿貼到群組。');
  add('code',uid,'code');
  button('我已交給內勤',finish);
  clearTimeout(timer);
  timer=setTimeout(finish,60000);
}
function transfer(){
  screen('2 / 3　交給內勤','請私訊現場內勤','請先當面向內勤說明你的員工姓名，再將識別碼私訊給內勤。');
  add('small','請勿傳到群組。這個步驟不會自動傳送訊息。');
  button('複製我的識別碼',async e=>{
    const source=e.currentTarget;
    source.disabled=true;
    try {await navigator.clipboard.writeText(uid);}
    catch {if(source.isConnected)manual();return;}
    if(!source.isConnected)return;
    screen('3 / 3　等待內勤確認','已複製，請私訊內勤','回到 LINE，開啟內勤的一對一聊天室，長按輸入框，選「貼上」再傳送。');
    add('small','內勤核對本人並在 Odoo 儲存後，才算完成綁定。');
    if(window.liff.isInClient())button('回到 LINE',()=>{uid='';window.liff.closeWindow()});
    button('重新複製',transfer,true);
  });
  button('無法複製？顯示識別碼',manual,true);
  button('取消',finish,true);
}
async function start(){
  screen('','正在確認 LINE 帳號','請稍候…');
  try{
    const sdk=window.liff;
    await sdk.init({liffId:CONFIG.liffId});
    if(!sdk.isLoggedIn()){
      if(sdk.isInClient())throw Error();
      screen('','登入 LINE','請使用你本人日常工作用的 LINE 帳號。');
      button('使用 LINE 登入',()=>sdk.login({redirectUri:new URL('./?page=onsite',location.href).href}));
      return;
    }
    const profile=await sdk.getProfile();
    if(!/^U[0-9a-f]{32}$/.test(profile.userId))throw Error();
    uid=profile.userId;
    screen('1 / 3　確認本人','這是你的 LINE 帳號嗎？','LINE 顯示名稱');
    add('p',profile.displayName||'未顯示名稱','code');
    add('small','僅限捷旭員工本人現場使用。若名稱不符，請先停止並聯絡內勤。');
    button('是我的帳號，下一步',transfer);
    button('不是我的帳號',()=>{clearTimeout(timer);uid='';screen('','已取消','未進行綁定。請改用本人的手機掃碼。')},true);
    timer=setTimeout(finish,300000);
  }catch{
    screen('','無法取得 LINE 帳號','請關閉畫面，用手機 LINE 再掃一次現場 QR Code。');
    const a=add('a','從 LINE 重新開啟');
    a.href='https://liff.line.me/'+CONFIG.liffId+'?page=onsite';
  }
}
window.addEventListener('pagehide',()=>{clearTimeout(timer);uid='';root.replaceChildren()});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
start();
