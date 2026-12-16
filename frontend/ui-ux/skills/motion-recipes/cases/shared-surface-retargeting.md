# Case 11: 共享浮层：一个表面在多个目标之间滑动变形

> 本 case 是 [动效手感准则](../references/motion-feel.md) 的综合示例：切换、形变、打断、收尾几节同时用上。只想借用其中一两条（节奏插值、按帧采样、边缘渐隐），直接读准则对应小节即可。
>
> 触发器**自己**展开成面板，读 [Case 7](container-transform-morph.md)；容器位置不动、只换内容，读 [Case 2](animate-presence-auto-height-popover.md)；只有纯色滑块、没有内容要换，读 [Case 1](layout-id-nav-switch.md)。

## 目标

一组目标共用一个浮层。在目标之间移动时，浮层不是消失再出现，而是滑到新目标、宽高连续变形、内容交叉淡入；任意快慢、任意时刻打断都连续。

## 适用场景

- 「工具栏的提示在按钮之间滑过去，不要一个个闪」
- 「导航菜单的下拉面板在几个菜单之间切换时平滑变形」
- 「图表读数框跟着数据点走，扫过去时不要抖」
- 「快速划过时浮层乱飞 / 一顿一顿 / 文字硬切」

典型 UI：Tooltip 组、大型导航下拉、悬停卡片、热力图 / 图表读数、日历日期提示。

不适合：同时要显示多个浮层；目标之间没有关联且相距很远（淡出再淡入更清楚）。

## 结构

```text
Portal
└─ 基准层   translate(baseX, baseY)      逐帧直接跟随目标，不加弹簧
   └─ 偏移层  translate(offsetX, offsetY)  换目标时的差值，弹簧收回 0；整体不透明度
      └─ 表面   width / height             弹簧，比位移先到
         └─ 裁切层  overflow hidden + 边缘渐隐
            ├─ 旧内容层 × 0–3              退场，aria-hidden
            └─ 新内容层                    测量后作为表面的目标尺寸
```

每层只负责一件事，是「滚动中变形」「变形中再换目标」都不打架的前提。

## 推荐实现模板

复制 [assets/shared-surface.tsx](../assets/shared-surface.tsx)，依赖 React 19、`motion/react` 与 Tailwind 类名（可通过 `className` / `layerClassName` 换掉）。

```tsx
const surface = useSharedSurface();

<div className="flex gap-1">
  {tools.map((tool) => (
    <button
      key={tool.id}
      aria-label={tool.label}
      onPointerEnter={(e) => surface.show(tool.id, e.currentTarget, tool.hint)}
      onPointerLeave={surface.hide}
      onFocus={(e) => surface.show(tool.id, e.currentTarget, tool.hint)}
      onBlur={surface.hide}
    >
      {tool.icon}
    </button>
  ))}
</div>
<SharedSurface surface={surface} side="top" />
```

| 导出 | 责任 |
|---|---|
| `useSharedSurface({ closeDelay })` | 状态：当前目标、内容层、这次切换的节奏与方向。`show(key, anchor, content)` 中 key 标识内容，相同则原地更新 |
| `SharedSurface` | 定位、跟随、变形、边缘渐隐；`side` 支持 `top` / `bottom` |
| `useRetargetable`（内部） | 一组可高频换目标的弹簧：按帧采样速度、`seat` 直接到位、`glide` 带速度滑向目标。可单独抽走复用 |

模板只包含动效骨架。**不含**首次悬停等待、碰撞翻转、Esc 关闭、触屏、`role="tooltip"` 与 `aria-describedby`，按产品需要补上；浮层默认 `pointer-events: none`，需要移入或点击时另行处理。

## 换目标时的计算顺序

顺序错了就会跳动，改写模板时保持不变：

1. 读当前可见位置（基准 + 偏移）与当前宽高。
2. 用新内容的测量尺寸算出终点位置。
3. 基准直接跳到终点。
4. 以「朝向目标的边的中点」为锚点，把可见位置换算成新的起始偏移。
5. 宽高、偏移一起换目标，带上按帧采样的速度。
6. 同步写一次偏移，保证这一帧的画面与换目标之前完全重合。

新内容层要在 `useLayoutEffect` 中测量，先于表面排布，两者都在绘制之前完成。

## 常见坑与修复

### 坑 1：密集目标上快速横扫，浮层飞出屏幕

**原因：** 一帧内多次换目标，`getVelocity()` 把第 4 步的换算当成了速度，逐次放大。**修复：** 按帧采样，见准则「打断 3」。每格间隔 35ms 以上的测试测不出来。

### 坑 2：变形途中滚动页面，浮层拖在后面

**原因：** 位置只有一层，滚动也走弹簧。**修复：** 基准逐帧读取目标的 `getBoundingClientRect()` 并直接设置，弹簧只管偏移。

### 坑 3：浮层长高时压到触发元素

**原因：** 宽高与位移不同速，却以左上角为准。**修复：** 以贴着目标的边为锚点换算，实测底边浮动不超过 0.02px。

### 坑 4：旧内容还没走完就消失，或越积越多

**原因：** 用定时器删除，或没有上限。**修复：** 在该层自己的不透明度动画 `onComplete` 中移除，最多保留 3 层。

### 坑 5：深浅两种配色之间切换，途中看不见文字

**修复：** 表面只过渡 `background-color`；旧内容层退场时把自己的 `color` 写成内联样式固定住。

```ts
// 测量时记下，退场时固定
colorRef.current = getComputedStyle(element).color;
if (exit) element.style.color = colorRef.current;
```

## 变体

- **带箭头**：记录箭头离表面中点的距离并用同一弹簧移动；换边时先缩回淡出约 100ms，表面快到位时再从新的一侧伸出。
- **导航下拉**：每个面板内容较大，位移减到 4–8px，`closeDelay` 加到 150–250ms，并允许指针移入。
- **图表读数**：目标是数据点而不是元素时，把 `anchor` 换成返回矩形的函数；读数每帧变化时只更新内容，不换 key。

## AI Agent 执行步骤

1. 确认是「多目标共用一个浮层」，否则按开头的指引换 case。
2. 查看项目是否已有 Tooltip / Popover 的定位与无障碍实现；有就保留，只接管位置、尺寸与内容的过渡。
3. 复制模板，替换外观类名；目标很密集时先降低 `SHIFT` 与 `BLUR`。
4. 先验证单次切换的中间帧，再做压力测试，最后才调参数。
5. 按下方清单验收。

## 验收清单

- [ ] 单次切换：位置、宽高连续，最清晰的一层文字始终可读，没有空白
- [ ] 从短内容换到长内容：文字看清时浮层已基本撑开，边缘没有硬切
- [ ] 以 1–8ms 的间隔派发指针事件大幅往返：浮层不离开目标覆盖的范围，停下后只剩一层内容
- [ ] 变形途中滚动、退场途中移到另一个目标：从当前位置继续
- [ ] 停稳后变换与滤镜为 `none`、没有残留遮罩，与目标的间距准确
- [ ] 减少动态效果：位置与尺寸直接到位，文字直接替换
- [ ] 类型检查与 lint 通过；键盘聚焦同样能触发切换

## 推荐回答格式

说明共用范围、快慢两端的表现、压力测试用的事件间隔与结果、减少动态效果下的表现，并列出模板没有覆盖、尚未处理的部分（等待、翻转、触屏、无障碍）。
