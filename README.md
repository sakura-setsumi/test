# 帧间 FrameLab

前端 https://test.fengsy.cyou 由 GitHub Pages 发布。TypeScript 后端由 Cloudflare Workers 托管，独立部署。无需 Java 或常驻服务器。

页面只请求 GET https://test-api.fengsy.cyou/api/health 。返回 modelReady 为 false 时，素材不会离开浏览器。健康检查失败时保留本地预览。

## 开发和部署

使用 Node.js 24。运行 node test.mjs 检查接口，运行 node --check app.js 检查前端语法。可直接打开 index.html 预览布局。

提交到 main 更新静态站点。修改 worker.ts 后在项目目录运行 npx wrangler@4 login 和 npx wrangler@4 deploy 发布接口。wrangler.toml 指定接口子域名，前端域名保持不变。

## 接口约定
当前以下接口均返回 HTTP 501 和 JSON message。实现后将健康检查的 modelReady 改为 true。模型密钥只能放在 Workers Secrets 中。上线前补充身份认证、文件校验、大小限制和任务权限检查。

- POST /api/videos 使用 multipart/form-data。images 重复字段，1 至 12 张。referenceVideo 和 music 各可选一个。prompt 必填，duration 为 5、10、15、30 秒之一。预期 202 {"id":"abc"}。
- GET /api/videos/abc 返回 {"status":"queued"}，状态可为 queued、processing、completed、failed。失败时附 message。
- GET /api/videos/abc/download 返回 video/mp4，支持 Range 以便预览和拖动。下载由响应头 Content-Disposition: attachment 触发，预览需提供可内联播放的地址。

