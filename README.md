# 帧间 FrameLab

https://test.fengsy.cyou 通过 GitHub Pages 托管。后端 https://test-api.fengsy.cyou 使用 Cloudflare Workers 和 ToAPIs Kling 4.0 Flash / Muse Video 2。

## 资源库

工作台「资源库」包含人像库、假发库和场景库。登录后可上传 JPG 或 PNG。超过 1.5 MB 的图片会先在浏览器中压缩，每个子库最多 80 张。图片保存在服务器，登录用户可共同查看；上传者或管理员可以删除。场景库仍保留原有场景提示词。

## 使用

默认 Kling 支持纯文本、最多十张 JPG/PNG 和一段 MP4/MOV 参考视频。素材合计最多 25 MB。通过 @image_1、@video_1 引用素材。输出 720p、3–20 秒。可保留视频原声，不支持单独上传音频。提交会将素材上传至 ToAPIs 并按平台规则计费，请及时下载成片。

[Muse Video 2](https://docs.toapis.cn/docs/zh/api-reference/videos/muse-video-2/generation) 支持 4–30 秒、最多 20 张参考图片。工作台接受一段最长 30 秒的参考视频，输入视频时长也参与计费。提交时自动转换素材引用格式。两种模型均为 720p。

## 部署

Node.js 24 下使用 node test.mjs 运行模拟测试。使用 npx wrangler@4 login 登录，配置 wrangler.toml 的域名、app.js 的 base 和 worker.ts 的允许来源。通过 wrangler secret put 分别设置 TOAPIS_API_KEY 和 STUDIO_PASSWORD。使用 npx wrangler@4 deploy 发布后端。前端由 main 分支自动发布。

GET /api/health 仅检查配置。业务接口使用登录会话。POST /api/videos 使用 multipart/form-data，包含 prompt、duration，可选重复的 images、referenceVideo 和 sound。GET /api/videos/{id} 查询任务，完成后返回临时预览地址。GET /api/videos/{id}/download 下载成片。

[接口文档](https://docs.toapis.cn/docs/zh/api-reference/videos/kling-4.0-flash/generation)

## 线上登录

管理员和普通用户均使用 D1 users 表登录。会话保存于 Cloudflare D1，24 小时有效，退出后立即失效。每个 IP 每分钟最多尝试 10 次。线上与本地账号独立。

## 导出分辨率

生成与计费固定为 720p。下载直接保存 720p 原片。输入 @ 可选择图片或参考视频。参考视频宽度不在 700–4553 像素时会尝试自动调整。运行 node sizes.test.mjs 检查尺寸计算。media.mjs 来自 mediabunny 1.66.8 的 dist/bundles/mediabunny.min.mjs，许可证见 MEDIA-LICENSE.txt。


## 本地登录

在 FrameLab 目录使用 Node.js 24 执行 `npm start`，打开 http://127.0.0.1:8788 。第一次访问创建管理员账号，密码长度为 8–128 个字符。以后用用户名和密码登录，会话有效期为 24 小时。服务仅监听本机，请在启动后及时创建账号。同一台电脑上的其他用户也能访问该端口。

账号和会话保存在项目目录的 framelab.sqlite，密码使用 scrypt 加盐存储。请保护数据库文件。运行 `node login.test.mjs` 可用独立临时库测试登录。

默认可登录并预览工作台，生成视频需在启动前设置环境变量 TOAPIS_API_KEY，调用会产生费用。

## 注册与生成权限

登录页可切换到注册，仅需用户名和 8–128 个字符的密码。注册成功后自动登录。管理员在工作台的「账号管理」中开通或停用生成权限。普通用户只能查询自己的任务。线上与本地分别注册。

## 线上数据库

在 Cloudflare 的 D1 控制台打开 framelab-production。users 保存注册账号及生成权限，tasks 保存任务归属，sessions 和 limits 的 expires 使用毫秒时间戳。role 为 admin 或 user，公开注册固定为 user。首次迁移用 STUDIO_PASSWORD 生成管理员的加盐哈希，迁移标记为 2。完成后不再使用该密钥登录，更改密钥不会重置密码。本地服务只使用 SQLite。

新库部署前运行 npx wrangler d1 execute framelab-production --remote --file schema.sql。首次访问 studio 对象时，Worker 在 D1 事务中导入原账号、任务归属、有效会话及限流数据，核对行数后写入 migration。后续请求只读写 D1。请勿删除迁移标记或回退到旧版写入逻辑，旧存储不会同步新数据。
