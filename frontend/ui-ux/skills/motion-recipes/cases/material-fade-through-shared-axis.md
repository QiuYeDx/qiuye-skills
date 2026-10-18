# Case 10: Material 内容切换：淡出穿过（Fade Through）与共享轴（Shared Axis）

> 两块内容之间**有一个表面从小长到大**（按钮 → 面板、卡片 → 浮层、图标 → 应用）时，改读 [Case 7：容器变形过渡](container-transform-morph.md)。只是 Nav / Tabs 的活跃滑块配一个简单的方向淡入，见 [Case 1](layout-id-nav-switch.md)。新旧内容高度不同、需要容器平滑伸缩时，叠加 [Case 2](animate-presence-auto-height-popover.md) 或 [Case 9](continuous-layout-transitions.md)。

## 目标

按 Material Design 的过渡模式实现同一区域内的内容切换：

- **淡出穿过（Fade Through）**：两块彼此没有关系的内容互换（底部标签、不同的顶层页面）。旧内容快速淡出，新内容一边淡入一边从 92% 放大到 100%。
- **共享轴（Shared Axis）**：有前后 / 层级关系的内容切换（步骤、分页、进入下一级）。新旧内容沿同一条轴一起移动：X 水平、Y 垂直、Z 纵深；后退时方向倒过来。

两者都要求快速连点、中途反向时连续不跳，并贯彻**共享优先**：两种状态共有的元素（进度条、标题栏、标签栏）留在原地，只更新自身状态。

---

## 适用场景

典型需求表述：

- 「底部标签切换时内容要有过渡，但不要左右滑」
- 「步骤 / 向导前进后退要有方向感，后退时反过来」
- 「列表进入详情、设置进入子页面要有纵深感」
- 「快速连点标签时动画乱了 / 排队等很久」
- 「切换步骤时顶部进度条也跟着闪」

典型 UI：底部标签栏、顶层导航、Onboarding / Wizard 步骤、分页内容、日历前后月、设置子页、搜索结果 → 详情（无容器可变形时）。

---

## 核心设计原则

### 1. 先按内容关系选模式

| 新旧内容的关系 | 模式 | 说明 |
|---|---|---|
| 有一个表面从小长到大 | Container Transform | Case 7 |
| 前后 / 先后（步骤、分页、日期） | Shared Axis X 或 Y | 水平或垂直轴取决于空间隐喻：横向翻页用 X，纵向列表 / 堆叠用 Y |
| 父子 / 层级（列表 → 详情、设置 → 子页） | Shared Axis Z | 前进时旧内容放大淡出、新内容从略小处长出 |
| 彼此无关（标签互换） | Fade Through | 没有空间关系，不要给方向 |
| 元素自身出现 / 消失（菜单、对话框） | Fade | 不属于内容切换，按普通进退场处理 |

不要用 Fade Through 处理有前后关系的内容：会丢掉方向感；也不要给无关内容加左右滑：会制造并不存在的空间关系。

### 2. 共享优先：共有的元素放在切换区之外

进度条、步骤标题栏、标签栏、页头这类两种状态都有的元素，**不放进 `AnimatePresence` 的 keyed 子树**，作为常驻元素只更新自身（进度条宽度、选中态）。放进去会随内容一起淡出再淡入，用户看到的是「整块被替换」。这与 Case 7 的「共享优先」是同一原则：只有一端才有的内容才参与淡入淡出。

### 3. 新旧内容叠放，同时进退，不要排队

- 用默认 `mode="sync"`，让旧内容退出与新内容进入**同时**进行；两者叠放在同一个格子里（父级 `grid`，子元素 `col-start-1 row-start-1`），或用 `mode="popLayout"` 让退出元素脱离文档流。
- **共享轴不能用 `mode="wait"`**：它让旧内容先完整退出、新内容再进入，变成「先走后来」，失去「沿同一条轴一起移动」的连续感。Fade Through 的旧内容退出很短（90ms），`wait` 只多出约 20ms，可以接受，但叠放写法同样适用、更统一。
- 叠放 + `sync` 下，快速连点或中途反向都由 `AnimatePresence` 自然接住：仍在退出中的元素被重新选中时，Motion 会从它当前的状态转回进入态，不会跳变（实测 X 轴前进后 60ms 后退，任一帧位移变化 ≤ 6.8px，即正常运动速度）。

### 4. 方向：`custom` 同时传给 `AnimatePresence` 与子元素

退出元素已经从 React 树中移除，只能从 `AnimatePresence` 的 `custom` 读到最新方向；进入元素从自身的 `custom` 读取。两处都要传，否则后退时旧内容仍按前进方向离开（详见 Case 1 原则 3、4）。

