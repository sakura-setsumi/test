# 帧间 FrameLab

https://test.fengsy.cyou 通过 GitHub Pages 托管。后端 https://test-api.fengsy.cyou 使用 Cloudflare Workers 和 ToAPIs Kling 4.0 Flash。

## 使用

支持纯文本、最多十张 JPG/PNG 和一段 MP4/MOV 参考视频。素材合计最多 25 MB。通过 @image_1、@video_1 引用素材。输出 720p、3–20 秒。可保留视频原声，不支持单独上传音频。提交会将素材上传至 ToAPIs 并按平台规则计费，请及时下载成片。访问密码拥有生成及查询权限，请勿公开。

## 部署

Node.js 24 下使用 node test.mjs 运行模拟测试。使用 npx wrangler@4 login 登录，配置 wrangler.toml 的域名、app.js 的 base 和 worker.ts 的允许来源。通过 wrangler secret put 分别设置 TOAPIS_API_KEY 和 STUDIO_PASSWORD。使用 npx wrangler@4 deploy 发布后端。前端由 main 分支自动发布。

GET /api/health 仅检查配置。其他接口要求 X-Studio 请求头。POST /api/videos 使用 multipart/form-data，包含 prompt、duration，可选重复的 images、referenceVideo 和 sound。GET /api/videos/{id} 查询任务，完成后返回临时预览地址。GET /api/videos/{id}/download 下载成片。

[接口文档](https://docs.toapis.cn/docs/zh/api-reference/videos/kling-4.0-flash/generation)

## 分发访问码

在访问码栏输入管理员密码，展开管理员面板，按使用人备注生成独立码。复制网址和访问码后私发。服务端使用 Durable Objects 保存码的摘要、备注及任务归属。每个码只能读取自己的任务，管理员可停用。访问码可被转发，没有单独的消费限额。所有用户的调用均由同一个 ToAPIs 账户支付。不要分享管理员密码。

## 导出分辨率

生成与计费固定为 720p。下载时可选 720p 原片或 480p（短边 480 像素），本地转换需要浏览器支持 WebCodecs 和 H.264 编码。参考视频宽度不在 700–4553 像素时会尝试自动调整。运行 node sizes.test.mjs 检查尺寸计算。media.mjs 来自 mediabunny 1.66.8 的 dist/bundles/mediabunny.min.mjs，许可证见 MEDIA-LICENSE.txt。
