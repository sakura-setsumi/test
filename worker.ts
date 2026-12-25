type Env = { TOAPIS_API_KEY:string, STUDIO_PASSWORD:string }
const model = "kling-4.0-flash"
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
      return json(200,{service:"framelab",modelReady:ready,model})
    if(!ready) return error(503,"服务尚未配置")
    if(req.headers.get("X-Studio")!==env.STUDIO_PASSWORD) return error(403,"访问密码错误")
    const create = path==="/api/videos"
    const task = /^\/api\/videos\/([A-Za-z0-9_-]{1,120})(\/download)?$/.exec(path)
    if(!create && !task) return error(404,"路径不存在")
    if(req.method!==(create?"POST":"GET")) return error(405,"请求方法错误")

    async function upstream(route:string,body?:FormData|string) {
      const h = new Headers({Authorization:"Bearer "+env.TOAPIS_API_KEY})
      if(typeof body==="string") h.set("Content-Type","application/json")
      const res = await fetch(endpoint+route,{method:body?"POST":"GET",body,headers:h,redirect:"error"})
      if(!res.ok) throw error(res.status,"ToAPIs 请求失败（"+res.status+"），请检查素材、额度及模型权限")
      return await res.json() as any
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
        const form = await req.formData()
        const prompt = String(form.get("prompt")||"").trim()
        const duration = Number(form.get("duration"))
        const images = form.getAll("images")
        const video = form.get("referenceVideo")
        if(!prompt || prompt.length>2000 || !Number.isInteger(duration) || duration<3 || duration>20)
          return error(400,"请检查提示词和时长")
        if(images.length>10 || images.some(f=>!(f instanceof File && f.size && /^image\/(png|jpeg)$/.test(f.type) && /\.(png|jpe?g)$/i.test(f.name))))
          return error(400,"最多 10 张 JPG 或 PNG")
        if(form.has("music") || form.getAll("referenceVideo").length>1 || (video!==null && !(video instanceof File && video.size && /\.(mp4|mov)$/i.test(video.name))))
          return error(400,"仅支持一段 MP4 或 MOV 参考视频")
        const input:any = {model,prompt,duration,resolution:"720p"}
        if(images.length) {
          input.image_urls = []
          for(const image of images) input.image_urls.push(await upload(image as File,"images"))
        }
        if(video instanceof File) {
          input.video_urls = [await upload(video,"videos")]
          input.metadata = {keep_original_sound:form.get("sound")==="true"}
        }
        const job = await upstream(videos,JSON.stringify(input))
        const id = job.id || job.task_id
        if(!id || !validId.test(id)) return error(502,"未收到任务编号，请检查 ToAPIs 记录后再试")
        return json(202,{id})
      }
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
      return e instanceof Response ? e : error(502,"服务响应异常，请先查看 ToAPIs 任务记录，避免重复计费")
    }
  }
}