### 5. 时序：旧内容先让位，新内容随后接入

参照 Material 的默认值（总时长 300ms，可按平台在 250–350ms 调整）：

| 部分 | Fade Through | Shared Axis X / Y | Shared Axis Z |
|---|---|---|---|
| 旧内容透明度 | 1 → 0，前 90ms，加速曲线 | 同左 | 同左 |
| 新内容透明度 | 0 → 1，延迟 90ms 后 210ms，标准曲线 | 同左 | 同左 |
| 位移 / 缩放 | 新内容 `scale 0.92 → 1` | 两者同时平移 30px（前进：旧 `0 → -30`，新 `30 → 0`；后退取反） | 前进：旧 `1 → 1.1`，新 `0.8 → 1`；后退：旧 `1 → 0.8`，新 `1.1 → 1` |
| 位移曲线 | 标准曲线 | 标准曲线，全程 300ms | 标准曲线，全程 300ms |

位移只有 30px：它是暗示方向的「同轴错位」，不是整屏滑动。整屏跟手滑动属于轮播 / 页面手势，不在本 case 范围。

### 6. 减少动态效果

`useReducedMotion` 下去掉位移与缩放，只保留短时长的交叉淡入淡出（约 150ms），常驻的共享元素照常更新。

---

## 推荐实现模板

```tsx
import { useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion, type Variants } from "motion/react";

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

const STANDARD = [0.4, 0, 0.2, 1] as const; // Material 标准曲线
const ACCELERATE = [0.4, 0, 1, 1] as const; // 退出用加速曲线
const DURATION = 0.3;
const OUT = 0.09; // 旧内容在前 30% 淡出
const IN = { duration: 0.21, delay: 0.09, ease: STANDARD }; // 新内容在后 70% 淡入

export const fadeThrough: Variants = {
  enter: { opacity: 0, scale: 0.92 },
  center: { opacity: 1, scale: 1, transition: IN },
  exit: { opacity: 0, transition: { duration: OUT, ease: ACCELERATE } },
};

type Axis = "x" | "y" | "z";
const DISTANCE = 30;

export const sharedAxis = (axis: Axis): Variants => ({
  enter: (dir: 1 | -1) => ({
    opacity: 0,
    ...(axis === "z" ? { scale: dir > 0 ? 0.8 : 1.1 } : { [axis]: DISTANCE * dir }),
  }),
  center: {
    opacity: 1, x: 0, y: 0, scale: 1,
    transition: { default: { duration: DURATION, ease: STANDARD }, opacity: IN },
  },
  exit: (dir: 1 | -1) => ({
    opacity: 0,
    ...(axis === "z" ? { scale: dir > 0 ? 1.1 : 0.8 } : { [axis]: -DISTANCE * dir }),
    transition: {
      default: { duration: DURATION, ease: STANDARD },
      opacity: { duration: OUT, ease: ACCELERATE },
    },
  }),
});

const reducedFade: Variants = {
  enter: { opacity: 0 },
  center: { opacity: 1, transition: { duration: 0.15 } },
  exit: { opacity: 0, transition: { duration: 0.15 } },
};

export function Wizard({ steps }: { steps: ReactNode[] }) {
  const reduce = useReducedMotion();
  const [{ step, dir }, setState] = useState({ step: 0, dir: 1 as 1 | -1 });
  const go = (delta: 1 | -1) =>
    setState((s) => ({ step: clamp(s.step + delta, 0, steps.length - 1), dir: delta }));

  return (
    <div>
      {/* 共享元素：常驻，只更新进度 */}
      <div className="h-1 rounded bg-muted">
        <motion.div
          className="h-full rounded bg-foreground"
          animate={{ width: `${((step + 1) / steps.length) * 100}%` }}
          transition={{ duration: DURATION, ease: STANDARD }}
        />
      </div>

      {/* 切换区：叠放 + sync，旧内容与新内容同时进退 */}
      <div className="grid overflow-hidden">
        <AnimatePresence initial={false} custom={dir}>
          <motion.div
            key={step}
            custom={dir}
            className="col-start-1 row-start-1"
            variants={reduce ? reducedFade : sharedAxis("x")}
            initial="enter"
            animate="center"
            exit="exit"
          >
            {steps[step]}
          </motion.div>
        </AnimatePresence>
      </div>

      <button onClick={() => go(-1)}>上一步</button>
      <button onClick={() => go(1)}>下一步</button>
    </div>
  );
}
```

