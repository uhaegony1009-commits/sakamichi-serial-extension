// 시리얼 입력기 — 옆 패널
const HOST = "https://ticket.fortunemeets.app";
const NATIVE = "com.serialhelper.ocr";
const BATCH = 10; // 사이트 1회 등록 한도
const GROUPS = [
  { name: "노기자카46", short: "노기자카", emoji: "💜", slug: "nogizaka46", theme: "nogi" },
  { name: "사쿠라자카46", short: "사쿠라자카", emoji: "🌸", slug: "sakurazaka46", theme: "sakura" },
  { name: "히나타자카46", short: "히나타자카", emoji: "☀️", slug: "hinatazaka46", theme: "hinata" },
];
const ST = { PENDING: 0, FILLED: 1, DONE: 2, SKIPPED: 3 };

const ext = typeof chrome !== "undefined" && chrome.storage && chrome.storage.local;
const $ = (id) => document.getElementById(id);

let state = { group: 0, items: [] };
let eventBase = null; // 최신 싱글 주소 (# 앞)
let notice = null;    // 잠깐 보여 줄 안내
let opened = false;   // 이번에 ① 페이지 열기를 눌렀는지 (안내 강조용)

// ---------- 저장 ----------
async function load() {
  if (ext) Object.assign(state, await chrome.storage.local.get(["group", "items", "showAll", "lang"]));
  else try { Object.assign(state, JSON.parse(localStorage.getItem("serial") || "{}")); } catch {}
  if (state.showAll === undefined) state.showAll = true; // 기본: 모든 칸에 사진 조각
  // 언어: 고른 적 없으면 브라우저 언어가 일본어일 때 일본어
  if (!state.lang) state.lang = (navigator.language || "").startsWith("ja") ? "ja" : "ko";
  LANG = state.lang;
  state.items = state.items || [];
  state.group = Math.min(Math.max(state.group || 0, 0), GROUPS.length - 1);
}
function save() {
  if (ext) chrome.storage.local.set({ group: state.group, items: state.items, showAll: !!state.showAll, lang: state.lang });
  else localStorage.setItem("serial", JSON.stringify(state));
}

// ---------- 판정 ----------
const count = (st) => state.items.filter((i) => i.status === st).length;
// 같은 목록에서 가장 많은 자릿수 (규칙이 아니라 덜 읽힌 칸을 찾기 위한 비교 기준)
const suffix = () => Serial.commonLength(state.items.map((i) => i.code));
function issuesOf(item, common = suffix()) {
  if (!item.code) return [t("isMissing")];
  const dup = state.items.filter((i) => i.code === item.code).length > 1;
  const list = Serial.issueList(item.code, common, dup, Serial.commonEnding(state.items.map((i) => i.code)));
  const out = list.map((x) =>
    x.k === "len" ? t("isLen", { n: x.n, m: x.m }) :
    x.k === "ending" ? t("isEnding", { e: x.e }) :
    x.k === "confusing" ? t("isConfusing", { c: x.c }) : t("isDup"));
  if (item.recheck) out.push(t("isRecheck"));
  return out;
}
// 빈 칸은 [맞음]으로 넘길 수 없다
const blocking = (batch) => batch.filter((i) => !i.code || (!i.verified && issuesOf(i).length));

/** slots: [{code, status:'ok'|'check'|'bad'|'gap', thumb}] */
function addSlots(slots) {
  const have = new Set(state.items.map((i) => i.code).filter(Boolean));
  let added = 0, dup = 0;
  for (const s of slots) {
    if (s.code && have.has(s.code)) { dup++; continue; }
    state.items.push({ code: s.code || "", status: ST.PENDING, verified: false, recheck: s.status === "check", thumb: s.thumb || null });
    if (s.code) have.add(s.code);
    added++;
  }
  save();
  return { added, dup };
}

