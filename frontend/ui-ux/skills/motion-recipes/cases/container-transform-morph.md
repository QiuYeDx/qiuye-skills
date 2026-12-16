# Case 7: 容器变形过渡（Container Transform）：原地扩展、卡片飞向视口中央与图标长成应用

## 目标

实现"点击一个小元素，它平滑变形为一个更大的面板 / 浮层"的容器变形过渡（Container Transform，亦称 shared element transition / hero animation / morphing dialog）。

覆盖三种拓扑：

- **策略 A（原地扩展）**：面板锚定在触发器位置，同一个容器节点 animate 宽高（例：筛选按钮 → 筛选面板）
- **策略 B（矩形迁移）**：卡片飞向视口中央成为模态浮层，占位 + 视觉克隆 animate 矩形（例：列表卡片 → 居中详情浮层 + 遮罩阴影）
- **策略 C（启动式缩放）**：图标 / 缩略图长成铺满屏幕或容器的应用页，关闭时缩回原图标；源元素常在会移动、缩放的容器里（例：Apple Watch 蜂窝图标 → 应用、桌面图标 → 全屏 App、相册缩略图 → 全屏查看）

三种拓扑共用一条内容规则：**两端都有的元素优先共享（连续迁移），只有一端才有的内容才淡入淡出**（见原则 5）。

---

## 适用场景

典型需求表述：

- 「点击筛选按钮，让它原地展开成一个筛选面板」
- 「点击卡片后，卡片放大 / 飞到屏幕中央变成详情浮层，背景加遮罩」
- 「按钮变成搜索框 / 输入区，要有变形的连续感」
- 「FAB 点击后变成对话框」
- 「图片点击后放大到居中灯箱」
- 「卡片和详情共用标题 / 徽章，过渡时要跟着飞」
- 「点击 App 图标放大成全屏页面，关闭时缩回图标」「iOS / watchOS 打开应用的动画」
- 「同一个图标在过渡里先淡出、再有一份淡入，不连贯」「关闭时只看到底色，落地后图标才突然出现」
- 「详情浮层按住往下拖能关闭，背后的列表露出来」「下拉关闭弹回途中再按住会跳」

典型 UI：筛选面板、搜索框展开、内联编辑、卡片详情浮层、图片灯箱、FAB → Dialog、通知项 → 通知中心、启动器图标 → 应用、缩略图 → 全屏查看。

**策略选型判据**：展开后的表面还"属于"触发器附近吗？属于 → 策略 A；要成为全局模态 → 策略 B；源是一个图标式的小表面（圆形 / 圆角方块、内容就是一个字形或封面），要长成铺满屏幕 / 容器的页面，且背景同时放大让位 → 策略 C。

---

## 核心设计原则

### 1. 容器几何用数值驱动，不要给整个容器套 `layoutId`

`layoutId` 的 FLIP 投影基于 `transform: scale()`，容器大幅变形时嵌套内容（多行文字、网格、边框）会拉伸失真；居中终点还需要视口计算与 clamp，自动 FLIP 给不了控制权。正确分工：

- 容器本身：显式 `animate={{ width, height }}`（策略 A）或 `animate={{ top, left, width, height }}`（策略 B），spring `bounce: 0`
- 容器内的小元素（标题、徽章、序号）：用 `layoutId` 迁移（见原则 5）

数值驱动每帧触发 reflow，但换来文字自然换行、圆角边框全程稳定，单个浮层的成本可接受。

### 2. 策略 B 必须占位与视觉分离

留在文档流里的元素和被动画的元素不是同一个：

- **占位层**：真实 `button`，`opacity-0` 留在网格里 —— 保住布局（起飞后网格不塌陷）、点击目标、`aria-expanded/aria-controls`、焦点还原锚点
- **视觉层**：`absolute` 定位的克隆，非激活时精确覆盖占位按钮（测量矩形），激活时矩形换成居中浮层矩形

```tsx
const visualRect = active && expandedRect ? expandedRect : itemRects.get(item.id);

<motion.div
  className="absolute"
  style={{ zIndex: active ? 65 : 10 }}
  initial={false}
  animate={visualRect}
  transition={{ type: "spring", duration: 0.48, bounce: 0 }}
>
```

同一个节点、同一条 spring，起飞 / 降落只是目标矩形的切换。

### 3. 所有矩形换算到同一坐标系，且维护要完整

视觉克隆相对列表容器（`relative` 祖先）定位，`getBoundingClientRect()` 结果和视口计算的终点矩形都要减去列表容器的视口位置：

```tsx
const expandedRect = {
  top: viewportRect.top - listRect.top,
  left: viewportRect.left - listRect.left,
  width: viewportRect.width,
  height: viewportRect.height,
};
```

维护清单：

- `ResizeObserver` 观察列表 + `resize` / capture 阶段 `scroll` 监听（滚动不改尺寸，ResizeObserver 不触发）
- 触发按钮 `onPointerDown={(e) => e.preventDefault()}`：阻止点击聚焦引发的浏览器自动微滚动
- 渲染期直接读一次 live rect 兜底：`listRef.current?.getBoundingClientRect() ?? cachedRect`

### 4. 用四相位状态机，不要只用 boolean

```tsx
type OverlayPhase = "closed" | "opening" | "open" | "closing";
```

- `opening`：容器飞行；卡片非共享内容淡出；详情辅助内容延迟淡入；遮罩 delay 0.12s 淡入；定时器（约 520ms）转 `open`
- `open`：详情可交互；背景滚动锁定
- `closing`：**关闭那一刻重测触发器矩形**作为返回目标（resize / 布局可能已变化）；详情内容立即淡出；遮罩 0.18s 快速退场；定时器（约 600ms）转 `closed`
- `closed`：卸载遮罩与详情；`trigger.focus({ preventScroll: true })` 还原焦点

策略 A 用 `isOpen + isInteractive` 两个状态即可，`isInteractive` 在开 / 关时都先置 false，`onAnimationComplete` 后恢复。

### 5. 内容三分法：共享优先，其余错峰

