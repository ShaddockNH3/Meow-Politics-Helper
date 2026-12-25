# 喵喵学习小助手 (Meow-Politics-Helper)

![Version](https://img.shields.io/badge/version-v4.3.0-D97736)
![Online](https://img.shields.io/badge/在线刷题-pol--quiz.attilio.cc-18A058)
![Go](https://img.shields.io/badge/Go-1.24%2B-00ADD8)
![Hertz](https://img.shields.io/badge/CloudWeGo-Hertz-3B82F6)
![Naive UI](https://img.shields.io/badge/Vue_3-Naive_UI-18A058)

专为福州大学政治课程选择题打造的刷题工具，支持**网页版免下载即开即用**与**本地单文件 Go/Hertz 双模式部署**，内置毛概与多套习概章节题库。

> 🐾 **在线体验**：直接打开 **[https://pol-quiz.attilio.cc](https://pol-quiz.attilio.cc)** 即可开始刷题
> （手机与电脑通用，免登录、零安装，进度与自定义题库自动保存在当前浏览器）。

## 🧭 选择使用方式

同一套 Vue 3 + Naive UI 前端与 `clean_outputs/` 题库支持两种运行模式，按需求选择即可：

| 对比项 | 在线网页版（推荐） | 本地单文件版 |
| :--- | :--- | :--- |
| 访问入口 | [pol-quiz.attilio.cc](https://pol-quiz.attilio.cc) | [GitHub Releases](https://github.com/ShaddockNH3/Meow-Politics-Helper/releases) |
| 安装与登录 | 零下载、免登录，打开即用 | 下载对应平台二进制，输入用户 ID |
| 数据存储 | 当前浏览器 `localStorage` | 本机 `user_data/<用户ID>/` 文件 |
| 跨设备 / 多人共用 | 各自浏览器独立保存 | 同一局域网下手机电脑同步、多账号隔离 |
| 判分方式 | 纯前端本地判分 | 服务端（Go/Hertz）防剧透判分 |

## ✨ 核心特性

- **双主题猫系界面**：暖阳浅色 / 夜猫护眼深色模式，顶栏一键切换（纯 Naive UI 组件驱动）
- **三种刷题流**：速刷背题、闭卷答题（未完成进度自动保留）、错题本专项攻克（支持答对自动移出）
- **全题型支持**：单选题、多选题与**不定项选择题**，四态答题卡实时定位题目状态
- **开箱即用四套题库**：内置康老师毛概及李老师、杨老师三套习概题库（共 1321 题）
- **AI 协同自定义题库**：内置出题提示词，配合任意 AI 网页端生成 JSON 即可一键导入与可视化编辑

## 🖼️ 界面预览

暖阳浅色主界面（左侧选课程题库，右侧选学习模式与百宝箱）：

![暖阳浅色主菜单](docs/screenshots/home.png)

夜猫深色模式（顶栏右上角一键切换，适合宿舍与夜间复习）：

![夜猫深色主菜单](docs/screenshots/home-dark.png)

答题界面（选项卡片、章节定位与四态题号导航面板）：

![答题界面](docs/screenshots/quiz.png)

移动端自适应界面（单列布局、抽屉式答题卡与贴底导航栏）：

![手机端界面](docs/screenshots/mobile.png)

## 🚀 快速开始

### 方式一：在线网页版（GitHub Pages）

直接访问 **[https://pol-quiz.attilio.cc](https://pol-quiz.attilio.cc)** 即可刷题。

- 无需下载、无需配置环境、无需注册登录。
- 所有答题记录、错题本、自定义题库与快捷键配置仅保存在当前浏览器中；清理浏览器缓存或更换设备不会自动同步。
- 点击首页「分享链接」即可复制当前网址发给同学。

### 方式二：本地单文件版

前往 [Releases](https://github.com/ShaddockNH3/Meow-Politics-Helper/releases) 下载对应平台最新 `v4.3.0` 版本：

| 操作系统与芯片架构 | 下载文件 |
| :--- | :--- |
| Windows x64 | `Meow-Politics-Helper-windows-amd64.exe` |
| Windows ARM64 | `Meow-Politics-Helper-windows-arm64.exe` |
| macOS Apple Silicon（M1–M4） | `Meow-Politics-Helper-darwin-arm64.zip` |
| macOS Intel | `Meow-Politics-Helper-darwin-amd64.zip` |
| Linux x86_64 | `Meow-Politics-Helper-linux-amd64.zip` |
| Linux ARM64 | `Meow-Politics-Helper-linux-arm64.zip` |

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

#### 命令行参数

| 参数 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `-port` | `"8899"` | HTTP 监听端口 |
| `-addr` | `""` | 完整监听地址（如 `"127.0.0.1:9000"`，优先级高于 `-port`） |
| `-data-dir` | `"user_data"` | 本地用户数据存储目录 |
| `-no-browser` | `false` | 启动后不自动打开系统默认浏览器 |
| `-version` | `false` | 打印版本号并退出 |

手机与电脑连接同一 Wi-Fi 或热点后，在首页点击「手机访问」即可查看局域网地址（如 `http://192.168.x.x:8899`），手机浏览器打开即可同步刷题。

## 📖 内置题库一览

| 课程分类 | 题库名称 | 标识 (`key`) | 章节范围 | 题目数量 |
| :--- | :--- | :--- | :--- | :--- |
| 毛概 | 2025 上毛概康老师 | `maogai` | 导论 + 第一至八章（共 9 章） | 679 题 |
| 习概 | 2024 下习概李老师 | `xigai_li` | 期末综合练习（共 1 章） | 101 题 |
| 习概 | 2025 下习概杨老师 | `xigai_yang` | 导论 + 第一至十七章（共 18 章） | 269 题 |
| 习概 | 2026 上习概李老师 | `xigai_202512` | 导论 + 第一至十七章（共 18 章） | 272 题 |

> 其中 2025 下习概杨老师题库汇集了林、王、阮、潘、杨、钱、罗、黄等老师的章节练习题；
> 2026 上习概李老师题库为独立成套的 18 章题库。

## 🛠️ 自定义题库与贡献

### 外部 AI 出题导入

1. 在「导入题库」页点击**复制提示词**。
2. 连同讲义或复习提纲发给任意网页端大模型（Gemini / ChatGPT / DeepSeek 等）。
3. 将模型返回的 JSON 数组粘贴回导入框即可建库或追加章节，后续可在「题库管理 → 编辑」中逐题微调。

标准题目 JSON 格式：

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

### 贡献内置题库（PR 自动同步至网页版）

`clean_outputs/` 是唯一题库数据源，合并到 `main` 后会同时自动更新 GitHub Pages 网页版与后续 Release 二进制：

1. 在 `clean_outputs/` 下新建题库目录，放入 `0.json`、`1.json`……（数组格式同上）。
2. 在该目录新建 `meta.json`：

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

1. 提交 PR 前在仓库根目录运行 `go test ./...` 校验题库与元数据完整性。

## 🏗️ 开发与构建

环境要求：**Go 1.24+** 与 **Node.js 20+**。

```bash
make build                          # 构建前端并编译单文件二进制 Meow-Politics-Helper
make test                           # 运行 Go 单元测试与集成测试
make dev                            # 启动 Vite 开发服（/api 代理至 localhost:8899）
cd web && npm run build:pages       # 构建 GitHub Pages 纯前端静态产物（含 dist/banks/）
cd web && npx vite preview          # 本地预览静态网页版构建产物
```

项目结构：

```text
main.go                        Go 程序入口：CLI 解析、依赖装配与 Hertz 生命周期
clean_outputs/                 内置题库唯一数据源（启动与 Pages 构建时自动扫描）
.github/workflows/
  ci.yml                       PR / main 构建与 Go race 测试
  release.yml                  Tag 触发跨平台单文件二进制发布
  pages.yml                    main 自动构建并部署纯前端静态版至 GitHub Pages
internal/biz/                  Go/Hertz 后端三层架构（model / repo / service / mw / handler / router）
web/                           前端工程（Vue 3 + Vite + 纯 Naive UI）
  scripts/export-banks.mjs     将 clean_outputs/ 导出为 dist/banks/ 静态 JSON
  src/api.js                   接口层：按 VITE_STATIC_MODE 切换 httpApi / localApi
  src/localApi.js              纯前端适配器：静态加载题库、浏览器判分与 localStorage 持久化
  src/stores/app.js            全局状态、答题快照与 Hash 路由同步
  src/components/AppShell.vue  应用顶栏骨架、双主题切换与异步分包视图容器
  src/views/                   登录、首页、章节配置、答题、总结、导入、编辑器、分享链接等视图
```

## 📄 许可证

本项目基于 [MIT License](LICENSE) 开源。祝各位同学期末顺利！