// ---------- 모달 ----------
function ask(title, body, buttons, extra) {
  return new Promise((resolve) => {
    const d = $("modal");
    $("mTitle").textContent = title;
    const b = $("mBody");
    b.textContent = body || "";
    if (extra) b.appendChild(extra);
    const bs = $("mButtons");
    bs.innerHTML = "";
    for (const btn of buttons) {
      const e = document.createElement("button");
      e.textContent = btn.label;
      e.className = btn.kind || "";
      e.onclick = () => { d.close(); resolve(btn.value); };
      bs.appendChild(e);
    }
    d.onclose = () => resolve(d.returnValue === "" ? null : undefined);
    d.showModal();
    (extra && extra.focus) ? extra.focus() : null;
  });
}
const ok = (title, body) => ask(title, body, [{ label: t("ok"), value: true, kind: "primary" }]);

// ---------- 그룹·최신 싱글 ----------
function renderGroups() {
  const nav = $("groups");
  nav.innerHTML = "";
  GROUPS.forEach((g, i) => {
    const b = document.createElement("button");
    b.className = "chip" + (i === state.group ? " on" : "");
    b.textContent = `${g.emoji} ${t("groups")[i]}`;
    b.onclick = () => {
      if (i === state.group) return;
      state.group = i;
      save();
      document.body.dataset.theme = g.theme;
      renderGroups();
      resolveLatest();
    };
    nav.appendChild(b);
  });
  document.body.dataset.theme = GROUPS[state.group].theme;
}

async function resolveLatest() {
  const g = GROUPS[state.group];
  eventBase = null;
  eventSingle = null;
  showEvent();
  try {
    const html = await (await fetch(`${HOST}/${g.slug}`, { cache: "no-store" })).text();
    const single = Serial.latestSingle(html, g.slug);
    if (!single) throw new Error("not found");
    if (GROUPS[state.group] !== g) return; // 그새 그룹을 바꿈
    eventBase = `${HOST}/${g.slug}/${single}`;
    eventSingle = single;
  } catch {
    eventSingle = false;
  }
  showEvent();
  return eventBase;
}
let eventSingle = null; // null: 찾는 중, false: 못 찾음
function showEvent() {
  $("event").textContent = eventSingle === null ? t("finding") : eventSingle === false ? t("notFound") : t("eventPage", { single: eventSingle });
}
const regUrl = () => `${eventBase}#/registration`;

// ---------- 탭 ----------
async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}
function waitComplete(tabId, timeout = 20000) {
  return new Promise((resolve) => {
    const t = setTimeout(done, timeout);
    function done() { clearTimeout(t); chrome.tabs.onUpdated.removeListener(on); resolve(); }
    function on(id, info) { if (id === tabId && info.status === "complete") done(); }
    chrome.tabs.onUpdated.addListener(on);
  });
}
/** 지금 탭을 등록 화면으로. reload=true 면 같은 주소라도 새로고침 */
async function gotoRegistration(reload) {
  if (!eventBase && !(await resolveLatest())) throw new Error(t("notFound"));
  const tab = await activeTab();
  const onEvent = tab.url && tab.url.split("#")[0] === eventBase;
  if (onEvent && !reload) return tab;
  const w = waitComplete(tab.id);
  if (onEvent) await chrome.tabs.reload(tab.id);
  else await chrome.tabs.update(tab.id, { url: regUrl() });
  await w;
  return tab;
}

// 페이지 안에서 실행: 입력칸을 10개까지 늘리고 값 넣기 (React 가 알아채도록 input 이벤트)
async function fillInPage(codes) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  if (location.hash !== "#/registration") location.hash = "#/registration";
  for (let t = 0; t < 100 && !document.querySelector("#inputSerial1"); t++) await sleep(100);
  if (!document.querySelector("#inputSerial1")) return { result: "NOFORM", ok: 0 };
  const all = () => [...document.querySelectorAll('input[id^="inputSerial"]')];
  for (let g = 0; g < 15 && all().length < codes.length; g++) {
    const add = [...document.querySelectorAll("button")].find((b) => b.innerText.includes("入力枠を追加"));
    if (!add) break;
    add.click();
    await sleep(120);
  }
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  const ins = all();
  ins.forEach((el, i) => {
    setter.call(el, codes[i] || "");
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await sleep(200);
  const okCount = ins.filter((el, i) => codes[i] && el.value === codes[i]).length;
  const reg = [...document.querySelectorAll("button")].find((b) => b.innerText.includes("シリアルナンバー登録"));
  if (reg) reg.scrollIntoView({ block: "center" });
  return { result: "OK", ok: okCount };
}

async function runFill(tab, codes) {
  const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: "MAIN", func: fillInPage, args: [codes] });
  return res && res.result;
}