**先盘点再动手**：列出起点与终点两种状态里各有哪些元素，按「身份」配对——同一个标题、同一个图标字形、同一张封面、同一个头像 / 徽章 / 序号，即使尺寸、位置、字号不同，也是同一个元素。配对成功的一律**共享（连续迁移）**；只有一端才有的内容才淡入淡出。不要因为「终点里也画了一份」就让起点那份淡出、终点那份淡入：两份同时半透明时用户看到的是「替换」而不是「变形」，这正是过渡不连贯的主要来源。

1. **共享元素**：两端都有的元素，位置与尺寸连续迁移，全程不透明（若两端颜色 / 字重不同，只对这一个元素做局部插值，不要整体淡切）。实现方式按场景选：
   - **`layoutId`**（策略 A / B 的标题、徽章、序号等文本或小元素）：`LayoutGroup` 作用域 + `layoutCrossfade={false}`（避免双份重影），transition 与容器同参数。
   - **由进度值派生几何**（策略 C，或容器几何本身由逐帧样式 / 进度驱动时）：共享元素的起点矩形取自源元素，终点矩形取自终点布局中的**隐形占位**，按同一个进度插值中心与尺寸。SVG 字形、带描边或圆角的元素直接改 `width / height`，不要用 `scale` 投影——`layoutId` 的 FLIP 以 `transform: scale` 实现，描边与圆角会被一起缩放；父级几何若是逐帧写样式而非 layout 动画，子元素的投影还要额外与父级尺寸变化对齐。见策略 C 模板。
   - 终点占位要在**终点尺寸的布局**里测量（内容区固定为终点尺寸并居中，由外壳裁切）。在起点的小尺寸下测，文字会换行，量出的位置偏差可达数像素；飞行中文字也不应随外壳宽度反复换行。
2. **旧内容**（只在起点存在的部分，如卡片描述）：opening 时淡出 0.18–0.2s，closing 时恢复不透明等克隆落地
3. **新内容**（只在终点存在的"卫星内容"，如详情数据、按钮、应用名称）：从 `opacity: 0` 起步，容器基本就位后淡入；closing 时立即淡出。需要方向感时可附加小幅位移（见策略 A 的可选增强），不默认要求所有内容都移动。

关闭回程的共享元素处理：
- `layoutId`：详情侧**注销 `layoutId`**（渲染普通元素 + `invisible` 占位保尺寸），同名 `layoutId` 接力棒交回卡片侧，Motion 自动迁回，无需手写回程。
- 进度派生：进度倒放即回程，共享元素自然回到源位置；落地帧与源元素逐像素一致后再换回源元素。

### 6. 环境层：遮罩 portal + 阴影交接 + z-index 阶梯

- 遮罩 `createPortal` 到 `document.body`，避免被祖先 `overflow` / 层叠上下文裁剪
- `backdrop-filter` 不直接交给 Motion，动画一个 CSS 变量再让 `backdropFilter` 引用它（兼容性更稳）
- 阴影放在视觉克隆自身的 `box-shadow` 上：第一层是与卡片共用的静止阴影变量，第二层悬浮阴影的透明度乘以 `--lift`（0 → 1 → 0）。`--lift` 用比几何更短的 tween，收起时先于落地归零。**不要**另建一层 `blur` 柔影 div 再用 `opacity` 淡出：WAAPI 的过期帧会让它在卸载前后闪一下，落地时阴影也会跳变。完整说明与模板见 [frontend-pitfalls Case 3：容器变形过渡中的阴影交接](../../frontend-pitfalls/cases/morph-shadow-handoff.md)
- z-index 阶梯：非激活卡片 10 < 遮罩 60 < 激活浮层 65；定位锚加 `isolate`

---

## 推荐实现模板

### 策略 A：原地扩展（单容器变形）

```tsx
const SPRING = { type: "spring" as const, duration: 0.4, bounce: 0 };
const CONTENT_EASE = [0.23, 1, 0.32, 1] as const;

// 测量：两个源
// - triggerMeasureRef: invisible 的触发器内容副本（内容变化时宽度会变）
// - panelContentRef: 面板内容本体（内部展开时高度会变）
// 两者都挂同一个 ResizeObserver，写入 triggerWidth / panelSize

<div className="relative isolate" style={{ height: 28 }}>
  <div ref={triggerMeasureRef} aria-hidden="true"
    className="invisible pointer-events-none flex h-7 w-max items-center px-2.5">
    {triggerContent}
  </div>

  <motion.div
    className="absolute top-0 right-0 isolate overflow-hidden rounded-lg border bg-popover"
    initial={false}
    animate={{
      width: isOpen ? panelSize.width || triggerWidth : triggerWidth,
      height: isOpen ? panelSize.height || 28 : 28,
    }}
    transition={shouldReduceMotion ? { duration: 0 } : SPRING}
    onAnimationComplete={() => { if (isOpen) setIsInteractive(true); }}
  >
    {/* 收起态：真实卸载，保证可聚焦可点击 */}
    <AnimatePresence initial={false}>
      {!isOpen && (
        <motion.button key="trigger" onClick={openPanel}
          className="morph-trigger absolute top-0 right-0 flex h-7 items-center bg-transparent px-2.5"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: 0.14, delay: 0.24, ease: CONTENT_EASE } }}
          exit={{ opacity: 0, transition: { duration: 0.1 } }}>
          {triggerContent}
        </motion.button>
      )}
    </AnimatePresence>

    {/* 展开态：常驻挂载，只切 opacity + inert（面板内部状态不丢失） */}
    <motion.div ref={panelContentRef}
      className="morph-panel-content absolute top-0 right-0 w-[min(48rem,calc(100vw-2rem))]"
      initial={false}
      animate={{ opacity: isOpen ? 1 : 0 }}
      transition={{
        duration: isOpen ? 0.22 : 0.28,
        delay: isOpen ? 0.08 : 0,
        ease: CONTENT_EASE,
      }}
      inert={!isInteractive} // React 19 才把 boolean inert 传给 DOM；React 18 需写 inert={isInteractive ? undefined : ""}
      aria-hidden={!isInteractive}>
      {panelContent}
    </motion.div>
  </motion.div>
</div>
```

