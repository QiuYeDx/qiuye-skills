# qiuye-skills

精心整理的 Agent Skills 仓库，用于沉淀可复用的工程能力、团队规范与领域知识。

## 设计目标

- 分层治理，避免技能散落和命名冲突
- 路径结构统一，保证可检索、可审阅、可演进
- 每个技能目录最小可用单元固定为 `SKILL.md + 辅助文档`
- 所有技能最终目录层级统一为：`.../.../skills/<xxx skill>/<SKILL.md 和其他资产>`
  如 `frontend/ui-ux/skills/.../SKILL.md`

## 目录约定

```text
qiuye-skills/
├── dev/                            # 维护资料：spec-driven-ai-coding、project-pitfall-guard、app-ui-walkthrough、live2d-production 的测试与验证，不随安装分发
├── common/dev/skills/
│   ├── spec-driven-ai-coding/
│   │   ├── SKILL.md
│   │   ├── README.md / VERSION / CHANGELOG.md
│   │   ├── agents/openai.yaml
│   │   ├── references/
│   │   │   ├── quality-gates.md
│   │   │   ├── frontend-quality.md
│   │   │   ├── backend-quality.md
│   │   │   ├── planning-guide.md
│   │   │   ├── workflow.md
│   │   │   ├── collaboration.md
│   │   │   ├── document-format.md
│   │   │   └── migration.md
│   │   ├── templates/
│   │   │   ├── discovery.md
│   │   │   ├── brd.md
│   │   │   ├── requirements.md
│   │   │   ├── design.md
│   │   │   ├── tasks.md
│   │   │   ├── handoff.md
│   │   │   ├── spike.md
│   │   │   ├── record.md
│   │   │   ├── change.md
│   │   │   └── manual-test-checklist.md
│   │   ├── scripts/
│   │   │   ├── init_spec.py
│   │   │   ├── check_spec.py
│   │   │   ├── render_overall.py
│   │   │   └── spec_core.py
│   │   └── examples/
│   ├── agent-tool-design/
│   │   ├── SKILL.md
│   │   ├── agents/openai.yaml
│   │   └── references/cases.md
│   └── project-pitfall-guard/
│       ├── SKILL.md
│       ├── agents/openai.yaml
│       ├── references/project-pitfall-guard-contract.md
│       └── scripts/bootstrap_project_pitfall_guard.py
├── creative/live2d/skills/
│   └── live2d-production/
│       ├── SKILL.md
│       ├── agents/openai.yaml
│       ├── cases/first-proof.md
│       ├── references/
│       └── scripts/
│           ├── check_model.py
│           ├── make_probe.py
│           └── review_sheet.py
└── frontend/ui-ux/skills/
    ├── qiuye-ui-quality/
    │   ├── SKILL.md
    │   ├── agents/openai.yaml
    │   ├── references/
    │   └── evals/scenarios.md
    ├── app-ui-walkthrough/
    │   ├── SKILL.md
    │   ├── agents/openai.yaml
    │   ├── references/
    │   │   ├── capture.md
    │   │   ├── lenses.md
    │   │   └── report.md
    │   └── scripts/shoot.mjs
    ├── qiuye-edge-gradient-mask/
    │   ├── SKILL.md
    │   └── agents/openai.yaml
    ├── qiuye-soft-text-backdrop/
    │   ├── SKILL.md
    │   ├── agents/openai.yaml
    │   └── references/implementation.md
    ├── frontend-pitfalls/
    │   ├── SKILL.md
    │   ├── agents/openai.yaml
    │   └── cases/
    │       ├── backdrop-filter-glass-blur.md
    │       ├── radix-scroll-area-layout.md
    │       ├── morph-shadow-handoff.md
    │       └── mouse-drag-scroll.md
    ├── qiuye-smooth-scroll/
    │   ├── SKILL.md
    │   ├── agents/openai.yaml
    │   ├── references/
    │   └── assets/
    ├── geometric-mask-transition/
    │   ├── SKILL.md
    │   ├── agents/openai.yaml
    │   └── references/
    │       ├── technique-selection.md
    │       ├── implementation-recipes.md
    │       ├── staggered-grid-transitions.md
    │       └── validation.md
    ├── qiuye-smooth-corners/
    │   ├── SKILL.md
    │   ├── agents/openai.yaml
    │   └── references/implementation-recipes.md
    └── motion-recipes/
        ├── SKILL.md
        ├── CONTRIBUTING.md
        ├── agents/openai.yaml
        ├── assets/
        │   ├── flow-transition.tsx
        │   ├── shared-surface.tsx
        │   ├── route-capture.ts
        │   └── route-transition.html
        ├── references/motion-feel.md
        └── cases/
            ├── layout-id-nav-switch.md
            ├── animate-presence-auto-height-popover.md
            ├── shared-element-orchestrated-view-switch.md
            ├── layout-dependency-isolate-indicator.md
            ├── measured-auto-height-content.md
            ├── list-presence-layout-reorder.md
            ├── container-transform-morph.md
            ├── pointer-layered-parallax.md
            ├── continuous-layout-transitions.md
            ├── material-fade-through-shared-axis.md
            ├── shared-surface-retargeting.md
            └── same-document-route-transition.md
```

