# 分镜确认平台

这是一个独立于旧平台的轻量分镜确认工具：

- 管理员新建项目、输入剧本、拆分镜头。
- 制作人员在提示词面板复制提示词到外部工具制作图片。
- 制作人员把成品图拖拽上传到审核表格的镜头候选区。
- 导演在审核表格里写意见、退回、选择确认分镜。
- 确认图是普通网页图片，可以直接从浏览器拖到外部视频生成网页。

## 启动

```bash
cd backend
npm install
npm run dev
```

```bash
cd frontend
npm install
npm run dev
```

或在 Windows 上双击 `start.bat`。

默认地址：

- 后端：http://localhost:3101
- 前端：http://localhost:5177

默认账号：

- 管理员：admin / admin123
- 导演：director / director123
- 制作人员：artist / artist123

## 配置

后端配置在 `backend/.env`：

```env
PORT=3101
PROJECTS_DIR=D:/codex/xkm/shot-review-platform/projects
ASSETS_DIR=D:/codex/xkm/shot-review-platform/assets
LLM_BASE_URL=https://api.deepseek.com/v1
LLM_API_KEY=
LLM_MODEL=deepseek-chat
```

没有配置 `LLM_API_KEY` 时，系统会按剧本段落做简化拆分，方便本地测试。
