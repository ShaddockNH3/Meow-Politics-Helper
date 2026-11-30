# 喵喵学习小助手 (Meow-Politics-Helper)

![Version](https://img.shields.io/badge/version-v4.3.0-D97736)
![Go](https://img.shields.io/badge/Go-1.24%2B-00ADD8)
![Hertz](https://img.shields.io/badge/CloudWeGo-Hertz-3B82F6)
![Naive UI](https://img.shields.io/badge/Vue_3-Naive_UI-18A058)
![Refactored with Gemini 4 Carbon](https://img.shields.io/badge/Refactored_with-Gemini_4_Carbon-F09252)

> 🐾 **v4.3 重构说明**：本项目 v4.3 版本采用 **Gemini 4 Carbon** 完成全栈重构——后端重构为符合
> **CloudWeGo Hertz** 规范的标准三层架构（实现多账号题库隔离、用户级读写锁与服务端防剧透判分），前端重写为
> **100% 纯 Naive UI 组件驱动**的暖色猫系视觉体系，支持**暖阳浅色 / 夜猫护眼深色模式一键切换**。

专为福州大学政治课程选择题打造的本地刷题小工具。单可执行文件零依赖即开即用，内置毛概与多套习概完整章节题库，支持局域网手机同步刷题与外部 AI 自定义题库导入。

## ✨ 核心特性

- 🐱 **暖色猫系双主题**：燕麦拿铁暖阳浅色 + 深烘可可夜猫护眼深色模式，顶栏一键无缝切换
- 📚 **三种高效刷题流**：速刷背题、闭卷自测（自动保存书签进度）、错题本专项攻克（支持答对自动移出）
- 🎯 **全题型精准判分**：完整支持单选题、多选题与**不定项选择题**，四态答题卡实时追踪做题状态
- 🎓 **开箱即用四套题库**：内置康老师毛概及李老师、杨老师三套习概题库（精准标注导论与各章节）
- 🧩 **AI 协同自定义题库**：内置标准出题提示词，配合任意 AI 网页端生成 JSON 即可一键粘贴建库与可视化编辑
- 🔒 **本地多账号严格隔离**：单文件内嵌前后端与题库，局域网多人共用时自定义题库、错题与统计按账号独立存储

## 🖼️ 界面预览

暖阳橘猫浅色主界面（左侧选课程题库，右侧选学习模式与快捷百宝箱）：

![暖阳浅色主菜单](docs/screenshots/home.png)

夜猫自习室护眼深色模式（顶栏右上角一键切换，适合宿舍与夜间复习）：

![夜猫深色主菜单](docs/screenshots/home-dark.png)

沉浸式答题界面（纯 Naive UI 选项卡片、导论/章节定位与四态题号导航面板）：

![答题界面](docs/screenshots/quiz.png)

移动端自适应界面（单列卡片布局、顶部抽屉式答题卡与贴底导航栏）：

![手机端界面](docs/screenshots/mobile.png)

## 🚀 快速开始

### 1. 下载对应平台压缩包 / 程序

前往 [Releases](https://github.com/ShaddockNH3/Meow-Politics-Helper/releases) 页面下载最新 `v4.3.0` 版本：

| 操作系统与芯片架构 | 推荐下载文件 |
| :--- | :--- |
| Windows x64（绝大多数电脑） | `Meow-Politics-Helper-windows-amd64.exe` |
| Windows ARM64（骁龙本） | `Meow-Politics-Helper-windows-arm64.exe` |
| macOS Apple Silicon（M1–M4 芯片） | `Meow-Politics-Helper-darwin-arm64.zip` |
| macOS Intel 芯片 | `Meow-Politics-Helper-darwin-amd64.zip` |
| Linux x86_64 | `Meow-Politics-Helper-linux-amd64.zip` |
| Linux ARM64（树莓派 / ARM 云主机） | `Meow-Politics-Helper-linux-arm64.zip` |

不确定系统架构时可快速查看：

- **macOS**：左上角苹果菜单 →「关于本机」→ 查看芯片（Apple M 系列选 `arm64`，Intel 选 `amd64`）
- **Windows**：设置 → 系统 → 系统信息 → 查看系统类型（64 位操作系统选 `amd64`，基于 ARM 选 `arm64`）
- **Linux**：终端执行 `uname -m`（输出 `x86_64` 选 `amd64`，输出 `aarch64` 选 `arm64`）

### 2. 各平台运行方式

#### Windows

1. 将下载好的 `Meow-Politics-Helper-windows-amd64.exe` 放入桌面或任意普通文件夹
   （**切勿**放在 `C:\Program Files` 等需管理员写权限的系统目录，程序会在同级目录创建 `user_data/`）
2. 双击运行，若首次弹出「Windows 已保护你的电脑」，点击「更多信息」→「仍要运行」
3. 浏览器会自动打开 `http://localhost:8899`；关闭黑色命令行窗口即可停止服务

#### macOS

解压 `.zip` 后，打开「终端」进入所在目录，赋予执行权限并移除隔离属性后启动：

```bash
cd ~/Downloads
chmod +x Meow-Politics-Helper-darwin-arm64
xattr -d com.apple.quarantine Meow-Politics-Helper-darwin-arm64
./Meow-Politics-Helper-darwin-arm64
```

也可以在首次提示「无法验证开发者」后，前往「系统设置 → 隐私与安全性」底部点击「仍要打开」。

#### Linux / 云服务器部署

```bash
unzip Meow-Politics-Helper-linux-amd64.zip
chmod +x Meow-Politics-Helper-linux-amd64
./Meow-Politics-Helper-linux-amd64 -no-browser
```

若通过 SSH 在远程服务器长期运行，推荐使用 `tmux` 托管后台会话：

```bash
tmux new -s meow
./Meow-Politics-Helper-linux-amd64 -no-browser -port 8899
# 按下 Ctrl+B 松开后再按 D 即可挂起后台；后续可用 tmux attach -t meow 重连
```

### 3. 命令行可选参数

v4.3 支持通过命令行参数灵活定制端口与数据目录：

```text
-port string      HTTP 监听端口（默认 "8899"）
-addr string      完整监听地址，如 "127.0.0.1:9000"（优先级高于 -port）
-data-dir string  本地用户数据存储目录（默认 "user_data"）
-no-browser       启动后不自动拉起系统默认浏览器
-version          打印当前版本号并退出
```

### 4. 手机局域网刷题

电脑端保持程序运行，确保手机与电脑连接**同一 Wi-Fi 或个人热点**，在页面点击「手机访问」即可查看并复制本机局域网地址
（如 `http://192.168.x.x:8899`），手机浏览器打开即可同步刷题。若无法打开，请检查电脑防火墙是否放行 `8899` 端口。

## 📖 内置题库一览

| 课程分类 | 题库名称 | 标识 (`key`) | 章节范围 | 题目数量 |
| :--- | :--- | :--- | :--- | :--- |
| 毛概 | 2025 上毛概康老师 | `maogai` | 导论 + 第一至八章（共 9 章） | 679 题 |
| 习概 | 2024 下习概李老师 | `xigai_li` | 期末综合练习（共 1 章） | 101 题 |
| 习概 | 2025 下习概杨老师 | `xigai_yang` | 导论 + 第一至十七章（共 18 章） | 269 题 |
| 习概 | 2026 上习概李老师 | `xigai_202512` | 导论 + 第一至十七章（共 18 章） | 272 题 |

> 其中 2025 下习概杨老师题库汇集了林、王、阮、潘、杨、钱、罗、黄等老师的章节练习题；2026 上习概李老师题库为独立成套的 18 章题库。

## 🛠️ 自定义题库与外部 AI 出题

本工具采用轻量化「外部 AI 生成 + 本地 JSON 粘贴导入」工作流，无需配置任何 API Key：

1. 在主菜单进入「导入题库」，点击**一键复制提示词**
2. 将提示词连同你的课程讲义、复习提纲发给任意网页端大模型（Gemini / ChatGPT / DeepSeek 等）
3. 将模型输出的 JSON 数组粘贴回导入框，即可创建私有题库或追加章节，并在「题库管理 → 编辑」中按章节分页可视化微调题干、选项与答案

标准题目 JSON 格式示例：

```json
[
  {
    "question_number": "1",
    "question_type": "单选题",
    "question_text": "题干文本",
    "options": {
      "A": "选项 A",
      "B": "选项 B",
      "C": "选项 C",
      "D": "选项 D"
    },
    "correct_answer": "A"
  }
]
```

## 🤝 贡献内置题库（零 Go 代码修改）

非常欢迎通过 Pull Request 贡献新的学期或课程题库！程序启动时会自动扫描 `clean_outputs/` 目录加载，无需改动任何前后端代码：

1. 在 `clean_outputs/` 下新建题库目录，按章节放入 `0.json`、`1.json`……（题目数组格式同上）
2. 在该目录下创建 `meta.json`：

```json
{
  "key": "mayuan_2026",
  "name": "2026上马原某某老师",
  "category": "马原",
  "max_chapter": 7,
  "chapter_names": {
    "0": "导论",
    "1": "第一章"
  }
}
```

提交 PR 前在仓库根目录运行 `go test ./...`，内置题库完整性测试会自动校验所有 JSON 与元数据格式。

## 🏗️ 架构与本地开发构建

需要 **Go 1.24+** 与 **Node.js 20+**。前端构建产物通过 `go:embed` 直接内嵌进单一可执行文件：

```bash
make build      # 构建前端（web/dist）并编译单文件二进制 Meow-Politics-Helper
make test       # 运行后端单元测试与集成测试
make dev        # 启动 Vite 前端热更新开发服（/api 自动代理至 localhost:8899）
```

v4.3 标准工程结构：

```text
main.go                        程序入口：CLI 参数解析、三层依赖装配与 Hertz OnRun 钩子
clean_outputs/                 内置题库数据（按目录自动发现加载）
internal/biz/
  model/                       领域实体、纯业务算法、错误分类与强类型 DTO
  repo/                        数据访问层：内置题库加载、按账号隔离题库存储、统计/错题原子读写与用户锁
  service/                     业务逻辑层：会话、题库编排、服务端防剧透判分与局域网网卡探测
  mw/                          Hertz 中间件：请求耗时日志与自定义 ValidatorFunc 校验器
  handler/                     表现层：薄 HTTP Handler 与统一状态码映射
  router/                      路由组注册与嵌入式 SPA 静态资源缓存分发
web/                           前端工程（Vue 3 + Vite + 100% 纯 Naive UI 按需打包，零自定义 CSS 文件）
  src/theme.js                 暖阳橘猫浅色与夜猫自习室深色双主题 Token 配置
  src/stores/app.js            响应式全局状态、答题快照与轻量 Hash 路由同步
  src/components/AppShell.vue  应用顶栏骨架、主题切换与异步分包视图容器
  src/views/                   登录、首页、章节配置、答题、总结、导入、分标签题库编辑器等视图
```

## 📄 许可证

本项目基于 [MIT License](LICENSE) 开源。祝各位同学期末顺利！🎉
