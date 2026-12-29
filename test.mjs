import worker,{Access} from "./worker.ts"
import assert from "node:assert/strict"
const env={TOAPIS_API_KEY:"mock",STUDIO_PASSWORD:"local"}
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
const sqlite=new DatabaseSync(':memory:')
sqlite.exec(readFileSync('schema.sql','utf8'))
const DB={
  prepare(sql){
    const stmt=()=>sqlite.prepare(sql)
    let args=[]
    return {
      bind(...values){args=values.map(v=>v instanceof ArrayBuffer?new Uint8Array(v):v);return this},
      first:()=>stmt().get(...args)??null,
      all:()=>({results:stmt().all(...args)}),
      run:()=>({meta:stmt().run(...args)})
    }
  },
  batch(items){
    sqlite.exec('BEGIN')
    try{
      const results=items.map(item=>item.run())
      sqlite.exec('COMMIT')
      return results
    }catch(e){sqlite.exec('ROLLBACK');throw e}
  }
}
// Exercise the pre-role production schema as well as the fresh schema.
sqlite.exec("ALTER TABLE users DROP COLUMN role")
const records=new Map([
  ['user:旧用户',{salt:'salt',hash:'hash',enabled:true}],
  ['owner:previous','旧用户'],
  ['session:expired',{expires:1}],
  ['session:live',{name:'旧用户',expires:Date.now()+60000}]
])
let ready
const state={blockConcurrencyWhile:fn=>{ready=fn()},storage:{list:({prefix})=>new Map([...records].filter(([k])=>k.startsWith(prefix)))}}
new Access(state,{DB,...env})
await ready
assert.deepEqual(JSON.parse(sqlite.prepare('SELECT counts FROM migration').get().counts),{users:1,tasks:1,sessions:1,limits:0})
assert.equal(sqlite.prepare('SELECT name FROM sessions').get().name,'旧用户')
delete env.STUDIO_PASSWORD
sqlite.exec("DROP TABLE IF EXISTS assets")
const access=new Access(state,{DB})
await ready
assert.equal(sqlite.prepare("SELECT name FROM sqlite_master WHERE name='assets'").get().name,"assets")

env.ACCESS={idFromName:n=>n,get:()=>({fetch:(url,init)=>access.fetch(new Request(url,init))})}
let cookie=''
async function run(path,method,status,body,session=cookie){
  const headers={Origin:'https://test.fengsy.cyou',Cookie:session}
  if(['login','register','users'].includes(path)) headers['Content-Type']='application/json'
  const req=new Request("https://example.org/api/"+path,{method,body,headers})
  if(body) req.headers.set("Content-Length",String((await req.clone().arrayBuffer()).byteLength))
  const response=await worker.fetch(req,env)
  assert.equal(response.status,status)
  console.log(method,path,status)
  return response
}
let input
globalThis.fetch=async(url,options)=>{
  if(url.startsWith("https://media.example/")){
    assert.equal(options,undefined)
    return new Response("mp4")
  }
  assert.equal(options.headers.get("Authorization"),"Bearer mock")
  if(url.includes("/uploads/")) return Response.json({data:{url:"https://media.example/file"}})
  if(options.body){
    input=JSON.parse(options.body)
    return Response.json({id:"abc"})
  }
  return Response.json({status:"completed",result:{data:[{url:"https://media.example/out"}]}})
}
await run("health","GET",200)
await run("videos","OPTIONS",204)
await run("videos","POST",401)
await run("login","POST",401,JSON.stringify({name:'admin',password:'wrong'}))
const auth=await run("login","POST",200,JSON.stringify({name:'admin',password:'local'}))
cookie=auth.headers.get('set-cookie').split(';')[0]
await run('session','GET',200)
await run('invites','GET',404)
await run('assets?library=portraits','GET',200)
await run('assets?library=unknown','GET',400)
const png=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),c=>c.charCodeAt(0))
const portrait=new FormData()
portrait.set('library','portraits')
portrait.set('file',new File([png],'face.png',{type:'image/png'}))
const saved=await (await run('assets','POST',200,portrait)).json()
assert.equal(saved.library,'portraits')
assert.equal(saved.name,'face.png')
assert.equal((await (await run('assets?library=portraits','GET',200)).json()).assets[0].id,saved.id)
assert.equal((await (await run('assets?library=wigs','GET',200)).json()).assets.length,0)
const picture=await run('assets/'+saved.id,'GET',200)
assert.equal(picture.headers.get('content-type'),'image/png')
assert.deepEqual(new Uint8Array(await picture.arrayBuffer()),png)
const fake=new FormData()
fake.set('library','wigs')
fake.set('file',new File(['not-image'],'wig.png',{type:'image/png'}))
await run('assets','POST',400,fake)
const form=new FormData()
form.set("prompt","镜头向前")
form.set("duration","30")
await run("videos","POST",400,form)
form.set("duration","5")
await run("videos","POST",202,form)
assert.equal(input.model,"kling-4.0-flash")
assert.equal(input.metadata,undefined)
form.append("images",new File(["jpg"],"x.jpg",{type:"image/jpeg"}))
form.append("referenceVideo",new File(["mp4"],"x.mp4",{type:"video/mp4"}))
form.set("sound","true")
await run("videos","POST",202,form)
assert.equal(input.image_urls.length,1)
assert.equal(input.video_urls.length,1)
assert.equal(input.metadata.keep_original_sound,true)
assert.equal((await (await run("videos/abc","GET",200)).json()).status,"completed")
assert.equal(await (await run("videos/abc/download","GET",200)).text(),"mp4")
const refs=new FormData()
refs.set('prompt','参考 @image_1 和 @video_1')
refs.set('duration','8')
refs.set('aspect_ratio','1:1')
await run('videos','POST',400,refs)
refs.set('aspect_ratio','16:9')
refs.set('imageUrl','https://files.toapis.cn/example.png')
refs.set('videoUrl','https://files.toapis.cn/example.mp4')
await run('videos','POST',202,refs)
assert.equal(input.image_urls[0],refs.get('imageUrl'))
assert.equal(input.aspect_ratio,'16:9')
assert.equal(input.video_urls[0],refs.get('videoUrl'))
refs.set('videoUrl','https://invalid.example/file')
await run('videos','POST',400,refs)
refs.set('model','muse-video-2')
refs.set('videoUrl','https://files.toapis.cn/example.mp4')
refs.set('duration','30')
refs.set('aspect_ratio','9:16')
refs.set('sound','true')
await run('videos','POST',202,refs)
assert.equal(input.model,'muse-video-2')
assert.equal(input.aspect_ratio,'9:16')
assert.equal(input.prompt,'参考 @Image1 和 @Video1')
assert.equal(input.resolution,'720p')
assert.equal(input.metadata,undefined)
refs.set('duration','3')
await run('videos','POST',400,refs)
refs.set('duration','4')
await run('videos','POST',202,refs)
refs.set('model','unknown')
await run('videos','POST',400,refs)

