# 取证方法

## 选工具

| 应用 | 取图和操作 |
| --- | --- |
| 网页、能在浏览器打开的预览 | 项目已有的 Playwright / Cypress；没有就用 `scripts/shoot.mjs`；零星补看用浏览器工具 |
| 要登录的网页 | 用户已登录的浏览器或项目的测试账号；不索要、不填写用户的真实密码 |
| Electron / Tauri | 渲染层能单独跑就当网页截；窗口、菜单、托盘要在真的应用里看 |
| iOS / Android | 模拟器截图（`xcrun simctl io booted screenshot`、`adb exec-out screencap -p`）加实际点按 |
| 原生桌面 | 系统截图或宿主提供的桌面操作工具 |
| 命令行、终端界面 | 录下真实输出，至少看窄终端、无颜色、出错三种情况 |

跑不起来时可以只看代码和用户给的截图，但报告里要写明哪些结论没有在运行中验证过。

## 用 shoot.mjs

```bash
node <本 skill>/scripts/shoot.mjs plan.json <输出目录>
node <本 skill>/scripts/shoot.mjs --sheet <输出目录> --per 6 --cols 3
```

计划和图片放临时目录，不放进用户的仓库。脚本自己开一个看不见的浏览器，不碰用户正在用的；每张图都是全新的无痕环境，没有登录状态。找不到浏览器时设 `CHROME_BIN`；画面用到 WebGL 时设 `CHROME_ARGS="--enable-unsafe-swiftshader --use-angle=swiftshader"`。

### 底图：一次铺开

```json
{
  "baseUrl": "http://127.0.0.1:5173",
  "matrix": {
    "pages": [
      { "name": "home", "url": "/", "waitFor": "h1" },
      { "name": "orders", "url": "/orders", "waitFor": "text=共" },
      { "name": "orders-empty", "url": "/orders?fixture=empty" }
    ],
    "viewports": [
      { "name": "desktop", "width": 1280, "height": 800 },
      { "name": "phone", "width": 390, "height": 844, "mobile": true }
    ],
    "themes": ["light", "dark"]
  }
}
```

`matrix` 默认截整页，文件名是 `页面-窗口-主题.png`。主题只改系统偏好（`prefers-color-scheme`）；应用自己管主题的，用网址参数或 `steps` 切换。

### 交互和标注：一张一张写

```json
{
  "baseUrl": "http://127.0.0.1:5173",
  "defaults": { "width": 1180, "height": 760, "scale": 1.5 },
  "shots": [
    {
      "name": "a1-unsaved",
      "url": "/settings/profile",
      "steps": [
        { "fill": { "target": "#bio", "text": "还没保存的内容" } },
        { "click": "text=通知" },
        { "click": "text=个人资料" },
        { "eval": "return document.querySelector('#bio').value" }
      ]
    },
    {
      "name": "a2-dialog",
      "url": "/rules",
      "steps": [{ "click": "text=添加规则" }, { "waitFor": "[role=dialog]" }],
      "marks": [{ "target": "[role=dialog] .people", "label": "勾选框贴着名字" }]
    }
  ]
}
```

| 字段 | 说明 |
| --- | --- |
| 定位 | CSS 选择器，或 `text=文字`（看得见、含这段文字的最小元素）；末尾加 `>>2` 取第 2 个 |
| `waitFor` | 真正的内容出现了才截，比固定等几秒可靠 |
| `steps` | `click`、`hover`、`fill`、`press`、`scrollTo`、`waitFor`、`wait`、`eval`（`return` 的值写进结果） |
| `marks` | 在元素外画框，`label` 是短标签，可以不写；走完步骤以后才画 |
| 其他 | `width`、`height`、`scale`、`theme`、`full`、`mobile`、`reduceMotion`、`settle`、`timeout` |

`click` 是真的鼠标点击：元素被挡住会报错，这本身可能就是一个发现。

### 先看结果，再看图

每次跑完先读命令行输出或 `manifest.json`：

- **失败**：打不开、等不到、找不到元素。这一张没有图，修好计划再截。
- **problems**：页面报错、`console.error`、404、弹出浏览器自带的确认框。逐条看是产品的问题还是环境的问题。
- **overflowX**：页面横向多出来的像素，窄窗口下尤其要看。
- **duplicates**：几张图一模一样。多半是步骤没生效，或者都截到了同一个加载页。

脚本管不了的：iframe 里面的元素定位不到（同源的可以用 `eval` 进去）；内容在内部容器里滚动时，`full` 只截得到一屏，要先 `scrollTo`；整页图最高 12000 像素。

## 废图从哪来

| 现象 | 原因 | 办法 |
| --- | --- | --- |
| 截到浏览器的错误页 | 服务还没起来就开始截 | 先请求一次、拿到正常结果再批量截 |
| 图是空的、半截的 | 数据没到就截了 | 用 `waitFor` 等真内容，不等容器 |
| 数字、开关和底图对不上 | 前面的点击改了服务端的假数据 | 底图先截；每轮交互前重启预览，或换一份数据 |
| “今天”“昨天”不对 | 假数据用固定时刻，页面用现在 | 让两边用同一个时刻，不要写成产品缺陷 |
| 两处数量不一致 | 假数据是分开编的 | 查代码里两处的来源，真的同源才算问题 |
| 深浅色或窗口没变 | 应用存了自己的设置 | 用应用自己的入口切 |
| 红框指错地方 | 文字匹配到了别的元素 | 换更具体的选择器，标注图也要打开看 |

## 怎么看得快又不漏

- 对照图每张 6 幅左右，每幅 600 宽还看得清布局和大部分文字。每幅默认只露出上面 460 高，手机图用 `--per 8 --cols 4 --width 390 --crop 1400` 单独拼。再小就只能看个大概，不能当“看过”。
- 截图很长时，裁成几段看，不要缩成一条。
- 建一张小表记录“页面 × 状态”看过没有，交付前对着它写范围。
- 对齐、宽度、间距用 `eval` 读 `getBoundingClientRect()`，不靠目测。

## 隐私和安全

- 优先用编造的数据。只能用真数据时，先告诉用户；截图里的人名、账号、聊天、路径要打码，或者不放进报告。
- 报告默认只给用户自己看。要发布到网上、发给别人之前，先确认。
- 不为了截图关掉安全设置、绕过登录，也不替用户同意条款。
