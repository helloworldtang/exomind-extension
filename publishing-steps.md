# 上架操作步骤（Chrome / Edge 两条线）

> **状态（2026-12-13）：Edge 线已提交，In review**（微软口径 7 个工作日内回话）。
> Store ID `0RDCK9H3J8HD` · Product ID `c7c460e5-db90-4fa5-82a3-dc3f102733df` · CRX ID `hfpoclimfcfnaighnoimbmkjabaggjem`。
> Chrome 线=卡在缺 Google 支持的外币卡，办卡解锁后照第一节走（物料全部现成）。
>
> 配套文件：
> - 填表物料（照抄）：`store-listing.md`（含英文审核文案第六节）
> - 上传包：`dist/exomind-clipper-v0.4.3.zip`；素材：`dist/shots/` 三件
> - 隐私政策（已上线）：`https://exomind.ai-as.cn/privacy`

---

## 〇、Edge 线（免费，先走这条）

**要求已核实**：Microsoft 账户（MSA）注册 Partner Center，免费无费用；MV3 zip 直接用；logo 128×128（仓内 `icons/icon-128.png` 就是）；截图 1080×1080 正方形 PNG/JPG，1~10 张；2026-09 起 Edge 官方承诺加速审核。

### 1. 注册开发者（无任何费用）

1. 准备 Microsoft 账户（outlook/hotmail 都行；用现有邮箱注册也可以，`signup.live.com`）
2. 访问 `https://partner.microsoft.com/dashboard/microsoftedge`
3. 选 **Individual（个人）** 账户类型 → 验证邮箱 → 完成。国内网络可直连，不需要信用卡

### 2. 创建新扩展

1. Partner Center 左侧 **Overview → Create new extension**
2. 上传 `dist/exomind-clipper-v0.4.3.zip`
3. 版本说明（Notes for certification）填一句：`v0.4.3：网页剪藏工具，支持豆包/DeepSeek/千问会话正文捕获与长会话扫掠`

### 3. 填表（照 `store-listing.md` 抄）

| 字段 | 内容 | 来源 |
|---|---|---|
| 显示名称 | ExoMind 剪藏 | 物料文件第一节 |
| 简短描述 | 看到好内容，一键存进你的知识飞轮 | 同上 |
| 描述 | 详细描述全文 | 同上 |
| 类别 | Productivity | — |
| 隐私政策 URL | `https://exomind.ai-as.cn/privacy` | — |
| 网站 | `https://exomind.ai-as.cn` | — |
| 支持联系方式 | exomind@foxmail.com | — |

### 4. 视觉素材（⚠️ 规格以 Partner Center 表单实测为准，2026-12-13）

**Edge 表单实测规格**：截图 1280×800 或 640×400（≤6 张）；Small promotional tile 精确 440×280；
Large promotional tile 1400×560（可选）；Store logo ≥128×128 方形。~~1080×1080~~ 为过时资料，作废。
Chrome 商店同规格（1280×800），同一套图两商店通用。

`dist/shots/` 最终三件（用不到的已删）：
- **截图**：`screenshot-1280x800-场景A-repo页.png` / `screenshot-1280x800-场景B-exomind首页.png`
- **Small promo tile**：`promo-small-440x280.png`（PIL 生成，品牌蓝+图标+卖点）
- Store logo 用仓内 `icons/icon-128.png`
- 制作法：ego-lite 带 `--load-extension` 启动（独立 profile）→ playwright-core 过 CDP 注入 API key →
  popup.html 实拍（**「最近存入」已替换为中性示例条目，个人数据不外泄**）→ PIL 圆角投影合成

### 5. 提交

- Submission options：Visibility=Public，Markets=全部，免费
- **Submit** → 状态 `In review`，预计数小时~数天
- 过审后商店链接可分享；发新版 = bump `manifest.json` version → 重打 zip → Create new submission

---

## 一、Chrome 线（等外币卡就绪后走）

**卡点（2026-12-13）**：注册要经 Google Payments 一次性交 $5，需要一张国际信用卡
（Visa/Mastercard，国内银联单标卡不行）。**解法不难**：任一银行的人民币/美元双币或
全币种 Visa/Mastercard 信用卡都可以，办一张即可解锁。其余前置照旧：

1. **代理**：`chrome.google.com` 与 `pay.google.com` 全程国际网络
2. **Google 账号两步验证**：myaccount.google.com → 安全性 → 两步验证（没开会被结账拦）
3. 访问 `https://chrome.google.com/webstore/devconsole` → 同意协议 → Pay Registration Fee（$5 一次性，终身）
4. **New item** 上传 zip → 权限声明按物料文件第二节逐权限填
5. Store listing 标签照物料文件抄 + 截图 1280×800（1~3 张）
6. Privacy 标签：单用途声明+权限理由+勾 Website content（其余不勾）+ 隐私政策 URL 填同域地址
7. Distribution：Public / 全地区 / 免费
8. **Submit for review** → 数小时~数天

若注册时再弹手机号验证（10-27 卡过的那个）：换浏览器/换代理节点重试，还不行换账号比硬试快。

---

## 附：重打包命令（发新版时）

```bash
cd /Users/tangcheng/workspace/github/exomind/exomind-extension
# 1. 改 manifest.json 的 version（同一版本号不能重复上传）
# 2. 重打 zip
rm -f dist/exomind-clipper-v<X.Y.Z>.zip
zip -qr dist/exomind-clipper-v<X.Y.Z>.zip manifest.json src icons -x "*.DS_Store"
```

---

**参考**：[CWS 开发者注册](https://developer.chrome.com/docs/webstore/register) ·
[Edge 发布指南](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension) ·
[Edge 开发者政策](https://learn.microsoft.com/en-us/legal/microsoft-edge/extensions/developer-policies)

---

## 附录：Edge 提交实测记录（2026-12-13，供 Chrome 线与后续发版参考）

1. **注册循环弹回**是微软服务端已知 bug（2026-11 起批量报告，GitHub MicrosoftEdge-Extensions #905 等）——本次实际解决路径：账户设置 → 计划 → Microsoft Edge 卡片「开始」（不是从 dashboard/microsoftedge/overview 直进）。
2. **审核说明注意事项（certification notes）只在 tester 问题选 Yes 时可填**；选 Yes 语义成立（"or any other info"=给测试指引，不含真实凭证）。
3. 数据声明只勾 **Website content**；三项 compliance certification 全勾。
4. 截图规格以表单实测为准（1280×800/640×400），网上旧资料（1080²）不可信。
5. 流程顺序：Packages 上传 → Availability → Properties（Category/Website/Support/Mature 不勾）→ Privacy（单一用途+逐权限理由+Remote code No+数据声明+政策 URL+三认证）→ Store listings（名称/描述/logo/截图/promo tile/搜索词）→ Submit your extension（tester 问题+notes）→ Publish。
