// 页面正文提取器：在页面上下文里执行（chrome.scripting.executeScript 的 func）。
// ⚠️ func 会被序列化后注入页面——函数体必须自包含，不能引用任何外部绑定，
// 策略表因此内联在本函数内。
//
// 架构与服务端 crawler/parsers 同构（WeixinParser 精确命中 → GenericParser 兜底）：
// 站点策略按 hostname 分发，generic 恒兜底。区别在于登录态 SPA 的 DOM 只存在于
// 用户浏览器里，站点策略只能建在插件侧。站点策略的 DOM 依据见 README。

export function pageExtractor() {
  // 语义噪音：读 innerText 前临时隐藏，读完恢复。不能用 cloneNode——脱离文档
  // 的节点 innerText 退化为 textContent，换行全丢。
  const NOISE = "nav,aside,header,footer,[aria-hidden='true'],textarea,[contenteditable='true']";
  // 控件词：孤立成行的按钮/标签文本（豆包「运行」「表格」，通用「复制」「分享」）
  const CONTROL_LINE = /^(运行|表格|复制|复制代码|分享|重新生成|继续生成|点赞|点踩|朗读|编辑|\w+\s*运行)$/;

  function readText(root, extraNoise = "") {
    const selector = extraNoise ? `${NOISE},${extraNoise}` : NOISE;
    const saved = [];
    root.querySelectorAll(selector).forEach((el) => {
      saved.push([el, el.style.display]);
      el.style.display = "none";
    });
    const text = root.innerText ?? "";
    saved.forEach(([el, display]) => (el.style.display = display));
    return text;
  }

  function cleanLines(text, drop = []) {
    const out = text
      .split("\n")
      .filter((l) => !CONTROL_LINE.test(l.trim()) && !drop.some((re) => re.test(l.trim())));
    // 尾部修剪：聊天输入框工具条（「对话/图像生成/更多」）不是语义标签，DOM 层
    // 剥不掉；按钮标签的文本特征是成串短行——从末尾往前删 ≤12 字短行直到实质内容
    while (out.length) {
      const last = out[out.length - 1].trim();
      if (!last || last.length <= 12) out.pop();
      else break;
    }
    // innerText 单换行在 markdown 渲染里黏连成一句，转段落换行；
    // &nbsp; 归一化成普通空格（千问问题卡实测用 nbsp，入库后影响检索）
    return out.join("\n").replace(/\n(?!\n)/g, "\n\n").replace(/\u00a0/g, " ");
  }

  // ---- 豆包策略（DOM 依据 2026-10-09/10 两轮实测探测）----
  // - document.title =「<会话标题> - 豆包」，会话级标题，剥品牌后缀即用
  // - 对话区在 <main>；侧栏是独立 <nav data-testid=chat_route_layout_leftside_nav>
  // - 噪音源都有稳定 testid：建议卡片 suggest_message_list、消息按钮排
  //   message_action_bar、底部技能条 guidance-skill-bar、输入框 chat_input、
  //   免责声明条 conversation_header_tip_text——DOM 级隐藏比文本正则稳
  // - 消息间时间戳「今天 14:47」无容器 testid，仍走文本层过滤；代码块/表格
  //   是私有组件（实测 main 内 pre/table 均为 0），结构保真 ROI 低，不做
  function doubao() {
    const title = document.title.replace(/\s*[-–—]\s*豆包\s*$/, "").trim();
    const container = document.querySelector("main") ?? document.body;
    const text = cleanLines(
      readText(
        container,
        '[data-testid="suggest_message_list"], [data-testid="message_action_bar"], ' +
          '[data-testid="guidance-skill-bar"], [data-testid="chat_input"], ' +
          '[data-testid="to-bottom-button"], [data-testid="conversation_header_tip_text"]'
      ),
      [
        // 免责声明实测是一行「AI 生成可能有误 请核实/注意核实」——前缀匹配,
        // 别按两行写死(2026-10-11 线上 raw 实证踩坑)
        /^AI ?生成可能有误/,
        /^(请|注意)核实$/,
        /^生成研究报告[:：]/,
        /^(今天|昨天)\s*\d{1,2}:\d{2}$/,
        /^\d{1,2}:\d{2}$/,
      ]
    );
    return { title, text };
  }

  // ---- DeepSeek 策略（DOM 依据 2026-11-28 实测探测，虚拟列表两轮实测）----
  // - document.title =「<会话标题> - DeepSeek」，会话级标题，剥品牌后缀即用；
  //   新对话页剥完是站名标语「探索未至之境」（title=「DeepSeek - 探索未至之境」），
  //   不是会话名，与「DeepSeek」「新对话」一起进黑名单，回退首条消息（首问）
  // - 整页无 main/nav/aside（与千问一样全 div 布局），generic 的语义排除
  //   失效——侧栏历史会话列表会整条混入实测实证，必须有专属容器
  // - 消息列表在 .ds-virtual-list-items（ds- 前缀设计系统类，非哈希工具类）；
  //   用户消息 .ds-message，回答正文 .ds-markdown.ds-assistant-message-main-content
  // - 消息列表是滑动窗口虚拟化（实测 20 屏高会话打开只挂载 4 条、滚到顶 14 条、
  //   回底卸到 13 条）——长会话直读只会拿到当前窗口，background 的 sweepStep
  //   扫掠先把全部消息强制挂载并逐条捕获（落 window.__exomindCapture），本策略
  //   按纵坐标排序拼装
  // - 公式是 KaTeX 渲染，innerText 读成逐符号碎行（实测 RoPE 公式整答碎成
  //   2336 字单字符行）；KaTeX 的 annotation 带 TeX 源码，读前替换成 $...$，
  //   读后还原渲染
  // - 噪音：引用角标 ds-markdown-cite（实测泄漏成「- 知乎 - 4」碎片行）、
  //   深度思考/智能搜索开关 ds-toggle-button、一切 button（聊天 UI 的控件
  //   从不放正文）；R1 思考块 .ds-think-content DOM 级剥除+「已思考（用时
  //   X 秒）」标记行文本层剥（用户拍板确定性剥离：思考文本占 R1 会话正文
  //   最高 ~45%，且折叠状态导致随机进出，剥除后输出确定性化）；搜索面板
  //   头部「搜索到 N 个网页」、免责声明无稳定容器（哈希类），走文本层过滤。
  //   代码块无 <pre>（私有渲染，缩进在可见文本层丢失）——与豆包同类已知
  //   限制，不做结构保真
  function deepseek() {
    const container = document.querySelector(".ds-virtual-list-items");
    // 新会话页没有虚拟列表（实测 vlCount=0）——无可存内容；回退 body 只会
    // 把侧栏历史整条漏进来
    if (!container) return { title: conversationTitle(host), text: "" };
    let title = conversationTitle(host);
    if (!title) {
      const q = document.querySelector(".ds-message");
      const t = q ? q.textContent.replace(/\s+/g, " ").trim() : "";
      if (t) title = t.length > 40 ? `${t.slice(0, 40)}…` : t;
    }
    // 扫掠捕获模式：background 已逐屏挂载并捕获，直接按位置拼装
    const cap = window.__exomindCapture;
    if (cap && cap.length) {
      const text = cleanLines(
        cap
          .slice()
          .sort((a, b) => a.y - b.y)
          .map((p) => p.t.trim())
          .filter(Boolean)
          .join("\n\n"),
        [
          /^搜索到\s*\d+\s*个网页$/,
          /^\d+\s*个网页$/,
          /^内容由\s*AI\s*生成，?\s*请(仔细)?甄别$/,
          // R1 思考块头部标记（思考文本已在捕获时 DOM 级剥除）
          /^已思考/,
        ]
      );
      delete window.__exomindCapture;
      delete window.__exoSweep;
      return { title, text };
    }
    // 单窗口直读（短会话，扫掠一轮即 done 不影响）
    const math = swapMath(container);
    const text = cleanLines(
      readText(container, ".ds-markdown-cite, button, [class*='ds-toggle-button'], .ds-think-content"),
      [
        /^搜索到\s*\d+\s*个网页$/,
        /^\d+\s*个网页$/,
        /^内容由\s*AI\s*生成，?\s*请(仔细)?甄别$/,
        /^已思考/,
      ]
    );
    restoreMath(math);
    return { title, text };
  }

  // ---- 千问策略（DOM 依据 2026-11-28 实测探测）----
  // - document.title 恒为「千问-阿里 AI 助手」，不含会话名——标题取站方
  //   自动会话名（侧栏活跃项，按 URL 会话 id 锁定），首问截断兜底
  // - 消息列表 .message-list-content-container；问题卡 .message-card-wrap.question
  //   （text 在 .question-text-card），回答卡 .answer-common-card
  // - 噪音（都在容器内实测泄漏过）：引用角标是 span[data-index]
  //   （options-item-* 为哈希类，data-index 属性稳定）；推荐追问 chip 是
  //   渲染在 markdown 里的 button，button 一并隐藏；联网搜索面板与回答
  //   正文是平级 message-card-* 兄弟块，其中不含 answer-common-card、
  //   也不带 question 标记的即搜索面板，DOM 级剥除（面板里「已完成分析/
  //   N 篇来源/来源标题列表」看着像内容，文本层分不出来）；代码块行号
  //   react-syntax-highlighter-line-number、语言标签在代码块容器首子块
  //   （contain-layout-style 前缀），都 DOM 级剥除；左侧栏/右导航有 testid，
  //   composer/欢迎横幅有类名前缀，容器抓空退回 body 时兜底剥。
  //   公式同为 KaTeX（实测 6/6 带 annotation），读前换 $...$ 读后还原。
  //   长会话虚拟化痕迹（data-react-window-index）但未实测到截断，暂不扫掠
  function qianwen() {
    const container = document.querySelector(
      "[class*='message-list-content-container']"
    );
    // 搜索面板：不含回答卡、也不带 question 标记的 message-card-* 块
    // （问题卡 message-card-wrap.question 同样匹配 message-card- 前缀，
    // 实测首轮验收踩坑——把首问从正文里误杀了，必须排除）。
    // 手动隐藏，读完后恢复——与 readText 的临时隐藏同一模式，不留副作用
    const saved = [];
    if (container)
      container.querySelectorAll("[class*='message-card-']").forEach((el) => {
        if (!el.classList.contains("question") && !el.querySelector("[class*='answer-common-card']")) {
          saved.push([el, el.style.display]);
          el.style.display = "none";
        }
      });
    const math = swapMath(container ?? document.body);
    const text = cleanLines(
      readText(
        container ?? document.body,
        "[data-testid='qianwen-layout-left-panel'], [data-testid='qianwen-layout-right-panel'], " +
          "[class*='composerHostSession'], [class*='newChatReveal'], " +
          "span[data-index], button, " +
          "[class*='react-syntax-highlighter-line-number'], " +
          "[class*='contain-layout-style'] > div:first-child"
      ),
      [
        /^已完成分析，参考了\s*\d+\s*篇资料$/,
        /^搜索\s*\d+\s*个关键词(，\s*参考\s*\d+\s*篇资料)?$/,
        /^查看全部$/,
        /^\d+\s*篇来源$/,
        /^内容由\s*AI\s*生成，?\s*可能不准确，?\s*请注意核实$/,
      ]
    );
    restoreMath(math);
    saved.forEach(([el, display]) => (el.style.display = display));
    return { title: conversationTitle(host), text };
  }

  // KaTeX 公式还原：innerText 会把公式读成逐符号碎行，KaTeX 的
  // annotation[encoding=application/x-tex] 带 TeX 源码——读前把 .katex
  // 换成 $...$ 行内式，读后还原渲染。deepseek/千问两侧实测通用
  function swapMath(root) {
    const saved = [];
    root.querySelectorAll(".katex").forEach((k) => {
      const tex = k.querySelector('annotation[encoding="application/x-tex"]');
      if (!tex) return;
      saved.push([k, k.outerHTML]);
      k.textContent = `$${tex.textContent}$`;
    });
    return saved;
  }
  function restoreMath(saved) {
    saved.forEach(([k, html]) => {
      if (k.parentNode) k.outerHTML = html;
    });
  }

  // 会话标题：三站各自的可信来源（划词模式与整页模式共用）
  // - 豆包/DeepSeek：tab 标题剥品牌后缀（会话级标题）
  // - 千问：tab 标题是恒定品牌名，取侧栏站方会话名，首问截断兜底
  function conversationTitle(h) {
    if (/(^|\.)doubao\.com$/.test(h))
      return document.title.replace(/\s*[-–—]\s*豆包\s*$/, "").trim();
    if (/(^|\.)chat\.deepseek\.com$/.test(h)) {
      let t = document.title.replace(/\s*[-–—]\s*DeepSeek\s*$/i, "").trim();
      // 新会话页是反序的「DeepSeek - 探索未至之境」（品牌在前），品牌后缀
      // 剥不掉——连前缀一起剥，剩下的「探索未至之境」/「DeepSeek」/「新对话」
      // 都不是会话标题（2026-11-28 实测），回退首问
      t = t.replace(/^DeepSeek\s*[-–—]\s*/i, "").trim();
      return t && !/^(DeepSeek|新对话|探索未至之境)$/.test(t) ? t : "";
    }
    if (/(^|\.)qianwen\.com$/.test(h)) {
      // 站方自动会话名在侧栏：活跃项 data-session-id 与 URL 的会话 id 一致
      // （实测 row textContent 即会话名，如「估算8B模型KV Cache显存」）
      const m = location.pathname.match(/\/chat\/([0-9a-f]{8,})/i);
      const item = m ? document.querySelector(`[data-session-id='${m[1]}']`) : null;
      const name = item ? item.textContent.replace(/\s+/g, " ").trim() : "";
      if (name) return name;
      // 兜底：首条用户问题（40 字截断）
      const q = document.querySelector(".question-text-card");
      if (!q) return "";
      const t = q.textContent.replace(/\s+/g, " ").trim();
      return t.length > 40 ? `${t.slice(0, 40)}…` : t;
    }
    return "";
  }

  function generic() {
    // 主内容容器优先：语义化 main/article 天然排除侧栏（豆包侧栏即 <nav>）
    const container =
      document.querySelector("main, [role='main'], article") ?? document.body;
    return { title: "", text: cleanLines(readText(container)) };
  }

  // 划词优先（所有站点）：选中即意图——聊天气泡/长文精准截取，天然零噪音
  const host = location.hostname;
  const sel = String(window.getSelection?.() ?? "").trim();
  if (sel.length >= 50) {
    return { title: conversationTitle(host), text: sel };
  }

  const STRATEGIES = [
    { host: /(^|\.)doubao\.com$/, run: doubao },
    { host: /(^|\.)chat\.deepseek\.com$/, run: deepseek },
    { host: /(^|\.)qianwen\.com$/, run: qianwen },
  ];
  for (const s of STRATEGIES) if (s.host.test(host)) return s.run();
  return generic();
}

