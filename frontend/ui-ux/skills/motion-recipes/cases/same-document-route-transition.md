# Case 12 · 同文档跨页转场与新页首击

> 只移动导航的选中块时用 [Case 1](layout-id-nav-switch.md)。不同入口共用下拉面板时用 [Case 11](shared-surface-retargeting.md)。路由不变、局部内容切换时用 [Case 10](material-fade-through-shared-axis.md)。本例处理点击站内导航后，路由、标题和可操作内容一起变化的场景。

## 目标

让读者能认出原来的导航和页面结构，避免两行标题重影。新页面开始显露时，第一下按压就要能命中真实链接。请求、焦点、历史、滚动位置与动画分开管理。

## 适用场景

- 「顶部导航切换各页面时，希望连贯一些，正文不要整屏滑」
- 「Next.js 换页时旧标题还没走，新标题又进来了」
- 「View Transitions 过程中点文章、菜单或主题按钮，第一次没有反应」
- 「预取命中时菜单突然折叠，慢请求或快速改选时内容闪回」

适用于同一个 Document 内的客户端路由。整页刷新、跨站链接、真正的跨文档导航需要另一套生命周期。项目已有框架级 View Transition 协调器时，优先复用它，只移植下文的分层和测试。一个文档只保留一处负责本次捕获的代码。

## 先选最小方案

| 已有条件 | 选择 |
| --- | --- |
| 路由已经能提供更新前、提交后的钩子 | 接到既有钩子，复用下方 CSS。不要再启动第二个过渡 |
| 数据已到，能同步替换 DOM | 参考[单文件实验](../assets/route-transition.html)，在更新回调里直接渲染并撤掉新根的名字 |
| React 19 并发路由，可以在保留的布局里识别目标渲染与提交 | 使用 [route-capture.ts](../assets/route-capture.ts) 和下面的布局示例 |
| 路由框架无法提供可靠的提交时机 | 留下导航反馈和内容就地淡入。别用固定延迟猜测提交时间 |
| 减少动态效果、缺少 API、页面已隐藏 | 保留普通导航和可见焦点，关闭位移、快照及重复入场 |

先在浏览器中直接打开 `assets/route-transition.html`。切换「排版 / 摄影」，在 150 ms 定格时点击文章。勾选「保留旧字」再切换，比较 90 ms 的重影。这个文件使用原生 hash 作为独立实验的路由，正式项目保留自己的链接与历史策略。

## 核心设计原则

1. **先对齐两张截图。** 标出导航、标题基线、分隔线、可操作区域。只有语义相同且位置接近的装饰才配对。远距离或宽高比悬殊的图形分别进退。在窄屏重新判断是否会压到文字。
2. **让新页面在动画阶段直接响应输入。** 保留旧根快照。新 DOM 提交后，在浏览器采集新状态前让根的 `view-transition-name` 变为 `none`。新页有名字的区域只包不接收输入的装饰，检查链接的所有祖先。
3. **文字在同一时刻交接。** 先让旧字在不透明底色上变淡，再撤旧字、同时减弱底色以露出新页。装饰可以短暂重叠。固定页眉、滚动容器、正文、锚点保持原位。
4. **每次手势都能结束上一次过渡。** 清掉临时样式、监听器、计时器，解开所有等待。新请求以路由器的最终提交为准。不要重放丢失的点击。

## 推荐实现模板

### 1. 分开旧根与新 DOM

把这段放在全局 CSS。`--page-surface` 需要是和页面相同的不透明颜色，例如已有的 `--background`。`--route-bar-end` 由模板读取顶部栏的实际下沿，模板默认导航始终位于顶部且覆盖整行。悬浮胶囊需要把 `clip-path` 换成局部开口的遮罩，避免两侧内容过早露出。

