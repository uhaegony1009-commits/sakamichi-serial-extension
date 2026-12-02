// 글자 인식 결과(줄 목록)에서 시리얼을 골라내고 의심스러운 점을 찾는다. 브라우저·Node 양쪽에서 쓴다.
// 시리얼의 자릿수·끝 글자는 그룹·싱글마다 달라서 고정 규칙으로 거르지 않는다.
// "영문 대문자·숫자로만 된 10~20자 줄"을 시리얼 후보로 보고, 같은 사진 안에서 다른 칸들과
// 자릿수가 다른 칸만 "확인 필요"로 표시한다 (덜 읽힌 칸 잡기용 — [맞음]으로 넘길 수 있음).
(function (root) {
  const MIN = 10, MAX = 20;
  // 실물 응모권에서 안 보이는 헷갈리는 글자 (경고만)
  const CONFUSING = "01OI";

  // 윈도우 글자 인식은 X 를 ")(" 나 "}{" 로 읽는 일이 많다 → 기호를 지우기 전에 X 로 되돌린다
  const fixX = (s) => s.replace(/\)\s?\(|\}\s?\{|\]\s?\[|>\s?</g, "X");
  const normalize = (s) => fixX(s).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };

  /**
   * 한 줄에서 시리얼처럼 보이는 부분 꺼내기. 없으면 null.
   * 줄 끝에 붙은 잡티(QR 무늬가 한글·한자로 읽힌 것)는 떼고, 영문·숫자 덩어리 중 가장 긴 것을 고른다.
   */
  function serialRun(raw) {
    const t = fixX(raw || "");
    const runs = t.match(/[A-Za-z0-9](?:[A-Za-z0-9 ]*[A-Za-z0-9])?/g);
    if (!runs) return null;
    const run = runs.sort((a, b) => b.replace(/ /g, "").length - a.replace(/ /g, "").length)[0];
    const letters = run.replace(/[^A-Za-z]/g, "");
    const lower = run.replace(/[^a-z]/g, "").length;
    if (letters.length && lower > letters.length * 0.25) return null; // 주소·영문 문장
    const code = run.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (code.length < MIN || code.length > MAX) return null;
    // 줄의 대부분이 이 덩어리여야 한다 (일본어 안내문 속 "TYPE-A (SRCL 13660~1)" 같은 것 거르기)
    const visible = t.replace(/\s/g, "").length;
    if (code.length < visible * 0.6) return null;
    if (/^\d+$/.test(code) || /SRCL|HTTP|TICKET|FORTUNE/.test(code)) return null;
    return code;
  }

  /**
   * 줄에 잡티(책상 무늬 등이 글자로 읽힌 것)가 섞여 있어도 시리얼 글자 부분만의 위치를 구한다.
   * words: [[글자, x0, y0, x1, y1], …] — 영문·숫자 위주 단어가 이어진 덩어리 중 가장 긴 것의 범위.
   */
  function serialGeom(l) {
    if (!l.words || !l.words.length) return l;
    const good = (t) => {
      const s = fixX(t);
      const an = (s.match(/[A-Za-z0-9]/g) || []).length;
      return an > 0 && an >= s.length * 0.6 ? an : 0;
    };
    let best = null, cur = null;
    for (const w of l.words) {
      const n = good(w[0]);
      if (!n) { cur = null; continue; }
      if (!cur) cur = { n: 0, x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      cur.n += n;
      cur.x0 = Math.min(cur.x0, w[1]); cur.y0 = Math.min(cur.y0, w[2]);
      cur.x1 = Math.max(cur.x1, w[3]); cur.y1 = Math.max(cur.y1, w[4]);
      if (!best || cur.n > best.n) best = cur;
    }
    if (!best) return l;
    return { ...l, cx: (best.x0 + best.x1) / 2, cy: (best.y0 + best.y1) / 2, w: best.x1 - best.x0, h: best.y1 - best.y0 };
  }

  /** lines → [[line, code], …] (line 의 위치는 시리얼 글자 부분 기준) */
  function extractPairs(lines) {
    const out = [];
    for (const l of lines) {
      const c = serialRun(l.text);
      if (c) out.push([serialGeom(l), c]);
    }
    return out;
  }

  /** 같은 사진에서 가장 많이 나온 자릿수 (비교 기준일 뿐, 규칙 아님) */
  function commonLength(codes) {
    const cnt = {};
    for (const c of codes) if (c) cnt[c.length] = (cnt[c.length] || 0) + 1;
    const best = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
    return best && best[1] >= 3 ? +best[0] : null;
  }

  /** 같은 사진에서 대부분(70% 이상)이 같은 두 글자로 끝나면 그 두 글자 (경고용, 규칙 아님) */
  function commonEnding(codes) {
    const cs = codes.filter((c) => c && c.length >= MIN);
    if (cs.length < 5) return null;
    const cnt = {};
    for (const c of cs) cnt[c.slice(-2)] = (cnt[c.slice(-2)] || 0) + 1;
    const best = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
    return best[1] >= cs.length * 0.7 ? best[0] : null;
  }

  /** 다른 칸과 비교해 빠진 글자를 채운 제안 (예: 끝 "AF" 가 안 읽힌 칸). 없으면 null. 자동 적용하지 않는다. */
  function suggest(code, commonLen, ending) {
    if (!code || !commonLen || !ending || code.length >= commonLen || code.endsWith(ending)) return null;
    // 끝 두 글자가 통째로 빠졌거나(…D5 → …D5AF), 마지막 한 글자만 빠진 경우(…8A → …8AF)
    for (const piece of [ending, ending.slice(1)]) {
      const cand = code + piece;
      if (cand.length === commonLen && cand.endsWith(ending)) return cand;
    }
    return null;
  }

  function sortByPosition(items) {
    if (!items.length || items.some((x) => !(x[0].w > 0))) return items;
    const gap = median(items.map((x) => x[0].w)) * 0.6;
    const byX = [...items].sort((a, b) => a[0].cx - b[0].cx);
    const cols = [];
    let start = -Infinity;
    for (const it of byX) {
      if (it[0].cx - start > gap) { cols.push([]); start = it[0].cx; }
      cols[cols.length - 1].push(it);
    }
    return cols.flatMap((col) => col.sort((a, b) => a[0].cy - b[0].cy));
  }
  const uniqueSorted = (pairs) => [...new Set(sortByPosition(pairs).map((x) => x[1]))];

  /** lines → 시리얼 배열 (사진 배치 순서) */
  function extract(lines) {
    return uniqueSorted(extractPairs(lines));
  }

  /**
   * 사진을 여러 배율로 읽은 결과(passes: [lines, lines, …])를 칸 위치별로 다수결한다.
   * 돌려주는 칸(slot): { code, status, cx, cy, w, h }
   *   ok    — 두 번 이상 같은 값으로 읽힘 (확정)
   *   check — 한 번만 읽혔거나 읽을 때마다 달랐음 (사진과 비교 필요)
   *   bad   — 다른 칸과 자릿수가 달라 덜 읽힌 것 같음 (읽힌 조각을 넣어 둠)
   *   gap   — 줄 간격으로 보아 응모권이 있어야 하는데 아무것도 못 읽은 자리
   */
  function analyze(passes, minAgree = Math.min(3, passes.length)) {
    const obs = [];
    for (const ls of passes) for (const [l, c] of extractPairs(ls)) obs.push({ cx: l.cx, cy: l.cy, w: l.w || 0, h: l.h || 0, c });
    const L = commonLength(obs.map((o) => o.c));
    const full = (c) => !L || c.length === L;

    const good = obs.filter((o) => full(o.c));
    if (!good.length || !good[0].w) {
      // 위치 정보가 없으면(글로 붙여넣기 등) 그냥 목록으로
      return uniqueSorted(obs.map((o) => [o, o.c])).map((c) => ({ code: c, status: full(c) ? "ok" : "bad" }));
    }
    const W = median(good.map((o) => o.w)), H = Math.max(6, median(good.map((o) => o.h)));

    // 위치로 묶기
    const clusters = [];
    for (const o of obs) {
      const cl = clusters.find((k) => Math.abs(o.cx - k.cx) < W * 0.5 && Math.abs(o.cy - k.cy) < H * 1.2);
      if (cl) { cl.o.push(o); cl.cx = median(cl.o.map((x) => x.cx)); cl.cy = median(cl.o.map((x) => x.cy)); }
      else clusters.push({ cx: o.cx, cy: o.cy, o: [o] });
    }
    // 같은 시리얼이 읽힌 가까운 묶음끼리는 합친다 (배율마다 위치가 조금씩 달라 갈라지는 경우)
    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        const a = clusters[i], b = clusters[j];
        if (Math.abs(a.cx - b.cx) > W * 0.8 || Math.abs(a.cy - b.cy) > H * 3) continue;
        const va = new Set(a.o.filter((o) => full(o.c)).map((o) => o.c));
        if (!b.o.some((o) => va.has(o.c))) continue;
        a.o.push(...b.o);
        a.cx = median(a.o.map((x) => x.cx)); a.cy = median(a.o.map((x) => x.cy));
        clusters.splice(j--, 1);
      }
    }
    const slots = [], partial = [];
    for (const k of clusters) {
      const cnt = {};
      for (const o of k.o) if (full(o.c)) cnt[o.c] = (cnt[o.c] || 0) + 1;
      const vs = Object.entries(cnt).sort((a, b) => b[1] - a[1]);
      if (vs.length) {
        // 다수결: 같은 값이 3번 이상이고 다른 값보다 2배 이상 많으면 확정 (덜 읽힌 조각은 반대표로 치지 않는다)
        const sure = vs[0][1] >= minAgree && (vs.length === 1 || vs[0][1] >= 2 * vs[1][1]);
        slots.push({ code: vs[0][0], status: sure ? "ok" : "check", cx: k.cx, cy: k.cy, w: W, h: H });
      } else {
        const longest = k.o.map((o) => o.c).sort((a, b) => b.length - a.length)[0];
        partial.push({ code: longest, cx: k.cx, cy: k.cy });
      }
    }

    // 열을 나누고 줄 간격으로 빈 자리 찾기 (조각만 읽힌 칸은 그 자리에 붙인다)
    const cols = [];
    for (const s of [...slots].sort((a, b) => a.cx - b.cx)) {
      const col = cols[cols.length - 1];
      if (col && Math.abs(s.cx - median(col.map((x) => x.cx))) < W * 0.6) col.push(s);
      else cols.push([s]);
    }
    const extra = [];
    const takePartial = (cx, cy, tol) => {
      let best = -1, bd = Infinity;
      partial.forEach((p, i) => {
        const dd = Math.abs(p.cy - cy);
        if (!p.used && Math.abs(p.cx - cx) < W * 0.6 && dd < tol && dd < bd) { best = i; bd = dd; }
      });
      if (best < 0) return null;
      partial[best].used = true;
      return partial[best];
    };
    for (const col of cols) {
      col.sort((a, b) => a.cy - b.cy);
      const diffs = col.slice(1).map((s, i) => s.cy - col[i].cy);
      if (diffs.length < 2) continue;
      const d = median(diffs);
      col.slice(1).forEach((b, i) => {
        const a = col[i];
        const k = Math.round((b.cy - a.cy) / d) - 1;
        for (let j = 1; j <= k; j++) {
          const t = j / (k + 1);
          const cx = a.cx + (b.cx - a.cx) * t, cy = a.cy + (b.cy - a.cy) * t;
          const p = takePartial(cx, cy, d * 0.45);
          extra.push({ code: p ? p.code : "", status: p ? "bad" : "gap", cx: p ? p.cx : cx, cy: p ? p.cy : cy, w: W, h: H });
        }
      });
      // 맨 위·맨 아래 바로 옆에 조각만 읽힌 칸이 있으면 그것도 넣는다
      for (const [e, sgn] of [[col[0], -1], [col[col.length - 1], 1]]) {
        const p = takePartial(e.cx, e.cy + sgn * d, d * 0.35);
        if (p) extra.push({ code: p.code, status: "bad", cx: p.cx, cy: p.cy, w: W, h: H });
      }
    }
    const out = sortByPosition([...slots, ...extra].map((s) => [s, s.code])).map((x) => x[0]);
    // 같은 시리얼이 두 자리에 나오면 뒤쪽은 확인 필요로
    const seen = {};
    for (const s of out) {
      if (s.code && seen[s.code] && s.status === "ok") s.status = "check";
      seen[s.code] = true;
    }
    // 같은 사진 다른 칸들과 끝 글자가 다르면 (매번 같은 실수를 했을 수 있음) 확인 필요로
    const end = commonEnding(out.map((s) => s.code));
    if (end) for (const s of out) if (s.status === "ok" && !s.code.endsWith(end)) s.status = "check";
    return out;
  }

  /**
   * 보정 사진(primary)으로 읽은 칸 목록에, 원본 사진(secondary)으로 읽은 결과를 보탠다.
   * - primary 에서 못 읽은 칸(bad/gap)을 secondary 가 제대로 읽었으면 그 값으로 (확인 필요)
   * - primary 에 아예 없는 자리를 secondary 가 읽었으면 추가 (확인 필요)
   * - 둘 다 확정인데 값이 다르면 확인 필요로
   */
  function combine(primary, secondary) {
    const ref = primary.find((s) => s.w) || secondary.find((s) => s.w);
    if (!ref) return primary;
    const W = ref.w, H = ref.h;
    const near = (a, b) => Math.abs(a.cx - b.cx) < W * 0.5 && Math.abs(a.cy - b.cy) < H * 1.5;
    const common = commonLength([...primary, ...secondary].map((s) => s.code));
    const full = (s) => s.code && (!common || s.code.length === common) && (s.status === "ok" || s.status === "check");
    const out = primary.map((s) => ({ ...s }));
    for (const b of secondary) {
      const a = out.find((s) => near(s, b));
      if (!a) { out.push({ ...b, status: full(b) ? "check" : b.status }); continue; }
      if ((a.status === "bad" || a.status === "gap") && full(b)) { a.code = b.code; a.status = "check"; }
      else if (a.status === "ok" && b.status === "ok" && a.code !== b.code) a.status = "check";
      // 보정 사진에선 애매했지만 원본 사진에서 세 번 다 같은 값으로 읽혔으면 확정
      else if (a.status === "check" && b.status === "ok" && a.code === b.code) a.status = "ok";
    }
    return sortByPosition(out.map((s) => [s, s.code])).map((x) => x[0]);
  }

  /**
   * 등록 전에 봐야 할 점들. 비어 있으면 정상.
   * commonLen: 같은 목록에서 가장 많은 자릿수 (다르면 경고만)
   */
  /** issues 와 같은 판정을 언어와 상관없는 목록으로: [{k:'len',n,m} | {k:'ending',e} | {k:'confusing',c} | {k:'dup'}] */
  function issueList(code, commonLen, duplicate, ending) {
    const out = [];
    if (commonLen && code.length !== commonLen) out.push({ k: "len", n: code.length, m: commonLen });
    else if (ending && !code.endsWith(ending)) out.push({ k: "ending", e: ending });
    const bad = [...new Set(code.split("").filter((ch) => CONFUSING.includes(ch)))];
    if (bad.length) out.push({ k: "confusing", c: bad.join(" ") });
    if (duplicate) out.push({ k: "dup" });
    return out;
  }

  function issues(code, commonLen, duplicate, ending) {
    const out = [];
    if (commonLen && code.length !== commonLen) out.push(`${code.length}자리 — 다른 칸은 ${commonLen}자리예요`);
    else if (ending && !code.endsWith(ending)) out.push(`끝 글자가 다른 칸(…${ending})과 달라요`);
    const bad = [...new Set(code.split("").filter((ch) => CONFUSING.includes(ch)))];
    if (bad.length) out.push(`헷갈리는 글자 ${bad.join(" ")} — 사진과 비교해 주세요`);
    if (duplicate) out.push("중복");
    return out;
  }

  /** 붙여 넣은 글(캡처 도구 텍스트 등)에서 시리얼 찾기 */
  function fromText(text) {
    return extract(text.split(/\r?\n/).map((t) => ({ text: t })));
  }

  /** 그룹 목록 HTML 에서 최신 싱글 (번호가 가장 큰 43rd, 16th …) */
  function latestSingle(html, slug) {
    const re = new RegExp(`href="(?:https://ticket\\.fortunemeets\\.app)?/${slug}/(\\d+)(st|nd|rd|th)"`, "g");
    let best = null;
    for (const m of html.matchAll(re)) if (!best || +m[1] > +best[1]) best = m;
    return best ? best[1] + best[2] : null;
  }

  const api = { MIN, MAX, normalize, serialRun, extract, analyze, combine, commonLength, commonEnding, suggest, issues, issueList, fromText, latestSingle };
  if (typeof module !== "undefined") module.exports = api;
  else root.Serial = api;
})(typeof self !== "undefined" ? self : this);
