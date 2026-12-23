// One private SQLite Durable Object per company. Only pass server-verified identity.
// sql.exec returns an iterable. directory must read fresh company-scoped Odoo records.
export function enrollment(sql, company, directory, secret, clock = Date.now) {
  if (!company || !secret) throw Error('未設定綁定服務')
  const run = (q,...p) => [...sql.exec(q,...p)]
  run('CREATE TABLE IF NOT EXISTS attempts (actor TEXT PRIMARY KEY, count INTEGER, until_ms INTEGER, version TEXT)')
  run("CREATE TABLE IF NOT EXISTS requests (id TEXT PRIMARY KEY, actor TEXT UNIQUE, employee INTEGER UNIQUE, stamp TEXT, state TEXT, expires INTEGER)")
  run('CREATE TABLE IF NOT EXISTS config (id INTEGER PRIMARY KEY, digest TEXT, version TEXT)')
  run('CREATE TABLE IF NOT EXISTS expiry (id INTEGER PRIMARY KEY, version TEXT, deadline INTEGER)')
  function current(){
    return run('SELECT c.* FROM config c JOIN expiry x ON x.version=c.version WHERE x.deadline>?',clock())[0]
  }
  const key = crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign'])
  async function digest(code) {
    if(typeof code!=='string'||!/^[0-9]{6}$/.test(code)) throw Error('請輸入六位數字')
    const data = new TextEncoder().encode(JSON.stringify([company,code]))
    return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',await key,data)),v=>v.toString(16).padStart(2,'0')).join('')
  }
  const eligible = e => e && e.company===company && e.active===true && e.allowBinding===true &&
    e.enabled===false && !e.lineId && Number.isSafeInteger(e.id) && e.id>0 && !!e.stamp
  const pending = () => run("SELECT * FROM requests WHERE state='pending' AND expires>?",clock())
  function check(ok){ if(!ok) throw Error('無法處理，請重新確認或聯絡內勤') }
  function gate(actor) {
    check(current() && run('SELECT 1 FROM attempts a JOIN config c ON a.version=c.version WHERE actor=? AND until_ms>? AND count=0',actor,clock()).length)
  }
  return async function handle(actor,op,data={}) {
    check(typeof actor==='string' && /^U[0-9a-f]{32}$/.test(actor))
    if(op==='verify'){
      const hash=await digest(data.code)
      const now=clock()
      run('DELETE FROM attempts WHERE until_ms<=?',now)
      const prev=run('SELECT * FROM attempts WHERE actor=?',actor)[0]
      const n=prev && prev.until_ms>now ? prev.count : 0
      if(n>=5)throw Error('請稍後再試')
      const cfg=current()
      const failures=run('SELECT SUM(count) AS total FROM attempts WHERE count>0')[0].total
      if(failures>=30)throw Error('請稍後再試')
      const ok=cfg?.digest===hash
      if(ok){
        check((await directory.byLine(actor))===null)
        check(current()?.version===cfg.version)
        check(!run('SELECT 1 FROM attempts WHERE actor=? AND count>=5 AND until_ms>?',actor,clock()).length)
      }
      run('INSERT OR REPLACE INTO attempts VALUES(?,?,?,?)',actor,ok?0:n+1,now+(ok?300000:60000),ok?cfg.version:null)
      if(!ok)throw Error('申請碼錯誤')
      return '已驗證'
    }
    if(op==='list'||op==='apply')gate(actor)
    const staff=await directory.byLine(actor)
    if(op==='status'){
      run("DELETE FROM requests WHERE state='pending' AND expires<=?",clock())
      if(staff!==null){
        check(staff && staff.company===company && staff.lineId===actor)
        if(staff.active!==true||staff.enabled!==true)return 'disabled'
        return staff.canReview===true && ['內勤','老闆'].includes(staff.role)?'reviewer':'bound'
      }
      return run('SELECT state FROM requests WHERE actor=?',actor)[0]?.state || 'new'
    }
    const manager=staff && staff.active===true && staff.enabled===true && staff.company===company &&
      staff.lineId===actor && staff.canReview===true && ['內勤','老闆'].includes(staff.role)
    if(['rotate','queue','approve','reject'].includes(op)){
      check(manager)
      if(op==='rotate'){
        const hash=await digest(data.code)
        check(!run('SELECT 1 FROM config WHERE digest=?',hash).length)
        const version=crypto.randomUUID()
        run('INSERT OR REPLACE INTO config VALUES(1,?,?)',hash,version)
        run('INSERT OR REPLACE INTO expiry VALUES(1,?,?)',version,clock()+1800000)
        return '已更換'
      }
      if(op==='queue'){
        const requests=pending()
        if(!requests.length)return []
        const rows=await directory.list()
        const employees=new Map()
        for(const e of rows){
          if(e.company!==company)continue
          check(!employees.has(e.id))
          employees.set(e.id,e)
        }
        const live=new Set(pending().map(r=>r.id))
        return requests.filter(r=>live.has(r.id)).map(r=>{
          const e=employees.get(r.employee)
          if(!eligible(e)||e.id!==r.employee||e.stamp!==r.stamp)return {request:r.id,stale:true}
          return {request:r.id,name:e.name,area:e.area,department:e.department,role:e.role}
        })
      }
      const r=pending().find(v=>v.id===data.request)
      check(r && r.actor!==actor)
      if(op==='reject'){
        run('DELETE FROM requests WHERE id=?',r.id)
        return '已退回'
      }
      check(data.confirmed===true)
      const e=await directory.employee(r.employee)
      check(eligible(e)&&e.id===r.employee&&e.stamp===r.stamp && (await directory.byLine(r.actor))===null)
      check(run("UPDATE requests SET state='writing' WHERE id=? AND state='pending' AND expires>? RETURNING id",r.id,clock()).length)
      // Unknown write outcome stays locked until reconciliation. Never retry blindly.
      await directory.bindIfUnchanged({company,employee:e.id,stamp:r.stamp,lineId:r.actor,reviewer:staff.id,request:r.id})
      const bound=await directory.byLine(r.actor)
      check(bound?.company===company && bound.id===e.id && bound.active===true && bound.enabled===true && bound.lineId===r.actor)
      run('DELETE FROM requests WHERE id=?',r.id)
      return '已開通'
    }
    check(staff===null)
    run("DELETE FROM requests WHERE state='pending' AND expires<=?",clock())
    if(op==='withdraw'){
      check(run("DELETE FROM requests WHERE actor=? AND state='pending' RETURNING id",actor).length)
      return '已撤回'
    }
    if(op==='receipt'){
      const r=pending().find(item=>item.actor===actor)
      check(r)
      return r.id.slice(0,8).toUpperCase()
    }
    gate(actor)
    if(op==='list'){
      const rows=await directory.list()
      gate(actor)
      const busy=new Set(run('SELECT employee FROM requests').map(r=>r.employee))
      return rows.filter(e=>eligible(e)&&!busy.has(e.id)).map(({id,name,area,department})=>({id,name,area,department}))
    }
    check(op==='apply'&&Number.isSafeInteger(data.employee))
    const e=await directory.employee(data.employee)
    gate(actor)
    check(eligible(e)&&e.id===data.employee)
    check(run("INSERT OR IGNORE INTO requests VALUES(?,?,?,?,'pending',?) RETURNING id",crypto.randomUUID(),actor,e.id,e.stamp,clock()+86400000).length)
    run('DELETE FROM attempts WHERE actor=?',actor)
    return '待審核'
  }
}