```css
html[data-route-motion] {
  --total: 320ms;
  --ease: cubic-bezier(.2, .72, .24, 1);
  --dx: 0px;
  --dy: 9px;
}
html:is([data-route-motion="previous"], [data-route-motion="next"]) {
  --total: 285ms;
  --dx: clamp(9px, 1.2vw, 16px);
  --dy: 0px;
}
html[data-route-motion="previous"] { --dx: clamp(-16px, -1.2vw, -9px); }
html[data-route-motion="quiet"] { --total: 200ms; --dy: 0px; }

html[data-route-live] { view-transition-name: none; }
html[data-route-motion]::view-transition { pointer-events: none; }
html[data-route-motion]::view-transition-old(root) {
  mix-blend-mode: normal;
  opacity: 0;
  animation: route-leave 90ms cubic-bezier(.35, 0, .72, .63) backwards;
}
html[data-route-motion]::view-transition-group(root) {
  background-color: var(--page-surface, var(--background, Canvas));
  clip-path: inset(var(--route-bar-end, 0px) 0 0);
  animation: route-unveil calc(var(--total) - 90ms) var(--ease) 90ms forwards;
}
html[data-route-live]:not([data-route-motion="quiet"]) [data-route-title] {
  animation: route-settle calc(var(--total) - 90ms) var(--ease) 90ms backwards;
}
@keyframes route-leave { from { opacity: 1; } to { opacity: .32; } }
@keyframes route-unveil { from { opacity: .68; } to { opacity: 0; } }
@keyframes route-settle { from { translate: var(--dx) var(--dy); } }
```

旧根在开始时使用浏览器默认名称 `root`。如果宿主全局禁用了根捕获，按需在旧状态局部恢复。`[data-route-title]` 放在标题内层，避免与外层的布局动画竞争。转场接管首屏时，单独记录本次访问已入场，临时属性删除后也不要重播首屏动画。

### 2. 在保留的布局里协调 React 提交

复制 [route-capture.ts](../assets/route-capture.ts) 到布局旁。模板只关心文档的视觉更新，不请求数据，也不读写 history。下面是两个同级栏目在 Next.js App Router 中的最小接法。把链接路径换成实际路径。布局须在两条路由上保留，同一时刻只有一个主内容区。

```tsx
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { use, useLayoutEffect, useRef, type ReactNode } from "react";
import { prepareRouteCapture, type RouteMotion } from "./route-capture";

const links = [
  { path: "/type", text: "排版" },
  { path: "/photo", text: "摄影" },
];

type Trip = {
  to: string;
  keyboard: boolean;
  motion?: ReturnType<typeof prepareRouteCapture>;
};

export default function SectionLayout({ children }: { children: ReactNode }) {
  const path = usePathname();
  const main = useRef<HTMLElement>(null);
  const trip = useRef<Trip | null>(null);
  const keyboard = useRef(false);

  function begin(to: string, index: number) {
    trip.current?.motion?.cancel();
    trip.current = null;
    if (path === to) return;
    const from = links.findIndex((link) => link.path === path);
    const mode: RouteMotion = scrollY > 72 ? "quiet"
      : from < 0 ? "page" : index > from ? "next" : "previous";
    trip.current = {
      to,
      keyboard: keyboard.current,
      motion: keyboard.current ? undefined : prepareRouteCapture(mode),
    };
  }

  const arrival = trip.current?.to === path ? trip.current : null;
  if (arrival?.motion) use(arrival.motion.beforeCommit);

  useLayoutEffect(() => {
    const current = trip.current;
    if (!current) return;
    if (current.to !== path) {
      current.motion?.cancel();
      trip.current = null;
      return;
    }
    // 在此按路由策略对齐位置，再让浏览器采集新状态。
    if (current.keyboard) main.current?.focus({ preventScroll: true });
    current.motion?.arrived();
    trip.current = null;
    return () => current.motion?.cancel();
  }, [path]);

  useLayoutEffect(() => () => trip.current?.motion?.cancel(), []);

  return (
    <>
      <nav data-route-bar className="sticky top-0 z-10 flex gap-4 bg-background">
        {links.map(({ path: to, text }, index) => (
          <Link
            key={to}
            href={to}
            aria-current={path === to ? "page" : undefined}
            onClick={(event) => { keyboard.current = event.detail === 0; }}
            onNavigate={() => begin(to, index)}
          >
            {text}
          </Link>
        ))}
      </nav>
      <main ref={main} tabIndex={-1}>{children}</main>
    </>
  );
}
```

`beforeCommit` 是一次导航持有的稳定 thenable。首次被读取时才把捕获排到微任务，避免渲染期间直接写 DOM。旧图拍完，更新回调释放 `beforeCommit`，同时返回等待新 DOM 的 Promise。`arrived()` 设置 `data-route-live` 后才释放第二个 Promise。两条路径的所有取消出口都必须放行这两个等待。

示例限定为两个路径明确、没有独立加载占位页的栏目。若 `loading.tsx`、重定向或流式边界让布局先于目标内容提交，要把就绪信号移到真实首屏所在边界，或放弃这次捕获。接入项目已有的路由错误、取消和重定向通知时同步调用 `cancel()`。只靠 `router.push()` 返回、一次 `requestAnimationFrame` 或 URL 改变都无法确认新 DOM 已经就绪。

