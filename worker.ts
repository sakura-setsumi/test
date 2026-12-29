type Env = { ACCESS:any, TOAPIS_API_KEY:string }
const model = "kling-4.0-flash"
const museModel = "muse-video-2"
const endpoint = "https://api.toapis.cn/v1/"
const videos = "videos/generations"
const validId = /^[A-Za-z0-9_-]{1,120}$/
const libraryIds = /^[a-f0-9-]{36}$/
const libraryKinds = new Set(["portraits","wigs","scenes"])
const maxAssetBytes = 1500000
const maxLibraryAssets = 80

function bytesOf(data:any){
  if(data instanceof Uint8Array) return data
  if(data instanceof ArrayBuffer) return new Uint8Array(data)
  if(ArrayBuffer.isView(data)) return new Uint8Array(data.buffer,data.byteOffset,data.byteLength)
  if(Array.isArray(data)) return Uint8Array.from(data)
  throw Error("图片数据无效")
}
function toBase64(data:any){
  const bytes=bytesOf(data)
  let binary=""
  for(let i=0;i<bytes.length;i+=0x8000) binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000))
  return btoa(binary)
}
function fromBase64(text:string){
  const binary=atob(text)
  const bytes=new Uint8Array(binary.length)
  for(let i=0;i<binary.length;i++) bytes[i]=binary.charCodeAt(i)
  return bytes
}
function imageMime(bytes:Uint8Array){
  if(bytes.length>3 && bytes[0]===0xff && bytes[1]===0xd8 && bytes[2]===0xff) return "image/jpeg"
  if(bytes.length>8 && bytes[0]===0x89 && bytes[1]===0x50 && bytes[2]===0x4e && bytes[3]===0x47) return "image/png"
  return ""
}

