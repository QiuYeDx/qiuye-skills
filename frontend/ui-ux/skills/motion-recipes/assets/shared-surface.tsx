"use client";

/**
 * 共享浮层：一个表面在多个目标之间滑动变形（motion-recipes Case 11）。
 * 依赖 react、react-dom 与 motion；外观用 Tailwind 类名，通过 className / layerClassName 替换。
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  animate,
  cancelFrame,
  frame,
  frameData,
  motion,
  useMotionValue,
  useReducedMotion,
  type MotionValue,
} from "motion/react";

/* ---------------- 参数：每一对都是 [连续扫过, 从容移动] ---------------- */

type Range = readonly [fast: number, calm: number];

const PACE_MS: Range = [50, 280]; // 上一条内容停留多久算「快」/「慢」
const MOVE_DURATION: Range = [0.22, 0.36];
const SIZE_RATIO = 0.7; // 宽高先于位移到位
const FADE_IN: Range = [0.12, 0.3];
const FADE_OUT: Range = [0.08, 0.18];
const FADE_IN_EASE = [0.2, 0, 0.2, 1] as const;
const FADE_OUT_EASE = [0.3, 0, 0.6, 1] as const;
const START_OPACITY: Range = [0.5, 0]; // 扫过时从半透明开始，始终有一层可读
const BLUR: Range = [1, 4];
const SHIFT: Range = [3, 10];
const SHIFT_REACH = 40; // 目标相距不足这么远时，位移按比例缩小
const EDGE_FADE = { x: 12, y: 6 }; // 不超过内容层的内边距
const MAX_EXITING = 3;
const VIEWPORT_PADDING = 8;

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max));
const mix = ([fast, calm]: Range, pace: number) => fast + (calm - fast) * pace;
const paceOf = (ms: number) => clamp((ms - PACE_MS[0]) / (PACE_MS[1] - PACE_MS[0]), 0, 1);
const snap = (v: number) => Math.round(v * window.devicePixelRatio) / window.devicePixelRatio;

/**
 * 按视觉时长换算出物理参数，手感与 visualDuration + bounce: 0 相同。
 * 不直接写 visualDuration / duration：较新的 Motion 会忽略这类弹簧的初速度，换目标时先顿一下。
 */
function moveSpring(pace: number, ratio = 1) {
  const frequency = (2 * Math.PI) / (mix(MOVE_DURATION, pace) * ratio * 1.2);
  return {
    type: "spring",
    stiffness: frequency ** 2,
    damping: 2 * frequency, // 临界阻尼，不回弹
    mass: 1,
    restDelta: 0.05, // 默认 0.5px 会在最后直接跳到位
    restSpeed: 1,
  } as const;
}

type Spring = ReturnType<typeof moveSpring>;

/* ---------------- 可以高频换目标的一组弹簧 ---------------- */

/**
 * 一组一起换目标的数值。每帧采样一次数值与速度；换目标时从「上一帧的数值 + 采样的速度」出发。
 * 不用 MotionValue.getVelocity()：一帧里换好几次目标时，它会把坐标换算的跳变和不到 1ms 间隔里的
 * 取整误差当成速度，逐次放大，元素会被甩飞。
 */
function useRetargetable<K extends string>(values: Record<K, MotionValue<number>>) {
  const valuesRef = useRef(values); // MotionValue 的引用不变，只取第一次的
  const sample = useRef<{ at: number; value: Partial<Record<K, number>>; velocity: Partial<Record<K, number>> }>({
    at: 0,
    value: {},
    velocity: {},
  });

  useEffect(() => {
    const read = () => {
      const s = sample.current;
      const elapsed = (frameData.timestamp - s.at) / 1000;
      if (elapsed <= 0) return;
      for (const key of Object.keys(valuesRef.current) as K[]) {
        const value = valuesRef.current[key].get();
        s.velocity[key] = (value - (s.value[key] ?? value)) / elapsed;
        s.value[key] = value;
      }
      s.at = frameData.timestamp;
    };
    frame.postRender(read, true);
    return () => cancelFrame(read);
  }, []);

  /** 直接到位，清掉速度 */
  const seat = useCallback((key: K, value: number) => {
    valuesRef.current[key].jump(value);
    sample.current.value[key] = value;
    sample.current.velocity[key] = 0;
  }, []);

  /** 从 from（上一帧的数值，可以换算过坐标）带着当前速度滑向 to */
  const glide = useCallback((key: K, from: number, to: number, spring: Spring) => {
    const s = sample.current;
    valuesRef.current[key].jump(from);
    s.value[key] = from;
    // 数值停在上一帧，时钟也从上一帧算起，否则每换一次目标就停顿一下
    const current = frameData.isProcessing ? frameData.timestamp : performance.now();
    const delay = -clamp(current - s.at, 0, 32) / 1000;
    animate(valuesRef.current[key], to, { ...spring, velocity: s.velocity[key] ?? 0, delay });
  }, []);

  return { seat, glide };
}