### 3. 让顶部菜单和路由并行

- 让 `Link` 保留预取、修饰键、新窗口与历史。只在选定的站内导航上登记过渡。锚点、筛选、同页、下载和外链按原逻辑处理。键盘激活直接交接焦点。
- 原有 Motion 导航可用 `useOptimistic(pathname)` 暂存选择，`startTransition(() => choose(to))` 更新视觉高亮。`aria-current` 只认已提交的路径。可重定向的弹簧继续控制选中块，别把导航组件按 pathname 重新挂载。
- 预取命中导致展开菜单高度跳变时，先收起菜单并立即发请求。只在拍旧图前短暂观察实际高度。观察器需要上限、重新展开和取消出口。菜单本来收着就跳过。
- 从深处切出或恢复到深处，只做短淡化。只有明确的页顶入口才主动归零。已有历史恢复能满足需求时保持原样。确需做反向动画时，用相邻历史条目的 `navigation.currentEntry.key` 配对，保留双方位置，方向取反。超过容量丢弃旧记录，缺少键时交还浏览器。不要覆盖框架的 `history.state`。
- 后退时如果旧 DOM 被目标滚动位置污染，在可识别的历史遍历中提前捕获。只在旧 DOM 仍连接且捕获未完成时临时保护离开位置，提交后再对齐目标。模板默认让浏览器处理前进后退。

## AI Agent 执行步骤

1. 从代码和实测确认现有路由、加载边界、页眉、正文、文章详情、主题切换各自由谁管理。列出哪些链接应该触发本次转场。
2. 在桌面和手机截取两端，量分隔线、标题、导航的位置。先定不动的元素，再定同级方向、跨分组方向和深滚动降级条件。
3. 优先跑通一条最短路径。在 89、90、150 ms 暂停，核对旧图、遮罩和真实链接。先修复命中与回退，再加共享装饰。
4. 接入路由，验证慢请求期间仍能改选，目标提交前后各只有一次放行。再处理菜单弹簧、初次入场去重、键盘与焦点。
5. 比较冷启动与第二次访问。昂贵场景先用静态首帧，滚动静止且过渡结束后再初始化，离开时取消。只有性能记录证明首帧栅格化跳过交接，才考虑短暂控制开头几帧。不要接管整页所有动画。
6. 跑类型检查、生产构建和下方验收。记录使用的引擎、实际设备或模拟环境、未覆盖路径。

## 参数校准

