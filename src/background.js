// MV3 service worker：所有网络请求都在这里发，popup 关掉也不中断。
//
// 核心体验设计——「登录后自动补存」：
//   用户未登录就点了存 → 记下 pending → 引导登录 → cookie 一落盘
//   （chrome.cookies.onChanged）→ 自动把刚才那篇存进去。
//   用户不需要「存完 → 登录 → 回来再点一次」。

import { resolveCredential, authState, AUTH } from "./lib/auth.js";
import { ingestAsync, retryIngest, recentIngest, ApiError } from "./lib/api.js";
import { SESSION_COOKIE, WEB_BASE, HOME_URL, COOKIE_URL } from "./lib/config.js";
import { pageExtractor, sweepStep } from "./lib/extract.js";

const MENU_ID = "exomind-save-page";
const RECENT_KEY = "recentIngests";
const RECENT_MAX = 5;

// MV3 service worker 空闲 ~30s 会被杀,纯内存暂存会静默丢失:
// 「登录后自动补存」的待办落 storage.session(SW 重启不丢,关浏览器即清)。
const PENDING_KEY = "pendingIngest";
const setPending = (p) =>
  p ? chrome.storage.session.set({ [PENDING_KEY]: p }) : chrome.storage.session.remove(PENDING_KEY);
async function getPending() {
  const { [PENDING_KEY]: p } = await chrome.storage.session.get(PENDING_KEY);
  return p ?? null;
}

// 右键菜单入口没有 popup 承接结果，用 badge 反馈成败——静默失败最伤信任。
// badge 留着不清，用户下次打开 popup 时由 popup 主动清掉。
function badge(text, color) {
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color });
}


chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: MENU_ID,
    title: "把这个网页存进知识飞轮",
    contexts: ["page"],
  });
});

async function currentTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab;
}

// 兜底正文：登录态 SPA（豆包对话等）服务端只抓得到标题一行，页面可见文本
// 只存在于用户浏览器里。提取走 extract.js 的站点策略（doubao 精确命中 →
// generic 兜底），返回 {title, text}：title 是策略拿到的干净标题（如豆包
// 会话标题），text 截 3 万字（与服务端 MAX_INGEST_CONTENT 对齐）后随
// client_content 上送，服务端抓空时才启用（trafilatura 质量优先）。
const CLIENT_CONTENT_MAX = 30000;

// DeepSeek 长会话是滑动窗口虚拟化（不滚动就只有当前窗口的消息挂在 DOM 里，
// 直读会静默截断）。存前逐屏扫掠强制挂载全部消息，捕获落页面全局，
// 由 pageExtractor 的 deepseek 策略读取拼装。每步间隔给虚拟列表渲染时间；
// 步数上限兜底异常页面（260 步 × ~160ms ≈ 40s 最坏，只在超长会话出现）。
// 短会话/非会话页 sweepStep 一轮即 done，开销一次注入可忽略。
async function sweepDeepseek(tabId) {
  for (let i = 0; i < 260; i++) {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId },
      func: sweepStep,
    });
    if (res?.result?.done) break;
    await new Promise((r) => setTimeout(r, 130));
  }
}

async function grabClientContent(tab) {
  try {
    const target = tab ?? (await currentTab());
    if (!target?.id || !/^https?:/i.test(target.url ?? "")) return { title: "", text: "" };
    let hostname = "";
    try {
      hostname = new URL(target.url).hostname;
    } catch {}
    if (hostname === "chat.deepseek.com") await sweepDeepseek(target.id);
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: target.id },
      func: pageExtractor,
    });
    const r = res?.result ?? {};
    return {
      title: String(r.title ?? ""),
      text: String(r.text ?? "").slice(0, CLIENT_CONTENT_MAX),
    };
  } catch {
    return { title: "", text: "" };
  }
}

async function rememberRecent(entry) {
  const { [RECENT_KEY]: list = [] } = await chrome.storage.local.get(RECENT_KEY);
  list.unshift(entry);
  await chrome.storage.local.set({ [RECENT_KEY]: list.slice(0, RECENT_MAX) });
}

/** 存入主流程。失败不抛——统一返回 {ok, ...}，popup 只管渲染。 */
async function submit({ url, title, tags, client } = {}) {
  if (!url || !/^https?:/i.test(url)) {
    return { ok: false, message: "这个页面存不了（不是普通网页）" };
  }
  // 兜底正文在「点存入的那一刻」抓：登录后自动补存时活动页已是登录页，
  // 那时再抓就取到登录页文本了——所以 pending 里必须存原始快照。
  if (client === undefined) {
    client = await grabClientContent();
    // 策略标题仅在「用户没改过 popup 里的标题」时生效：传来的 title 还等于
    // tab 原始标题说明是预填值，替换成策略的干净标题（豆包会话标题）；
    // 用户手改过（≠ tab 标题）则尊重用户。
    if (client.title && title && title === (await currentTab())?.title) {
      title = client.title;
    }
  }
  const cred = await resolveCredential();
  if (!cred) {
    await setPending({ url, title, tags, client });
    return { ok: false, needLogin: true };
  }
  try {
    const data = await ingestAsync({ url, title, tags, clientContent: client.text }, cred);
    await rememberRecent({
      jobId: data.job_id,
      title: title || url,
      url,
      at: Date.now(),
    });
    return { ok: true, jobId: data.job_id };
  } catch (e) {
    if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
      // 会话过期：引导重新登录，登录后自动补存
      await setPending({ url, title, tags, client });
      return { ok: false, needLogin: true, message: e.message };
    }
    // 429 配额 / 422 超长：再点一次也不会变，别给用户一个注定失败的重试按钮
    const hopeless = e instanceof ApiError && (e.status === 429 || e.status === 422);
    return {
      ok: false,
      message: e.message || "没存上，稍后再试",
      retryable: !hopeless,
    };
  }
}

