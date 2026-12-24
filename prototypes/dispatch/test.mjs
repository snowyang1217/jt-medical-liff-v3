import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const script=readFileSync(new URL('./dispatch.html',import.meta.url),'utf8').split('<script>')[1].split('</script>')[0]
new vm.Script(script)
vm.runInNewContext(script.split('// UI')[0]+`
const [a,b,w]=fleet
assert.equal(search(['PRP','X'],'pr').length,1)
const j=submitJob('a',a,'hospital')
assert.throws(()=>decide('b',j,true))
assert.throws(()=>submitJob('a',a,'b'))
decide('r',j,true)
assert.equal(a.owner,null)
assert.equal(a.site,'hospital')
assert.throws(()=>decide('h',j,true))
const k=submitJob('a',b,'a')
assert.throws(()=>decide('h',k,true))
decide('b',k,true)
assert.equal(b.owner,'a')
const t=submitJob('a',b,'b')
assert.equal(t.approvers.join(),'b')
decide('b',t,true)
assert.equal(b.owner,'b')
const d=submitJob('a',w,'a')
assert.equal(d.approvers.join(),'h,r')
decide('h',d,false)
assert.equal(w.owner,null)
decide('r',submitJob('b',w,'b'),true)
assert.equal(w.owner,'b')
`,{assert})
