# AGENTS.md — Meow-Politics-Helper 工程协作指南

本文件面向参与本仓库开发、重构与 Bug 修复的所有 AI Agent 与协作者。开始任何改动前，请先阅读本文件与根目录 [DESIGN.md](./DESIGN.md)。

---

## 1. 项目概览与双模式不变式（Invariants）

Meow-Politics-Helper（喵喵学习小助手）采用单仓库双模式架构：

- **后端（Go 1.24 + CloudWeGo Hertz 0.10.6）**：`main.go` 与 `internal/biz/`，编译为单文件二进制并提供多账号本地服务与服务端判分。
- **前端（Vue 3.5 + Vite）**：`web/`，既可打包嵌入 Go 二进制，也可在 `VITE_STATIC_MODE=true` 下构建为 Cloudflare Workers Static Assets 在线应用（原 GitHub Pages 已于 v5.1 迁移移除）。

任何重构与修改都必须严守以下 **4 条不可破坏的不变式**：

1. **`clean_outputs/` 是内置题库唯一数据源**：严禁在前端或 Go 代码中另存一份题库副本。任何题库结构或元数据字段变更，必须同时保持 Go `internal/biz/repo/bank_repo.go` 与 `web/scripts/export-banks.mjs` 输出契约一致。
2. **双模式 API 严格同构**：`httpApi`（对接 Hertz `/api/*`）与 `localApi`（静态模式 `localStorage` 适配器）必须共享同一套 TypeScript DTO 契约与核心纯函数逻辑（答案标准化、章节筛选、JSON 导入清洗），杜绝一端修 Bug、另一端遗漏的漂移现象。
3. **向下兼容已有用户数据**：
   - 本地服务端必须兼容既有 `user_data/<user_id>/` 目录结构（`question_stats.json`、`*_incorrect_questions.json`、`*_deleted_incorrect_questions.json`、`ai_question_banks/*.json`）。
   - 静态网页版必须兼容或平滑迁移既有 `localStorage` 键前缀（`quizAppUserId`、`quizAppTheme`、`quizAppSession:v43:*`、`meowStatic:v1:*`），不得在升级时静默清空用户错题本或自定义题库。
4. **`DefaultGeneratePrompt` 保持前后端同源**：提示词内容与支持题型（`"单选题"` / `"多选题"` / `"不定项"`）在前端与后端必须一致；理想状态通过单一来源或自动化测试断言校验。

---

## 2. 目录结构与分层约定

### 2.1 Go 后端（Hertz 标准分层）

保持单向依赖：`router` / `mw` → `handler` → `service` → `repo` → `model`。

- `internal/biz/model/`：纯领域实体、DTO、请求参数校验、答案规范化与判分规则、JSON 导入清洗（无 I/O 与 HTTP 依赖）。
- `internal/biz/repo/`：受用户级读写锁保护的文件持久化、内置题库加载、自定义题库缓存。
- `internal/biz/service/`：业务用例编排。
- `internal/biz/handler/`：参数绑定与响应序列化，不含业务判断。
- `internal/biz/mw/`：访问日志、参数校验中间件。
- `internal/biz/router/`：路由注册与嵌入 SPA 静态服务。

### 2.2 前端重构目标分层（`web/src/`）

针对当前 `localApi.js` 单文件 874 行、`stores/app.js` 单文件 520 行且混杂路由/请求/状态的问题，重构后按职责拆分：

```text
web/src/
├── types/          前后端共享 DTO 与领域类型定义
├── api/
│   ├── client.ts   HTTP 请求封装与错误映射（本地单文件版）
│   ├── local/      静态版适配器拆分：storage.ts / banks.ts / quiz.ts / importer.ts / index.ts
│   └── index.ts    按 VITE_STATIC_MODE 统一导出 api 与运行模式常量
├── router/         规范 Hash 路由（vue-router）与上下文守卫
├── stores/         拆分状态：session.ts（账号/偏好）、courses.ts（题库/错题数）、quiz.ts（答题状态机与会话持久化）
├── composables/    useViewport.ts / useShortcuts.ts / useSwipe.ts / useUnsavedGuard.ts
├── components/     布局壳与可复用组件（AppShell / CourseCard / QuestionCard / AnswerPalette 等）
├── views/          页面级容器，只负责装配与交互编排，不堆积业务规则
└── styles/         OKLCH Token 变量与全局基础样式
```

> 注：已完成 Phase 1–3 重构并迁移至 **Vue 3 + TypeScript + Tailwind CSS v4 + `reka-ui`（`shadcn-vue` 底座）+ `lucide-vue-next`** 与 **`pnpm` + Biome + Vitest**，采用 **单一纯白中性底 × 柔墨炭精修主题（无黑色主题，非判分态严格 `C = 0`，排版参考 `cuvii.dev/notes/zh/typography/`）**，4 项刷题偏好相互独立（`单选即选即判` 默认关，`答对自动下一题 / 速刷遮挡答案 / 错题答对自动移出` 默认开），刷题中栏操作栏沉于底部分隔线之上、桌面快捷键栏位于分隔线之下。

---

## 3. 设计与前端硬约束

