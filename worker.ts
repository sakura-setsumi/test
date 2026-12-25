const origin = "https://test.fengsy.cyou"

export default {
  fetch(request: Request): Response {
    const path = new URL(request.url).pathname
    const headers = new Headers({
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Content-Type",
      "Cache-Control": "no-store"
    })
    const json = (status: number, data: object) => Response.json(data, { status, headers })
    const health = path === "/api/health"
    const create = path === "/api/videos"
    const task = /^\/api\/videos\/([A-Za-z0-9_-]{1,100})(\/download)?$/.exec(path)
    if (!health && !create && !task) return json(404, {message:"路径不存在"})
    const method = create ? "POST" : "GET"
    headers.set("Access-Control-Allow-Methods", method + ", OPTIONS")
    if (request.method === "OPTIONS") return new Response(null, {status:204,headers})
    if (request.method !== method) {
      headers.set("Allow", method + ", OPTIONS")
      return json(405, {message:"请求方法错误"})
    }
    if (health) return json(200, {service:"framelab", modelReady:false})
    // 尚未启用生成服务，不解析、存储或转发请求体。
    const action = create ? "create" : task?.[2] ? "download" : "status"
    return json(501, {action, code:"MODEL_NOT_CONFIGURED", message:"暂未接入视频模型"})
  }
}