// ---------- 10개씩 입력 ----------
async function onNext() {
  const filled = state.items.filter((i) => i.status === ST.FILLED);
  if (!filled.length) return fillNext();
  const v = await ask(
    t("askDoneTitle", { n: filled.length }),
    t("askDoneBody"),
    [
      { label: t("cancel"), value: null, kind: "plain" },
      { label: t("again"), value: "again" },
      { label: t("doneNext"), value: "done", kind: "primary" },
    ]
  );
  if (v === "done") {
    filled.forEach((i) => (i.status = ST.DONE));
    save();
    fillNext();
  } else if (v === "again") startFill(filled);
}

function fillNext() {
  const batch = state.items.filter((i) => i.status === ST.PENDING).slice(0, BATCH);
  if (!batch.length) {
    render();
    return state.items.length ? ok(t("allDoneTitle"), t("allDoneBody")) : ok(t("emptyTitle"), t("emptyBody"));
  }
  startFill(batch);
}

async function startFill(batch) {
  if (!ext) return ok(t("previewTitle"), t("previewFill"));
  const bad = blocking(batch);
  if (bad.length) {
    await ok(t("blockTitle"),
      bad.map((i) => `${i.code || t("blank")} — ${issuesOf(i).join(", ")}`).join("\n") + "\n\n" + t("blockBody"));
    document.querySelector(".item.bad")?.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  batch.forEach((i) => (i.status = ST.FILLED));
  save();
  notice = t("filling");
  render();
  const codes = batch.map((i) => i.code);
  try {
    let tab = await gotoRegistration(false);
    let r = await runFill(tab, codes);
    if (r === "NOFORM") { tab = await gotoRegistration(true); r = await runFill(tab, codes); }
    if (r !== "OK") throw new Error(t("noForm"));
    notice = t("filledDone", { n: codes.length });
  } catch (e) {
    batch.forEach((i) => (i.status = ST.PENDING));
    save();
    notice = null;
    ok(t("fillFail"), e.message);
  }
  render();
}

// ---------- 사진 → 시리얼 ----------
function readBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

async function handleFile(file) {
  if (!file || !file.type.startsWith("image/")) return;
  if (!ext) return ok(t("previewTitle"), t("previewPhoto"));
  const drop = $("drop");
  drop.classList.add("busy");
  notice = t("reading");
  render();
  try {
    const bmp = await createImageBitmap(file);
    const image = await readBase64(file);
    // 반사광·그림자를 평평하게 펴고 대비를 높인 사진 (흐린 글자가 훨씬 잘 읽힌다)
    const enhanced = await enhanceImage(bmp);
    // 각 사진을 크기를 바꿔 세 번씩 = 여섯 번 동시에 읽는다 (긴 변 약 4000px 기준 ×1, ×0.75, ×1.5)
    const factors = [1, 0.75, 1.5];
    let done = 0;
    const read = async (img, f) => {
      const res = await chrome.runtime.sendNativeMessage(NATIVE, { cmd: "ocr", long: 4000, scale: f, image: img });
      if (!res || !res.ok) throw new Error((res && res.error) || t("ocrFail"));
      notice = t("readingN", { i: ++done, n: factors.length * 2 });
      render();
      return res.lines;
    };
    notice = t("readingN", { i: 0, n: factors.length * 2 });
    render();
    const [encRaw, orgPasses] = await Promise.all([
      Promise.all(factors.map((f) => read(enhanced.image, f))),
      Promise.all(factors.map((f) => read(image, f))),
    ]);
    // 보정 사진은 긴 변 4000px 로 줄여 만들었으므로, 읽은 좌표를 원본 사진 좌표로 되돌린다
    const k = 1 / enhanced.s;
    const encPasses = encRaw.map((ls) => ls.map((l) => ({
      ...l, cx: l.cx * k, cy: l.cy * k, w: l.w * k, h: l.h * k,
      words: (l.words || []).map((w) => [w[0], w[1] * k, w[2] * k, w[3] * k, w[4] * k]),
    })));
    // 보정 사진 3번 + 원본 사진 3번, 여섯 번 읽은 결과를 칸마다 다수결
    const slots = Serial.analyze([...encPasses, ...orgPasses]);
    alignColumns(slots);
    for (const s of slots) s.thumb = s.w ? thumbOf(bmp, s) : null;
    notice = null;
    onRecognized(slots);
  } catch (e) {
    notice = null;
    render();
    const msg = String(e.message || e);
    if (/host not found|Access to the specified/i.test(msg)) showHelperGuide(msg);
    else ok(t("photoFail"), msg);
  } finally {
    drop.classList.remove("busy");
  }
}

function showHelperGuide(detail) {
  ask(t("helperTitle"),
    t("helperBody") + (detail ? t("errorDetail", { e: detail }) : ""),
    [{ label: t("pasteBtn"), value: "paste" }, { label: t("ok"), value: true, kind: "primary" }]
  ).then((v) => v === "paste" && pasteText());
}

/**
 * 반사광·그림자 펴기: 흑백으로 바꾼 뒤 크게 흐린 배경으로 나누고(밝기 차이 제거), 대비를 늘린다.
 * → JPEG base64
 */
async function enhanceImage(bmp) {
  const long = Math.max(bmp.width, bmp.height);
  const s = Math.min(1, 4000 / long);
  const w = Math.round(bmp.width * s), h = Math.round(bmp.height * s);
  const mk = (filter) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.filter = filter;
    ctx.drawImage(bmp, 0, 0, w, h);
    return c;
  };
  const gray = mk("grayscale(1)");
  const bg = mk(`grayscale(1) blur(${Math.max(8, Math.round(Math.max(w, h) / 66))}px)`);
  const g = gray.getContext("2d").getImageData(0, 0, w, h);
  const b = bg.getContext("2d").getImageData(0, 0, w, h).data;
  const d = g.data;
  const vals = new Uint8ClampedArray(w * h);
  const hist = new Uint32Array(256);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const v = Math.min(255, (d[i] * 235) / Math.max(b[i], 1));
    vals[p] = v;
    hist[vals[p]]++;
  }
  // 위아래 1% 를 잘라 대비 늘리기
  const cut = w * h * 0.01;
  let lo = 0, hi = 255, acc = 0;
  while (lo < 255 && (acc += hist[lo]) < cut) lo++;
  acc = 0;
  while (hi > 0 && (acc += hist[hi]) < cut) hi--;
  const range = Math.max(1, hi - lo);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const v = ((vals[p] - lo) * 255) / range;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  gray.getContext("2d").putImageData(g, 0, 0);
  const blob = await new Promise((r) => gray.toBlob(r, "image/jpeg", 0.92));
  // s: 보정 사진 크기 / 원본 크기 (읽은 좌표를 원본 좌표로 되돌릴 때 씀)
  return { image: await readBase64(blob), s: w / bmp.width };
}