所有 UI 改动均须以根目录 [DESIGN.md](./DESIGN.md) 为准绳，并遵守以下硬红线：

1. **审阅与原型门禁**：`DESIGN.md` 与 `AGENTS.md` 获主人审批后，新增完整页面或大幅改造布局前，应先产出覆盖 `390 / 768 / 1440` 三档宽度的可视化原型经确认再落盘业务视图。
2. **图标与组件约束**：严禁手搓产品 SVG 图标（统一使用 `lucide-vue-next`）；严禁裸用原生 `<select>`、`window.alert`、`window.confirm`、`window.prompt`（统一使用组件库受控弹出层与对话框）。
3. **视觉基线**：单一纯白中性底 × 柔墨炭精修工作台（`C = 0`，无黑色主题、无彩色皮肤堆砌、无版本号徽章）；严禁恢复满屏背景平铺花纹；严禁在视图中散落硬编码色值与重复断点常量。
4. **文案纪律**：界面与文档文案保持专业、清晰、克制，不写教育型废话或随意口癖。
5. **响应式三必查**：无横向溢出（`scrollWidth <= innerWidth`）、无居中内容顶出可视区、正文 `>= 14px` 且元信息 `>= 12px`。

---

## 4. 分阶段重构与 Bug 修复路线图

| 阶段 | 目标 | 关键交付与验收 |
| :--- | :--- | :--- |
| **Phase 0（已完成）** | 规范落盘与原型定稿 | `DESIGN.md`、`AGENTS.md` 与纯白中性底 × 柔墨炭（`C = 0`）、操作栏沉于底部分隔线之上 / 快捷键栏位于分隔线之下的原型已定稿 |
| **Phase 1（已完成）** | 后端与双端契约 P0/P1 修复 | 修复 `SelectQuestions` `"9"` 误判全选（同步 Go 与前端）、同步 `DefaultGeneratePrompt` 题型说明、新增 `GET /api/incorrect/list` 并补齐 `model_test.go` 与 `router_test.go` 回归用例 |
| **Phase 2（已完成）** | 前端工程底座与架构拆解 | 迁移 `pnpm` + TS + Biome + Vitest 与 Tailwind CSS v4 + `reka-ui`；建立纯白中性底 × 柔墨炭（`C = 0`）OKLCH Token；拆分 `api/local/`、`stores/`；接入 `vue-router` hash 模式与路由守卫 |
| **Phase 3（已完成）** | 核心体验重构与 Bug 根治 | 按 `DESIGN.md` 完成概览、刷题工作台（可选单选即选即判且默认关闭、去重底栏、真实进度条、弹窗键盘隔离、手势切题、速刷遮挡自测）、新增错题本管理页、复盘页（刷新错题数再跳转）、导入实时校验、编辑器脏状态拦截、快捷键冲突检测 |
| **Phase 4（已完成）** | 全链路验证与文档收尾 | 更新 `Makefile` 与 CI/Pages/Release workflows 为 `pnpm`；双模式构建与单测全绿、静态红线扫描通过、同步 `README.md` 与 `AGENTS.md` 并通过 `markdownlint`（后续可按需刷新 `docs/screenshots/` 实机截图） |
| **Phase 5（已完成）** | Cloudflare 一体化部署与 E2EE 跨设备同步 | 新增 `cloudflare/`（Workers Static Assets + `PairingHub` / `SyncVault` / `ShareHub` SQLite DO）、WebCrypto / Go 标准库字节级互通的 `P-256 ECDH + HKDF-SHA256 + AES-256-GCM` 6 位配对码与 `MEOW1-` 恢复码、8 位自定义题库只读分享码，以及 `web/src/sync/` + `internal/biz/sync/` 双向增量同步 |

---

## 5. 本地开发与强制验证命令

### 5.1 后端（Go / Hertz）

```bash
go vet ./...
go test -race ./...
```

### 5.2 前端（重构前基线 vs 重构后目标）

- **前端（类型、规范、单测与双模式构建）**：
  - `cd web && pnpm typecheck && pnpm lint && pnpm test && pnpm build && pnpm build:cf`

### 5.3 单文件整合构建与文档校验

- 整合构建：`make build`；Cloudflare 构建与测试：`make test-cf` / `make deploy-cf`（对应 `.github/workflows/ci.yml`、`cloudflare.yml`）
- 文档规范：`markdownlint --fix <改动.md> && markdownlint <改动.md>`

---

## 6. 提交、安全与工程底线

1. **验证底线**：所有改动必须实跑对应测试与构建命令并通过，严禁仅凭静态阅读宣布完成。
2. **Git 规范**：提交信息使用 Conventional Commits（`feat:` / `fix:` / `refactor:` / `docs:` / `chore:`）；严禁顺手格式化无关文件制造 diff 噪音。
3. **安全边界**：不得硬编码密钥或 Token；后端路径操作必须继续经由 `FileStore.SafePath` 校验防止目录穿越；禁止放宽 `ValidateUserID` 或题库键正则约束。
4. **文档同步**：接口、命令行参数或运行模式变更时，同步更新 `README.md` 与本文档，并确保通过 `markdownlint`。
