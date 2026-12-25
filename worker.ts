type Env = { SALON_PROMPT?:string, ACCESS:any, TOAPIS_API_KEY:string, STUDIO_PASSWORD:string }
const model = "kling-4.0-flash"


const museModel = "muse-video-2"
const endpoint = "https://api.toapis.cn/v1/"
const videos = "videos/generations"
const validId = /^[A-Za-z0-9_-]{1,120}$/

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const headers = new Headers({
      "Access-Control-Allow-Origin":"https://test.fengsy.cyou",
      "Access-Control-Allow-Headers":"Content-Type, X-Studio",
      "Access-Control-Allow-Methods":"GET, POST, OPTIONS",
      "Cache-Control":"no-store"
    })
    const json = (status:number,data:object) => Response.json(data,{status,headers})
    const error = (status:number,message:string) => json(status,{message})
    const path = new URL(req.url).pathname
    if(req.method==="OPTIONS") return new Response(null,{status:204,headers})
    const ready = Boolean(env.TOAPIS_API_KEY && env.STUDIO_PASSWORD)
    if(path==="/api/health" && req.method==="GET")
      return json(200,{service:"framelab",modelReady:ready,model,models:[model,museModel]})
    if(!ready) return error(503,"服务尚未配置")
    const code=req.headers.get("X-Studio")||""
    const admin=code===env.STUDIO_PASSWORD
    async function storage(op:string,key="",value?:unknown) {
      const stub=env.ACCESS.get(env.ACCESS.idFromName("studio"))
      const res=await stub.fetch("https://internal/",{method:"POST",body:JSON.stringify({op,key,value})})
      return await res.json()
    }
    if(path==="/api/invites"){
      if(!admin) return error(403,"请输入管理员密码")
      if(req.method==="GET") return json(200,{items:await storage("list")})
      if(req.method!=="POST") return error(405,"方法错误")
      const body=await req.json().catch(()=>null) as any
      if(/^[a-f0-9]{64}$/.test(body?.revoke)){
        await storage("delete","code:"+body.revoke)
        return json(200,{ok:true})
      }
      const name=String(body?.name||"").trim()
      if(!name || name.length>40) return error(400,"请填写使用人备注")
      const invite=crypto.randomUUID().replaceAll("-","")
      const id=await digest(invite)
      await storage("put","code:"+id,{name,id})
      return json(201,{invite})
    }
    const owner=admin?"admin":/^[0-9a-f]{32}$/.test(code)?await digest(code):""
    if(!admin && (!owner || !await storage("get","code:"+owner))) return error(403,"访问码无效或已停用")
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
        const scene=form.get("scene") ?? ""
        if(scene!=="" && scene!=="salon") return error(400,"未知场景")
        const extra=String(form.get("prompt")||"").trim()
        const salonPrompt=env.SALON_PROMPT?.trim()
        if(scene==="salon" && !salonPrompt) return error(503,"理发店场景暂不可用")
        const prompt=scene==="salon" ? [salonPrompt,extra && "【补充要求】\n"+extra].filter(Boolean).join("\n\n") : extra
        const selected=form.get("model") ?? model
        if(selected!==model && selected!==museModel) return error(400,"暂不支持该模型")
        const muse=selected===museModel
        const limit=muse?20:10
        const duration = Number(form.get("duration"))
        const images = form.getAll("images")
        const video = form.get("referenceVideo")
        if(!prompt || extra.length>2000 || !Number.isInteger(duration) || duration<(muse?4:3) || duration>(muse?30:20))
          return error(400,"请检查提示词和时长")
        if(images.length>limit || images.some(f=>!(f instanceof File && f.size && /^image\/(png|jpeg)$/.test(f.type) && /\.(png|jpe?g)$/i.test(f.name))))
          return error(400,"最多 "+limit+" 张 JPG 或 PNG")
        if(form.has("music") || form.getAll("referenceVideo").length>1 || (video!==null && !(video instanceof File && video.size && /\.(mp4|mov)$/i.test(video.name))))
          return error(400,"仅支持一段 MP4 或 MOV 参考视频")
        const normalized=muse ? prompt.replace(/@image_(\d+)/g,"@Image$1").replace(/@video_(\d+)/g,"@Video$1") : prompt
        const input:any = {model:selected,prompt:normalized,duration,resolution:"720p"}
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
        if(!admin) await storage("put","job:"+id,owner)
        return json(202,{id})
      }
      if(!admin && await storage("get","job:"+task![1])!==owner) return error(403,"无权查看此任务")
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
}
export class Access {
  store:any
  constructor(state:any) { this.store=state.storage }
  async fetch(req:Request) {
    const {op,key,value}=await req.json() as any
    if(op==="list") return Response.json([...((await this.store.list({prefix:"code:"})).values())])
    if(op==="put") { await this.store.put(key,value); return Response.json(true) }
    if(op==="delete") return Response.json(await this.store.delete(key))
    return Response.json(await this.store.get(key) ?? null)
  }
}

async function digest(code:string) {
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(code))
  return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,"0")).join("")
}