/**
 * 같은 열의 칸들은 시리얼 칸이 세로로 나란하다 → 사진 조각은 열의 가운데(x)를 기준으로 자른다.
 * (글자 일부만 읽힌 칸도 조각이 한쪽으로 밀리지 않게)
 */
function alignColumns(slots) {
  const ws = slots.filter((s) => s.w).map((s) => s.w).sort((a, b) => a - b);
  if (!ws.length) return;
  const W = ws[Math.floor(ws.length / 2)];
  const cols = [];
  for (const s of slots.filter((s) => s.w).sort((a, b) => a.cx - b.cx)) {
    const col = cols[cols.length - 1];
    if (col && Math.abs(s.cx - col.cx) < W * 0.6) { col.items.push(s); col.cx = col.items.map((x) => x.cx).sort((a, b) => a - b)[Math.floor(col.items.length / 2)]; }
    else cols.push({ cx: s.cx, items: [s] });
  }
  for (const col of cols) for (const s of col.items) { s.tx = col.cx; s.tw = W; }
}

/** 사진에서 그 칸만 잘라 작은 그림으로 (목록에서 대조용) */
function thumbOf(bmp, s) {
  const cx = s.tx || s.cx;
  const bw = (s.tw || s.w) * 1.25, bh = s.h * 2.6;
  const sx = Math.max(0, cx - bw / 2), sy = Math.max(0, s.cy - bh / 2);
  const sw = Math.min(bmp.width - sx, bw), sh = Math.min(bmp.height - sy, bh);
  const outW = 360, outH = Math.max(20, Math.round((sh / sw) * outW));
  const c = document.createElement("canvas");
  c.width = outW;
  c.height = outH;
  const ctx = c.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, outW, outH);
  return c.toDataURL("image/jpeg", 0.8);
}