/* ---------------- 状态 ---------------- */

interface Transition {
  pace: number;
  shift: { x: number; y: number };
}

interface Layer {
  id: number;
  key: string;
  anchor: Element;
  content: ReactNode;
  at: number;
  enter?: Transition; // 没有值：随表面一起出现，或直接替换
  exit?: Transition;
}

export interface SurfaceState {
  open: boolean;
  layers: Layer[];
}

/** 沿两个目标中心的实际连线滑动，幅度随距离与节奏收放 */
function contentShift(from: Element, to: Element, pace: number) {
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const distance = Math.hypot(dx, dy);
  if (distance < 1) return { x: 0, y: 0 };
  const amount = mix(SHIFT, pace) * Math.min(1, distance / SHIFT_REACH);
  return { x: (dx / distance) * amount, y: (dy / distance) * amount };
}

export function useSharedSurface({ closeDelay = 100 } = {}) {
  const reduced = useReducedMotion() ?? false;
  const [state, setState] = useState<SurfaceState>({ open: false, layers: [] });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  /** 显示或换目标。key 标识内容：相同时原地更新，不同时交叉淡入 */
  const show = useCallback(
    (key: string, anchor: Element, content: ReactNode) => {
      clearTimeout(timer.current);
      const at = performance.now();
      setState(({ layers }) => {
        const top = layers.at(-1);
        if (top?.key === key) {
          return { open: true, layers: [...layers.slice(0, -1), { ...top, anchor, content }] };
        }
        const next: Layer = { id: (top?.id ?? 0) + 1, key, anchor, content, at };
        if (!top || reduced) return { open: true, layers: [next] };
        const pace = paceOf(at - top.at);
        const transition = { pace, shift: contentShift(top.anchor, anchor, pace) };
        const exiting = layers
          .map((layer) => (layer.exit ? layer : { ...layer, exit: transition }))
          .slice(-MAX_EXITING);
        return { open: true, layers: [...exiting, { ...next, enter: transition }] };
      });
    },
    [reduced],
  );

  /** 延迟隐藏：跨过目标之间的缝隙时表面不消失，才能继续滑 */
  const hide = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState((s) => ({ ...s, open: false })), closeDelay);
  }, [closeDelay]);

  const removeLayer = useCallback((id: number) => {
    setState((s) => ({ ...s, layers: s.layers.filter((layer) => layer.id !== id) }));
  }, []);
  const clear = useCallback(() => {
    setState((s) => (s.open ? s : { open: false, layers: [] }));
  }, []);

  return { state, show, hide, removeLayer, clear, reduced };
}

/* ---------------- 内容层 ---------------- */

interface Size {
  w: number;
  h: number;
}

function ContentLayer({
  layer,
  width,
  height,
  className,
  onMeasure,
  onExited,
}: {
  layer: Layer;
  width: MotionValue<number>;
  height: MotionValue<number>;
  className?: string;
  onMeasure: (id: number, size: Size) => void;
  onExited: (id: number) => void;
}) {
  const { id, enter, exit, content } = layer;
  const ref = useRef<HTMLDivElement>(null);
  const size = useRef<Size | null>(null);
  const opacity = useMotionValue(enter ? mix(START_OPACITY, enter.pace) : 1);
  const slideX = useMotionValue(enter?.shift.x ?? 0);
  const slideY = useMotionValue(enter?.shift.y ?? 0);
  const blur = useMotionValue(enter ? mix(BLUR, enter.pace) : 0);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const filter = useMotionValue(enter ? `blur(${mix(BLUR, enter.pace)}px)` : "none");

  // 位移 = 与表面中心对齐 + 滑动。写在 transform 里，文字不随宽度被布局取整而抖动；停稳时恰好为 0
  const place = useCallback(() => {
    if (!size.current) return;
    x.set((width.get() - size.current.w) / 2 + slideX.get());
    y.set((height.get() - size.current.h) / 2 + slideY.get());
  }, [width, height, slideX, slideY, x, y]);

  useLayoutEffect(() => {
    const stops = [width, height, slideX, slideY].map((value) => value.on("change", place));
    stops.push(blur.on("change", (v) => filter.set(v < 0.05 ? "none" : `blur(${v}px)`)));
    return () => stops.forEach((stop) => stop());
  }, [width, height, slideX, slideY, blur, filter, place]);

  // 用 computed style 而不是 getBoundingClientRect：后者会受祖先缩放影响
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || exit) return;
    const measure = () => {
      const style = getComputedStyle(element);
      const next = { w: Math.ceil(parseFloat(style.width)), h: Math.ceil(parseFloat(style.height)) };
      if (size.current?.w === next.w && size.current.h === next.h) return;
      size.current = next;
      place();
      onMeasure(id, next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [id, exit, onMeasure, place]);

  // 动画的是 MotionValue（主线程），与表面同一个时钟，被打断时从当前值继续
  const enterRef = useRef(enter);
  useLayoutEffect(() => {
    const t = enterRef.current;
    if (!t) return;
    const fade = { duration: mix(FADE_IN, t.pace), ease: FADE_IN_EASE };
    const spring = moveSpring(t.pace);
    animate(opacity, 1, fade);
    animate(blur, 0, fade);
    animate(slideX, 0, spring);
    animate(slideY, 0, spring);
  }, [opacity, blur, slideX, slideY]);

  useLayoutEffect(() => {
    if (!exit) return;
    const fade = { duration: mix(FADE_OUT, exit.pace), ease: FADE_OUT_EASE };
    const spring = { ...moveSpring(exit.pace), velocity: 0 };
    animate(blur, mix(BLUR, exit.pace), fade);
    animate(slideX, -exit.shift.x, spring);
    animate(slideY, -exit.shift.y, spring);
    animate(opacity, 0, { ...fade, onComplete: () => onExited(id) });
  }, [exit, id, onExited, opacity, blur, slideX, slideY]);

  return (
    <motion.div
      ref={ref}
      data-layer
      aria-hidden={exit ? true : undefined}
      className={className}
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        boxSizing: "border-box",
        width: "max-content",
        pointerEvents: exit ? "none" : undefined,
        willChange: "transform, opacity",
        x,
        y,
        opacity,
        filter,
      }}
    >
      {content}
    </motion.div>
  );
}

