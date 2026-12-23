import {enrollment} from './enrollment.mjs'

const origin='https://snowyang1217.github.io'
const legacy=new Set(['GET_PROFILE','CREATE_RECORD','SEARCH_TENDER','SEARCH_INVENTORY','SEARCH_REFERENCES','LIST_OWN_RECORDS','RESPOND_TRANSFER'])
const operations=new Map([
 ['BIND_VERIFY','verify'],['BIND_LIST','list'],['BIND_APPLY','apply'],
 ['BIND_STATUS','status'],['BIND_RECEIPT','receipt'],['BIND_WITHDRAW','withdraw'],['BIND_QUEUE','queue'],
 ['BIND_APPROVE','approve'],['BIND_REJECT','reject'],['BIND_ROTATE','rotate']
])
function allowed(action,model,field){
 const record=['CREATE_RECORD','SEARCH_REFERENCES','LIST_OWN_RECORDS'].includes(action)
 if(record&&!['forecast','transfer','performance'].includes(model))return false
 if(model==='performance'&&!record)return false
 if(action==='SEARCH_REFERENCES'){
  if(model==='transfer')return ['machineId','receiverId'].includes(field)
  if(model==='performance')return ['hospitalId','productId'].includes(field)
 }
 return true
}
function args(op,d={}){
 if(!d||typeof d!=='object'||Array.isArray(d))return null
 switch(op){
 case 'verify':case 'rotate':return typeof d.code==='string'&&/^[0-9]{6}$/.test(d.code)?{code:d.code}:null
 case 'apply':return Number.isSafeInteger(d.employee)&&d.employee>0?{employee:d.employee}:null
 case 'approve':case 'reject':
  return typeof d.request==='string'&&/^[a-f0-9-]{36}$/.test(d.request)?{request:d.request,confirmed:d.confirmed===true}:null
 default:return {}
 }
}
const asJSON=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}})
export default {
 async fetch(request,env){
  if(request.method==='GET' && new URL(request.url).pathname==='/health'){
   const ready=typeof env.ENROLLMENT?.idFromName==='function'
   return new Response('捷旭員工綁定｜測試版 JT-01\n'+(ready?'測試程式已部署，已偵測到儲存繫結。':'測試程式已部署，尚未偵測到儲存繫結。')+'\n本頁未測試 LINE 登入或 Odoo 連線。',{
    status:ready?200:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}
   })
  }
  const same=request.headers.get('Origin')===origin
  const headers={'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type',Vary:'Origin','Cache-Control':'no-store'}
  if(same)headers['Access-Control-Allow-Origin']=origin
  const fail=(status,message)=>Response.json({ok:false,message},{status,headers})
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers})
  if(request.method!=='POST')return fail(405,'只接受 POST 請求。')
  if(!same)return fail(403,'不允許的來源。')
  let p
  try{p=await request.json()}catch{return fail(400,'資料格式錯誤。')}
  const action=p?.action,op=operations.get(action),token=p?.auth?.idToken
  if(!env.LINE_CHANNEL_ID||(!op&&(!env.MAKE_WEBHOOK_URL||!env.GATEWAY_SECRET)))return fail(503,'安全設定尚未完成。')
  if((!op&&!legacy.has(action))||typeof token!=='string'||!token.trim())return fail(400,'請求內容不完整。')
  if(!op&&!allowed(action,p.model,p.data?.field))return fail(403,'此功能尚未開放。')
  if(op&&(!env.ENROLLMENT||!env.BIND_COMPANY||env.BIND_ENABLED!=='true'))return fail(503,'員工綁定尚未開放。')
  const data=op?args(op,p.data):{}
  if(!data)return fail(400,'請確認申請資料。')
  let verified
  try{
   const r=await fetch('https://api.line.me/oauth2/v2.1/verify',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({id_token:token,client_id:env.LINE_CHANNEL_ID})})
   if(r.status>=500||r.status===429)throw Error()
   if(r.ok)verified=await r.json()
  }catch{return fail(503,'LINE 驗證服務暫時無法連線，請稍後再試。')}
  if(typeof verified?.sub!=='string'||!verified.sub)return fail(401,'LINE 身分驗證失敗，請重新由 LINE 開啟系統。')
  try{
   let response
   if(op){
    const ns=env.ENROLLMENT
    const stub=ns.get(ns.idFromName(env.BIND_COMPANY))
    response=await stub.fetch('https://internal/enroll',{method:'POST',body:JSON.stringify({actor:verified.sub,op,data})})
   }else{
    const {auth,...safe}=p
    response=await fetch(env.MAKE_WEBHOOK_URL,{method:'POST',headers:{'Content-Type':'application/json','X-Gateway-Secret':env.GATEWAY_SECRET},body:JSON.stringify({...safe,auth:{lineUserId:verified.sub},gatewayKey:env.GATEWAY_SECRET,verifiedLine:{userId:verified.sub,name:typeof verified.name==='string'?verified.name:''}})})
   }
   headers['Content-Type']=response.headers.get('Content-Type')||'application/json'
   return new Response(response.body,{status:response.status,headers})
  }catch{return fail(502,'系統暫時無法連線，請稍後再試。')}
 }
}

// Private Make scenario, never the seven-action production webhook.
function directory(env){
 async function rpc(operation,params){
  const r=await fetch(env.BIND_DIRECTORY_URL,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
   headers:{'Content-Type':'application/json','x-make-apikey':env.BIND_DIRECTORY_SECRET},
   body:JSON.stringify({operation,company:env.BIND_COMPANY,params})})
  if(!r.ok)throw Error()
  const result=await r.json()
  if(result?.ok!==true||result.data===undefined)throw Error()
  return result.data
 }
 return {
  byLine:lineId=>rpc('lookup',{lineId}),employee:id=>rpc('employee',{id}),
  list:()=>rpc('list',{}),
  async bindIfUnchanged(params){
   if(env.BIND_WRITES!=='true')throw Error()
   const result=await rpc('bindIfUnchanged',params)
   if(result?.committed!==true)throw Error()
  }
 }
}
export class Enrollment {
 constructor(ctx,env){this.sql=ctx.storage.sql;this.env=env}
 async fetch(request){
  const env=this.env
  const {actor,op,data}=await request.json()
  if(!env.BIND_PIN_SECRET||!env.BIND_DIRECTORY_SECRET||!env.BIND_DIRECTORY_URL?.startsWith('https://')||
     env.BIND_DIRECTORY_URL===env.MAKE_WEBHOOK_URL||(op==='approve'&&env.BIND_WRITES!=='true'))
   return asJSON({ok:false,message:'綁定服務尚未完成設定。'},503)
  try{
   const handle=enrollment(this.sql,env.BIND_COMPANY,directory(env),env.BIND_PIN_SECRET)
   return asJSON({ok:true,data:await handle(actor,op,data)})
  }catch(e){
   const known=['請稍後再試','申請碼錯誤','無法處理，請重新確認或聯絡內勤']
   if(known.includes(e.message))return asJSON({ok:false,message:e.message},e.message==='請稍後再試'?429:403)
   return asJSON({ok:false,message:'無法確認結果，請聯絡內勤核對。'},503)
  }
 }
}

