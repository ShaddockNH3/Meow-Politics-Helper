# Meow-Politics-Helper

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/banner-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/banner-light.svg">
    <img alt="ShaddockNH3/Meow-Politics-Helper" src="./docs/assets/banner-light.svg" width="640">
  </picture>
</div>

<p align="center">
  <a href="https://go.dev/"><img alt="Go 1.24.1" src="https://img.shields.io/badge/Go-1.24.1-00ADD8?style=flat&logo=go&logoColor=white"></a>
  <a href="https://www.cloudwego.io/docs/hertz/"><img alt="Hertz 0.10.6" src="https://img.shields.io/badge/Hertz-0.10.6-3B82F6?style=flat"></a>
  <a href="https://vuejs.org/"><img alt="Vue 3.5" src="https://img.shields.io/badge/Vue-3.5-4FC08D?style=flat&logo=vuedotjs&logoColor=white"></a>
  <a href="https://tailwindcss.com/"><img alt="Tailwind CSS v4" src="https://img.shields.io/badge/Tailwind-v4-06B6D4?style=flat&logo=tailwindcss&logoColor=white"></a>
  <a href="https://vite.dev/"><img alt="Vite 8" src="https://img.shields.io/badge/Vite-8-646CFF?style=flat&logo=vite&logoColor=white"></a>
  <a href="https://github.com/ShaddockNH3/Meow-Politics-Helper/releases/latest"><img alt="GitHub Release" src="https://img.shields.io/github/v/release/ShaddockNH3/Meow-Politics-Helper?style=flat&color=262626"></a>
  <a href="./LICENSE"><img alt="License MIT" src="https://img.shields.io/badge/License-MIT-6B7280?style=flat"></a>
</p>

<p align="center">
  <a href="https://pol-quiz.attilio.cc">在线刷题</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#内置题库">内置题库</a> ·
  <a href="https://github.com/ShaddockNH3/Meow-Politics-Helper/issues">反馈问题</a>
</p>

喵喵学习小助手（Meow-Politics-Helper）是面向福州大学政治课程选择题的刷题工具，内置毛概与习概共四套章节题库。前端基于 Vue 3、TypeScript、Tailwind CSS v4 与 Reka UI（`shadcn-vue` 底座）构建，后端采用 Go 与 CloudWeGo Hertz；同一份题库与界面同时支持 GitHub Pages 纯静态网页版和本地单文件服务端运行。