/* ---------------- 表面 ---------------- */

const FADE_MASK: CSSProperties = {
  maskImage:
    "linear-gradient(to right, transparent, #000 var(--fade-x), #000 calc(100% - var(--fade-x)), transparent), " +
    "linear-gradient(to bottom, transparent, #000 var(--fade-y), #000 calc(100% - var(--fade-y)), transparent)",
  maskComposite: "intersect",
};

export function SharedSurface({
  surface,
  side = "top",
  gap = 8,
  className = "rounded-xl bg-neutral-900 text-white shadow-lg",
  layerClassName = "max-w-[280px] px-3 py-1.5 text-sm",
}: {
  surface: ReturnType<typeof useSharedSurface>;
  side?: "top" | "bottom";
  gap?: number;
  className?: string;
  layerClassName?: string;
}) {
  const { state, removeLayer, clear, reduced } = surface;
  const { open, layers } = state;
  const top = layers.at(-1);
  const visible = top !== undefined;

  // 位置 = 基准（逐帧跟随目标，不加弹簧）+ 偏移（弹簧收回 0）。滚动只改基准，形变中也贴着目标
  const baseX = useMotionValue(0);
  const baseY = useMotionValue(0);
  const offsetX = useMotionValue(0);
  const offsetY = useMotionValue(0);
  /** 朝向目标那条边的中点离终点的距离 */
  const glideX = useMotionValue(0);
  const glideY = useMotionValue(0);
  const width = useMotionValue(0);
  const height = useMotionValue(0);
  const opacity = useMotionValue(0);

  const { seat, glide } = useRetargetable({ glideX, glideY, width, height });

  const clipRef = useRef<HTMLDivElement>(null);
  const sizes = useRef(new Map<number, Size>());
  const topRef = useRef(top);
  const goal = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const laidOut = useRef<number | null>(null);

  const sync = useCallback(() => {
    if (!goal.current) return;
    // 宽高与位移快慢不同：以朝向目标的边的中点为准换算左上角，长高时那条边不动
    offsetX.set(glideX.get() + (goal.current.w - width.get()) * 0.5);
    offsetY.set(glideY.get() + (goal.current.h - height.get()) * (side === "top" ? 1 : 0));

    // 内容暂时比表面大时边缘渐隐，宽度等于单侧超出量
    const clip = clipRef.current;
    if (!clip) return;
    let overX = 0;
    let overY = 0;
    sizes.current.forEach((s) => {
      overX = Math.max(overX, (s.w - width.get()) / 2);
      overY = Math.max(overY, (s.h - height.get()) / 2);
    });
    const fading = overX > 0.1 || overY > 0.1;
    clip.style.setProperty("--fade-x", `${Math.min(overX, EDGE_FADE.x)}px`);
    clip.style.setProperty("--fade-y", `${Math.min(overY, EDGE_FADE.y)}px`);
    Object.assign(clip.style, fading ? FADE_MASK : { maskImage: "", maskComposite: "" });
  }, [side, glideX, glideY, width, height, offsetX, offsetY]);

  useLayoutEffect(() => {
    const stops = [glideX, glideY, width, height].map((value) => value.on("change", sync));
    return () => stops.forEach((stop) => stop());
  }, [glideX, glideY, width, height, sync]);

  const relayout = useCallback(
    (kind: "jump" | "morph" | "follow") => {
      const layer = topRef.current;
      const size = layer && sizes.current.get(layer.id);
      if (!layer || !size || !layer.anchor.isConnected) return;
      const rect = layer.anchor.getBoundingClientRect();
      const maxX = document.documentElement.clientWidth - size.w - VIEWPORT_PADDING;
      const next = {
        x: snap(clamp(rect.left + rect.width / 2 - size.w / 2, VIEWPORT_PADDING, maxX)),
        y: snap(side === "top" ? rect.top - gap - size.h : rect.bottom + gap),
        ...size,
      };
      const prev = goal.current;
      if (prev && kind === "follow" && prev.x === next.x && prev.y === next.y) return;
      // 换目标之前的可见位置与宽高：从这里接着走
      const visualX = baseX.get() + offsetX.get();
      const visualY = baseY.get() + offsetY.get();
      const edge = side === "top" ? 1 : 0;
      const fromW = width.get();
      const fromH = height.get();
      goal.current = next;
      baseX.jump(next.x);
      baseY.jump(next.y);
      if (kind === "follow") return;
      if (kind === "jump" || !prev) {
        seat("width", next.w);
        seat("height", next.h);
        seat("glideX", 0);
        seat("glideY", 0);
        sync();
        return;
      }
      const pace = performance.now() - layer.at < PACE_MS[1] ? (layer.enter?.pace ?? 1) : 1;
      const spring = moveSpring(pace);
      const sizeSpring = moveSpring(pace, SIZE_RATIO);
      glide("width", fromW, next.w, sizeSpring);
      glide("height", fromH, next.h, sizeSpring);
      glide("glideX", visualX - next.x - (next.w - fromW) * 0.5, 0, spring);
      glide("glideY", visualY - next.y - (next.h - fromH) * edge, 0, spring);
      sync();
    },
    [side, gap, baseX, baseY, offsetX, offsetY, width, height, seat, glide, sync],
  );

  // 子组件的 layout effect 先跑：内容层测量 → 表面排布，都在绘制之前
  const onMeasure = useCallback(
    (id: number, size: Size) => {
      sizes.current.set(id, size);
      // 已经排布过的层自己变了大小（异步内容、换行）：同样形变过去
      if (laidOut.current === id) relayout(reduced ? "jump" : "morph");
    },
    [relayout, reduced],
  );

  useLayoutEffect(() => {
    topRef.current = top;
    for (const id of [...sizes.current.keys()]) {
      if (!layers.some((layer) => layer.id === id)) sizes.current.delete(id);
    }
    if (!top) {
      laidOut.current = null;
      goal.current = null;
    } else if (laidOut.current !== top.id) {
      const first = laidOut.current === null;
      laidOut.current = top.id;
      relayout(first || reduced ? "jump" : "morph");
    }
    sync();
  }, [top, layers, reduced, relayout, sync]);

  // 出现 / 消失：退场途中再次显示时从当前不透明度反向回来
  useLayoutEffect(() => {
    if (!visible) return;
    const controls = animate(opacity, open ? 1 : 0, {
      duration: open ? 0.16 : 0.12,
      ease: "easeOut",
      onComplete: () => {
        if (!open) clear();
      },
    });
    return () => controls.stop();
  }, [open, visible, opacity, clear]);

  // 每帧读取目标位置：滚动、窗口变化、目标自身位移都能跟上
  useEffect(() => {
    if (!visible) return;
    const follow = () => relayout("follow");
    frame.read(follow, true);
    return () => cancelFrame(follow);
  }, [visible, relayout]);

  if (!visible) return null;
  return createPortal(
    <motion.div
      data-surface-root
      style={{ position: "fixed", top: 0, left: 0, zIndex: 50, pointerEvents: "none", x: baseX, y: baseY }}
    >
      <motion.div style={{ x: offsetX, y: offsetY, opacity }}>
        <motion.div data-surface className={className} style={{ position: "relative", width, height }}>
          <div
            ref={clipRef}
            style={{ position: "absolute", inset: 0, overflow: "hidden", borderRadius: "inherit" }}
          >
            {layers.map((layer) => (
              <ContentLayer
                key={layer.id}
                layer={layer}
                width={width}
                height={height}
                className={layerClassName}
                onMeasure={onMeasure}
                onExited={removeLayer}
              />
            ))}
          </div>
        </motion.div>
      </motion.div>
    </motion.div>,
    document.body,
  );
}
