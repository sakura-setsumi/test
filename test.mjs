import worker from "./worker.ts"
import assert from "node:assert/strict"
const env={SALON_PROMPT:"【理发店场景】模拟预设",TOAPIS_API_KEY:"mock",STUDIO_PASSWORD:"local"}
async function run(path,method,status,body,password="local"){
  const headers={"X-Studio":password}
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
await run("videos","POST",403,null,"wrong")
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
refs.set('imageUrl','https://files.toapis.cn/example.png')
refs.set('videoUrl','https://files.toapis.cn/example.mp4')
await run('videos','POST',202,refs)
assert.equal(input.image_urls[0],refs.get('imageUrl'))
assert.equal(input.video_urls[0],refs.get('videoUrl'))
refs.set('videoUrl','https://invalid.example/file')
await run('videos','POST',400,refs)
refs.set('model','muse-video-2')
refs.set('videoUrl','https://files.toapis.cn/example.mp4')
refs.set('duration','30')
refs.set('sound','true')
await run('videos','POST',202,refs)
assert.equal(input.model,'muse-video-2')
assert.equal(input.prompt,'参考 @Image1 和 @Video1')
assert.equal(input.resolution,'720p')
assert.equal(input.metadata,undefined)
refs.set('duration','3')
await run('videos','POST',400,refs)
refs.set('duration','4')
await run('videos','POST',202,refs)
refs.set('model','unknown')
await run('videos','POST',400,refs)
const salon=new FormData()
salon.set('duration','8')
salon.set('scene','salon')
await run('videos','POST',202,salon)
assert.equal(input.prompt,env.SALON_PROMPT)

assert.ok(!input.prompt.includes('补充要求'))
for(const model of ['kling-4.0-flash','muse-video-2']){
  refs.set('model',model)
  refs.set('scene','salon')
  await run('videos','POST',202,refs)
  assert.ok(input.prompt.startsWith('【理发店场景】'))
  assert.ok(input.prompt.endsWith(model==='muse-video-2'?'参考 @Image1 和 @Video1':'参考 @image_1 和 @video_1'))
}
salon.set('scene','other')
await run('videos','POST',400,salon)
salon.delete('scene')
await run('videos','POST',400,salon)