时序规律：容器先行（t=0 spring），新内容 delay 0.08s 淡入，旧内容立即淡出；关闭反向（面板内容立即淡出，触发器 delay 0.24s 出现）。

#### 可选增强：沿变形方向轻移交接

当外壳的扩展方向明确，而两组内容原地交叉淡入淡出显得静止、像在替换两张图层时，可以让内容沿同一方向轻移，让用户更容易感知两个状态的承接。纯淡入淡出本身是有效方案；若现有节奏已经自然，或外壳 / 共享元素的运动已经足够明显，就保留原效果。不要为了统一而批量添加位移。

**已验证的取舍**：QiuVision 右下角“跳转时间”导航加入方向位移后，用户认为衔接更舒适；同页筛选按钮与面板保留原有效果也自然。因此这是逐个组件评估的增强手法，不是容器变形的必选规则。

以右下角固定、向左上展开的时间导航为例：

| 内容层 | 展开 | 收起 |
|---|---|---|
| 触发器内容 | 从 `(0, 0)` 向左上 `(-4, -6)` px 轻移并淡出 | 从左上回到 `(0, 0)` 并淡入 |
| 面板内容 | 从右下 `(6, 10)` px 回到 `(0, 0)` 并淡入 | 向右下 `(6, 10)` px 轻移并淡出 |

两组内容在展开时都朝左上运动，收起时都朝右下返回；偏移相对各自最终布局计算，无需让文字横跨整个面板。其他锚点应按实际扩展方向调整正负号与轴向，不照搬左上方向。位置变化本身没有明确方向时，可只保留 opacity。

这次实例的时序可作为调试起点，并非通用标准：

| 动画 | 时长 | 延迟 |
|---|---|---|
| 外壳宽高 | `0.36s` spring，`bounce: 0` | 无 |
| 触发器淡出 / 淡入 | `0.12s` / `0.18s` | 无 / `0.10s` |
| 面板淡入 / 淡出 | `0.22s` / `0.14s` | `0.06s` / 无 |

内容的 `x`、`y` 与 opacity 使用同一缓动 `[0.22, 1, 0.36, 1]`。先让旧内容让位，再让新内容接入；用少量错峰避免两组文字抢占注意力，也不要延迟到容器已停稳才开始移动。

实现时由 Motion 控制内容层的 `x/y`，不改变外壳背景、描边或布局尺寸。上面的实例让两组内容常驻挂载，以 `initial={false}` 和状态目标反向播放，保留 `inert` 与焦点管理；沿用 `AnimatePresence` 卸载触发器的实现时，要同时为 `initial/animate/exit` 设置对应位置，避免重挂载时从错误方向跳入。`useReducedMotion` 下位移、时长和延迟都归零。

只在对比后观感有改善时采用。验收时检查双向过渡、快速反向操作、首屏无意外入场，以及文字在裁剪边缘是否过早露出或被切断；若增加漂浮感、重叠或拖沓感，先减小位移 / 调整错峰，必要时恢复纯淡入淡出。

### 策略 B：矩形迁移（占位 + 克隆飞行）

```css
/* 克隆在静止态就是卡片外观，因此阴影只写在克隆上：
   第一层为卡片静止阴影，第二层为受 --lift 控制的悬浮阴影。
   CardVisual / DetailVisual 内部不要再写阴影，否则会叠出两层。 */
.morph-sheet {
  --rest-shadow: 0 4px 20px -12px color-mix(in oklab, var(--foreground) 14%, transparent);
  --lift: 0;
  box-shadow:
    var(--rest-shadow),
    0 40px 100px -40px rgb(0 0 0 / calc(0.5 * var(--lift)));
}
```

```tsx
const CARD_TRANSITION = { type: "spring" as const, duration: 0.48, bounce: 0 };
const LIFT_EASE = [0.22, 1, 0.36, 1] as const;

// 终点矩形：居中 + 安全边距 + 尺寸 clamp + 内容高度感知
function readCenteredPanelRect(contentHeight = 0) {
  const isMobile = window.innerWidth < 640;
  const inset = isMobile ? 12 : 16;
  const width = isMobile
    ? window.innerWidth - inset * 2
    : Math.min(640, window.innerWidth - inset * 2);
  const maxHeight = window.innerHeight - inset * 2;
  const height = Math.min(maxHeight, Math.max(isMobile ? 320 : 360, contentHeight));
  return {
    top: inset + Math.max(0, (maxHeight - height) / 2),
    left: Math.max(inset, (window.innerWidth - width) / 2),
    width,
    height,
  };
}

<LayoutGroup id={panelId}>
  <ol ref={listRef} className="relative grid gap-4 lg:grid-cols-2">
    {items.map((item, index) => {
      const active = item.id === activeId;
      const visualRect = active && expandedRect ? expandedRect : itemRects.get(item.id);
      return (
        <li key={item.id} className="h-full min-w-0">
          {/* ① 占位层：真实按钮，opacity-0 */}
          <button type="button"
            aria-controls={panelId} aria-expanded={active}
            onPointerDown={(e) => e.preventDefault()}
            onClick={(e) => onSelect(item.id, e.currentTarget)}
            className="w-full opacity-0 focus-visible:outline-none">
            <CardContent item={item} index={index} />
          </button>

          {visualRect ? (
            /* ② 视觉层：被动画的克隆；阴影在自身 box-shadow 上，由 --lift 交接 */
            <motion.div
              className={cn("morph-sheet absolute rounded-2xl", active ? "pointer-events-auto" : "pointer-events-none")}
              style={{ zIndex: active ? 65 : 10 }}
              initial={false}
              animate={{
                ...visualRect,
                "--lift": active && overlayPhase && overlayPhase !== "closing" ? 1 : 0,
              }}
              transition={
                shouldReduceMotion
                  ? { duration: 0 }
                  : {
                      ...CARD_TRANSITION,
                      // 独立且更短的 tween：收起时先于几何落地归零，卡片静止阴影无缝接手
                      "--lift": { duration: overlayPhase === "closing" ? 0.32 : 0.45, ease: LIFT_EASE },
                    }
              }>
              <CardVisual item={item} index={index}
                fadeBody={Boolean(active && overlayPhase && overlayPhase !== "closing")} />
              {active && overlayPhase ? (
                <DetailVisual item={item} index={index} phase={overlayPhase}
                  onClose={closeDetails} onContentHeightChange={setContentHeight} />
              ) : null}
            </motion.div>
          ) : null}
        </li>
      );
    })}
  </ol>
</LayoutGroup>

{/* ③ 遮罩层：portal 到 body，CSS 变量动画 backdrop-filter */}
{overlayMounted && createPortal(
  <motion.div aria-hidden="true"
    className="fixed inset-0 bg-black/40"
    style={{
      zIndex: 60,
      ["--scrim-bf" as string]: "blur(0px)",
      backdropFilter: "var(--scrim-bf)",
      WebkitBackdropFilter: "var(--scrim-bf)",
    }}
    onClick={() => closeDetails(false)}
    initial={{ opacity: 0, ["--scrim-bf" as string]: "blur(0px)" }}
    animate={{
      opacity: phase === "closing" ? 0 : 1,
      ["--scrim-bf" as string]: phase === "closing" ? "blur(0px)" : "blur(6px)",
      transition: {
        duration: phase === "closing" ? 0.18 : 0.32,
        delay: phase === "closing" ? 0 : 0.12,
      },
    }} />,
  document.body,
)}
```