## Skills 一览

### common/dev — 通用开发工作流

#### `spec-driven-ai-coding` — 分级 Spec 驱动的 AI Coding 工作流（v2.1.0）

按规模、风险和不确定性选择流程：S 轻量开发与验证；M 使用 `requirements / design / tasks` 与 `spec.json` 批次元数据；L 采用滚动规划，仅细化当前可交付增量。`common` 和多 Agent 并行按需采用，协作边界按实际写集协调。区分 bugfix 与需求变更，沿用明确授权自主执行。

内置需求与验收追踪、前端 / 后端质量门、真实验证证据和可恢复交接。任务状态以 `tasks.md` 为单一来源，总览自动生成。附 10 套模板与示例（回归测试与评估场景在仓库 `dev/spec-driven-ai-coding/`，不随安装分发）；`init_spec.py` 创建全新骨架，`check_spec.py` 按 draft / ready / done 检查结构、覆盖、批准及证据是否过期，`render_overall.py` 生成只读总览，`spec_core.py` 提供共用校验逻辑。脚本需要 Python 3.10+，不执行文档中的测试命令，也不能证明业务正确性。

替代原 `large-feature-ai-coding`；存量 v1 文档和旧格式（`*_final_design.md` / `*_execution_plan.md`）可继续沿用。v2 检查器仅支持含 `spec.json` 的新版格式，需要迁移时参见 [迁移说明](common/dev/skills/spec-driven-ai-coding/references/migration.md)。

v2.1 将前端设计与渲染审查接入 S/M/L：写 UI 前明确项目参照、布局、组件和状态，优先使用适用设计 Skill（如 `qiuye-ui-quality`），缺失时使用内置流程；初版后实际看图、操作、修复并复验，以最终代码证据收尾。沿用 v2 文档格式，不增加逐项设计审批；结构检查通过不等于视觉验收通过。

**适用请求：** 明确的 Spec 规划、实施、验证、需求与设计文档、可追踪任务规划、多会话交接、多 Agent 协作，或继续本 Skill 已管理的任务；不会仅因出现 feat / fix / bug / coding 而触发。

```bash
npx skills add https://github.com/qiuyedx/qiuye-skills.git --skill spec-driven-ai-coding
```

---

#### `agent-tool-design` — Agent 工具设计与审查

[开发与 Review 指南](common/dev/skills/agent-tool-design/SKILL.md)帮助划分模型和程序的职责。模型结合多轮语境判断意图、选择工具和目标、组织回复。程序核实身份与授权，精确执行动作并返回可验证的事实。

从用户原话追到实际投递，定位关键词拦截、上下文丢失、选错对象、重复执行和固定话术等问题。附[选图、多轮改口与主动通知案例](common/dev/skills/agent-tool-design/references/cases.md)，区分模型判断、程序校验和验证证据。

适用于开发、重构或只读审查带工具调用的 AI 助手、插件和对话功能。

```bash
npx skills add https://github.com/qiuyedx/qiuye-skills.git --skill agent-tool-design
```

---

#### `project-pitfall-guard` — 项目级踩坑防护