/**
 * 重试失败的 job。与「再点一次存入」不同：服务端复用原 payload 重入队，
 * 不产生第二条记录——用户点的是「重试」不是「再存一遍」。
 */
async function retry(jobId) {
  const cred = await resolveCredential();
  if (!cred) return { ok: false, needLogin: true };
  try {
    const data = await retryIngest(jobId, cred);
    return { ok: true, jobId: data.job_id };
  } catch (e) {
    if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
      return { ok: false, needLogin: true, message: e.message };
    }
    if (e instanceof ApiError && e.status === 404) {
      // 已被重试过 / 已成功 —— 都不是失败，说「没重试成功」是误导
      return { ok: false, message: "这条已经处理好了，打开知识飞轮看看" };
    }
    return { ok: false, message: e.message || "重试没成功，稍后再试" };
  }
}

/** 服务端真实的最近存入：状态可信（含失败），失败条目带 job_id 可重试。 */
async function recent() {
  const cred = await resolveCredential();
  if (!cred) return { ok: false, needLogin: true };
  try {
    const data = await recentIngest(cred);
    return { ok: true, items: data.items ?? [] };
  } catch (e) {
    const needLogin = e instanceof ApiError && (e.status === 401 || e.status === 403);
    return { ok: false, needLogin, message: e.message };
  }
}

// 登录态探活：token cookie 只有 24h，过期后浏览器里页面依然「无感可用」
// （受保护页 302 → auth.ai-as.cc，SSO 长会话静默续签新 token），插件却只
// 看得到过期的 token → 误判未登录。这里对受保护页发一次带凭证的请求，
// 让 302 续签链在 cookie jar 里走完，新 token 落地后再查一次。
// 前提：auth.ai-as.cc 在 host_permissions 里——扩展对其有权限的请求浏览器
// 按同站处理，SameSite=Lax 的 SSO cookie 才会随 fetch 附带（fetch 非顶层
// 导航，没有这条豁免 Lax 不会带）。
async function probeLogin() {
  try {
    // HOME_URL(/ui/home) 是受保护页，中间件才会 302 到 /auth/authorize；
    // 打 "/" 会命中公开 landing，续签链不触发。
    await fetch(HOME_URL, { credentials: "include", redirect: "follow" });
  } catch {
    // 网络不通按未登录处理，不阻塞 popup
  }
  const { state } = await authState();
  return state === AUTH.READY;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "ingest") {
    submit(msg.payload).then(sendResponse);
    return true; // 异步响应
  }
  if (msg?.type === "probe-login") {
    probeLogin().then((ok) => sendResponse({ ok }));
    return true;
  }
  if (msg?.type === "retry") {
    retry(msg.jobId).then(sendResponse);
    return true;
  }
  if (msg?.type === "recent") {
    recent().then(sendResponse);
    return true;
  }
  if (msg?.type === "get-context") {
    currentTab()
      .then((tab) => sendResponse({ url: tab?.url ?? "", title: tab?.title ?? "", tabId: tab?.id }))
      .catch(() => sendResponse({ url: "", title: "", tabId: null }));
    return true;
  }
  if (msg?.type === "open-login") {
    if (msg.pending) setPending(msg.pending); // 不必等落盘:cookie 落地远晚于此
    chrome.tabs.create({ url: msg.loginUrl || WEB_BASE });
    sendResponse({ ok: true });
    return false;
  }
  return false;
});

// 右键菜单：不打断阅读流。成败都落到 badge（✓ / !）。
chrome.contextMenus.onClicked.addListener(async (_info, tab) => {
  if (!tab?.url) return;
  const r = await submit({
    url: tab.url,
    title: tab.title ?? "",
    client: await grabClientContent(tab), // 右键场景显式指定 tab,不赌焦点
  });
  if (r.ok) badge("✓", "#16a34a");
  else if (r.needLogin) badge("?", "#f59e0b");
  else badge("!", "#dc2626");
});

// 登录完成（token cookie 落盘）→ 自动补存刚才那篇。
chrome.cookies.onChanged.addListener(async (change) => {
  if (change.cookie?.name !== SESSION_COOKIE || change.removed) return;
  // cookie 落在登录域（host-only），host_permissions 里有它，onChanged 才可靠
  if (!change.cookie.domain?.includes(new URL(COOKIE_URL).host)) return;
  const p = await getPending();
  if (!p) return;
  await setPending(null);
  const result = await submit(p);
  // 通知 popup（若还开着）刷新状态与结果
  chrome.runtime.sendMessage({ type: "ingest-settled", result }).catch(() => {});
});