共享元素（卡片视觉与详情视觉里各渲染一份）：

```tsx
<motion.h3
  layoutId={`${prefix}-title`}
  layoutCrossfade={false}
  transition={CARD_TRANSITION}
  className="mt-2 text-lg font-semibold"
>
  {item.title}
</motion.h3>
```

### 策略 C：启动式缩放（图标长成应用）

图标 / 缩略图长成铺满屏幕（或容器）的页面，背景同时以图标为中心放大淡出；关闭时倒放落回图标。与策略 B 相比：源元素常在会移动、缩放的容器里（蜂窝、桌面网格），共享的是图标自己的视觉（底色、字形），终点是铺满而不是居中卡片。

核心做法：

1. **全程只有一个元素在变形**：从打开开始到关闭落地，源图标一直隐藏（`visibility: hidden`），不只是飞行期间；否则背景放大时源图标也在动，中途能看到两个形状。
2. **浮层画的就是源图标**：同一套底色、高光与字形比例（如字形占图标直径的 46%）。落地帧浮层与源图标逐像素一致，同一帧卸载浮层、显示源图标，切换不可见。
3. **一个进度值驱动全部**：`progress`（0 = 图标，1 = 应用）用临界阻尼弹簧动画；浮层矩形、圆角、共享字形、新内容透明度、背景放大都由它派生。开合天然互为镜像，中途点击直接从当前进度反向；不需要相位定时器，用 `animate(...).then()` 加运行编号在落地后卸载。
4. **形状先保持图标的形状**：圆形图标按像素线性插值圆角，飞行中段是「圆角方块」，看起来像另一个元素。圆角取 `mix(短边 / 2, 终点圆角, p²)`：前段保持圆形 / 胶囊，接近铺满时才收成屏幕圆角。
5. **共享字形连续迁移**：字形从图标中心（起点尺寸 = 图标直径 × 比例）移动、缩放到应用内容中的位置（终点由隐形占位测量），全程不透明；只有应用名称、操作等新内容按进度区间淡入。
6. **起点矩形避开按压反馈**：按下时缩小（`scale(0.9)`）的元素在 click 时还没恢复，量出来偏小，落地后会「跳大」一下。测量不含按压缩放的定位元素，或在按压恢复后再测。
7. **背景放大**：背景容器以图标中心为 `transform-origin`，`scale: 1 + 1.4p`、`opacity: 1 - smoothstep(0, 0.7, p)`，与浮层同进度。

