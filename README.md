# 帧间 FrameLab

JDK 17 单页视频工作台，无第三方依赖。默认静态模式，不上传、不存储、不生成视频。可直接打开 index.html。

## 本地运行
在项目目录执行 `java -Dfile.encoding=UTF-8 Studio.java`，访问 http://localhost:8080 。可用 PORT 环境变量指定端口。

## 发布和域名
将本目录内容推到 GitHub 仓库根目录。在 Settings → Pages 选择 Deploy from a branch，选择 main 和 / (root)。在 Custom domain 填写子域名，例如 video.example.com。在 DNS 添加 video 的 CNAME 指向 用户名.github.io，证书就绪后启用 Enforce HTTPS。建议先在 GitHub 验证域名所有权。

GitHub Pages 只托管静态文件。未来启用 Java 接口时，可将仓库部署到支持 Docker 的服务，在平台绑定域名并按平台提示更新 DNS。建议前后端同源。

## 接口约定
当前以下接口均返回 HTTP 501 和 JSON message。实现后将 app.js 首行 api 改为 "/api/videos"，同步更新页面模型状态。上线前补充身份认证、文件校验、大小限制和任务权限检查。

- POST /api/videos 使用 multipart/form-data。images 重复字段，1 至 12 张。referenceVideo 和 music 各可选一个。prompt 必填，duration 为 5、10、15、30 秒之一。预期 202 {"id":"abc"}。
- GET /api/videos/abc 返回 {"status":"queued"}，状态可为 queued、processing、completed、failed。失败时附 message。
- GET /api/videos/abc/download 返回 video/mp4，支持 Range 以便预览和拖动。下载由同源链接的 download 属性触发。