/** slots: Serial.analyze 결과, 또는 코드 문자열 배열(글로 붙여넣기) */
function onRecognized(slots) {
  slots = slots.map((s) => (typeof s === "string" ? { code: s, status: "ok" } : s));
  render();
  if (!slots.length) {
    return ok(t("noneTitle"), t("noneBody"));
  }
  const { dup } = addSlots(slots);
  const n = (st) => slots.filter((s) => s.status === st).length;
  const sure = n("ok"), check = n("check"), miss = n("bad") + n("gap");
  const rounds = Math.ceil(count(ST.PENDING) / BATCH);
  render();
  ok(t("foundTitle", { n: slots.length }),
    t("foundSure", { n: sure }) + (check ? t("foundCheck", { n: check }) : "") +
    (miss ? t("foundMiss", { n: miss }) : "") + (dup ? t("foundDup", { n: dup }) : "") +
    t("foundTail", { n: slots.length, r: rounds }));
  document.querySelector(".item.bad")?.scrollIntoView({ behavior: "smooth", block: "center" });
}

async function pasteText() {
  const ta = document.createElement("textarea");
  ta.rows = 8;
  ta.placeholder = t("pastePh");
  const v = await ask(t("pasteTitle"), t("pasteBody"),
    [{ label: t("cancel"), value: null, kind: "plain" }, { label: t("findSerial"), value: "go", kind: "primary" }], ta);
  if (v === "go") onRecognized(Serial.fromText(ta.value));
}

async function addManual() {
  const inp = document.createElement("input");
  inp.maxLength = Serial.MAX;
  inp.placeholder = t("addPh");
  inp.oninput = () => (inp.value = Serial.normalize(inp.value));
  const v = await ask(t("addTitle"), "", [{ label: t("cancel"), value: null, kind: "plain" }, { label: t("addBtn"), value: "go", kind: "primary" }], inp);
  const code = Serial.normalize(inp.value);
  if (v === "go" && code) {
    state.items.push({ code, status: ST.PENDING, verified: false });
    save();
    render();
  }
}