```tsx
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
const SPRING = { type: "spring" as const, duration: 0.5, bounce: 0 };
const CONTENT_FADE = [0.5, 0.85] as const; // 只作用于非共享内容
const ICON_GLYPH_RATIO = 0.46; // 与源图标的字形比例一致
const APP_GLYPH_SIZE = 56; // 终点字形尺寸（与占位一致）

// 宿主：持有进度、隐藏源图标、驱动背景放大
const progress = useMotionValue(0);
const runRef = useRef(0);
function open(item: Item, iconEl: HTMLElement /* 不含按压缩放的定位元素 */) {
  const screen = screenRef.current!.getBoundingClientRect();
  const r = iconEl.getBoundingClientRect();
  setHiddenId(item.id);
  setLaunch({ item, rect: { left: r.left - screen.left, top: r.top - screen.top, size: r.width },
    screen: { width: screen.width, height: screen.height } });
  runRef.current++;
  animate(progress, 1, SPRING);
}
function close() {
  const run = ++runRef.current;
  animate(progress, 0, SPRING).then(() => {
    if (runRef.current !== run) return; // 中途又被打开
    setLaunch(null);
    setHiddenId(null); // 与浮层卸载同一帧换回源图标
  });
}
const zoomScale = useTransform(progress, (p) => 1 + 1.4 * p);
const zoomOpacity = useTransform(progress, (p) => 1 - smoothstep(0, 0.7, p));
// <motion.div style={{ transformOrigin: iconCenter, scale: zoomScale, opacity: zoomOpacity }}>{grid}</motion.div>
// grid 中：renderIcon(item, { hidden: item.id === hiddenId })

// 浮层：同一个元素从图标长成应用
function LaunchOverlay({ launch, progress, radius, onClose }: Props) {
  const { rect, screen, item } = launch;
  const slotRef = useRef<HTMLSpanElement>(null);
  const slot = useRef({ x: 0, y: 0 }); // 终点字形中心相对浮层中心的偏移
  useLayoutEffect(() => {
    const el = slotRef.current!;
    const box = el.offsetParent as HTMLElement; // 固定为终点尺寸的内容区
    slot.current = {
      x: el.offsetLeft + el.offsetWidth / 2 - box.clientWidth / 2,
      y: el.offsetTop + el.offsetHeight / 2 - box.clientHeight / 2,
    };
  }, []);
  const box = (p: number) => ({
    left: mix(rect.left, 0, p), top: mix(rect.top, 0, p),
    width: mix(rect.size, screen.width, p), height: mix(rect.size, screen.height, p),
  });
  const glyph = (p: number) => {
    const { width: w, height: h } = box(p);
    const size = mix(rect.size * ICON_GLYPH_RATIO, APP_GLYPH_SIZE, p);
    return { size, left: w / 2 + slot.current.x * p - size / 2, top: h / 2 + slot.current.y * p - size / 2 };
  };
  const style = {
    left: useTransform(progress, (p) => box(p).left),
    top: useTransform(progress, (p) => box(p).top),
    width: useTransform(progress, (p) => box(p).width),
    height: useTransform(progress, (p) => box(p).height),
    borderRadius: useTransform(progress, (p) => {
      const { width: w, height: h } = box(p);
      return mix(Math.min(w, h) / 2, radius, p * p); // 前段保持圆形
    }),
  };
  const glyphStyle = {
    left: useTransform(progress, (p) => glyph(p).left),
    top: useTransform(progress, (p) => glyph(p).top),
    width: useTransform(progress, (p) => glyph(p).size),
    height: useTransform(progress, (p) => glyph(p).size),
  };
  const contentOpacity = useTransform(progress, (p) => smoothstep(...CONTENT_FADE, p));

  return (
    // iconBackground：与源图标完全相同的底色 / 高光，落地帧才能逐像素一致
    <motion.button className="absolute overflow-hidden" style={{ ...iconBackground(item), ...style }} onClick={onClose}>
      {/* 共享字形：全程不透明 */}
      <motion.span aria-hidden className="absolute flex" style={glyphStyle}>
        <item.icon className="size-full" />
      </motion.span>
      {/* 终点布局：固定为终点尺寸并居中，由浮层裁切；字形位置只放隐形占位 */}
      <span className="absolute top-1/2 left-1/2 flex flex-col items-center justify-center gap-3"
        style={{ width: screen.width, height: screen.height, marginLeft: -screen.width / 2, marginTop: -screen.height / 2 }}>
        <span ref={slotRef} aria-hidden className="invisible size-14 shrink-0" />
        <motion.span style={{ opacity: contentOpacity }}>{/* 应用名称、操作等非共享内容 */}</motion.span>
      </span>
    </motion.button>
  );
}
```

减少动态效果：浮层矩形固定为终点、`opacity = p` 原地淡入淡出，共享字形直接放在终点，背景不放大。

### 可选增强：拖动关闭（策略 B / C）

打开后按住浮层往下拖：浮层跟着手指缩小、下移，背后的内容逐渐露出；松手时拖得够远或甩得够快就飞回源元素，否则弹回；弹回途中可以再次接住。它是在策略 B / C 的几何之上叠加一层由手势驱动的偏移，不改变原有的打开 / 关闭编排。

1. **只在合适时接管**：手势开始时内容滚动在顶部，且移动以纵向下拉为主（约 6px 后判断方向）；横向或向上滑动、内容可滚动时交给原生滚动。浮层上 `touch-action: none`（或在可滚动区域上非 passive 的 `touchmove` 中 `preventDefault`），Pointer Events 让鼠标与触屏共用一套逻辑。
2. **跟手但有阻尼**：拖动偏移 `d` 映射为 `scale = 1 - 0.25·d / (d + 260)` 与 `y = 0.35·d`（缩放原点在顶部），越往下越沉；遮罩 / 背景随 `d` 渐显（如遮罩不透明度 × `(1 - d / 320)`），让用户看到「下面还有列表」。向上拖用橡皮筋。
3. **接住时从当前值继续**：`pointerdown` 时先 `drag.stop()`，把当前偏移记为起点，之后 `drag = 起点 + 手指位移`。若每次按下都从 0 开始计算，弹回途中再次按住会跳。
4. **松手按投影判定**：速度取最近约 100ms 的指针采样（松手前 50ms 内没有移动视为 0），按 Apple 的减速投影 `d + (v / 1000)·0.998 / (1 - 0.998)` 估算落点；落点超过阈值（如 140px）且速度不向上 → 关闭，否则带着松手速度弹回（spring `velocity`，必须是 `stiffness` / `damping` 弹簧，见下方代码）。不要只用最后一帧的速度，噪声很大。
5. **关闭从拖动后的状态起飞**：几何（策略 B 的矩形 / 策略 C 的进度）飞回源元素的同时，`drag` 以快慢相近的弹簧、带着松手速度回到 0；起飞第一帧就是松手时缩小、下移的样子，不会先「弹回原尺寸」再飞走。
6. **减少动态效果**：拖动仍然 1:1 跟手（直接操作），松手后的关闭改为原地淡出。

