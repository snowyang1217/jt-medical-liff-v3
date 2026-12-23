import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {enrollment} from '../integrations/worker/enrollment.mjs'
const [a,b,m,s]=['a','b','c','d'].map(c=>'U'+c.repeat(32))
const pin={code:'012345'}
async function setup(){
 const db=new DatabaseSync(':memory:')
 let now=1000
 const e={id:1,company:1,active:true,allowBinding:true,enabled:false,name:'甲',area:'北',department:'業務',stamp:'v1'}
 const staff={id:9,company:1,active:true,enabled:true,role:'內勤',canReview:true,lineId:m}
 const dir={
 byLine:async id=>id===m?staff:id===s?{...staff,lineId:s,role:'主管'}:id===e.lineId?e:null,
 list:async()=>[e,{...e,id:2,active:false},{...e,id:3,company:2},{...e,id:4,allowBinding:false},{...e,id:5,lineId:s}],
 employee:async id=>id===1?e:null,
 bindIfUnchanged:async r=>{e.lineId=r.lineId;e.enabled=true}
 }
 const h=enrollment({exec:(q,...p)=>db.prepare(q).all(...p)},1,dir,'test-only',()=>now)
 await h(m,'rotate',pin)
 const apply=async id=>{await h(id,'verify',pin);return h(id,'apply',{employee:1,role:'老闆',lineId:m})}
 return {h,e,apply,dir,tick:n=>now+=n}
}
test('限流與驗證期限',async()=>{
 const {h,tick}=await setup()
 for(let i=0;i<5;i++)await assert.rejects(h(a,'verify',{code:'100000'}))
 await assert.rejects(h(a,'verify',pin))
 tick(61000);await h(a,'verify',pin);tick(300001);await assert.rejects(h(a,'list'))
})
test('名單與換碼',async()=>{
 const {h}=await setup()
 await assert.rejects(h(a,'list'));await h(a,'verify',pin)
 assert.deepEqual(await h(a,'list'),[{id:1,name:'甲',area:'北',department:'業務'}])
 await assert.rejects(h(s,'rotate',pin));await h(m,'rotate',{code:'999999'})
 await assert.rejects(h(a,'list'));await assert.rejects(h(a,'verify',pin))
})
test('撞單、撤回及退回',async()=>{
 const {h,apply}=await setup()
 await apply(a);await assert.rejects(apply(b));await h(a,'withdraw');await apply(b)
 const [r]=await h(m,'queue');await h(m,'reject',r);assert.equal(await h(b,'status'),'new')
})
test('審核權限與驗證後寫回',async()=>{
 const {h,apply,e}=await setup()
 await apply(a);const [r]=await h(m,'queue')
 await assert.rejects(h(m,'approve',r));r.confirmed=true
 await assert.rejects(h(s,'approve',r));await assert.rejects(h(a,'approve',r));assert.equal(e.enabled,false)
 assert.equal(await h(m,'approve',r),'已開通');assert.equal(e.lineId,a)
 await assert.rejects(h(m,'approve',r))
})
test('資料變動與過期',async()=>{
 const {h,apply,e,tick}=await setup()
 await apply(a);const [r]=await h(m,'queue');e.stamp='v2'
 await assert.rejects(h(m,'approve',{...r,confirmed:true}));tick(86400001);assert.equal(await h(a,'status'),'new')
})
test('回寫結果不明時鎖定',async()=>{
 const {h,apply,dir}=await setup()
 await apply(a);const [r]=await h(m,'queue');dir.bindIfUnchanged=async()=>{throw Error('timeout')}
 await assert.rejects(h(m,'approve',{...r,confirmed:true}));assert.equal(await h(a,'status'),'writing')
 await assert.rejects(apply(b))
})

test('錯碼和未驗證名單請求不呼叫 Make',async()=>{
 const {h,dir}=await setup()
 let calls=0
 dir.byLine=async()=>{calls++;return null}
 await assert.rejects(h(a,'verify',{code:'111111'}))
 await assert.rejects(h(a,'list'))
 await assert.rejects(h(a,'apply',{employee:1}))
 assert.equal(calls,0)
 await h(a,'verify',pin)
 assert.equal(calls,1)
})
test('公司累計三十次錯誤時暫停驗證，期限後恢復',async()=>{
 const {h,tick}=await setup()
 for(let i=0;i<30;i++)await assert.rejects(h('U'+i.toString(16).padStart(32,'0'),'verify',{code:'000000'}),/申請碼錯誤/)
 await assert.rejects(h(a,'verify',pin),/請稍後再試/)
 tick(61000)
 await h(a,'verify',pin)
})
test('查詢期間換碼，不核發舊碼權限',async()=>{
 const {h,dir}=await setup()
 const lookup=dir.byLine
 dir.byLine=async id=>{if(id===a)await h(m,'rotate',{code:'654321'});return lookup(id)}
 await assert.rejects(h(a,'verify',pin))
 await assert.rejects(h(a,'list'))
})

test('本人核對碼、主管與審核人的入口分流',async()=>{
 const {h,apply}=await setup()
 assert.equal(await h(m,'status'),'reviewer')
 assert.equal(await h(s,'status'),'bound')
 await apply(a)
 assert.equal(await h(a,'status'),'pending')
 const [r]=await h(m,'queue')
 assert.equal(await h(a,'receipt'),r.request.slice(0,8).toUpperCase())
 await assert.rejects(h(b,'receipt'))
 await h(m,'approve',{...r,confirmed:true})
 assert.equal(await h(a,'status'),'bound')
})
test('失效的待審紀錄只能退回',async()=>{
 const {h,apply,e}=await setup()
 await apply(a);e.active=false
 const [r]=await h(m,'queue')
 assert.equal(r.stale,true)
 await assert.rejects(h(m,'approve',{...r,confirmed:true}))
 await h(m,'reject',r)
 assert.equal(await h(a,'status'),'new')
})
test('公司碼到期也終止尚未送出的選人流程，保留已送出的申請',async()=>{
 const {h,tick,apply}=await setup()
 await apply(a)
 tick(1799999)
 await h(b,'verify',pin)
 tick(1)
 await assert.rejects(h(b,'list'))
 await assert.rejects(h(b,'verify',pin))
 assert.equal(await h(a,'status'),'pending')
})
test('空清單不查詢，多筆申請僅查詢一次且過期資料不可核准',async()=>{
 const {h,apply,dir,e}=await setup()
 let calls=0
 const other={...e,id:2}
 dir.list=async()=>{calls++;return [e,other]}
 dir.employee=async id=>id===1?e:other
 await h(m,'queue')
 assert.equal(calls,0)
 await apply(a)
 await h(b,'verify',pin)
 await h(b,'apply',{employee:2})
 other.stamp='v2'
 dir.employee=async()=>{throw Error('unexpected individual lookup')}
 const rows=await h(m,'queue')
 assert.equal(calls,1)
 assert.equal(rows.length,2)
 assert.equal(rows.filter(r=>r.stale).length,1)
})