// ---------- 그리기 ----------
function render() {
  const total = state.items.length, done = count(ST.DONE), filled = count(ST.FILLED);
  const pending = count(ST.PENDING), skipped = count(ST.SKIPPED), target = total - skipped;

  if (!total) {
    $("status").textContent = t("start");
    $("count").textContent = "";
    $("sub").textContent = t("startSub");
  } else {
    $("status").textContent = !pending && !filled ? t("allDone") : filled ? t("pleaseRegister", { n: filled }) : t("remaining", { n: pending });
    $("count").textContent = `${done} / ${target}`;
    $("sub").textContent = t("subDone", { d: done, p: pending }) + (filled ? t("subFilling", { n: filled }) : "") + (skipped ? t("subSkipped", { n: skipped }) : "");
  }
  if (notice) $("sub").textContent = notice;
  $("bar").style.width = (target ? (done * 100) / target : 0) + "%";

  const n = Math.min(BATCH, pending);
  const next = $("next");
  const label = filled ? (n ? t("btnRegistered", { n }) : t("btnRegisteredLast")) : n ? t("btnNext", { n }) : t("btnNone");
  next.textContent = "";
  if (filled || n) {
    const b = document.createElement("span");
    b.className = "step inv";
    b.textContent = filled ? "5" : "4";
    next.appendChild(b);
  }
  next.appendChild(document.createTextNode(label));
  next.disabled = !filled && !n;

  // 지금 할 차례 강조 (①~⑤)
  const batch = state.items.filter((i) => i.status === ST.PENDING).slice(0, BATCH);
  const step =
    !total ? (opened ? 2 : 1) :
    filled ? 5 :
    batch.length && blocking(batch).length ? 3 :
    n ? 4 : 0;
  $("open").classList.toggle("now", step === 1);
  $("drop").classList.toggle("now", step === 2);
  $("listTitle").classList.toggle("now", step === 3);
  next.classList.toggle("now", step === 4 || step === 5);
  $("stepHint").textContent = step ? t("step" + step) : "";
  $("photos").textContent = state.showAll ? t("photosBad") : t("photosAll");

  renderList();
}

function renderList() {
  const list = $("list");
  const focusIdx = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.idx : null;
  const caret = focusIdx != null ? document.activeElement.selectionStart : null;
  list.innerHTML = "";
  if (!state.items.length) {
    list.innerHTML = `<div class="empty">${t("listEmpty")}</div>`;
    return;
  }
  const sfx = suffix();
  state.items.forEach((it, idx) => {
    const issues = issuesOf(it, sfx);
    const live = it.status === ST.PENDING || it.status === ST.FILLED;
    const problem = issues.length && live;
    const bad = problem && (!it.verified || !it.code);

    const el = document.createElement("div");
    el.className = "item" + (bad ? " bad" : "") + (live ? "" : " faded");

    // 사진 조각 (문제 있는 칸은 항상, 나머지는 [사진 모두 보기]일 때)
    if (it.thumb && (bad || (state.showAll && it.status !== ST.DONE))) {
      const img = document.createElement("img");
      img.className = "thumb";
      img.src = it.thumb;
      img.alt = t("thumbAlt");
      el.appendChild(img);
    }

    const line = document.createElement("div");
    line.className = "line";
    const num = document.createElement("span");
    num.className = "num";
    num.textContent = idx + 1;
    const code = document.createElement("input");
    code.className = "code";
    code.value = it.code;
    code.maxLength = Serial.MAX;
    code.spellcheck = false;
    code.placeholder = t("codePh");
    code.dataset.idx = idx;
    code.disabled = it.status === ST.DONE;
    code.oninput = () => {
      const pos = code.selectionStart;
      const v = Serial.normalize(code.value);
      code.value = v;
      code.setSelectionRange(pos, pos);
      if (v === it.code) return;
      it.code = v;
      it.verified = false;
      it.recheck = false; // 직접 고친 칸
      save();
      render();
    };
    const stt = document.createElement("span");
    const [label, cls] =
      it.status === ST.DONE ? [t("stDone"), "st-done"] :
      it.status === ST.SKIPPED ? [t("stSkipped"), "st-wait"] :
      bad ? [it.code ? t("stCheck") : t("stMissing"), "st-bad"] :
      it.status === ST.FILLED ? [t("stFilled"), "st-fill"] : [t("stWait"), "st-wait"];
    stt.className = "state " + cls;
    stt.textContent = label;
    line.append(num, code, stt);
    if (it.status !== ST.DONE) {
      const skip = document.createElement("button");
      skip.className = "skip-btn";
      skip.textContent = it.status === ST.SKIPPED ? t("restore") : t("skip");
      skip.title = it.status === ST.SKIPPED ? t("restoreTitle") : t("skipTitle");
      skip.onclick = () => { it.status = it.status === ST.SKIPPED ? ST.PENDING : ST.SKIPPED; save(); render(); };
      line.appendChild(skip);
    }
    el.appendChild(line);

    if (problem) {
      const info = document.createElement("div");
      info.className = "info";
      const msg = document.createElement("span");
      msg.className = "issue" + (bad ? "" : " ok");
      msg.textContent = it.verified ? t("verified", { s: issues.join(", ") }) : `⚠️ ${issues.join(", ")}`;
      info.appendChild(msg);
      if (bad && it.code) {
        const okb = document.createElement("button");
        okb.className = "ok-btn";
        okb.textContent = t("okBtn");
        okb.title = t("okTitle");
        okb.onclick = () => { it.verified = true; save(); render(); };
        info.appendChild(okb);
      }
      // 다른 칸들과 비교해 빠진 끝 글자를 채운 제안 (사진 보고 맞으면 한 번에 적용)
      const sug = bad && Serial.suggest(it.code, sfx, Serial.commonEnding(state.items.map((i) => i.code)));
      if (sug) {
        const sb = document.createElement("button");
        sb.className = "sug-btn";
        sb.textContent = `→ ${sug}`;
        sb.title = t("sugTitle");
        sb.onclick = () => { it.code = sug; it.verified = true; it.recheck = false; save(); render(); };
        el.appendChild(info);
        const row2 = document.createElement("div");
        row2.className = "info";
        const lab = document.createElement("span");
        lab.className = "issue ok";
        lab.textContent = t("sugLabel");
        row2.append(lab, sb);
        el.appendChild(row2);
        list.appendChild(el);
        return;
      }
      el.appendChild(info);
    }
    list.appendChild(el);
  });
  // 고치는 중이던 칸에 커서 되돌리기
  if (focusIdx != null) {
    const again = list.querySelector(`input[data-idx="${focusIdx}"]`);
    if (again) { again.focus(); again.setSelectionRange(caret, caret); }
  }
}