```tsx
const DECELERATION = 0.998;
const project = (v: number) => ((v / 1000) * DECELERATION) / (1 - DECELERATION);
const DISMISS_DISTANCE = 140;
const rubberBand = (o: number, dim: number, c = 0.55) => (o * dim * c) / (dim + c * o);

// 较新的 Motion 会忽略 duration / visualDuration 弹簧的 velocity，松手的惯性就丢了。
// 18.4 与上文 { duration: 0.5, bounce: 0 } 的半程时间一致；几何弹簧改了时长，这里同比调整。
const FREQUENCY = 18.4;
const RELEASE_SPRING = { type: "spring" as const, stiffness: FREQUENCY ** 2, damping: 2 * FREQUENCY, mass: 1 };

const drag = useMotionValue(0);
const dragScale = useTransform(drag, (d) => 1 - (0.25 * Math.max(0, d)) / (Math.max(0, d) + 260));
const dragY = useTransform(drag, (d) => d * 0.35);
// <motion.div style={{ ...geometry, scale: dragScale, y: dragY, transformOrigin: "50% 0%" }} className="touch-none" />

const gesture = useRef<{ id: number; startY: number; base: number; samples: { t: number; y: number }[] } | null>(null);

function onPointerDown(e: React.PointerEvent<HTMLElement>) {
  if (scrollRef.current && scrollRef.current.scrollTop > 0) return; // 内容未在顶部：交给滚动
  drag.stop(); // 弹回途中接住：从当前值继续
  gesture.current = { id: e.pointerId, startY: e.clientY, base: drag.get(), samples: [{ t: e.timeStamp, y: e.clientY }] };
  e.currentTarget.setPointerCapture(e.pointerId);
}

function onPointerMove(e: React.PointerEvent) {
  const g = gesture.current;
  if (!g || g.id !== e.pointerId) return;
  const raw = g.base + (e.clientY - g.startY);
  drag.set(raw >= 0 ? raw : -rubberBand(-raw, 100)); // 向上拉：橡皮筋
  g.samples.push({ t: e.timeStamp, y: e.clientY });
  while (g.samples.length > 2 && e.timeStamp - g.samples[0].t > 100) g.samples.shift();
}

function onPointerUp(e: React.PointerEvent) {
  const g = gesture.current;
  if (!g || g.id !== e.pointerId) return;
  gesture.current = null;
  const first = g.samples[0];
  const last = g.samples[g.samples.length - 1];
  const velocity =
    last.t > first.t && e.timeStamp - last.t < 50 ? ((last.y - first.y) / (last.t - first.t)) * 1000 : 0;
  if (velocity >= 0 && drag.get() + project(velocity) > DISMISS_DISTANCE) {
    animate(drag, 0, { ...RELEASE_SPRING, velocity }); // 与几何快慢一致，从当前缩小状态起飞
    close(); // 策略 B：切到 closing 相位；策略 C：animate(progress, 0, SPRING)
  } else {
    animate(drag, 0, { ...RELEASE_SPRING, velocity }); // 带着松手速度弹回
  }
}
```

实测（Chromium）：弹回途中再次按住时偏移仍为 31px 并从此继续，没有归零；以约 550px/s 甩下松手，投影落点约 417px，判定关闭，松手后第一帧与最后一个拖动帧相差 0.6px。

---

## AI Agent 执行步骤

### Step 1: 判定拓扑，选择策略

- 面板锚定触发器（Popover 型）→ 策略 A
- 终点在视口中央 / 需要遮罩的模态 → 策略 B
- 图标 / 缩略图长成铺满的页面，背景随之放大让位 → 策略 C

### Step 2: 搭建几何骨架

- 策略 A：定位锚 + 单容器 + 隐形测量节点 + 面板内容 ResizeObserver
- 策略 B：列表 `relative` 坐标系 + 占位按钮 + 视觉克隆 + 矩形测量（ResizeObserver + scroll/resize + live rect 兜底）+ `readCenteredPanelRect`
- 策略 C：屏幕 / 容器坐标系 + 起点矩形（不含按压缩放）+ 浮层（复刻源图标视觉）+ 终点布局（固定终点尺寸）与隐形占位

### Step 3: 建立状态机

- 策略 A：`isOpen` + `isInteractive`（开关都先置 false，`onAnimationComplete` 恢复）
- 策略 B：`closed / opening / open / closing` + 开关定时器（约 520ms / 600ms，reduced motion 时为 0）；closing 时重测 trigger rect
- 策略 C：一个 `progress` MotionValue + 弹簧；`animate(...).then()` 加运行编号在落地后卸载浮层并显示源元素

### Step 4: 编排内容

- 盘点两端元素并按身份配对；配对成功的全部共享，不做淡出淡入。文本 / 小元素（A、B）套 `layoutId` + `layoutCrossfade={false}`，放进 `LayoutGroup`；几何由进度驱动或是 SVG 字形（C）时，用进度插值起点矩形与终点占位矩形
- 旧内容 opening 淡出、closing 恢复；新内容延迟淡入、closing 立即淡出
- 仅在原地交叉淡入淡出缺少衔接感时，尝试策略 A 的方向位移增强并对比；已有自然节奏的组件保留原效果
- 关闭回程：详情侧注销 layoutId（普通元素 + `invisible`）

### Step 5: 补环境层与可访问性

- 遮罩 portal + CSS 变量 backdrop-filter + 点击关闭
- 阴影交接：克隆自身 `box-shadow` = 共享静止阴影 + `--lift` 悬浮阴影（见 frontend-pitfalls Case 3）
- Escape 关闭、focus trap、焦点还原 `preventScroll`、滚动锁定（拦截 wheel/touchmove，放行浮层内部）
- 拖动关闭（可选，策略 B / C）：按「可选增强：拖动关闭」接入手势，内容滚动到顶部才接管
- `useReducedMotion` 全链路归零时长

### Step 6: 逐帧验证

双向过渡各采样首帧（约 16ms）、中间态（80–300ms）、结束帧，检查容器几何、共享元素、旧 / 新内容、遮罩与阴影；收起最后一帧与卡片恢复后的 computed `box-shadow` 应逐值一致。

逐帧数据比截图更可靠：在页面里挂一个 `requestAnimationFrame` 循环，每帧记录源元素是否可见、浮层矩形与源元素矩形的差、共享元素与源 / 终点占位的差、新内容透明度，再统计：

- 源元素与浮层同时可见的帧数应为 0（策略 B / C）；
- 落地帧浮层与源元素的位置、尺寸差 ≤ 0.5px，共享元素与源元素的对应部分重合，新内容透明度为 0；
- 打开停稳后共享元素与终点占位重合；共享元素在每一帧都可见。

要看真实帧可用 CDP `Page.startScreencast` 连续录制再拼成接触表。不要靠改写 `performance.now` 放慢时间：Motion 的帧循环同时使用 rAF 时间戳与 `performance.now`，只改一个会让动画直接跳到终点，录到的是假象。

策略 A 额外检查：hover 后点击展开；关闭后指针停在触发器最终位置；过渡中移入 / 移出。浅色、深色下都检查触发器局部底色与外壳描边（见坑 10），不要只截图静止终态。