Fade Through 用同样的叠放结构，`variants={fadeThrough}`，不需要 `custom`。

---

## AI Agent 执行步骤

### Step 1: 判定内容关系，选择模式

按原则 1 的表格判断：有表面变形 → Case 7；前后 → Shared Axis X / Y；层级 → Shared Axis Z；无关 → Fade Through。

### Step 2: 盘点共享元素

列出切换前后都存在的元素（进度条、标题栏、标签栏、页头），移到 `AnimatePresence` 之外作为常驻元素；只有随内容变化的部分进入 keyed 子树。

### Step 3: 搭建叠放结构

父级 `grid`（必要时 `overflow-hidden` 裁掉位移），子元素 `col-start-1 row-start-1`；`AnimatePresence` 使用默认 `sync`（或 `popLayout`），`initial={false}` 避免首屏入场。

### Step 4: 写 variants 与方向

套用模板的 `fadeThrough` / `sharedAxis(axis)`；Shared Axis 计算方向（前进 1、后退 -1，或按索引差的符号），同时传给 `AnimatePresence` 与子元素的 `custom`。

### Step 5: 处理高度差

新旧内容高度不同时：叠放格子的高度取两者较大值，旧内容退出完成时会跳一下。用 Case 2（`layout` 容器 + `popLayout`）或 Case 9（真实高度测量）接管容器高度。

### Step 6: 减少动态效果与验证

接入 `useReducedMotion`；按验收清单检查连点、反向与首屏。

---

## 常见坑与修复

### 坑 1: 共享轴用了 `mode="wait"`，旧内容走完新内容才来

**修复**：改为默认 `sync` + 叠放（或 `popLayout`）。`wait` 适合「先清场再上场」的场景，不适合要求同轴同时运动的共享轴。

### 坑 2: 后退时旧内容仍朝前进方向离开

**原因**：只给子元素传了 `custom`，退出元素读不到最新方向。

**修复**：`AnimatePresence` 与子元素都传 `custom={dir}`。

### 坑 3: 切换瞬间布局上下跳

**原因**：新旧两份内容同时在文档流里，上下排列。

**修复**：叠放在同一个 grid 格子里，或使用 `mode="popLayout"`。

### 坑 4: 进度条 / 标题栏随内容一起闪

**原因**：共享元素放在 keyed 子树里，每次切换都被卸载重建并参与淡入淡出。

**修复**：移到 `AnimatePresence` 之外常驻，只动画自身状态（宽度、选中态）。

### 坑 5: 旧内容退出完成时容器高度跳变

**原因**：叠放格子取两者较大高度，旧内容卸载那一帧高度突变。

**修复**：容器高度交给 Case 2 或 Case 9 处理。

### 坑 6: 位移过大，像轮播而不是内容切换

**修复**：共享轴位移保持在约 30px，配合透明度错峰；需要整屏跟手滑动时改用轮播 / 手势方案。

### 坑 7: 首屏加载时内容也播放了进入动画

**修复**：`AnimatePresence initial={false}`。

---

## 验收清单

- [ ] 模式与内容关系一致：无关内容无方向，前后 / 层级内容方向正确，后退时反向
- [ ] 共有元素（进度条、标题栏、标签栏）常驻不闪，只更新自身状态
- [ ] 旧内容与新内容同时进退（共享轴），切换瞬间布局不跳
- [ ] 快速连点：只看到起点与最终内容，中间项不闪现；最终停在最后一次点击的内容
- [ ] 中途反向：退出中的内容平滑转回，逐帧位移无跳变
- [ ] 高度不同的内容切换时容器平滑伸缩（若有高度差）
- [ ] 首屏无入场动画；`useReducedMotion` 下只有短时长交叉淡入淡出
- [ ] TypeScript、lint 通过

逐帧验证可在页面里挂 `requestAnimationFrame` 循环，每帧记录舞台中挂载的 pane、透明度与变换：连点时统计出现过可见透明度的 pane，反向时统计每帧位移 / 缩放变化的最大值。

---

## 推荐回答格式

```text
已实现内容切换过渡：

- 按内容关系选择[Fade Through / Shared Axis X / Y / Z]：……
- 共有元素（进度条 / 标题栏）常驻在切换区之外，只更新自身状态。
- 新旧内容叠放 + AnimatePresence sync，旧内容前 90ms 淡出、新内容延迟 90ms 淡入，共享轴两者同时沿轴移动 30px；方向经 custom 传给 AnimatePresence 与子元素。
- 已验证快速连点与中途反向连续、首屏无入场、reduced motion 退化为交叉淡入淡出。
```
