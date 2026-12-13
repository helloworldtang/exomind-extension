# Chrome Web Store 上架物料（v0.4.3）

> 上传包：`dist/exomind-clipper-v0.4.3.zip`（manifest.json + src/ + icons/，56KB）
> 开发者后台：https://chrome.google.com/webstore/devconsole

## 一、商店信息（Store listing 标签）

| 字段 | 内容 |
|---|---|
| 名称 | ExoMind 剪藏 |
| 简短描述（≤132 字符） | 看到好内容，一键存进你的知识飞轮 |
| 类别 | 效率工具 / Productivity |
| 语言 | 中文（简体） |

**详细描述**：

> 在网页里看到好内容，点一下就存进你的 ExoMind 知识飞轮——不切窗口、不复制粘贴、不用重新登录。
>
> 功能：
> • 一键存入：点工具栏图标，当前网页正文自动入库，弹窗内可改标题、补备注
> • 右键存入：任意页面右键 → 「存到 ExoMind」
> • 免登录：自动复用你在 exomind.ai-as.cn 的登录态，过期自动续
> • 存入可见：每次入库都有即时反馈，失败的条目可一键重试
>
> 需要一个 ExoMind 账号（https://exomind.ai-as.cn 注册）。
> 数据只发往你自己的 ExoMind 账号，本插件不收集、不出售任何数据。

**截图**（1~5 张，1280×800 或 640×400）：⬜ 待做——在真实浏览器装好插件后，对「popup 存入界面」「右键菜单」「成功反馈」各截一张。

## 二、隐私规范（Privacy 标签，审核重点）

**单一用途声明**：

> 将用户正在浏览的网页内容一键保存到用户自己的 ExoMind 知识库账号中。

**各权限使用理由**：

| 权限 | 理由 |
|---|---|
| `cookies` | 读取用户在 exomind.ai-as.cn（本插件配套服务）的登录 cookie，用于免手动登录地向用户自己的账号提交内容；不读取任何其他网站的 cookie |
| `storage` | 在本地保存用户的功能设置（如 API Key 兜底配置） |
| `contextMenus` | 提供右键菜单「存到 ExoMind」入口 |
| `activeTab` + `scripting` | 在用户主动触发存入时，读取当前标签页的正文内容用于保存 |
| `host_permissions`（exomind-api.ai-as.cn / exomind.ai-as.cn / auth.ai-as.cc） | 全部为插件配套服务自身的域名：提交内容、登录态续签；不访问任何第三方域名 |

**数据使用声明**（逐项勾选）：

- 收集/传输的数据类型：勾选 **Website content**（网页正文会发送到用户自己的 ExoMind 账号所在服务器）
- 不勾选：个人身份信息、健康信息、财务信息、身份验证信息（本插件只读取自家 cookie 用于鉴权转发，不将凭证传输给任何第三方）、通讯录、用户活动、网络监控
- 用途：不用于出售、不用于与无关第三方共享、不用于无关用途
- ⚠️ 勾选 Website content 后**必须填隐私政策 URL** → 见下方硬前置

## 三、硬前置：公开隐私政策页 ✅（2026-12-12 已上线）

**URL：`https://exomind.ai-as.cn/privacy`**（公网 200 实测，无登录墙）

- 服务端落地：`myExoMindManager` 仓 `/privacy` 路由 + 静态页，commit `b1d9cac`（本地）
- 坑：公开路由要**三处**登记（query.py 白名单 / nginx 匿名早拒 map / 护栏测试），漏第三处会在 nginx 层被 401 且应用日志不可见——本次实测踩中并已补齐，护栏测试已改为自动锁 `_PUBLIC_UI_PATHS`

## 四、分发设置（Distribution 标签）

- 可见性：公开（Public）——也可先「不公开列出（Unlisted）」拿一个只有链接可装的中间态，过审后再改公开
- 地区：全部
- 定价：免费

## 五、提交后

- 审核时长：此权限组合（host_permissions 仅自有域名）通常数小时~数天；`cookies` 权限有明确窄域理由，被人工复核属正常
- 被拒常见原因：权限理由与实际行为不符、隐私政策打不开、截图缺——三样都已备齐则风险低
- 过审后：manifest `version` 必须 bump 才能传新版（同一版本号不能重复上传）

## 六、审核文案（英文版，Edge 表单实测 2026-12-13，Chrome 线复用）

- **Single purpose**: Save the web page the user is viewing — its URL, title and main content — into the user's own ExoMind knowledge base with one click.
- **cookies**: Read the login cookie of the user's own ExoMind account (exomind.ai-as.cn only) so saved pages are submitted to the user's own account without re-login. No other site's cookies are read.
- **storage**: Store the user's local settings (e.g. the optional API key) and the short recent-submissions list shown in the popup.
- **contextMenus**: Provide the right-click menu entry "把这个网页存进知识飞轮" as an alternative way to save the current page.
- **activeTab**: Read the title and main text of the current tab only when the user clicks "save" or the context-menu entry, to capture the content the user wants to save.
- **scripting**: Inject the content-extraction function into the current tab upon the user's action, to read the page's visible text (including scrolling virtualized lists on AI-chat pages) before capture.
- **host_permissions**: All three hosts are the extension's own companion service: exomind-api.ai-as.cn receives the saved content, exomind.ai-as.cn holds the login session cookie used for authentication, auth.ai-as.cc enables silent session renewal. No third-party hosts are accessed.
- **Remote code**: No.
- **Data usage**: Website content only；三项 compliance certification 全勾。
