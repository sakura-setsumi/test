import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const dir=mkdtempSync(join(tmpdir(),'framelab-'))
const origin='http://127.0.0.1:19878'
let server
async function start(){
  server=spawn(process.execPath,['local.mjs'],{env:{...process.env,PORT:'19878',FRAMELAB_DB:join(dir,'test.db'),TOAPIS_API_KEY:''},windowsHide:true})
  await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('启动失败')})])
}
async function stop(){
  if(server?.exitCode===null && !server.signalCode){
    const done=once(server,'exit')
    server.kill()
    await done
  }
}
const login=(setup,password='测试密码123456')=>fetch(origin+'/login',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({name:'测试',password,setup})})
try{
  await start()
  assert.match(await (await fetch(origin)).text(),/创建本地账号/)
  assert.equal((await fetch(origin+'/api/health')).status,401)
  assert.equal((await login(true)).status,200)
  assert.equal((await login(true)).status,409)
  await stop()
  await start()
  assert.equal((await login(false,'wrongpass')).status,401)
  const session=await login(false)
  assert.equal(session.status,200)
  const headers={cookie:session.headers.get('set-cookie').split(';')[0],origin}
  assert.match(await (await fetch(origin,{headers})).text(),/data-local/)
  assert.equal((await fetch(origin+'/api/health',{headers})).status,200)
  assert.deepEqual(await (await fetch(origin+'/api/assets?library=scenes',{headers})).json(),{assets:[]})
  const png=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),c=>c.charCodeAt(0))
  const asset=new FormData()
  asset.set('library','scenes')
  asset.set('file',new File([png],'scene.png',{type:'image/png'}))
  const uploaded=await fetch(origin+'/api/assets',{method:'POST',headers,body:asset})
  assert.equal(uploaded.status,200)
  const saved=await uploaded.json()
  const picture=await fetch(origin+'/api/assets/'+saved.id,{headers})
  assert.equal(picture.status,200)
  assert.equal(picture.headers.get('content-type'),'image/png')
  assert.equal((await fetch(origin+'/api/assets/'+saved.id+'/delete',{method:'POST',headers})).status,200)
  const register=()=>fetch(origin+'/register',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({name:'会员',password:'12345678'})})
  const member=await register()
  assert.equal(member.status,200)
  assert.equal((await register()).status,409)
  const guest={cookie:member.headers.get('set-cookie').split(';')[0],origin}
  assert.equal((await fetch(origin+'/api/users',{headers:guest})).status,403)
  assert.equal((await fetch(origin+'/api/videos',{headers:guest,method:'POST'})).status,403)
  assert.equal((await fetch(origin+'/api/users',{headers,method:'POST',body:JSON.stringify({name:'会员',enabled:true})})).status,200)
  assert.equal((await (await fetch(origin+'/api/session',{headers:guest})).json()).enabled,true)
  const change=async(name,patch)=>(await fetch(origin+'/api/users',{headers,method:'POST',body:JSON.stringify({name,...patch})})).status
  assert.equal(await change('测试',{role:'user'}),409)
  assert.equal(await change('会员',{role:'admin'}),200)
  assert.equal((await fetch(origin+'/api/users',{headers:guest})).status,200)
  assert.equal(await change('会员',{role:'user'}),200)
  assert.equal(await change('会员',{password:'replacement'}),200)
  assert.equal((await fetch(origin+'/api/session',{headers:guest})).status,401)
  assert.equal((await fetch(origin+'/logout',{headers,method:'POST'})).status,200)
  assert.equal((await fetch(origin+'/api/health',{headers})).status,401)
  console.log('本地登录测试通过')
}finally{
  await stop()
  rmSync(dir,{recursive:true})
}
