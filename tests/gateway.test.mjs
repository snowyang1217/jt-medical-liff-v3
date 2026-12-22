import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import gateway,{Enrollment} from '../integrations/worker/gateway.mjs'
const Origin='https://snowyang1217.github.io'
const env={MAKE_WEBHOOK_URL:'https://example.org/main',LINE_CHANNEL_ID:'example',GATEWAY_SECRET:'test'}
const actor='U'+'a'.repeat(32)
const post=(action,extra={},config=env)=>gateway.fetch(new Request('https://example.org',{method:'POST',headers:{Origin},body:JSON.stringify({action,auth:{idToken:'demo',lineUserId:'wrong'},...extra})}),config)
function mock(t,fn,status=200){
 t.mock.method(globalThis,'fetch',async(url,options)=>url.startsWith('https://api.line.me/')?Response.json({sub:actor},{status}):fn(url,JSON.parse(options.body),options.headers))
}
for(const [action,model] of [['GET_PROFILE'],['CREATE_RECORD','forecast'],['SEARCH_TENDER'],['SEARCH_INVENTORY'],['SEARCH_REFERENCES','transfer'],['LIST_OWN_RECORDS','performance'],['RESPOND_TRANSFER']]){
 test(action,async t=>{
 let call
 mock(t,(url,p)=>{call={url,p};return Response.json({ok:true})})
 const r=await post(action,{model,data:{field:'machineId'},verifiedLine:{userId:'wrong'}})
 assert.equal(r.status,200);assert.equal(call.url,env.MAKE_WEBHOOK_URL)
 assert.deepEqual(call.p.auth,{lineUserId:actor});assert.equal(call.p.verifiedLine.userId,actor);assert.equal(call.p.action,action)
 })
}
test('拒絕未開放動作、欄位與來源',async()=>{
 assert.equal((await post('BIND_LIST')).status,503)
 assert.equal((await post('UNKNOWN')).status,400)
 assert.equal((await post('SEARCH_REFERENCES',{model:'performance',data:{field:'machineId'}})).status,403)
 assert.equal((await gateway.fetch(new Request('https://example.org',{method:'POST'}),env)).status,403)
})
test('LINE 驗證失敗',async t=>{
 mock(t,()=>assert.fail(),400)
 assert.equal((await post('GET_PROFILE')).status,401)
})
test('綁定只信任 LINE 身分與伺服器公司',async t=>{
 mock(t,()=>assert.fail())
 let body
 const cfg={...env,BIND_COMPANY:'1',BIND_ENABLED:'true',ENROLLMENT:{idFromName:v=>v,get:id=>({fetch:(_,o)=>{assert.equal(id,'1');body=JSON.parse(o.body);return Response.json({ok:true})}})}}
 const r=await post('BIND_APPLY',{data:{employee:3,company:'2',role:'老闆',actor:'wrong'}},cfg)
 assert.equal(r.status,200);assert.deepEqual(body,{actor,op:'apply',data:{employee:3}})
})
test('完整路由：錯碼、名單、送審、阻止正式寫入',async t=>{
 const db=new DatabaseSync(':memory:')
 const cfg={...env,BIND_COMPANY:'1',BIND_ENABLED:'true',BIND_PIN_SECRET:'local',BIND_DIRECTORY_SECRET:'local',BIND_DIRECTORY_URL:'https://example.org/binding'}
 const obj=new Enrollment({storage:{sql:{exec:(q,...p)=>db.prepare(q).all(...p)}}},cfg)
 cfg.ENROLLMENT={get:()=>({fetch:(url,o)=>obj.fetch(new Request(url,o))}),idFromName:x=>x}
 const employee={id:2,active:true,company:'1',stamp:'v1',enabled:false,allowBinding:true,name:'示範'}
 let manager=true
 mock(t,(url,p,headers)=>{
 assert.equal(headers["x-make-apikey"],cfg.BIND_DIRECTORY_SECRET)
 assert.equal(headers["X-Gateway-Secret"],undefined)
 assert.equal(url,cfg.BIND_DIRECTORY_URL)
 const data={lookup:manager?{active:true,company:'1',lineId:actor,role:'內勤',enabled:true,canReview:true}:null,list:[employee],employee}[p.operation]
 return Response.json({ok:true,data})
 })
 const send=(op,data)=>post('BIND_'+op,{data},cfg)
 assert.equal((await send('ROTATE',{code:'012345'})).status,200)
 manager=false
 assert.equal((await send('VERIFY',{code:'999999'})).status,403)
 assert.equal((await send('LIST')).status,403)
 assert.equal((await send('VERIFY',{code:'012345'})).status,200)
 assert.equal((await (await send('LIST')).json()).data[0].id,2)
 assert.equal((await send('APPLY',{employee:2})).status,200)
 assert.equal((await send('APPROVE',{confirmed:true,request:crypto.randomUUID()})).status,503)
})