元技能（Meta-skill）：在当前项目中建立并维护项目级踩坑防护 Skill，将踩坑经验沉淀为可跨会话复用的项目记忆。按宿主生成 `<project>-pitfall-guard/`（Claude Code 放 `.claude/skills/`，Codex 等放 `.agents/skills/`，可用 `--skills-dir` 指定），含索引、详情文件与添加脚本；`--force` 只刷新脚本与说明，不覆盖已有记录。只在明确要求记录踩坑或同类问题反复出现时触发，不随普通编码任务启动。

**触发词：** 踩坑、避坑、pitfall、gotcha、lessons learned、repeated mistakes

```bash
npx skills add https://github.com/qiuyedx/qiuye-skills.git --skill project-pitfall-guard
```

---

### creative/live2d — Live2D 角色制作

#### `live2d-production` — 从人设到实机的角色制作与审美复核

[制作与 Review 指南](creative/live2d/skills/live2d-production/SKILL.md)适合从零定制 Live2D、迭代现有模型、检查转头和表情，以及验证 Cubism 交付物与 VTube Studio 适配。先确定角色特征、正面和高风险角度，沿着素材、遮挡、网格、关键形、物理与宿主逐项定位。附[角色小样示例](creative/live2d/skills/live2d-production/cases/first-proof.md)和[同帧审片方法](creative/live2d/skills/live2d-production/references/review.md)。

可用 Python 3.10+ 静态检查模型目录或 ZIP、生成九向测试动作。审片脚本使用 FFmpeg、ffprobe 和 Pillow。实际模型导出与渲染需相应的制作工具或播放器。[回归测试与项目副本同步](dev/live2d-production/README.md)单独维护。

```bash
npx skills add https://github.com/qiuyedx/qiuye-skills.git --skill live2d-production
```

---

### frontend/ui-ux — 前端 UI/UX

#### `qiuye-ui-quality` — UI 质量与自主验收

先确定项目视觉参照、组件变体与空间关系，再实现界面并通过真实渲染主动找问题、修复和复验。覆盖边距与圆角附近等距留白、信息密度、多行对齐、纵向高度预算、横向空间利用、分页、文件名、Tooltip 和组合交互状态；附失误原因、测量方法与行为评估场景。新增 [视觉边距与嵌套轮廓](frontend/ui-ux/skills/qiuye-ui-quality/references/visual-insets-and-contours.md) 专题：把“角上不匀、hover 贴边、图标离太远”等反馈转成内容/背景/热区/外壳的关系检查，包含矮控件圆角压缩与滚动末项验收，不预设固定像素或隐藏滚动条。首版写嵌套表面时就从最内层固定形状向外推半径，附转角空隙估算 `p + 0.41 × (r − (R − p))`，并识别由平台绘制、页面改不了的最外层轮廓（如 Windows 窗口圆角）。

通用 Skill 不规定品牌风格和固定像素值，项目视觉约定留在项目级 Skill；验证范围随改动影响调整，支持局部修复、页面重写与只读评审。评估场景不代表已经证明模型首轮通过率。

**适用请求：** UI/UX 实现与重写、界面打磨、视觉一致性、边距与密度优化、交付前自检、减少反复人工纠偏。

```bash
npx skills add https://github.com/qiuyedx/qiuye-skills.git --skill qiuye-ui-quality
```

---

#### `app-ui-walkthrough` — 应用走查

把整个运行中的应用逐页看一遍，交出有证据、排好先后的改进清单。流程是：列全页面与状态 → 批量截底图 → 逐张看图 → 实际操作 → 对照代码找出“支持却没有入口”的功能 → 逐条核实 → 分成“现在就不对 / 该有但没有 / 统一和精致”三组并给出分批建议。默认只看不改，报告写明没查到的范围。

附 [取证方法](frontend/ui-ux/skills/app-ui-walkthrough/references/capture.md)、[走查视角](frontend/ui-ux/skills/app-ui-walkthrough/references/lenses.md) 与 [报告写法](frontend/ui-ux/skills/app-ui-walkthrough/references/report.md)。`scripts/shoot.mjs` 用无头 Chrome 批量截图（Node 22+，无 npm 依赖）：支持页面 × 窗口 × 主题矩阵、真实点击与输入、红框标注、拼对照图；打不开、等不到、点不到时直接报失败，不留下废图，并提示页面报错、横向溢出和完全相同的截图。