以下是 [QiuVision 的交互拆解](https://blog.qiuyedx.com/visual-frontend/19) 所用的一组起点。替换项目时，先看字号、底色、布局和已有菜单的实际高度，再选数值。

| 条件 | 示例设置 | 核对点 |
| --- | --- | --- |
| 跨分组 | 320 ms，标题下方 9 px | 只有标题内层归位，正文和滚动容器不平移 |
| 同级有序 | 285 ms，水平 9–16 px | 反向切换时方向相反，跳多个栏目仍限幅 |
| 任一端已滚过 72 px | 200 ms，只淡化 | 关闭跨屏分隔线、图形配对和位移 |
| 文字交接 | 第 90 ms，旧图趋近 .32 后归零，遮罩从 .68 降到零 | 过渡前后对比度接近，旧新文字不叠加 |
| 等待旧图捕获和新 DOM 提交 | 最长 380 ms，超时释放两端 | 不包括请求等待和播放时间 |

## 常见坑与修复

### 坑 1 · 动画里点文章要点两次

**现象**　`pointerdown` 交给 HTML，`pointerup` 才到链接，最后 `click` 仍落在 HTML。

**原因**　[规范的绘制与命中规则](https://www.w3.org/TR/css-view-transitions-1/)会让动画阶段参与捕获的元素和内容跳过原位置的命中。只给伪元素加 `pointer-events: none` 不足以让下面的链接恢复。

**修复**　在 `mounted.release()` 前设置 `root.dataset.routeLive = ""`，使新根不命名。检查新导航、链接卡片的祖先是否另有 `view-transition-name`。`pointerdown` 只负责打断，事件派发时目标已经确定。更新回调期间浏览器还会短暂抑制渲染，不能把网络等待放进去。

### 坑 2 · 重影或开头透出下一页

**现象**　旧字留在新字背后，或第 0 ms 就能看到下一页。

**原因**　两段动画都用了 `both`，或者根组底色半透明。

**修复**　旧图底层 `opacity: 0` 配 `backwards`，根组不透明底色配延迟和 `forwards`。暂停在 89 ms 时旧图约 .33、根组为 1。90 ms 时旧图为 0、根组为 .68。单独命名的装饰不按这两个值判断。

### 坑 3 · 页面挂住、改选后上一页闪回

**现象**　长时间只剩快照，快速改选触发两次动画，或上一段结束时清掉新样式。

**原因**　过早启动捕获、两边互等、渲染重试重新创建 Promise，或旧任务无条件清理全局属性。

**修复**　每次意图只建一个任务，先 `captured.release()` 再 `return mounted.promise`。清理要幂等且检查当前任务归属。`skipTransition()` 只跳过视觉效果，过时更新仍需路由或任务标识过滤。等待请求时收到滚动、指针、键盘或可见性变化就放弃本次视觉效果。

### 坑 4 · 自动化通过，用户手快还是点不到

**现象**　普通 `locator.click()` 通过，转场中段点卡片却没反应。

**原因**　自动等待、自动滚动或截图禁用动画，可能使测试跨过真正的故障窗口。

**修复**　只在测试环境中，在导航前装上暂停钩子。若项目主动推进开头几帧，在它交还播放权后再暂停。示例针对上面的 CSS，保持浏览器动效开启。

```tsx
await page.evaluate(() => {
  const start = document.startViewTransition.bind(document);
  document.startViewTransition = ((...args: Parameters<typeof start>) => {
    const transition = start(...args);
    if (document.documentElement.hasAttribute("data-route-motion")) {
      void transition.ready.then(() => {
        for (const a of document.getAnimations()) {
          const pseudo = (a.effect as KeyframeEffect | null)?.pseudoElement;
          if (!pseudo?.startsWith("::view-transition")) continue;
          a.pause();
          a.currentTime = 150;
        }
      }, () => {});
    }
    return transition;
  }) as typeof start;
});

await page.locator('nav a[href="/photo"]').click();
await page.waitForFunction(() => document.getAnimations().some((a) =>
  a instanceof CSSAnimation && a.animationName === "route-unveil" &&
  a.playState === "paused" && a.currentTime === 150
));
const point = await page.evaluate(() => {
  const a = document.querySelector<HTMLAnchorElement>("main a")!;
  const box = a.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  if (!a.contains(document.elementFromPoint(x, y))) throw Error("首击无法命中");
  return { x, y, href: a.href };
});
await page.mouse.click(point.x, point.y);
await page.waitForURL(point.href);
```

在独立的 Playwright 页面里执行，链接应预先位于视口内。检查完关闭该页面或还原钩子。再测页眉按钮，确认按下、抬起与最终点击都归属同一个可操作元素。

### 坑 5 · 从列表首屏点开文章，返回链接被固定页眉盖住

**现象**　在 390 px 宽的触屏模拟里，列表滚过 64 px 时打开第一张卡片。新页也停在 64 px，原本距顶部 90 px 的返回链接出现在 26 px 处，正中央点到了导航。列表停在 0 或滚动很远时却正常。

**原因**　路由可能保留新页面仍在视口内时的小幅偏移。它与坑 1 的区别是过渡结束后仍点不到。测试若先把卡片居中，也会抹掉故障起点。

**修复**　只针对明确要从页顶开始的新入口，在布局提交后、`arrived()` 之前执行 `window.scrollTo({ top: 0, behavior: "instant" })`。有恢复目标时优先还原，锚点、刷新和普通历史遍历仍由原逻辑管理。回归时先把列表滚动到小于页眉预留高度的位置，保持原位点击可见卡片，再用坐标轻触返回链接并核对原位置和焦点。

## 验收清单

- [ ] 直接访问与刷新只有一次首屏入场。页面只有一个主内容区，页眉 DOM 保留。
- [ ] 交接前后无文字重影、无空白帧。没有误配的共享名称，窄屏插画不越过正文。
- [ ] 在中段点第一张卡片一次就进详情。后退时焦点和位置符合项目原行为。主题按钮与导航同样可以立即使用。
- [ ] 慢请求中改选、连续反向、滚动、隐藏页面、改变窗口大小或偏好后，旧过渡不复活，无残留属性和阻塞的 Promise。
- [ ] 浅滚动进入时返回链接可点，后退再前进时两页各自恢复位置。修饰键、新标签、锚点、同页及原有详情切换无额外动画。
- [ ] 键盘、减少动态效果和无 API 环境可到达相同内容。暗色、浅色及触屏下无横向溢出。
- [ ] TypeScript、生产构建通过。没有全局样式污染其他主题或文章过渡，没有 CSS 和 Motion 同时写同一属性。