> [!NOTE]
> 在线网页版（[pol-quiz.attilio.cc](https://pol-quiz.attilio.cc)）无需安装或登录，答题记录、错题本与自定义题库仅保存在当前浏览器 localStorage 中；需要多账号隔离或局域网跨设备同步时，请使用本地单文件版。

## 🏗️ 架构概览

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/architecture-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/architecture-light.svg">
    <img alt="双模式运行与数据流架构" src="./docs/assets/architecture-light.svg" width="840">
  </picture>
</div>

## ✨ 核心能力

- 三种学习流：速刷背题（支持遮挡自测）、闭卷答题（未完成进度自动保留）、错题本管理与专项重做（支持答对自动移出）
- 全题型覆盖：单选题、多选题与不定项选择题，配备可筛选答题卡（全部 / 错题 / 未答）与实时统计面板
- 三栏精修工作台：纯白中性底 × 柔墨炭单一浅色主题，支持 `⌘K` 全局命令面板、`⌘B` 折叠右栏、4 项独立偏好开关（`单选即选即判` 默认关，`答对自动下一题 / 速刷遮挡答案 / 错题自动移出` 默认开）
- 自定义题库管理：内置与后端同源的提示词（支持 `"不定项"`），支持 JSON 实时校验导入与脏状态拦截编辑器
- 双模式共用源码：clean_outputs 是唯一内置题库源，合并至 main 后自动更新网页版与后续发行包

## 📊 运行模式与题库数据

### 两种运行模式对比

| 对比项 | 在线网页版 | 本地单文件版 |
| :--- | :--- | :--- |
| 访问入口 | [pol-quiz.attilio.cc](https://pol-quiz.attilio.cc) | [GitHub Releases](https://github.com/ShaddockNH3/Meow-Politics-Helper/releases) |
| 安装与登录 | 免下载、免登录 | 下载对应平台二进制，输入用户 ID |
| 数据存储 | 当前浏览器 localStorage | 本机 user_data/&lt;用户ID&gt;/ 目录 |
| 跨设备与多人共用 | 各自浏览器独立保存 | 同一局域网多端同步，账号数据隔离 |
| 判分方式 | 浏览器本地判分 | Go / Hertz 服务端判分 |

### 内置题库

当前仓库 clean_outputs 目录实查共 1,321 题，其中单选题 694 题、多选题 526 题、不定项选择题 101 题。

| 课程分类 | 题库名称 | 标识 (key) | 章节数量 | 题目数量 |
| :--- | :--- | :--- | :--- | :--- |
| 毛概 | 2025上毛概康老师 | maogai | 9 章（导论 + 第一至八章） | 679 |
| 习概 | 2024下习概李老师 | xigai_li | 1 章（期末综合练习） | 101 |
| 习概 | 2025下习概杨老师 | xigai_yang | 18 章（导论 + 第一至十七章） | 269 |
| 习概 | 2026上习概李老师 | xigai_202512 | 18 章（导论 + 第一至十七章） | 272 |

其中 2025下习概杨老师题库汇总了林、王、阮、潘、杨、钱、罗、黄等老师的章节练习题；2026上习概李老师题库为独立的 18 章题库。

## 🖼️ 界面预览

| 概览工作台 | 三栏刷题与答题卡 |
| :---: | :---: |
| <img src="./docs/screenshots/home.png" alt="概览工作台" width="360"> | <img src="./docs/screenshots/quiz.png" alt="三栏刷题与答题卡" width="432"> |
| **错题本管理（iPad 竖版）** | **移动端自适应** |
| <img src="./docs/screenshots/errors.png" alt="错题本管理" width="340"> | <img src="./docs/screenshots/mobile.png" alt="移动端自适应" width="185"> |

<a id="快速开始"></a>

## 🚀 快速开始

### 在线网页版

直接访问 [https://pol-quiz.attilio.cc](https://pol-quiz.attilio.cc) 即可开始刷题。点击左侧栏底部「分享链接」可复制地址。

### 本地单文件版

前往 [Releases](https://github.com/ShaddockNH3/Meow-Politics-Helper/releases/latest) 下载对应平台最新发行包：

| 操作系统与架构 | 下载文件 |
| :--- | :--- |
| Windows x64 | `Meow-Politics-Helper-windows-amd64.exe` |
| Windows ARM64 | `Meow-Politics-Helper-windows-arm64.exe` |
| macOS Apple Silicon | `Meow-Politics-Helper-darwin-arm64.zip` |
| macOS Intel | `Meow-Politics-Helper-darwin-amd64.zip` |
| Linux x86_64 | `Meow-Politics-Helper-linux-amd64.zip` |
| Linux ARM64 | `Meow-Politics-Helper-linux-arm64.zip` |

#### Windows

1. 将下载的 exe 放在桌面或普通可写文件夹（不要放在 C:\Program Files，程序会在同级目录创建 user_data）。
2. 双击运行；若系统拦截未签名程序，点击「更多信息」再选「仍要运行」。
3. 浏览器自动打开 `http://localhost:8899`，关闭命令行窗口即可停止。

#### macOS

解压后在终端赋予执行权限并移除隔离属性：

```bash
cd ~/Downloads
chmod +x Meow-Politics-Helper-darwin-arm64
xattr -d com.apple.quarantine Meow-Politics-Helper-darwin-arm64
./Meow-Politics-Helper-darwin-arm64
```

若首次启动提示无法验证开发者，也可在「系统设置 → 隐私与安全性」底部点击「仍要打开」。

#### Linux 与服务器部署

```bash
unzip Meow-Politics-Helper-linux-amd64.zip
chmod +x Meow-Politics-Helper-linux-amd64
./Meow-Politics-Helper-linux-amd64 -no-browser
```

远程服务器长期托管可使用 tmux：

```bash
tmux new -s meow
./Meow-Politics-Helper-linux-amd64 -no-browser -port 8899
# 按 Ctrl+B 后松开，再按 D 挂起；之后用 tmux attach -t meow 重连
```

手机与电脑处于同一 Wi-Fi 或热点时，在左侧栏点击「手机访问」（或前往「设置 → 局域网访问」）查看局域网地址即可同步刷题。

## 🛠️ 自定义题库与贡献

### 通过 JSON 导入

在「导入题库」页复制内置提示词，连同讲义发给任意网页端模型，再将返回的 JSON 数组粘贴回导入框即可建库或追加章节。标准题目格式如下：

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

### 贡献内置题库

1. 在 clean_outputs 下新建目录，放入 0.json、1.json 等章节题目文件（格式同上）。
2. 在该目录新增 meta.json 描述元数据：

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

1. 提交 PR 前在仓库根目录执行 `go test ./...` 校验题库与元数据完整性。

## ⚙️ 关键配置与常用命令

### 命令行参数

| 参数 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `-port` | `8899` | HTTP 监听端口 |
| `-addr` | 空 | 完整监听地址（如 `127.0.0.1:9000`，优先级高于 `-port`） |
| `-data-dir` | `user_data` | 本地用户数据存储目录 |
| `-no-browser` | `false` | 启动后不自动打开系统默认浏览器 |
| `-version` | `false` | 输出版本号并退出 |

### 开发与构建命令

环境要求：Go 1.24+、Node.js 22+、pnpm 12+。

| 命令 | 说明 |
| :--- | :--- |
| `make build` | 构建前端并编译单文件二进制 Meow-Politics-Helper |
| `make test` | 运行 Go `vet` 与竞态测试（`go test -race ./...`） |
| `make test-web` | 运行前端类型检查、Biome 规范检查与 Vitest 单测 |
| `make dev` | 启动 Vite 开发服务 |
| `cd web && pnpm build:pages` | 构建 GitHub Pages 纯前端静态产物并导出题库 JSON |
| `cd web && pnpm preview` | 本地预览静态网页版构建产物 |

### 目录结构

```text
main.go                  程序入口：参数解析、依赖装配与 Hertz 生命周期
clean_outputs/           内置题库唯一数据源
internal/biz/            Go / Hertz 后端分层（model / repo / service / mw / handler / router）
web/                     Vue 3 + TypeScript + Tailwind CSS v4 + Reka UI 前端工程（pnpm）
  scripts/export-banks.mjs   将 clean_outputs 导出为静态 JSON
  src/api/client.ts          本地单文件版 HTTP API 客户端
  src/api/local/             静态版适配器拆分：storage / domain / banks / quiz / importer
  src/stores/                拆分状态：session / courses / quiz
  src/views/                 概览 / 刷题 / 错题本 / 复盘 / 题库管理 / 编辑器 / 导入 / 设置 / 登录
docs/assets/             README 矢量封面与架构图
docs/screenshots/        界面实机截图
.github/workflows/       CI、Pages 静态部署与 Release 跨平台发布流程
```

## 📄 许可证

本项目基于 [MIT License](./LICENSE) 开源。