与 `qiuye-ui-quality` 的分工：本 Skill 负责全面看一遍并排出先后，`qiuye-ui-quality` 负责把某个界面做好、修到位。

**适用请求：** 走查、逐页检查、体验评审、封版前检查、找缺少的信息或功能、梳理优化空间。

```bash
npx skills add https://github.com/qiuyedx/qiuye-skills.git --skill app-ui-walkthrough
```

---

#### `qiuye-soft-text-backdrop` — 自然文字阴影与渐隐衬底

从 QiuVision 首页 Hero 与关于页提取的文字可读性方案：柔和字影保护文字轮廓，背景同色的局部渐隐衬底减弱视觉干扰。包含无依赖 CSS 模板、两处真实参数、主题与图片场景适配、层级替代方案、响应式调参与视觉验收。

**触发词：** 文字背后的自然阴影、文字与背景分离、柔和文字衬底、Hero 文案可读性、soft text shadow、text backdrop、scrim

```bash
npx skills add https://github.com/qiuyedx/qiuye-skills.git --skill qiuye-soft-text-backdrop
```

---

#### `qiuye-edge-gradient-mask` — 边缘渐变淡出遮罩

为可滚动区域、视口、卡片等元素添加边缘渐变淡出遮罩（soft fade），提供 5 套开箱即用模板，覆盖页面固定边缘、滚动感知显隐（overlay 或直接给滚动容器加 mask）、水平无限滚动、装饰性渐变、图案边缘淡出等场景。

**触发词：** edge fade、gradient mask、scroll fade、soft edge、overflow fade、mask-image gradient

```bash
npx skills add https://github.com/qiuyedx/qiuye-skills.git --skill qiuye-edge-gradient-mask
```

---

#### `qiuye-smooth-scroll` — 全局平滑滚动与兼容接入

为 Windows 离散滚轮和滚动驱动动画接入连续的真实页面滚动。优先复用已有引擎，提供 Lenis 控制器、可选原生 API 交接与基础 CSS 模板，覆盖 Motion hooks、sticky、嵌套滚动、弹窗锁定、路由恢复、按需 RAF 和 reduced motion；附 React / Next.js 适配说明与浏览器验收清单。

模板默认在 iOS/iPadOS 跳过整个控制器，保留原生触摸滚动，并提供 `disableOnIOS: false` 覆盖选项；说明 `syncTouch: false` 与不安装触摸监听的区别，以及真机对比的验收边界。

**触发词：** 全局平滑滚动、滚轮逐格跳动、平滑滚动兼容、smooth scrolling、Lenis、scroll-driven animation jitter

```bash
npx skills add https://github.com/qiuyedx/qiuye-skills.git --skill qiuye-smooth-scroll
```

---

#### `geometric-mask-transition` — 几何遮罩与揭幕过渡

面向生产实现的几何遮罩 / 揭幕转场工作流。先明确 source、target、形状内外关系和 DOM 提交点，再在 transform cover、clip-path、CSS alpha mask、View Transition API、SVG 与 Canvas/WebGL 中正确选型；同时覆盖任意原点半径计算、首尾帧、并发取消、resize、reduced motion、浏览器回退和逐帧视觉验收。

**触发词：** reveal transition、geometric mask、clip-path reveal、radial wipe、tile/grid/mosaic reveal、matrix transition、source exit、几何遮罩、揭幕、遮罩过渡、圆形揭幕、矩阵转场、网格揭示、源视图退场

```bash
npx skills add https://github.com/qiuyedx/qiuye-skills.git --skill geometric-mask-transition
```

---

#### `frontend-pitfalls` — 前端避坑 Case 集合

沉淀真实项目中容易被 AI Agent 或开发者误用的 UI/CSS/交互实现坑位，给出稳定结构、排查顺序、推荐模板与验收清单。当前包含 4 个 case：