await run('logout','POST',200)
await run('session','GET',401)

const data=JSON.stringify({role:'admin',name:'新用户',password:'12345678'})
await run('register','POST',409,JSON.stringify({name:'admin',password:'12345678'}))
const member=(await run('register','POST',200,data)).headers.get('set-cookie').split(';')[0]
await run('register','POST',409,data)
assert.equal((await (await run('session','GET',200,null,member)).json()).role,'user')
await run('users','GET',403,null,member)
await run('videos','POST',403,null,member)
assert.equal((await (await run('assets?library=portraits','GET',200,null,member)).json()).assets[0].name,'face.png')
await run('assets/'+saved.id+'/delete','POST',404,null,member)
const wig=new FormData()
wig.set('library','wigs')
wig.set('file',new File([png],'wig.png',{type:'image/png'}))
const wigSaved=await (await run('assets','POST',200,wig,member)).json()
await run('assets/'+wigSaved.id+'/delete','POST',200,null,member)
await run('login','POST',200,data)
cookie=(await run('login','POST',200,JSON.stringify({name:'admin',password:'local'}))).headers.get('set-cookie').split(';')[0]
assert.deepEqual(await (await run('users','GET',200)).json(),{users:[{name:'admin',role:'admin',enabled:true},{name:'新用户',role:'user',enabled:false},{name:'旧用户',role:'user',enabled:true}]})
await run('users','POST',200,JSON.stringify({name:'新用户',enabled:true}))
assert.deepEqual((await (await run('tasks','GET',200,null,member)).json()).tasks,[])
assert.ok((await (await run('tasks','GET',200)).json()).tasks.some(t=>t.owner==='admin'))
await run('videos/abc','GET',403,null,member)
await run('videos','POST',202,form,member)
await run('videos/abc','GET',200,null,member)
assert.deepEqual((await (await run('tasks','GET',200,null,member)).json()).tasks,[{id:'abc',owner:'新用户',materials:['https://media.example/file']}])

await run('users','POST',400,JSON.stringify({name:'admin',enabled:false}))
const change=(name,patch,status=200)=>run('users','POST',status,JSON.stringify({name,...patch}))
await change('admin',{role:'user'},409)
await change('新用户',{role:'invalid'},400)
await change('新用户',{role:'admin'})
await run('users','GET',200,null,member)
await change('新用户',{role:'user'})
await run('users','GET',403,null,member)
await change('新用户',{password:'short'},400)
await change('新用户',{password:'replacement'})
await run('session','GET',401,null,member)
await run('login','POST',401,data)
await run('login','POST',200,JSON.stringify({name:'新用户',password:'replacement'}))
await change('admin',{password:'replacement'})
await run('session','GET',401)
await run('assets/'+saved.id+'/delete','POST',401)
