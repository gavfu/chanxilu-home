/* 首页只揭示官网版入口。下载页与 Flutter 共用同一份小清单，不执行清单中的代码或链接。 */
(function () {
  "use strict";
  const pkg = "com.chanxilu.direct";
  const max = 16384;
  const version = /^(?:0|[1-9]\d{0,3})(?:\.(?:0|[1-9]\d{0,3})){2}$/;
  const digest = /^[0-9a-f]{64}$/;
  const date = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;
  const note = v => typeof v === "string" && v.trim() &&
    Array.from(v).length <= 180 && !/[\x00-\x1f\x7f<>]/.test(v);

  function validate(data) {
    if (!data || data.schema !== 1 || data.package !== pkg) throw Error("schema");
    if (data.published === false) return null;
    const {build, bytes, published_at: time, certificate_sha256: certificate} = data;
    if (data.published !== true ||
        typeof data.version !== "string" || !version.test(data.version) ||
        !Number.isInteger(build) || build < 1 || build > 2100000000 ||
        !Number.isInteger(bytes) || bytes < 1 || bytes > 536870912 ||
        data.min_sdk !== 24 ||
        typeof data.sha256 !== "string" || !digest.test(data.sha256) ||
        typeof certificate !== "string" || !digest.test(certificate) ||
        typeof time !== "string" || !date.test(time) ||
        new Date(time).toISOString().replace(".000Z", "Z") !== time ||
        !Array.isArray(data.notes) || !data.notes.length ||
        data.notes.length > 10 || !data.notes.every(note)) throw Error("release");
    // 固定主机、目录、包名和扩展名。每个 build 发布到新对象，绝不覆盖旧文件。
    const file = "chanxilu-direct-" + data.version + "-" + build + ".apk";
    return {
      version: data.version, build, bytes, sha: data.sha256, certificate,
      date: new Date(time).toLocaleDateString("zh-CN", {
        year: "numeric", month: "long", day: "numeric", timeZone: "Asia/Shanghai",
      }),
      url: "https://download.chanxilu.com/android/" + build + "/" + file,
      notes: data.notes,
    };
  }

  async function read(response) {
    if (response.status !== 200 || response.redirected ||
        (response.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase() !== "application/json" ||
        Number(response.headers.get("Content-Length")) > max) throw Error("response");
    const reader = response.body.getReader();
    const buf = new Uint8Array(max);
    let used = 0;
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      if (used + value.length > max) {
        void reader.cancel();
        throw Error("size");
      }
      buf.set(value, used);
      used += value.length;
    }
    const text = new TextDecoder("utf-8", {fatal: true}).decode(buf.subarray(0, used));
    return validate(JSON.parse(text));
  }

  // 片段只作一致性核对，不拼进任何下载地址。撤回、换包或缓存不同步时停止。
  function matchesUpgrade(value, hash) {
    return hash === "#update=" + value.build + "." + value.sha + "." + value.certificate;
  }

  if (typeof module === "object" && module.exports) {
    module.exports = {validate, read, matchesUpgrade};
    return;
  }
  const byId = id => document.getElementById(id);
  const download = byId("apk");
  const status = byId("status");
  const retry = byId("retry");
  const links = document.querySelectorAll("[data-direct]");
  const visible = yes => links.forEach(el => { el.hidden = !yes; });
  const isUpgrade = () => download && location.hash.startsWith("#update");
  const lead = document.querySelector(".intro .lead");
  const originalLead = lead ? [...lead.childNodes] : [];
  function render(value) {
    if (download) {
      if (isUpgrade() && !matchesUpgrade(value, location.hash)) {
        status.textContent = "安装包信息与应用中的提示不一致。请保留原应用，回到「我的 → 设置 → 检查更新」重新确认。";
        retry.hidden = false;
        return;
      }
      byId("download-label").textContent = isUpgrade() ? "下载更新" : "下载 APK";
      byId("install-title").textContent = isUpgrade() ? "无需卸载，保留阅读进度和设置" : "已有官网版？无需卸载";
      byId("install-next").textContent = isUpgrade()
        ? "下载后打开 APK，确认应用名为「缠习录官网版」（旧版显示为「缠习录·官网版」），在系统提示中选择「更新」。"
        : "下载后打开 APK，选择「更新」，保留阅读进度和设置。";
      byId("install-help").hidden = !isUpgrade();
      byId("version").textContent = value.version;
      byId("size").textContent = (value.bytes / 1000000).toFixed(1) + " MB";
      byId("published").textContent = value.date;
      byId("file-hash").textContent = value.sha;
      byId("signer").textContent = value.certificate;
      byId("build").textContent = String(value.build);
      byId("notes").replaceChildren(...value.notes.map(text => {
        const item = document.createElement("li");
        item.textContent = text;
        return item;
      }));
      download.href = value.url;
      status.hidden = true;
    }
    visible(true);
  }

  let checking = false;
  async function check() {
    if (checking) return;
    checking = true;
    visible(false);
    if (download) {
      download.removeAttribute("href");
      if (isUpgrade()) lead.textContent = "更新缠习录官网版，继续上次的阅读。";
      else lead.replaceChildren(...originalLead);
      status.hidden = false;
      status.textContent = "正在查询官网版本…";
      retry.hidden = true;
    }
    const control = new AbortController();
    const timer = setTimeout(() => control.abort(), 8000);
    try {
      const release = await read(await fetch("/android-release.json", {
        signal: control.signal, credentials: "omit", redirect: "error",
        cache: "no-store", mode: "same-origin", referrerPolicy: "no-referrer",
      }));
      if (release) render(release);
      else if (status) status.textContent = isUpgrade()
        ? "当前更新已暂停。请继续使用已安装的官网版，无需卸载。"
        : "官网版暂未开放下载，您可以先用网页版阅读。";
    } catch (_) {
      if (status) {
        status.textContent = "暂时无法核对安装包信息，请稍后重试。";
        retry.hidden = false;
      }
    } finally {
      clearTimeout(timer);
      checking = false;
    }
  }
  if (retry) retry.addEventListener("click", check);
  if (download) {
    window.addEventListener("hashchange", check);
    download.addEventListener("click", () => {
      byId("install-title").textContent = "下载完成后，打开安装包";
      byId("install-next").textContent = "找不到文件？打开浏览器的「下载内容」，找到刚下载的 APK。已有官网版请选择「更新」，无需卸载。";
      byId("install-help").hidden = false;
    });
  }
  for (const button of document.querySelectorAll("[data-copy]")) {
    button.addEventListener("click", async () => {
      const code = byId(button.dataset.copy);
      const message = byId("copy-state");
      try {
        await navigator.clipboard.writeText(code.textContent);
        message.textContent = "已复制" + button.dataset.name + "。";
      } catch (_) {
        const selection = window.getSelection();
        if (selection) {
          selection.removeAllRanges();
          const range = document.createRange();
          range.selectNodeContents(code);
          selection.addRange(range);
        }
        message.textContent = "请长按选中的内容或用键盘复制。";
      }
    });
  }
  window.addEventListener("pageshow", event => { if (event.persisted) check(); });
  void check();
})();