| Case | 文件 | 覆盖主题 |
|---|---|---|
| backdrop-filter 背景模糊与玻璃态浮层 | `cases/backdrop-filter-glass-blur.md` | backdrop-blur、glassmorphism、移动端菜单模糊、Safari 兼容、退出动画故障 |
| Radix / shadcn ScrollArea 的定位、尺寸与内容宽度 | `cases/radix-scroll-area-layout.md` | 内联定位覆盖、`display: table` 横向撑宽、Viewport overflow 覆盖、滚动条挤占宽度导致重排 |
| 容器变形过渡中的阴影交接 | `cases/morph-shadow-handoff.md` | 展开 / 收起时阴影突变、共享静止阴影、`--lift` 变量驱动悬浮阴影、WAAPI `opacity` 过期帧 |
| 横向滚动行的鼠标拖拽滚动 | `cases/mouse-drag-scroll.md` | 仅鼠标拖拽、阈值后再捕获指针、拦截拖后 click、暂停与恢复 `scroll-snap`、惯性吸附落点、禁用文本选择与图片拖拽 |

**触发词：** 前端避坑、backdrop-filter、玻璃态、毛玻璃、Safari 模糊、移动端菜单模糊、透明导航栏、ScrollArea 滚不动、滚动条挤占宽度、收起时阴影跳变、鼠标拖拽滚动、拖拽后误触发点击

```bash
npx skills add https://github.com/qiuyedx/qiuye-skills.git --skill frontend-pitfalls
```

---

#### `qiuye-smooth-corners` — 平滑圆角实现指南

面向前端项目实现 Figma / iOS 风格平滑圆角，优先使用 QiuYe UI 的 shadcn registry 组件，并提供 `@qiuyedx/smooth-corners` npm 包、无依赖内联 helper 与尺寸感知 observer 方案。

全应用推广时可用纯 CSS 的 Tailwind `rounded-smooth-*` 工具类：固定 smoothing 下补偿倍数与 `superellipse(K)` 都是常数，输出与组件一致。附 tailwind-merge 冲突配置、小尺寸元素降档、`rounded-[inherit]` 子元素继承 `corner-shape` 等注意事项。嵌套圆角从最内层的胶囊 / 圆形按钮向外推半径（外 = 内 + 内缩量），所有层用同一 smoothing；最外层由平台决定（如桌面窗口边框）时，要么反推内层，要么自绘外壳。

**触发词：** smooth corners、corner smoothing、continuous corners、squircle、superellipse、平滑圆角、圆角平滑、超椭圆圆角、连续圆角

```bash
npx skills add https://github.com/qiuyedx/qiuye-skills.git --skill qiuye-smooth-corners
```

---

#### `motion-recipes` — Motion 动效案例集

经过验证的 Motion (framer-motion) 动效实现方案与最佳实践，每个 case 包含完整模板代码、常见坑位修复与验收清单。当前包含 12 个 case，另附一份与场景无关的[手感准则](frontend/ui-ux/skills/motion-recipes/references/motion-feel.md)（入场、退场、切换、形变、打断、收尾与验证方法），可单独用于打磨已有动效：