// 轻量标题提取：popup 打开时的预填升级用，与 pageExtractor 分离——
// popup 一开就注入，绝不能带出 DeepSeek 的扫掠；这里只读 document.title /
// 侧栏活跃项 / 首问，毫秒级返回。标题逻辑与 pageExtractor 内部的
// conversationTitle 保持一致（注入函数必须自包含，无法共享代码，改一处
// 记得改两处）。空串=该站没有更好的标题，popup 保留 tab 原始标题。
export function pageTitle() {
  const host = location.hostname;
  if (/(^|\.)doubao\.com$/.test(host))
    return document.title.replace(/\s*[-–—]\s*豆包\s*$/, "").trim();
  if (/(^|\.)chat\.deepseek\.com$/.test(host)) {
    let t = document.title.replace(/\s*[-–—]\s*DeepSeek\s*$/i, "").trim();
    t = t.replace(/^DeepSeek\s*[-–—]\s*/i, "").trim();
    if (t && !/^(DeepSeek|新对话|探索未至之境)$/.test(t)) return t;
    const q = document.querySelector(".ds-message");
    const s = q ? q.textContent.replace(/\s+/g, " ").trim() : "";
    return s ? (s.length > 40 ? `${s.slice(0, 40)}…` : s) : "";
  }
  if (/(^|\.)qianwen\.com$/.test(host)) {
    const m = location.pathname.match(/\/chat\/([0-9a-f]{8,})/i);
    const item = m ? document.querySelector(`[data-session-id='${m[1]}']`) : null;
    const name = item ? item.textContent.replace(/\s+/g, " ").trim() : "";
    if (name) return name;
    const q = document.querySelector(".question-text-card");
    if (!q) return "";
    const t = q.textContent.replace(/\s+/g, " ").trim();
    return t.length > 40 ? `${t.slice(0, 40)}…` : t;
  }
  return "";
}

