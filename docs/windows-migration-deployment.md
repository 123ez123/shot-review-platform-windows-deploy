# 星卡梦分镜台 Windows 迁移部署说明

这份文档用于把当前项目从 Mac 电脑迁移到 Windows 电脑。新电脑上可以直接把这份文档交给 Codex，让它按步骤部署。

## 一句话结论

可以拷贝项目文件夹到 Windows，但不要直接使用 Mac 里的 `node_modules`。Windows 上必须重新安装依赖，并修改 `backend/.env` 里的数据路径。

## 旧电脑打包

在旧电脑上，把整个项目文件夹打包：

```text
/Users/ez/Downloads/shot-review-platform
```

建议保留这些内容：

```text
backend/
frontend/
scripts/
projects/
assets/
docs/
package.json
start.bat
README.md
backend/.env
```

其中：

- `projects/` 是项目、镜头、审核、账号数据库等数据。
- `assets/` 是资产库、资料库图片等素材。
- `backend/.env` 是后端配置，里面有模型接口地址和 API Key。

不建议迁移这些内容：

```text
backend/node_modules/
frontend/node_modules/
.git/
.DS_Store
```

原因：`node_modules` 是 Mac 版本依赖，Windows 上不能稳定使用，尤其后端有 SQLite 原生模块，必须在 Windows 重新安装。

## Windows 新电脑准备

先安装 Node.js LTS 版本。

推荐下载地址：

```text
https://nodejs.org/
```

安装完成后，在 Windows 的命令提示符或 PowerShell 里检查：

```bat
node -v
npm -v
```

能看到版本号就说明安装成功。

## 放置项目

建议把项目放到一个简单路径，避免中文路径和空格，例如：

```text
D:\shot-review-platform
```

不要放到太深的目录里，也不建议放在微信/网盘同步目录里。

## 修改后端配置

打开：

```text
D:\shot-review-platform\backend\.env
```

把 Mac 路径：

```env
PROJECTS_DIR=/Users/ez/Downloads/shot-review-platform/projects
ASSETS_DIR=/Users/ez/Downloads/shot-review-platform/assets
```

改成 Windows 路径：

```env
PROJECTS_DIR=D:/shot-review-platform/projects
ASSETS_DIR=D:/shot-review-platform/assets
```

注意：这里建议用 `/`，不要用 `\`，这样 Node 项目更不容易出路径问题。

完整示例：

```env
PORT=3101
PROJECTS_DIR=D:/shot-review-platform/projects
ASSETS_DIR=D:/shot-review-platform/assets
LLM_BASE_URL=https://api.deepseek.com/v1
LLM_API_KEY=你的真实APIKEY
LLM_MODEL=deepseek-v4-flash
AUTH_DEV_BYPASS=false
```

`LLM_API_KEY` 不要发到群里，也不要给不相关的人。

## 安装依赖

打开命令提示符或 PowerShell，进入项目目录。

安装后端依赖：

```bat
cd /d D:\shot-review-platform\backend
npm install
```

安装前端依赖：

```bat
cd /d D:\shot-review-platform\frontend
npm install
```

如果安装过程中报网络错误，可以换网络，或者让 Codex 检查 npm 源。

## 启动项目

回到项目根目录：

```bat
cd /d D:\shot-review-platform
```

启动：

```bat
start.bat
```

也可以直接运行：

```bat
npm run dev
```

启动成功后，不要关闭启动窗口。

## 访问地址

Windows 本机访问：

```text
http://localhost:5177
```

局域网其他电脑访问：

```text
http://Windows电脑IP:5177
```

查看 Windows 电脑 IP：

```bat
ipconfig
```

通常看 `IPv4 地址`，例如：

```text
192.168.1.23
```

那么其他电脑访问：

```text
http://192.168.1.23:5177
```

## 验证清单

部署后依次检查：

1. 能打开登录页。
2. 能登录管理员账号。
3. 项目列表能看到旧电脑的项目。
4. 打开项目后，镜头和历史图片还在。
5. 资产库能打开，图片能显示。
6. 资料库能打开，图片能显示。
7. 上传一张测试图，确认可以保存。
8. 输入一小段测试剧本，确认智能拆分能跑。

如果没有配置 `LLM_API_KEY`，系统可能只能做简化拆分，不能正常调用大模型。

## 常见问题

### 1. 双击 start.bat 一闪而过

不要双击，改用命令行打开，这样能看到错误：

```bat
cd /d D:\shot-review-platform
start.bat
```

把错误截图发给 Codex。

### 2. npm install 失败

常见原因：

- Windows 没装 Node.js。
- 网络访问 npm 不稳定。
- 项目路径太复杂。
- `node_modules` 是从 Mac 拷过来的，造成冲突。

处理方式：

```bat
cd /d D:\shot-review-platform\backend
rmdir /s /q node_modules
del package-lock.json
npm install

cd /d D:\shot-review-platform\frontend
rmdir /s /q node_modules
del package-lock.json
npm install
```

如果不想删除 `package-lock.json`，也可以先只删 `node_modules` 再试。

### 3. 页面能打开，但图片不显示

重点检查 `backend/.env`：

```env
PROJECTS_DIR=D:/shot-review-platform/projects
ASSETS_DIR=D:/shot-review-platform/assets
```

确认这两个目录真实存在。

### 4. 其他电脑打不开

先确认 Windows 本机能打开：

```text
http://localhost:5177
```

如果本机可以，其他电脑不行，通常是防火墙问题。需要允许 Node.js 通过 Windows 防火墙，或者开放端口：

```text
5177
3101
```

### 5. 登录账号不对

当前项目新版账号存在：

```text
projects/.auth/shot-review-auth.sqlite
```

迁移时必须带上整个 `projects/` 文件夹。只拷贝代码、不拷贝 `projects/`，旧账号和项目数据都会丢。

## 给新电脑 Codex 的任务描述

可以把下面这段直接发给新电脑上的 Codex：

```text
请帮我在 Windows 上部署这个项目。项目路径是 D:\shot-review-platform。
请先阅读 docs/windows-migration-deployment.md，然后按文档执行：
1. 检查 Node.js 和 npm 是否可用。
2. 删除从 Mac 拷来的 backend/node_modules 和 frontend/node_modules。
3. 在 backend 和 frontend 分别运行 npm install。
4. 检查 backend/.env，把 PROJECTS_DIR 和 ASSETS_DIR 改成 Windows 路径。
5. 启动 start.bat 或 npm run dev。
6. 验证 http://localhost:5177 能打开，后端 http://localhost:3101/health 返回 ok。
7. 如果失败，请根据终端错误修复。
```

## 最重要的备份提醒

迁移前一定要额外备份：

```text
projects/
assets/
backend/.env
```

这三个里面，一个是项目数据，一个是素材资产，一个是接口配置。它们比代码更重要。