---

## 常见坑与修复

### 坑 1: 用 `layoutId` 包整个卡片，过渡中文字拉伸、圆角变形

**原因**：容器级 FLIP 投影用 `transform: scale()`，深层内容的尺寸矫正不完美。

**修复**：容器几何改为数值驱动（animate 矩形），`layoutId` 只留给内部小元素。

### 坑 2: 面板打开瞬间尺寸为 0 或跳变

**原因**：首次打开时测量还没就绪。

**修复**：animate 目标写 fallback：`panelSize.width || triggerWidth`；策略 B 在 `selectItem` 里同步先算一次 `readCenteredPanelRect()`。

### 坑 3: 过渡中半透明面板可以点击 / 聚焦

**修复**：`inert={!isInteractive}` + `pointer-events-none`；`isInteractive` 在开与关时都先置 false，动画完成回调中恢复。

### 坑 4: 点击卡片瞬间克隆错位几像素

**原因**：浏览器在按钮聚焦时执行了自动微滚动，缓存的矩形过期。

**修复**：按钮 `onPointerDown={(e) => e.preventDefault()}`；渲染期读 live rect（`listRef.current?.getBoundingClientRect() ?? cachedRect`）。

### 坑 5: 关闭时飞回错误位置

**原因**：使用打开时缓存的 origin rect，期间窗口 resize 或布局变化。

**修复**：`closeDetails` 第一行重测 `triggerRef.current` 的矩形作为 return rect。

### 坑 6: 遮罩 backdrop-filter 不动画或闪烁

**修复**：动画 CSS 自定义属性（如 `--scrim-bf`），`backdropFilter: "var(--scrim-bf)"` 引用；同时写 `WebkitBackdropFilter`。

### 坑 7: 共享元素过渡中出现两份文字重影

**修复**：`layoutCrossfade={false}`；确保两端是同结构组件、同一个 `LayoutGroup`。

### 坑 8: 关闭时共享元素直接闪回，没有回程动画

**原因**：详情侧整体淡出时 layoutId 元素被父级 opacity 污染，或两端同时保留 layoutId 导致投影混乱。

**修复**：closing 时详情侧注销 layoutId（渲染普通元素 + `invisible` 占位），让卡片侧同名 layoutId 接管回程；共享元素祖先不做 opacity/filter 动画（参考 Case 3）。

### 坑 9: 浮层内容滚动带动背景页面滚动

**修复**：overlay 挂载期间拦截 `wheel` / `touchmove`（`passive: false`），事件目标在浮层内部时放行。

### 坑 10: hover 后展开 / 收起，触发器留下矩形色块或描边短暂缺失

**症状**：静止时按钮看似正常，变形过程中却露出一块不同底色，或外壳描边被遮住一段。常见于策略 A 中固定尺寸、绝对定位且独立淡出的触发按钮。

**原因**：外壳负责背景与描边，但 `.shell button:hover` 一类宽泛规则又给触发器填充实色。触发器与外壳的几何、透明度变化不同步，局部背景便在过渡中显露；子元素背景还可能盖住外壳的 inset box-shadow 描边。即使没有修改 border 属性，也会产生边框变化的观感。

**修复**：

- 由持续存在的外壳承载整体背景与描边，触发器默认保持透明。将面板内部的 hover 底色规则限定到内容层，避免误匹配触发器；已有 `hover:bg-*` 等工具类也需检查。
- 默认让触发器 hover 只提供轻微的文字 / 图标反馈，保留键盘 `focus-visible`。若设计需要整面底色变化，交给外壳或随外壳尺寸变化的装饰层，并检查与变形时序的配合。
- 若面板内容仍会覆盖描边，可参考筛选面板采用置于内容上方、`pointer-events: none` 的独立描边层；替换原描边，避免双重边框。仅移除触发器底色即可解决时，不必新增图层。

```css
/* 与策略 A 模板配合；同时移除原有的 .shell button:hover 通配规则。 */
.morph-trigger {
  background: transparent;
}

@media (hover: hover) {
  .morph-panel-content a:hover,
  .morph-panel-content button:hover {
    background: var(--muted);
    color: var(--foreground);
  }
}
```

不要仅通过缩短动画、给触发器补圆角或延长背景 transition 掩盖问题：这些调整无法让固定尺寸的子背景与正在变形的外壳保持一致。此建议针对共用外壳的变形触发器，不限制普通按钮或面板内部控件的 hover 样式。

### 坑 11: 两端都有的元素先淡出、再由另一份淡入

**症状**：同一个图标 / 标题在过渡中途变成两份半透明叠在一起，或先消失再出现，像「替换」而不是「变形」。

**原因**：只把起点内容和终点内容当成两组整体交叉淡入淡出，没有按身份配对共享元素。

**修复**：盘点两端元素，配对成功的共享连续迁移、全程不透明（见原则 5）；只对一端才有的内容淡入淡出。

### 坑 12: 关闭时只看到底色，落地后源元素才突然出现

**原因**：浮层只有底色，源元素的视觉（字形、封面）在浮层里没有，或在关闭最后才淡入；落地卸载浮层时源元素才露出来。

**修复**：浮层复刻源元素的视觉，且共享部分全程可见；落地帧与源元素逐像素一致后再切换。

### 坑 13: 飞行中能看到两个形状

**原因**：浮层在飞，源元素仍可见并随背景一起移动 / 放大。

**修复**：从打开到关闭落地，源元素一直隐藏；只在浮层卸载的同一帧恢复。

### 坑 14: 圆形图标飞行中变成圆角方块

**原因**：圆角按像素从 `size / 2` 线性插值到终点圆角，尺寸变大后圆角相对变小。

**修复**：圆角取 `mix(min(w, h) / 2, 终点圆角, p²)`，前段保持圆形 / 胶囊，接近铺满时才收成终点圆角。

### 坑 15: 落地后源元素「跳大」一点

**原因**：起点矩形在 click 时测量，源元素的按压缩放（如 `scale(0.9)`）还没恢复，矩形偏小。