| Case | 文件 | 覆盖主题 |
|---|---|---|
| layoutId 导航切换 + 内容过渡 | `cases/layout-id-nav-switch.md` | Nav/Tabs 活跃态滑动、方向感知内容过渡、z-index 遮挡修复 |
| AnimatePresence + Popover auto-height | `cases/animate-presence-auto-height-popover.md` | popLayout、动态内容高度突变修复 |
| 共享元素迁移 + 辅助内容编排 | `cases/shared-element-orchestrated-view-switch.md` | Header 模式切换、卫星内容编排、暗色模式文字伪影 |
| layoutDependency 隔离无关布局变化 | `cases/layout-dependency-isolate-indicator.md` | 祖先重排时避免未交互 indicator 上下漂移 |
| 测量式 auto-height | `cases/measured-auto-height-content.md` | useMeasure / ResizeObserver、同一内容树 auto → auto 平滑过渡 |
| 列表增删、Presence 与位置重排 | `cases/list-presence-layout-reorder.md` | AnimatePresence、popLayout、Flex/Grid 批量增删、退出快照与平滑重排 |
| 容器变形过渡（Container Transform） | `cases/container-transform-morph.md` | 触发器原地扩展成面板、卡片飞向视口中央变浮层、图标长成全屏应用、共享元素优先、拖动关闭、占位 + 视觉克隆、遮罩与焦点管理、逐帧验证 |
| 鼠标驱动的分层 2.5D 视差 | `cases/pointer-layered-parallax.md` | 稳定感应区域、SVG / 图片分层、共享弹簧坐标、轻微倾斜、退出归位与减少动态效果 |
| 连续布局过渡（Flow-aware content transitions） | `cases/continuous-layout-transitions.md` | 内容淡入淡出、真实占位伸缩、兄弟连续让位、间距与退出保留、嵌套协调；附 React + Motion 模板 |
| Material 内容切换：淡出穿过与共享轴 | `cases/material-fade-through-shared-axis.md` | Fade Through、Shared Axis X / Y / Z、按内容关系选模式、共有元素常驻、叠放 + sync、连点与中途反向 |
| 共享浮层换目标 | `cases/shared-surface-retargeting.md` | 多个目标共用一个浮层、滑动变形、节奏插值、按帧采样速度、边缘渐隐；附 React + Motion 模板 |
| 同文档跨页转场与新页首击 | [cases/same-document-route-transition.md](frontend/ui-ux/skills/motion-recipes/cases/same-document-route-transition.md) | View Transitions、Next.js App Router、文字交接、首击和历史位置，附 TypeScript 模板与[离线实验](frontend/ui-ux/skills/motion-recipes/assets/route-transition.html) |

**触发词：** motion、framer-motion、layoutId、AnimatePresence、nav 切换动效、dynamic height、useMeasure、ResizeObserver、spring animation、列表增删、列表重排、popLayout、退出快照、container transform、容器变形、卡片展开、居中浮层、鼠标视差、分层视差、2.5D、pointer parallax、layered parallax、card tilt、连续布局过渡、内容撑开空间、相邻元素连续让位、flow-aware content transitions、共享浮层、同文档跨页转场、View Transitions、动效生硬、不跟手、打断停顿、动效案例

```bash
npx skills add https://github.com/qiuyedx/qiuye-skills.git --skill motion-recipes
```

---

## Skills 安装指引

### 安装全部 Skills

```bash
npx skills add https://github.com/qiuyedx/qiuye-skills.git
```

### 安装特定子路径下的 Skills

```bash
# 安装 frontend/ui-ux 下的所有 skills
npx skills add https://github.com/qiuyedx/qiuye-skills/tree/main/frontend/ui-ux/skills

# 安装 common/dev 下的所有 skills
npx skills add https://github.com/qiuyedx/qiuye-skills/tree/main/common/dev/skills
```

### 查看可用 Skills 列表

```bash
npx skills add https://github.com/qiuyedx/qiuye-skills.git --list
```

### 安装指定某个 Skill

`skill-name` 为 `SKILL.md` 头部 `name` 字段，在仓库中全局唯一：

```bash
npx skills add https://github.com/qiuyedx/qiuye-skills.git --skill <skill-name>
```

## 维护建议

- 新增技能时优先保证命名清晰、场景明确
- `SKILL.md` 应提供最小可运行示例与边界说明
- 辅助文档建议按 `references`、`cases`、`scripts` 拆分，便于检索与维护
- 含多个 case 的技能（如 `motion-recipes`、`frontend-pitfalls`）遵循索引 + `cases/` 详情文件模式
- 技能目录名与 `SKILL.md` 的 `name` 保持一致
- `description` 只写“做什么 + 何时用 + 不用于什么”，控制在 1024 字符以内；口语化触发短语放进正文的场景匹配表，不在 description 中堆叠
- 测试、评估、发布记录等维护资料不放进技能目录，避免随安装分发

## 其他目录

- `docs/开发设计文档/`：技能的设计文档、执行计划与审查 / 修复记录，不参与安装
- `dev/`：技能的回归测试、评估场景与验证日志（`spec-driven-ai-coding`、`project-pitfall-guard`、`app-ui-walkthrough`、`live2d-production`），不含 `SKILL.md`，不参与安装