export async function library(req:Request,headers:Headers,actor:{name:string,admin:boolean},store:{
  list:(kind:string)=>Promise<any[]>,
  get:(id:string)=>Promise<{mime:string,data:Uint8Array}|null>,
  save:(row:any)=>Promise<void>,
  remove:(id:string,actor:{name:string,admin:boolean})=>Promise<boolean>
}){
  const url=new URL(req.url)
  const path=url.pathname
  const json=(status:number,data:object)=>Response.json(data,{status,headers})
  const error=(status:number,message:string)=>json(status,{message})
  if(path==="/api/assets" && req.method==="GET"){
    const kind=url.searchParams.get("library")||""
    if(!libraryKinds.has(kind)) return error(400,"资源库无效")
    return json(200,{assets:await store.list(kind)})
  }
  const item=/^\/api\/assets\/([a-f0-9-]{36})(\/delete)?$/.exec(path)
  if(item && req.method==="GET" && !item[2]){
    const row=await store.get(item[1])
    if(!row) return error(404,"图片不存在")
    const out=new Headers(headers)
    out.set("Content-Type",row.mime)
    return new Response(row.data,{headers:out})
  }
  if(item && item[2] && req.method==="POST"){
    if(!await store.remove(item[1],actor)) return error(404,"图片不存在或无权删除")
    return json(200,{ok:true})
  }
  if(path==="/api/assets" && req.method==="POST"){
    const size=Number(req.headers.get("Content-Length")||0)
    if(size>1600000) return error(413,"单张图片请控制在 1.5 MB 内")
    if(!req.headers.get("Content-Type")?.startsWith("multipart/form-data")) return error(400,"需要表单")
    const form=await req.formData().catch(()=>null)
    if(!form) return error(400,"无法解析上传表单")
    const kind=String(form.get("library")||"")
    const file=form.get("file")
    if(!libraryKinds.has(kind)) return error(400,"资源库无效")
    if(!(file instanceof File) || !file.size) return error(400,"请选择图片")
    if(file.size>maxAssetBytes) return error(413,"单张图片请控制在 1.5 MB 内")
    const bytes=new Uint8Array(await file.arrayBuffer())
    const mime=imageMime(bytes)
    if(!mime) return error(400,"仅支持 JPG 或 PNG")
    if((await store.list(kind)).length>=maxLibraryAssets) return error(409,"该资源库最多保存 80 张图片")
    const id=crypto.randomUUID()
    const name=(file.name||"未命名").replace(/[\\/]/g,"").slice(0,80)||"未命名"
    try{await store.save({id,library:kind,name,mime,owner:actor.name,created:Date.now(),data:toBase64(bytes)})}
    catch{return error(502,"图片保存失败")}
    return json(200,{id,library:kind,name,mime,owner:actor.name})
  }
  if(!libraryIds.test(path.slice("/api/assets/".length).replace(/\/delete$/,"")) && path!=="/api/assets")
    return error(404,"路径不存在")
  return error(405,"请求方法错误")
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const headers = new Headers({
      "Access-Control-Allow-Origin":"https://test.fengsy.cyou",
      "Access-Control-Allow-Headers":"Content-Type","Access-Control-Allow-Credentials":"true",
      "Access-Control-Allow-Methods":"GET, POST, OPTIONS",
      "Cache-Control":"no-store"
    })
    const json = (status:number,data:object) => Response.json(data,{status,headers})
    const error = (status:number,message:string) => json(status,{message})
    const path = new URL(req.url).pathname
    if(req.method==="OPTIONS") return new Response(null,{status:204,headers})
    const ready = Boolean(env.TOAPIS_API_KEY)
    if(path==="/api/health" && req.method==="GET")
      return json(200,{service:"framelab",modelReady:ready,model,models:[model,museModel]})
    if(!ready) return error(503,"服务尚未配置")
    if(req.method==="POST" && req.headers.get("Origin")!=="https://test.fengsy.cyou")
      return error(403,"请求来源无效")
    const stub=env.ACCESS.get(env.ACCESS.idFromName("studio"))
    async function storage(op:string,key:string,value?:any){
      const res=await stub.fetch("https://internal/",{method:"POST",body:JSON.stringify({op,key,value})})
      if(!res.ok) throw Error("会话服务异常")
      return await res.json()
    }
    const cookie=(token:string,age:number)=>headers.set("Set-Cookie",
      "__Host-fl="+token+"; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age="+age)
    const register=path==="/api/register"
    if((register || path==="/api/login") && req.method==="POST"){
      if(!req.headers.get("Content-Type")?.startsWith("application/json") ||
         Number(req.headers.get("Content-Length")||Infinity)>4096) return error(400,"登录请求无效")
      const ip=await digest(req.headers.get("CF-Connecting-IP")||"unknown")
      if(!await storage("attempt","limit:"+ip)) return error(429,"尝试过于频繁，请稍后重试")
      const body=await req.json().catch(()=>null) as any
      const name=typeof body?.name==="string"?body.name.trim():""
      const password=body?.password
      if(!name || name.length>40 || typeof password!=="string" || !password)
        return error(400,"请填写用户名和密码")
      if(register && (password.length<8 || password.length>128))
        return error(400,"密码长度为 8–128 个字符")
      const key="user:"+name
      const account=await storage("get",key)
      if(register && (account || name.toLowerCase()==="admin")) return error(409,"用户名已被使用")
      const salt=account?.salt || crypto.randomUUID()
      const hash=await passwordHash(password,salt)
      if(register){
        if(!await storage("register",key,{salt,hash})) return error(409,"用户名已被使用")
      }else if(hash!==account?.hash) return error(401,"用户名或密码错误")
      const token=crypto.randomUUID()
      if(!await storage("create","session:"+await digest(token),{name,hash})) return error(401,"请重新登录")
      cookie(token,86400)
      return json(200,{ok:true})
    }
    const token=req.headers.get("Cookie")?.match(/(?:^|; *)__Host-fl=([a-f0-9-]{36})(?:;|$)/)?.[1]
    const key=token?"session:"+await digest(token):""
    if(path==="/api/logout" && req.method==="POST"){
      if(key) await storage("delete",key)
      cookie("",0)
      return json(200,{ok:true})
    }
    const name=key && await storage("valid",key)
    if(!name) return error(401,"请重新登录")
    const account=await storage("get","user:"+name)
    if(!account) return error(401,"请重新登录")
    const admin=account.role==="admin"
    const enabled=admin || !!account.enabled
    if(path==="/api/session") return json(200,{name,admin,enabled,role:account.role})
    if(path==="/api/users"){
      if(!admin) return error(403,"仅管理员可操作")
      if(req.method==="GET") return json(200,{users:await storage("list","user:")})
      if(req.method!=="POST" || Number(req.headers.get("Content-Length")||Infinity)>1024) return error(400,"请求无效")
      const input=await req.json().catch(()=>null) as any
      if(typeof input?.name!=="string") return error(400,"账号无效")
      if(input.role!==undefined){
        if(!["admin","user"].includes(input.role)) return error(400,"角色无效")
        if(!await storage("role","user:"+input.name,{role:input.role,actor:name}))
          return error(409,"账号不存在、权限已变化或仅剩一名管理员")
        return json(200,{ok:true})
      }
      if(input.password!==undefined){
        if(typeof input.password!=="string" || input.password.length<8 || input.password.length>128)
          return error(400,"密码长度为 8–128 个字符")
        const salt=crypto.randomUUID()
        const hash=await passwordHash(input.password,salt)
        if(!await storage("reset","user:"+input.name,{salt,hash,actor:name})) return error(409,"账号或权限已变化")
        return json(200,{ok:true})
      }
      if(typeof input.enabled!=="boolean" ||
        !await storage("enable","user:"+input.name,input.enabled)) return error(400,"账号无效")
      return json(200,{ok:true})
    }
    if(path==="/api/tasks" && req.method==="GET")
      return json(200,{tasks:await storage("tasks",name,admin)})
    if(path==="/api/assets" || path.startsWith("/api/assets/"))
      return library(req,headers,{name,admin},{
        list:kind=>storage("assets",kind),
        get:async id=>{
          const row=await storage("asset",id)
          return row?{mime:row.mime,data:fromBase64(row.data)}:null
        },
        save:async row=>{if(!await storage("asset-save",row.id,row)) throw Error("图片保存失败")},
        remove:(id,actor)=>storage("asset-delete",id,actor)
      })
    if(!enabled) return error(403,"请联系管理员开通生成权限")
    return studio(req,env,headers,async(id,save,materials)=>save?
      storage("save","owner:"+id,{owner:name,materials}):admin || (await storage("get","owner:"+id))===name)
  }
}