// ---------- 시작 ----------
async function confirmClear(msg, pred) {
  const v = await ask(t("clearTitle"), msg, [{ label: t("cancel"), value: null, kind: "plain" }, { label: t("clearBtn"), value: true, kind: "primary" }]);
  if (!v) return;
  state.items = state.items.filter((i) => !pred(i));
  save();
  render();
}

(async () => {
  await load();
  applyI18n();
  renderGroups();
  render();
  resolveLatest();

  // 언어 바꾸기 (한국어 ⇄ 日本語)
  $("lang").onclick = () => {
    state.lang = LANG = LANG === "ja" ? "ko" : "ja";
    save();
    applyI18n();
    renderGroups();
    showEvent();
    render();
  };
  $("refresh").onclick = resolveLatest;
  $("open").onclick = async () => {
    opened = true;
    render();
    if (!ext) return;
    try { await gotoRegistration(false); } catch (e) { ok(t("openFail"), e.message); }
  };
  $("next").onclick = onNext;
  $("pasteText").onclick = pasteText;
  $("add").onclick = addManual;
  $("photos").onclick = () => { state.showAll = !state.showAll; save(); render(); };
  $("clearDone").onclick = () => confirmClear(t("clearDoneQ"), (i) => i.status === ST.DONE);
  $("clearAll").onclick = () => confirmClear(t("clearAllQ"), () => true);

  const drop = $("drop"), file = $("file");
  drop.onclick = () => file.click();
  drop.onkeydown = (e) => (e.key === "Enter" || e.key === " ") && file.click();
  file.onchange = () => { handleFile(file.files[0]); file.value = ""; };
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); handleFile(e.dataTransfer.files[0]); };
  document.addEventListener("paste", (e) => {
    if (e.target.closest && e.target.closest("dialog, input, textarea")) return;
    const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith("image/"));
    if (f) { e.preventDefault(); handleFile(f); }
  });
  // 다른 창에서 진행 상황이 바뀌면 반영
  if (ext) chrome.storage.onChanged.addListener((ch) => { if (ch.items && !document.activeElement?.classList.contains("code")) { state.items = ch.items.newValue || []; render(); } });
})();