**修复**：测量不含按压缩放的定位元素（组件把它作为回调参数交出），或等按压恢复后再测。

### 坑 16: 共享元素停稳后偏离终点几个像素

**原因**：终点占位在起点的小尺寸下测量，文字换行让内容列变高，占位位置随之偏移。

**修复**：终点内容区固定为终点尺寸并居中，由外壳裁切；用 `offsetLeft / offsetTop`（不受 transform 影响）测量占位。

### 坑 17: 下拉关闭弹回途中再次按住，浮层跳一下

**原因**：每次按下都把拖动偏移从 0 开始计算，而弹回动画还没结束，偏移仍有值。

**修复**：`pointerdown` 时 `drag.stop()` 并以当前值作为起点（见「可选增强：拖动关闭」第 3 点）。

### 坑 18: 轻轻一甩不关闭，或慢慢松手却关闭了

**原因**：只用最后一帧的速度或只看位移判定。

**修复**：速度取最近 ~100ms 的采样，松手前 50ms 未移动视为 0；按投影落点判定，并要求速度不向上。

### 坑 19: 下拉关闭和浮层内部滚动打架

**修复**：只在内容滚动到顶部、且以纵向下拉为主时接管；其余情况交给原生滚动。

### 坑 20: 松手关闭时浮层先弹回原尺寸再飞走

**原因**：判定关闭后立即把拖动偏移归零（`jump(0)`）或用单独的快速动画归零。

**修复**：偏移用与几何快慢相近的物理参数弹簧、带着松手速度一起回到 0，从当前缩小下移的状态连续飞回源元素。

---

## 动效参数建议

| 部分 | 推荐参数 |
|---|---|
| 容器几何 | `spring`，`duration: 0.4–0.48`，`bounce: 0`（必须无过冲，避免边框圆角终点抖动） |
| 共享元素迁移 | 与容器同参数（视觉上属于同一次运动） |
| 新内容淡入 | `0.18–0.24s`，delay `0.04–0.12s`，ease-out（如 `[0.23, 1, 0.32, 1]`） |
| 旧内容淡出 | `0.1–0.2s`，无 delay |
| 遮罩 | 进 `0.32s` + delay `0.12s` / 退 `0.18s` |
| 相位定时器 | opening → open 约 `520ms`；closing → closed 约 `600ms` |
| 拖动关闭 | 缩放 `1 - 0.25·d/(d+260)`、位移 `0.35·d`；投影落点阈值约 `140px`；关闭 / 弹回用与几何快慢相近的 `stiffness` / `damping` 弹簧并带松手速度 |
| 策略 C 进度 | `spring`，`duration: 0.5`，`bounce: 0`；新内容进度区间 `0.5–0.85`；背景 `scale 1 → 2.4`，`opacity` 在进度 `0–0.7` 内淡出；圆角 `mix(短边 / 2, 终点圆角, p²)` |

---

## 验收清单

- [ ] 过渡全程容器边框、圆角、文字无拉伸变形（逐帧检查）
- [ ] 策略 A：浅色 / 深色下，hover 后展开、指针停留时收起及过渡中移入 / 移出均无局部色块或描边遮挡；键盘焦点仍清晰可见
- [ ] 若采用方向位移：双向运动与实际变形方向一致，快速反向无跳位，文字无额外裁剪 / 重叠，reduced motion 下位移与延迟归零；未采用时无需补齐此效果
- [ ] 策略 B：卡片起飞后网格布局不塌陷、其他卡片不动
- [ ] 首次打开无 0 尺寸闪烁或跳变
- [ ] 过渡中面板 / 浮层内容不可点击、不可 Tab 聚焦
- [ ] 页面滚动后再打开，克隆起点仍精确覆盖卡片
- [ ] 窗口 resize 后关闭，克隆飞回正确位置
- [ ] 两端都有的元素都以共享方式连续迁移，没有「一份淡出、一份淡入」；只有单端内容淡入淡出
- [ ] 共享元素双向迁移连续，无重影、无闪回
- [ ] 拖动关闭（若有）：只在内容位于顶部时接管；弹回途中再次按住不跳；按投影判定关闭 / 弹回；关闭从拖动后的状态连续起飞
- [ ] 策略 C：源元素与浮层同时可见的帧数为 0；落地帧与源元素逐像素一致（≤ 0.5px），共享元素全程可见；圆形起点飞行中保持圆形；中途点击可从当前进度反向
- [ ] 遮罩淡入淡出平滑，backdrop-filter 正常过渡，点击遮罩可关闭
- [ ] Escape 可关闭；关闭后焦点回到触发器且页面不跳动
- [ ] 浮层打开时背景不可滚动，浮层内部可滚动
- [ ] `useReducedMotion` 下直接切换状态，功能流程完整
- [ ] 阴影交接无跳变：展开首帧不是满强度重阴影，收起落地帧与卡片静止阴影一致，无闪烁
- [ ] z-index 阶梯正确：遮罩在飞行元素之下、页面内容之上
- [ ] TypeScript、lint 通过

---

## 推荐回答格式

```text
已完成容器变形过渡（Container Transform）：

- 采用[策略 A 原地扩展 / 策略 B 矩形迁移 / 策略 C 启动式缩放]：容器几何由数值驱动的 spring（策略 C 为单一进度值）完成，无缩放失真。
- [策略 B] 占位按钮保持布局与无障碍语义，视觉克隆负责飞行；关闭时重测触发器矩形作为返回目标。
- 已盘点两端元素：共享元素（标题 / 徽章 / 图标字形）通过 [layoutId + layoutCrossfade={false} / 进度派生的矩形插值] 连续迁移；只有单端内容错峰淡入淡出。
- 逐帧数据：源元素与浮层同时可见帧数、落地帧偏差、共享元素与终点占位偏差。
- 遮罩经 portal 渲染并以 CSS 变量动画 backdrop-filter；阴影为共享静止阴影 + `--lift` 悬浮阴影，落地前归零。
- 已覆盖焦点管理、Escape / 遮罩关闭、滚动锁定与 reduced motion。
```