// DeepSeek 长会话扫掠步进：与 pageExtractor 同为自包含注入函数（同步）。
// 为什么存在：消息列表是滑动窗口虚拟化——实测 20 屏高的会话打开时 DOM 只
// 挂载 4 条消息、滚到顶变 14 条、回底又卸到 13 条，直读只拿得到当前窗口，
// 静默截断。为什么同步：executeScript 不解包注入函数返回的 Promise
// （Chromium 40242047），async 结果拿不到——background 每隔 ~130ms 调一次
// 本函数，每步滚一屏，滚动触发挂载、当场读文本（窗口滑动会卸载节点，
// 卸载后 innerText 退化为 textContent 换行全丢，不能事后读）。
// 捕获落 window.__exomindCapture（{y, t}，y=文档纵坐标），由 deepseek()
// 策略消费；KaTeX 在捕获时同步换成 $...$，收尾时还原可视区渲染。
export function sweepStep() {
  const vl = document.querySelector(".ds-virtual-list-items");
  if (!vl) return { done: true, reason: "no-list" }; // 新会话页/非会话页
  // 消息列表的滚动容器（overflow 可滚且内容超高）
  let sc = vl;
  while (sc && sc !== document.body) {
    const oy = getComputedStyle(sc).overflowY;
    if ((oy === "auto" || oy === "scroll") && sc.scrollHeight > sc.clientHeight + 50) break;
    sc = sc.parentElement;
  }
  if (!sc || sc === document.body) return { done: true, reason: "no-scroll" };
  const W = window;
  if (!W.__exoSweep) {
    // 重入防御：上次残留的 seen 标记清掉，捕获库重开
    vl.querySelectorAll("[data-exo-seen]").forEach((el) => el.removeAttribute("data-exo-seen"));
    W.__exomindCapture = [];
    W.__exomathSwap = [];
    W.__exoSweep = { phase: "up", startTop: sc.scrollTop, steps: 0 };
  }
  const S = W.__exoSweep;
  // 捕获新挂载消息：KaTeX 先换源码再读，记文档纵坐标（之后节点可能被卸载，
  // 排序只能靠当时记下的位置）。消息内噪音（引用角标/按钮/开关）读前隐藏、
  // 读后恢复——与整页 readText 的 extraNoise 等效，捕获模式没有它兜底
  vl.querySelectorAll(".ds-message").forEach((m) => {
    if (m.dataset.exoSeen) return;
    m.dataset.exoSeen = "1";
    m.querySelectorAll(".katex").forEach((k) => {
      const tex = k.querySelector('annotation[encoding="application/x-tex"]');
      if (!tex) return;
      W.__exomathSwap.push([k, k.outerHTML]);
      k.textContent = `$${tex.textContent}$`;
    });
    const hidden = [];
    m.querySelectorAll(".ds-markdown-cite, button, [class*='ds-toggle-button'], .ds-think-content").forEach((el) => {
      hidden.push([el, el.style.display]);
      el.style.display = "none";
    });
    W.__exomindCapture.push({
      y: m.getBoundingClientRect().top + sc.scrollTop,
      t: m.innerText,
    });
    hidden.forEach(([el, display]) => (el.style.display = display));
  });
  // 步进：先向上滚到顶（挂载更早的消息），再向下滚到底
  const step = Math.max(300, sc.clientHeight * 0.8);
  if (S.phase === "up" && sc.scrollTop > 0) {
    sc.scrollTop = Math.max(0, sc.scrollTop - step);
    S.steps++;
    return { done: false, phase: "up", steps: S.steps };
  }
  S.phase = "down";
  const before = sc.scrollTop;
  sc.scrollTop = before + step;
  S.steps++;
  const atBottom =
    sc.scrollTop === before || sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 5;
  if (atBottom || S.steps > 240) {
    // 收尾：还原可视区公式渲染（已卸载的节点跳过——重挂载时 React 会带
    // 原始 DOM 回来），还原用户阅读位置；捕获库留给 deepseek() 消费
    W.__exomathSwap.forEach(([k, html]) => {
      if (k.parentNode) k.outerHTML = html;
    });
    delete W.__exomathSwap;
    sc.scrollTop = S.startTop;
    return { done: true, captured: W.__exomindCapture.length };
  }
  return { done: false, phase: "down", steps: S.steps };
}