export async function studio(req:Request,env:Pick<Env,"TOAPIS_API_KEY">,headers:Headers,owns?:(id:string,save:boolean,materials?:string[])=>Promise<any>){
    const path=new URL(req.url).pathname
    const json = (status:number,data:object) => Response.json(data,{status,headers})
    const error = (status:number,message:string) => json(status,{message})
    const asset = /^\/api\/uploads\/(images|videos)$/.exec(path)
    const create = !!asset || path==="/api/videos"
    const task = /^\/api\/videos\/([A-Za-z0-9_-]{1,120})(\/download)?$/.exec(path)
    if(!create && !task) return error(404,"路径不存在")
    if(req.method!==(create?"POST":"GET")) return error(405,"请求方法错误")

    let stage="读取表单"
    async function upstream(route:string,body?:FormData|string|ReadableStream) {
      stage=route==="uploads/images"?"图片上传":route==="uploads/videos"?"视频上传":body?"创建任务":"查询任务"
      const h = new Headers({Authorization:"Bearer "+env.TOAPIS_API_KEY})
      if(typeof body==="string") h.set("Content-Type","application/json")
      if(body instanceof ReadableStream) h.set("Content-Type",req.headers.get("Content-Type")!)
      const res = await fetch(endpoint+route,{method:body?"POST":"GET",body,headers:h,redirect:"manual"})
      const data:any = await res.json().catch(()=>null)
      const hint=String(data?.error?.code||"").match(/^[a-zA-Z0-9_-]{1,40}$/)?.[0]||""
      if(!res.ok || !data) {
        const reason=String(data?.error?.message || data?.message || "").replace(/https?:\/\/\S+|sk-[\w-]+/g,"[隐藏]").slice(0,150)
        throw error(502,stage+"失败，ToAPIs HTTP "+res.status+" "+hint+" "+reason+(!data?" 响应不是 JSON":""))
      }
      return data
    }
    async function upload(file:File,kind:string) {
      const form = new FormData()
      form.append("file",file,"asset."+file.name.split(".").pop())
      const result = await upstream("uploads/"+kind,form)
      const url = result.data?.url
      if(!url?.startsWith("https://")) throw error(502,"素材上传失败")
      return url
    }
    try {
      if(create) {
        const size = Number(req.headers.get("Content-Length"))
        if(!size || size>26000000) return error(413,"素材总大小请控制在 25 MB 内")
        if(!req.headers.get("Content-Type")?.startsWith("multipart/form-data")) return error(400,"需要表单")
        if(asset && req.body) {
          const result = await upstream("uploads/"+asset[1],req.body)
          const url=result.data?.url
          if(typeof url!=="string" || !url.startsWith("https://")) return error(502,stage+"未返回地址")
          return json(200,{url})
        }
        const form = await req.formData().catch(()=>null)
        if(!form) return error(400,"无法解析上传表单")
        const prompt = String(form.get("prompt")||"").trim()
        const selected=form.get("model") ?? model
        if(selected!==model && selected!==museModel) return error(400,"暂不支持该模型")
        const muse=selected===museModel
        const limit=muse?20:10
        const duration = Number(form.get("duration"))
        const ratio=form.get("aspect_ratio")
        if(ratio!==null && ratio!=="9:16" && ratio!=="16:9") return error(400,"画面比例仅支持 9:16 或 16:9")
        const images = form.getAll("images")
        const video = form.get("referenceVideo")
        if(!prompt || prompt.length>2000 || !Number.isInteger(duration) || duration<(muse?4:3) || duration>(muse?30:20))
          return error(400,"请检查提示词和时长")
        if(images.length>limit || images.some(f=>!(f instanceof File && f.size && /^image\/(png|jpeg)$/.test(f.type) && /\.(png|jpe?g)$/i.test(f.name))))
          return error(400,"最多 "+limit+" 张 JPG 或 PNG")
        if(form.has("music") || form.getAll("referenceVideo").length>1 || (video!==null && !(video instanceof File && video.size && /\.(mp4|mov)$/i.test(video.name))))
          return error(400,"仅支持一段 MP4 或 MOV 参考视频")
        const normalized=muse ? prompt.replace(/@image_(\d+)/g,"@Image$1").replace(/@video_(\d+)/g,"@Video$1") : prompt
        const input:any = {model:selected,prompt:normalized,duration,resolution:"720p"}
        if(ratio) input.aspect_ratio=ratio
        if(images.length) {
          input.image_urls = []
          for(const image of images) input.image_urls.push(await upload(image as File,"images"))
        }
        if(video instanceof File) {
          input.video_urls = [await upload(video,"videos")]
          if(!muse) input.metadata = {keep_original_sound:form.get("sound")==="true"}
        }
        const refs=form.getAll("imageUrl")
        const clip=form.get("videoUrl")
        const allowed=(v:unknown)=>typeof v==="string" && /^https:\/\/([a-z0-9-]+\.)*toapis\.(com|cn)\//i.test(v)
        if(refs.length+images.length>limit || !refs.every(allowed) || (clip && !allowed(clip))) return error(400,"素材地址校验失败")
        if(refs.length) input.image_urls=refs
        if(clip) {
          input.video_urls=[clip]
          if(!muse) input.metadata={keep_original_sound:form.get("sound")==="true"}
        }
        if(muse && [...normalized.matchAll(/@(Image|Video)(\d+)/g)].some(([,type,n])=>{
          const count=(type==="Image"?input.image_urls:input.video_urls)?.length || 0
          return Number(n)<1 || Number(n)>count
        })) return error(400,"提示词中的素材编号不存在")
        const job = await upstream(videos,JSON.stringify(input))
        const id = job.id || job.task_id
        if(!id || !validId.test(id)) return error(502,"未收到任务编号，请检查 ToAPIs 记录后再试")
        stage="记录任务归属"
        if(owns) await owns(id,true,input.image_urls || [])
        return json(202,{id})
      }
      if(owns && !await owns(task![1],false)) return error(403,"无权查看该任务")
      const state = await upstream(videos+"/"+task![1])
      if(state.status==="failed") return json(200,{status:"failed",message:"生成失败，请在 ToAPIs 查看任务详情"})
      if(state.status!=="completed") return json(200,{status:state.status==="queued"?"queued":"processing"})
      const url = state.result?.data?.[0]?.url
      if(typeof url!=="string" || !url.startsWith("https://")) return error(502,"未获取到成片地址")
      if(!task![2]) return json(200,{status:"completed",url})
      const media = await fetch(url)
      if(!media.ok) return error(502,"成片暂不可下载")
      headers.set("Content-Type","video/mp4")
      headers.set("Content-Disposition","attachment; filename=FrameLab.mp4")
      return new Response(media.body,{headers})
    } catch(e) {
      return e instanceof Response ? e : error(502,stage+"连接异常"+(stage==="创建任务"?"，请先核对任务日志，避免重复计费":"，请稍后重试"))
    }
}
// Only the studio object receives storage requests. Hold its input gate during cutover.
export class Access {
  db:any
  constructor(state:any,env:any) {
    this.db=env.DB
    state.blockConcurrencyWhile(async()=>{
      await this.importLegacy(state)
      await this.ensureLibrary()
      await this.db.prepare("CREATE TABLE IF NOT EXISTS task_materials(id TEXT PRIMARY KEY NOT NULL, urls TEXT NOT NULL)").run()
      if(await this.db.prepare("SELECT id FROM migration WHERE id=2").first()) return
      if(!env.STUDIO_PASSWORD) throw Error("缺少首次迁移所需的管理员密钥")
      const salt=crypto.randomUUID()
      const hash=await passwordHash(env.STUDIO_PASSWORD,salt)
      const batch=[]
      if(!await this.db.prepare("SELECT name FROM pragma_table_info('users') WHERE name='role'").first()){
        batch.push(this.db.prepare("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('admin','user'))"))
      }
      batch.push(this.db.prepare("INSERT INTO users(name,salt,hash,enabled,role) VALUES('admin',?,?,1,'admin')").bind(salt,hash))
      batch.push(this.db.prepare("INSERT INTO migration VALUES(2,?,?)").bind(Date.now(),JSON.stringify({admins:1})))
      await this.db.batch(batch)
    })
  }
  async importLegacy(state:any){
      if(await this.db.prepare("SELECT id FROM migration WHERE id=1").first()) return
      const now=Date.now()
      const statements:any[]=[]
      const counts:Record<string,number>={users:0,sessions:0,tasks:0,limits:0}
      const add=(table:string,...args:any[])=>{
        counts[table]++
        statements.push(this.db.prepare("INSERT INTO "+table+(table==="users"?"(name,salt,hash,enabled)":"")+" VALUES("+args.map(()=>"?").join(",")+")").bind(...args))
      }
      for(const prefix of ["user:","session:","owner:","limit:"]){
        for(const [key,v] of await state.storage.list({prefix})){
          const id=key.slice(prefix.length)
          if(prefix==="user:") add("users",id,v.salt,v.hash,Number(!!v.enabled))
          if(prefix==="owner:") add("tasks",id,v)
          if(prefix==="session:" && v.expires>now) add("sessions",id,v.name||"admin",v.expires)
          if(prefix==="limit:" && v.expires>now) add("limits",id,v.count,v.expires)
        }
      }
      // Fail the entire D1 batch if any table has an unexpected row count.
      const check=Object.keys(counts).map(t=>"(SELECT COUNT(*) FROM "+t+")=?").join(" AND ")
      statements.push(this.db.prepare("INSERT INTO migration VALUES(1,CASE WHEN "+check+" THEN ? ELSE NULL END,?)")
        .bind(...Object.values(counts),now,JSON.stringify(counts)))
      await this.db.batch(statements)
  }
  async ensureLibrary(){
    if(await this.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='assets'").first()) return
    await this.db.batch([
      this.db.prepare("CREATE TABLE assets(id TEXT PRIMARY KEY NOT NULL,library TEXT NOT NULL CHECK(library IN ('portraits','wigs','scenes')),name TEXT NOT NULL,mime TEXT NOT NULL,owner TEXT NOT NULL,created INTEGER NOT NULL,data BLOB NOT NULL)"),
      this.db.prepare("CREATE INDEX assets_library ON assets(library, created)")
    ])
  }
  async fetch(req:Request){
    const {op,key,value}=await req.json() as any
    const now=Date.now()
    const id=key.slice(key.indexOf(":")+1)
    const query=(sql:string,...args:any[])=>this.db.prepare(sql).bind(...args)
    const changed=async(sql:string,...args:any[])=>Response.json((await query(sql,...args).run()).meta.changes>0)
    switch(op){
      case "tasks": {
        const rows=(await (value?
          this.db.prepare("SELECT t.id,t.owner,m.urls FROM tasks t LEFT JOIN task_materials m ON m.id=t.id ORDER BY t.rowid DESC LIMIT 100"):
          query("SELECT t.id,t.owner,m.urls FROM tasks t LEFT JOIN task_materials m ON m.id=t.id WHERE t.owner=? ORDER BY t.rowid DESC LIMIT 100",key)).all()).results
        return Response.json(rows.map(({urls,...task}:any)=>urls?{...task,materials:JSON.parse(urls)}:task))
      }
      case "list": return Response.json((await this.db.prepare("SELECT name,role,enabled FROM users ORDER BY role,name").all()).results
        .map((u:any)=>({...u,enabled:u.role==="admin" || !!u.enabled})))
      case "get": return Response.json(key.startsWith("user:")?
        await query("SELECT * FROM users WHERE name=?",id).first():
        (await query("SELECT owner FROM tasks WHERE id=?",id).first())?.owner??null)
      case "register": return changed("INSERT INTO users(name,salt,hash,enabled,role) VALUES(?,?,?,0,'user') ON CONFLICT(name) DO NOTHING",id,value.salt,value.hash)
      case "role": return changed(
        "UPDATE users SET role=? WHERE name=? AND EXISTS(SELECT 1 FROM users WHERE name=? AND role='admin') "+
        "AND (?='admin' OR role='user' OR (SELECT COUNT(*) FROM users WHERE role='admin')>1)",
        value.role,id,value.actor,value.role)
      case "reset":{
        const result=await this.db.batch([
          query("UPDATE users SET salt=?,hash=? WHERE name=? AND EXISTS(SELECT 1 FROM users WHERE name=? AND role='admin')",value.salt,value.hash,id,value.actor),
          query("DELETE FROM sessions WHERE name=? AND EXISTS(SELECT 1 FROM users WHERE name=? AND salt=?)",id,id,value.salt)
        ])
        return Response.json(result[0].meta.changes>0)
      }
      case "enable": return changed("UPDATE users SET enabled=? WHERE name=? AND role='user'",Number(value),id)
      case "save": {
        await this.db.batch([
          query("INSERT INTO tasks VALUES(?,?) ON CONFLICT(id) DO UPDATE SET owner=excluded.owner",id,value.owner),
          query("INSERT INTO task_materials(id,urls) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET urls=excluded.urls",id,JSON.stringify(value.materials||[]))
        ])
        return Response.json(true)
      }
      case "valid": return Response.json((await query("SELECT name FROM sessions WHERE token_hash=? AND expires>?",id,now).first())?.name??null)
      case "create": return changed("INSERT INTO sessions SELECT ?,name,? FROM users WHERE name=? AND hash=?",id,now+86400000,value.name,value.hash)
      case "delete": return changed("DELETE FROM sessions WHERE token_hash=?",id)
      case "assets": return Response.json((await query("SELECT id,library,name,mime,owner,created FROM assets WHERE library=? ORDER BY created DESC",key).all()).results)
      case "asset":{
        const row=await query("SELECT mime,data FROM assets WHERE id=?",id).first()
        return Response.json(row?{mime:row.mime,data:toBase64(row.data)}:null)
      }
      case "asset-save": return changed(
        "INSERT INTO assets(id,library,name,mime,owner,created,data) VALUES(?,?,?,?,?,?,?)",
        value.id,value.library,value.name,value.mime,value.owner,value.created,fromBase64(value.data).buffer)
      case "asset-delete": return changed("DELETE FROM assets WHERE id=? AND (?=1 OR owner=?)",id,value.admin?1:0,value.name)
      case "attempt":{
        const result=await this.db.batch([
          query("DELETE FROM sessions WHERE expires<=?",now),
          query("DELETE FROM limits WHERE expires<=?",now),
          query("INSERT INTO limits VALUES(?,1,?) ON CONFLICT(ip_hash) DO UPDATE SET count=count+1 WHERE count<10",id,now+60000)
        ])
        return Response.json(result[2].meta.changes>0)
      }
      default: return new Response(null,{status:400})
    }
  }
  // Ignore any remaining alarm scheduled by the previous storage implementation.
  async alarm(){}
}

async function digest(code:string) {
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(code))
  return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,"0")).join("")
}

async function passwordHash(password:string,salt:string){
  const enc=new TextEncoder()
  const secret=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveBits"])
  const bits=await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt:enc.encode(salt),iterations:100000},secret,256)
  return digest(Array.from(new Uint8Array(bits)).join(","))
}
