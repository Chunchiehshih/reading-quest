/* 國中閱讀學習站
   每篇文章走同一條路：一讀（原文）→ 二讀（點字看注釋、點句看語譯）→ 三讀（分段結構＋重點加粗）
   → 結構填空 → 心智圖填空 → 我學到了 → 選擇題。
   文章資料：window.JHR_DATA = { lessons: [...] }（格式見 README.md）。
   學習紀錄存在這台裝置的瀏覽器（localStorage）；加入線上班級的學生可以把結果繳交給老師。 */
(function () {
  "use strict";

  // ------------------------------------------------------------ constants
  var STORE_KEY = "rlq.jh.v1";
  var CATS = [["textbook", "課本・習作"], ["exam", "考卷"], ["test", "學力測驗"], ["extra", "延伸選讀"]];
  var CAT_NAME = { textbook: "課本・習作", exam: "考卷", test: "學力測驗", extra: "延伸選讀" };
  var CAT_NOTE = { textbook: "課文，以及課本、習作裡的閱讀文章", exam: "平時測驗卷、隨堂卷和段考卷的閱讀題組", test: "縣市學力檢測等大型測驗的閱讀題組，保留原題", extra: "課外的經典短文，難度和學習重點跟前面的文章相近" };
  var CAT_CLS = { textbook: "c2", exam: "c3", test: "c1", extra: "c4" };
  var GENRES = [["classical", "文言文"], ["prose", "白話文"], ["poem", "新詩"], ["argue", "議論文"], ["info", "資訊文本"]];
  var GENRE_NAME = { classical: "文言文", prose: "白話文", poem: "新詩", argue: "議論文", info: "資訊文本" };
  var STAGES = [
    ["r1", "一讀", "原文"], ["r2", "二讀", "注釋語譯"], ["r3", "三讀", "結構重點"],
    ["sf", "結構", "填空"], ["mm", "心智圖", "填空"], ["learn", "我學到", ""], ["quiz", "選擇題", ""], ["think", "深度提問", ""], ["done", "完成", ""]
  ];
  var RATES = ["幾乎看不懂", "懂一半", "大致懂了", "完全懂了"];
  var VERSIONS = [["plain", "原文版"], ["struct", "分段結構版"], ["bold", "重點加粗版"], ["both", "結構＋重點"]];
  var LETTERS = ["A", "B", "C", "D"];
  var FS = [0.9, 1, 1.14, 1.3];
  // 深度提問的五個主題，和每題至少要寫的字數
  var THEMES = ["人生觀", "學習觀", "生命", "孝心", "思考"];
  var THEME_CLS = { "人生觀": "c1", "學習觀": "c2", "生命": "c3", "孝心": "c5", "思考": "c4" };
  var DEEP_MIN = 20;
  // 嵌在別的網頁裡（例如 Claude 的預覽框）時叫不出列印視窗，就不顯示列印按鈕
  var IN_FRAME = !!window.claude || (function () { try { return window.self !== window.top; } catch (e) { return true; } })();

  // ------------------------------------------------------------ storage
  var memoryOnly = false;
  var store = load();
  function blankStore() { return { v: 1, current: null, profiles: {}, teacher: { api: "", key: "", site: "" }, prefs: { fs: 1 } }; }
  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        var s = JSON.parse(raw);
        if (s && s.v === 1) { s.teacher = s.teacher || { api: "", key: "", site: "" }; s.prefs = s.prefs || { fs: 1 }; s.profiles = s.profiles || {}; return s; }
      }
    } catch (e) { memoryOnly = true; }
    var fresh = blankStore();
    try {
      // 同一台電腦用過國小的閱讀闖關站時，直接沿用那邊填過的繳交伺服器設定
      var old = JSON.parse(localStorage.getItem("rlq.v1") || "null");
      if (old && old.teacher && old.teacher.api) { fresh.teacher.api = old.teacher.api; fresh.teacher.key = old.teacher.key || ""; }
    } catch (e2) { /* ignore */ }
    return fresh;
  }
  function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) { memoryOnly = true; } }

  // ------------------------------------------------------------ data
  var LESSONS = (window.JHR_DATA && window.JHR_DATA.lessons || []).slice().sort(function (a, b) { return (a.order || 999) - (b.order || 999); });
  function lessonById(id) { for (var i = 0; i < LESSONS.length; i++) if (LESSONS[i].id === id) return LESSONS[i]; return null; }
  var TITLE_COUNT = {}; LESSONS.forEach(function (l) { TITLE_COUNT[l.title] = (TITLE_COUNT[l.title] || 0) + 1; });
  // 同名的文章（例如兩課〈論語選〉）在清單裡加上副標，才分得出來
  function nameOf(l) { return l.title + (TITLE_COUNT[l.title] > 1 && l.sub ? "：" + l.sub : ""); }
  // 相近的文章：文章可以用 pair 列出難度和學習重點相近的文章（[[id, 相近的理由], ...]）。
  // 這裡整理成雙向的對照表：甲列了乙，乙的頁面也會出現甲；指到沒有打包進來的文章就略過。
  var PAIRS = {};
  function addPair(a, b, why) {
    if (a === b || !lessonById(a) || !lessonById(b)) return;
    var list = PAIRS[a] || (PAIRS[a] = []);
    for (var i = 0; i < list.length; i++) if (list[i].id === b) return;
    list.push({ id: b, why: why });
  }
  LESSONS.forEach(function (l) { (l.pair || []).forEach(function (x) { addPair(l.id, x[0], x[1]); }); });
  LESSONS.forEach(function (l) { (l.pair || []).forEach(function (x) { addPair(x[0], l.id, x[1]); }); });
  function pairsOf(lesson) { return PAIRS[lesson.id] || []; }
  function me() { return store.current ? store.profiles[store.current] : null; }
  function newProgress() {
    return {
      stage: "r1", started: Date.now(), finished: null,
      r1: { rate: null, t0: Date.now() }, r2: { seen: {} }, r3: { rate: null },
      sf: newFill(), mm: newFill(), learn: { text: "" }, quiz: { i: 0, ans: {} }, think: { ans: {} }
    };
  }
  function newFill() { return { fills: {}, locked: {}, bad: {}, first: null, checks: 0, shown: {}, done: false, active: 0 }; }

  // ------------------------------------------------------------ helpers
  var app = document.getElementById("app");
  var view = { name: "home", cat: "all", genre: "all", theme: "all", lessonId: null, stage: null, ver: "both", notesOn: true, allTr: false, preview: false, teacherTab: "texts", tLesson: null, open: {} };
  var previewProgress = null;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function pct(a, b) { return b ? Math.round(a / b * 100) : 0; }
  var toastTimer = null;
  function toast(msg) {
    var t = $("#toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 2800);
  }
  function hashStr(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function shuffled(arr, seed) {
    var a = arr.slice(), s = hashStr(seed) || 1;
    function rnd() { s |= 0; s = s + 0x6D2B79F5 | 0; var t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)); var x = a[i]; a[i] = a[j]; a[j] = x; }
    return a;
  }
  function fmtTime(t) {
    if (!t) return "";
    var d = new Date(t); if (isNaN(d)) return String(t);
    return (d.getMonth() + 1) + "/" + d.getDate() + " " + ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
  }
  function stageIndex(s) { for (var i = 0; i < STAGES.length; i++) if (STAGES[i][0] === s) return i; return 0; }
  function applyFontSize() { document.documentElement.style.setProperty("--fs", FS[store.prefs.fs] || 1); }

  // ------------------------------------------------------------ text markup
  // 句子裡的標記：[[詞]] 或 [[詞|注釋鍵]] 是可以點的注釋；**…** 是重點。
  function parseInline(str) {
    var out = [], bold = false, i = 0, buf = "";
    function flush() { if (buf) { out.push({ t: "text", text: buf, bold: bold }); buf = ""; } }
    while (i < str.length) {
      if (str.substr(i, 2) === "**") { flush(); bold = !bold; i += 2; continue; }
      if (str.substr(i, 2) === "[[") {
        var end = str.indexOf("]]", i);
        if (end > 0) {
          flush();
          var parts = str.slice(i + 2, end).split("|");
          out.push({ t: "note", text: parts[0], key: parts[1] || parts[0], bold: bold });
          i = end + 2; continue;
        }
      }
      buf += str[i]; i++;
    }
    flush();
    return out;
  }
  function plainOf(str) { return parseInline(str).map(function (x) { return x.text; }).join(""); }
  function sentText(s) { return typeof s === "string" ? s : s[0]; }
  function sentTr(s) { return typeof s === "string" ? "" : s[1] || ""; }
  function paraSents(p) { return Array.isArray(p) ? p : p.s; }
  function lessonChars(lesson) {
    var n = 0;
    lesson.sections.forEach(function (sec) { sec.paras.forEach(function (p) { paraSents(p).forEach(function (s) { n += plainOf(sentText(s)).length; }); }); });
    return n;
  }
  function scaffoldCount(lesson) {
    var notes = Object.keys(lesson.notes || {}).length, trs = 0;
    lesson.sections.forEach(function (sec) { sec.paras.forEach(function (p) { paraSents(p).forEach(function (s) { if (sentTr(s)) trs++; }); }); });
    return { notes: notes, trs: trs };
  }

  /* o: { notes: 可點注釋, bold: 顯示重點, tr: 可點語譯, seen: 已看過的注釋與語譯, open: 展開中的語譯, allTr: 全部展開 } */
  function sentHTML(s, sid, o) {
    var html = parseInline(sentText(s)).map(function (x) {
      var inner = esc(x.text);
      if (x.t === "note" && o.notes) {
        inner = '<span class="nw' + (o.seen && o.seen["n:" + x.key] ? " seen" : "") + '" role="button" tabindex="0" data-action="note" data-key="' + esc(x.key) + '" data-word="' + esc(x.text) + '">' + inner + "</span>";
      }
      return x.bold && o.bold ? '<strong class="kp">' + inner + "</strong>" : inner;
    }).join("");
    var tr = sentTr(s);
    if (!tr || !o.tr) return '<span class="sent">' + html + "</span>";
    var isOpen = o.allTr || (o.open && o.open[sid]);
    var explain = /^解說：/.test(tr), kind = explain ? "解" : "譯";
    var out = '<span class="sent has-tr' + (isOpen ? " open" : "") + '" data-action="tr" data-sid="' + sid + '">' + html + "</span>" +
      '<button class="tr-btn" data-action="tr" data-sid="' + sid + '" aria-expanded="' + (isOpen ? "true" : "false") + '" aria-label="' + (explain ? "看這句的解說" : "看這句的語譯") + '">' + kind + "</button>";
    if (isOpen) out += '<span class="tr-line" data-k="' + (explain ? "解說" : "語譯") + '">' + esc(tr.replace(/^解說：/, "")) + "</span>";
    return out;
  }
  function parasHTML(sec, si, o, mergeState) {
    // cont:true 的段落在原文裡是接續上一段的；分段結構版則照結構拆開
    var html = "";
    sec.paras.forEach(function (p, pi) {
      var body = paraSents(p).map(function (s, xi) { return sentHTML(s, si + "-" + pi + "-" + xi, o); }).join("");
      if (mergeState && !Array.isArray(p) && p.cont && mergeState.openPara) html += body;
      else { if (mergeState && mergeState.openPara) html += "</p>"; html += '<p class="para">' + body; if (mergeState) mergeState.openPara = true; else html += "</p>"; }
    });
    return html;
  }
  function tableHTML(lesson) {
    var t = lesson.table; if (!t) return "";
    return '<figure class="tbl">' + (t.caption ? "<figcaption>" + esc(t.caption) + "</figcaption>" : "") + "<table><thead><tr>" +
      t.head.map(function (h) { return "<th>" + esc(h) + "</th>"; }).join("") + "</tr></thead><tbody>" +
      t.rows.map(function (r) { return "<tr>" + r.map(function (c, i) { return i ? "<td>" + esc(c) + "</td>" : "<th>" + esc(c) + "</th>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></figure>";
  }
  function bylineOf(lesson) {
    return [lesson.author, lesson.from].filter(Boolean).join("　");
  }
  /* mode: plain | struct | bold | both；labels: true 時原文版也顯示段落標籤（填空時對照用） */
  function articleHTML(lesson, mode, o) {
    o = o || {};
    var struct = mode === "struct" || mode === "both";
    var ro = { notes: !!o.notes, tr: !!o.tr, bold: mode === "bold" || mode === "both", seen: o.seen, open: o.open, allTr: o.allTr };
    var body = "";
    if (struct) {
      body += '<div class="outline" aria-label="全文結構">' + lesson.sections.map(function (s) { return '<span class="o">' + esc(s.label) + "</span>"; }).join("<i>→</i>") + "</div>";
      lesson.sections.forEach(function (sec, si) {
        body += '<section class="sec"><div class="sec-head"><span class="sec-label">' + esc(sec.label) + '</span><span class="sec-title">' + esc(sec.title) + "</span></div>" +
          parasHTML(sec, si, ro, null) + '<div class="sec-sum"><b>大意</b>' + esc(sec.summary) + "</div></section>";
      });
    } else {
      var ms = { openPara: false };
      lesson.sections.forEach(function (sec, si) { body += parasHTML(sec, si, ro, ms); });
      if (ms.openPara) body += "</p>";
    }
    var by = bylineOf(lesson);
    return '<article class="reading sheet' + (lesson.verse ? " verse" : "") + '" data-lesson="' + esc(lesson.id) + '">' +
      (o.noTitle ? "" : '<h2 class="a-title">' + esc(lesson.title) + "</h2>" + (by ? '<p class="a-by">' + esc(by) + "</p>" : "")) +
      body + tableHTML(lesson) + (o.noTitle ? "" : '<p class="credit">出處：' + esc(lesson.source) + "</p>") + "</article>";
  }

  // ------------------------------------------------------------ note popover
  var pop = null;
  function closePop() {
    if (pop) { if (pop.el.parentNode) pop.el.parentNode.removeChild(pop.el); if (pop.word) pop.word.classList.remove("on"); pop = null; }
  }
  function openNote(wordEl) {
    var art = wordEl.closest(".reading"); if (!art) return;
    var lesson = lessonById(art.getAttribute("data-lesson")); if (!lesson) return;
    var key = wordEl.getAttribute("data-key"), note = lesson.notes[key];
    if (pop && pop.word === wordEl) { closePop(); return; }
    closePop();
    if (!note) return;
    var el = document.createElement("div");
    el.className = "note-pop"; el.setAttribute("role", "tooltip");
    el.innerHTML = "<b>" + esc(wordEl.getAttribute("data-word")) + "</b>" + (note[0] ? '<span class="zy">' + esc(note[0]) + "</span>" : "") + '<span class="d">' + esc(note[1]) + "</span>";
    art.appendChild(el);
    var ar = art.getBoundingClientRect(), wr = wordEl.getClientRects()[0] || wordEl.getBoundingClientRect();
    var left = Math.max(8, Math.min(wr.left - ar.left - 8, ar.width - el.offsetWidth - 8));
    var top = wr.bottom - ar.top + 8;
    if (wr.bottom + el.offsetHeight + 16 > window.innerHeight && wr.top - el.offsetHeight - 8 > 0) top = wr.top - ar.top - el.offsetHeight - 8;
    el.style.left = left + "px"; el.style.top = top + "px";
    wordEl.classList.add("on", "seen");
    pop = { el: el, word: wordEl };
    markSeen("n:" + key);
  }
  function markSeen(k) {
    if (view.name !== "lesson") return;
    var p = curProgress(); if (!p) return;
    if (!p.r2.seen[k]) { p.r2.seen[k] = 1; persist(); updateR2Foot(); }
  }

  // ------------------------------------------------------------ progress
  function curLesson() { return lessonById(view.lessonId); }
  function curProgress() {
    if (view.preview) return previewProgress;
    var who = me(); if (!who) return null;
    return who.lessons[view.lessonId] || null;
  }
  function persist() { if (!view.preview) save(); }
  function advanceTo(stage) {
    var p = curProgress(); if (!p) return;
    if (stageIndex(stage) > stageIndex(p.stage)) p.stage = stage;
    view.stage = stage; view.open = {};
    if (stage === "done" && !p.finished) { p.finished = Date.now(); p.score = lessonScore(curLesson(), p).total; }
    persist(); closePop(); render(); window.scrollTo(0, 0);
  }
  function openLesson(id, preview) {
    var lesson = lessonById(id); if (!lesson) return;
    view.lessonId = id; view.preview = !!preview; view.open = {};
    if (preview) { previewProgress = newProgress(); view.stage = "r1"; }
    else {
      var who = me();
      if (!who) { view.pending = id; view.name = "profile"; render(); toast("先告訴我你是誰，再開始讀。"); return; }
      if (!who.lessons[id]) { who.lessons[id] = newProgress(); save(); }
      view.stage = who.lessons[id].stage;
    }
    view.name = "lesson"; view.ver = "both"; render(); window.scrollTo(0, 0);
  }

  // ------------------------------------------------------------ fill-in engine（結構填空、心智圖共用）
  var BLANK_RE = /\{(.+?)\}/g;
  function fillSpec(lesson, kind) {
    var items = kind === "sf" ? lesson.structFill.rows.map(function (r) { return r[1]; })
      : [].concat.apply([], lesson.mindmap.branches.map(function (b) { return b.nodes; }));
    var answers = [];
    items.forEach(function (t) { t.replace(BLANK_RE, function (m, a) { answers.push(a); return m; }); });
    var extra = (kind === "sf" ? lesson.structFill.extra : lesson.mindmap.extra) || [];
    var bank = shuffled(answers.concat(extra), lesson.id + ":" + kind);
    return { items: items, answers: answers, bank: bank };
  }
  // 把含 {答案} 的句子轉成 HTML；counter.n 是整份填空的流水號
  function fillTextHTML(text, st, spec, counter, reveal) {
    var out = "", last = 0, m; BLANK_RE.lastIndex = 0;
    while ((m = BLANK_RE.exec(text))) {
      out += esc(text.slice(last, m.index));
      var i = counter.n++;
      // reveal: true 顯示答案；"paper" 是學習單上的空格（答案愈長，留給手寫的底線愈長）；{ first } 顯示答案並標出第一次有沒有填對
      if (reveal === "paper") out += '<span class="blank wsb b' + Math.max(2, Math.min(5, m[1].length)) + '"><span class="num">' + (i + 1) + "</span></span>";
      else if (reveal && reveal.first) out += '<span class="blank ' + (reveal.first[i] ? "ok" : "shown") + '">' + esc(m[1]) + "</span>";
      else if (reveal) out += '<span class="blank ok">' + esc(m[1]) + "</span>";
      else {
        var filled = st.fills[i] != null, cls = "blank" + (st.locked[i] ? (st.shown[i] ? " shown" : " ok") : "") + (st.bad[i] && !filled ? " bad" : "") + (!st.done && st.active === i && !st.locked[i] ? " active" : "");
        out += '<button class="' + cls + '" data-action="blank" data-i="' + i + '"' + (st.locked[i] ? " disabled" : "") + ' aria-label="第 ' + (i + 1) + " 格" + (filled ? "：" + esc(spec.bank[st.fills[i]]) : "，還沒填") + '">' +
          (filled ? esc(spec.bank[st.fills[i]]) : '<span class="num">' + (i + 1) + "</span>") + "</button>";
      }
      last = m.index + m[0].length;
    }
    return out + esc(text.slice(last));
  }
  function bankHTML(st, spec) {
    var used = {}; Object.keys(st.fills).forEach(function (i) { if (st.fills[i] != null) used[st.fills[i]] = 1; });
    return '<div class="bank" role="group" aria-label="詞語庫">' + spec.bank.map(function (w, b) {
      return '<button class="bank-w" data-action="bank" data-b="' + b + '"' + (used[b] || st.done ? " disabled" : "") + ">" + esc(w) + "</button>";
    }).join("") + "</div>";
  }
  function nextEmpty(st, spec, from) {
    var n = spec.answers.length;
    for (var k = 0; k < n; k++) { var i = (from + k) % n; if (!st.locked[i] && st.fills[i] == null) return i; }
    return -1;
  }
  function fillPick(kind, b) {
    var p = curProgress(), spec = fillSpec(curLesson(), kind), st = p[kind];
    if (st.done) return;
    var i = (st.active != null && !st.locked[st.active] && st.active < spec.answers.length) ? st.active : nextEmpty(st, spec, 0);
    if (i < 0) return;
    st.fills[i] = b; delete st.bad[i]; st.msg = "";
    var nx = nextEmpty(st, spec, i + 1); st.active = nx < 0 ? i : nx;
    persist(); render();
  }
  function fillTapBlank(kind, i) {
    var p = curProgress(), st = p[kind];
    if (st.done || st.locked[i]) return;
    if (st.fills[i] != null) delete st.fills[i];
    st.active = i; persist(); render();
  }
  function fillCheck(kind) {
    var p = curProgress(), spec = fillSpec(curLesson(), kind), st = p[kind], n = spec.answers.length, right = 0, wrong = [];
    var first = st.first === null; if (first) st.first = {};
    st.checks++; st.bad = {};
    for (var i = 0; i < n; i++) {
      if (st.locked[i]) { right++; continue; }
      var ok = st.fills[i] != null && spec.bank[st.fills[i]] === spec.answers[i];
      if (first) st.first[i] = ok;
      if (ok) { st.locked[i] = 1; right++; } else { delete st.fills[i]; st.bad[i] = 1; wrong.push(i + 1); }
    }
    if (right === n) { st.done = true; st.msg = st.checks === 1 ? "全部答對！" : "都填對了！"; st.msgKind = "good"; }
    else { st.msg = "答對 " + right + " 格。第 " + wrong.join("、") + " 格再想想，回文章找線索。"; st.msgKind = "bad"; st.active = nextEmpty(st, spec, 0); }
    persist(); render();
  }
  function fillReveal(kind) {
    var p = curProgress(), spec = fillSpec(curLesson(), kind), st = p[kind];
    var used = {}; Object.keys(st.fills).forEach(function (i) { if (st.locked[i]) used[st.fills[i]] = 1; });
    spec.answers.forEach(function (a, i) {
      if (st.locked[i]) return;
      for (var b = 0; b < spec.bank.length; b++) if (!used[b] && spec.bank[b] === a) { st.fills[i] = b; used[b] = 1; break; }
      st.locked[i] = 1; st.shown[i] = 1;
    });
    st.bad = {}; st.done = true; st.msg = "橘色的是剛才沒填對的，對照文章再看一次。"; st.msgKind = "";
    persist(); render();
  }
  function fillStats(st, spec) {
    var n = spec.answers.length, first = 0;
    if (st.first) for (var i = 0; i < n; i++) if (st.first[i]) first++;
    return { n: n, first: first };
  }
  function fillFootHTML(kind, st, spec, nextLabel, nextStage) {
    var allFilled = nextEmpty(st, spec, 0) < 0;
    var msg = st.msg ? '<p class="fill-msg ' + (st.msgKind || "") + '" role="status">' + esc(st.msg) + "</p>" : "";
    if (st.done) return '<div class="sheet panel stage-foot">' + msg + '<div class="row"><button class="btn primary" data-action="go" data-stage="' + nextStage + '">' + nextLabel + " →</button></div></div>";
    return '<div class="sheet panel stage-foot sticky">' + bankHTML(st, spec) + msg +
      '<div class="row"><button class="btn primary" data-action="fill-check" data-kind="' + kind + '"' + (allFilled ? "" : " disabled") + ">對答案</button>" +
      (st.checks >= 2 ? '<button class="btn" data-action="fill-reveal" data-kind="' + kind + '">看答案</button>' : "") +
      '<span class="muted small' + (allFilled || !Object.keys(st.fills).length ? "" : " wide-only") + '">' + (allFilled ? "都填好了，按「對答案」。" : "先點空格，再點詞語。點已填的空格可以拿掉重填。") + "</span></div></div>";
  }
  function refHTML(lesson, label) {
    return '<details class="ref"' + (view.open.ref ? " open" : "") + ' data-toggle="ref"><summary>' + label + "</summary>" +
      articleHTML(lesson, "bold", { notes: true, tr: true, seen: (curProgress() || { r2: { seen: {} } }).r2.seen, open: view.open, noTitle: true }).replace('class="reading sheet', 'class="reading') + "</details>";
  }
  function mindmapHTML(lesson, st, spec, reveal) {
    var counter = { n: 0 };
    return '<div class="mm"><div class="mm-center">' + esc(lesson.mindmap.center) + '</div><div class="mm-branches">' +
      lesson.mindmap.branches.map(function (b) {
        return '<div class="mm-branch"><div class="mm-bt">' + esc(b.title) + '</div><div class="mm-nodes">' +
          b.nodes.map(function (n) { return '<div class="mm-node"><span>' + fillTextHTML(n, st, spec, counter, reveal) + "</span></div>"; }).join("") + "</div></div>";
      }).join("") + "</div></div>";
  }
  function structHTML(lesson, st, spec, reveal) {
    var counter = { n: 0 };
    return lesson.structFill.rows.map(function (r) {
      return '<div class="fill-row"><span class="lab">' + esc(r[0]) + '</span><span class="txt">' + fillTextHTML(r[1], st, spec, counter, reveal) + "</span></div>";
    }).join("");
  }

  // ------------------------------------------------------------ scoring
  function quizStats(lesson, p) {
    var n = lesson.questions.length, pts = 0, first = 0, answered = 0;
    lesson.questions.forEach(function (q, i) {
      var a = p.quiz.ans[i]; if (!a || !a.done) return;
      answered++;
      if (a.picks[0] === q.a) { pts += 1; first++; } else if (a.picks[1] === q.a) pts += 0.5;
    });
    return { n: n, pts: pts, first: first, answered: answered };
  }
  function lessonScore(lesson, p) {
    var q = quizStats(lesson, p), sf = fillStats(p.sf, fillSpec(lesson, "sf")), mm = fillStats(p.mm, fillSpec(lesson, "mm"));
    var total = Math.round((q.n ? q.pts / q.n : 0) * 50 + (sf.n ? sf.first / sf.n : 0) * 25 + (mm.n ? mm.first / mm.n : 0) * 25);
    return { total: total, quiz: q, sf: sf, mm: mm };
  }

  // ------------------------------------------------------------ lesson view
  var FAST = /[?&#]fast\b/.test(location.href);
  var r1Timer = null, r1Start = null, r1For = null;
  function r1Need(lesson) {
    if (FAST || view.preview) return 0;
    var chars = lessonChars(lesson);
    return Math.max(10, Math.min(60, Math.round(chars / (lesson.genre === "classical" ? 5 : 14))));
  }
  function chipsOf(lesson) {
    return '<span class="chip ' + CAT_CLS[lesson.category] + '">' + CAT_NAME[lesson.category] + '</span><span class="chip">' + GENRE_NAME[lesson.genre] + "</span>";
  }
  function fsCtl() {
    return '<div class="fs-ctl no-print" role="group" aria-label="文字大小"><button data-action="fs" data-d="-1" aria-label="字小一點"' + (store.prefs.fs <= 0 ? " disabled" : "") + '>小</button><button data-action="fs" data-d="1" aria-label="字大一點"' + (store.prefs.fs >= FS.length - 1 ? " disabled" : "") + ' style="font-size:1.15em">大</button></div>';
  }
  function stepsHTML(p) {
    var reached = stageIndex(p.stage), now = stageIndex(view.stage);
    return '<ol class="steps" aria-label="學習步驟">' + STAGES.map(function (s, i) {
      var cls = i === now ? "now" : (i < reached || p.finished ? "done" : "");
      return '<li><button class="' + cls + '" data-action="go" data-stage="' + s[0] + '"' + (i > reached && !view.preview ? " disabled" : "") + (i === now ? ' aria-current="step"' : "") + '><span class="n">' + (i < reached && i !== now || (p.finished && i !== now) ? "✓" : i + 1) + "</span>" + s[1] + "</button></li>";
    }).join("") + "</ol>";
  }
  // 把目前步驟移到步驟列中間。只捲步驟列自己：用 scrollIntoView 會連整頁一起捲回步驟列，
  // 學生每點一次答案畫面就跳回上面。
  function centerStep() {
    var strip = $(".steps"), cur = strip && strip.querySelector(".now");
    if (!cur) return;
    var s = strip.getBoundingClientRect(), c = cur.getBoundingClientRect();
    strip.scrollLeft += c.left - s.left - (s.width - c.width) / 2;
  }
  // 換題之後把題目帶回畫面上緣；題目開頭本來就看得到就不動。
  function showTop(el) {
    if (!el) return;
    var bar = $(".topbar"), off = 8, top = el.getBoundingClientRect().top;
    if (bar && window.getComputedStyle(bar).position === "sticky") off += bar.getBoundingClientRect().height;
    if (top < off || top > window.innerHeight * 0.6) window.scrollBy(0, top - off);
  }
  function renderLesson() {
    var lesson = curLesson(), p = curProgress();
    if (!lesson || !p) { view.name = "home"; return renderHome(); }
    if (stageIndex(view.stage) > stageIndex(p.stage) && !view.preview) view.stage = p.stage;
    clearInterval(r1Timer);
    var head = '<header class="sheet lesson-head"><div><div class="row" style="gap:6px">' + chipsOf(lesson) + (view.preview ? '<span class="chip solid">教師試做・不記錄</span>' : "") + "</div><h1>" + esc(lesson.title) + "</h1>" +
      '<p class="by">' + esc([lesson.sub, lesson.author].filter(Boolean).join("・")) + "</p></div>" +
      '<div class="row no-print">' + fsCtl() + '<button class="btn small" data-action="nav" data-view="' + (view.preview ? "teacher" : "home") + '">' + (view.preview ? "回教師端" : "回文章庫") + "</button></div></header>";
    var body = { r1: stageR1, r2: stageR2, r3: stageR3, sf: stageSF, mm: stageMM, learn: stageLearn, quiz: stageQuiz, think: stageThink, done: stageDone }[view.stage](lesson, p);
    app.innerHTML = '<div class="stack">' + head + stepsHTML(p) + body + "</div>";
    centerStep();
    if (view.stage === "r1") startR1Timer(lesson, p);
    if (view.stage === "learn") bindLearn(lesson, p);
    if (view.stage === "think") bindThink(lesson, p);
  }
  function intro(eyebrow, title, text) {
    return '<div class="stage-intro"><span class="eyebrow">' + eyebrow + "</span><h2>" + title + "</h2>" + (text ? "<p>" + text + "</p>" : "") + "</div>";
  }
  function rateHTML(which, cur, disabled) {
    return '<div class="rate" role="group" aria-label="讀懂幾成">' + RATES.map(function (r, i) {
      return '<button data-action="rate" data-which="' + which + '" data-v="' + (i + 1) + '" aria-pressed="' + (cur === i + 1 ? "true" : "false") + '"' + (disabled ? " disabled" : "") + ">" + r + "</button>";
    }).join("") + "</div>";
  }

  // 一讀：只有原文
  function stageR1(lesson, p) {
    var waiting = !p.r1.ok && r1Need(lesson) > 0;
    return intro("第一次讀・原文", "先靠自己把全文讀一遍", esc(lesson.lead || "這一遍沒有任何提示。讀不懂的地方先跳過，讀完再說。")) +
      articleHTML(lesson, "plain", {}) +
      '<div class="sheet panel stage-foot"><p class="q">讀完了嗎？這一遍你讀懂了幾成？</p>' + rateHTML("r1", p.r1.rate, waiting) +
      '<div class="row"><button class="btn primary" data-action="go" data-stage="r2"' + (p.r1.rate ? "" : " disabled") + '>進入二讀 →</button><span class="muted small" id="r1wait">' + (waiting ? "先把全文讀完。" : "選一個最接近的感覺，沒有對錯。") + "</span></div></div>";
  }
  function startR1Timer(lesson, p) {
    var need = r1Need(lesson);
    if (p.r1.ok || !need) { if (!p.r1.ok) { p.r1.ok = true; persist(); } return; }
    if (r1For !== lesson.id) { r1For = lesson.id; r1Start = Date.now(); }
    function tick() {
      var left = Math.ceil(need - (Date.now() - r1Start) / 1000), el = $("#r1wait");
      if (left <= 0) { clearInterval(r1Timer); p.r1.ok = true; persist(); if (view.name === "lesson" && view.stage === "r1") render(); return; }
      if (el) el.textContent = "先把全文讀完（" + left + " 秒後可以作答）。";
    }
    tick(); r1Timer = setInterval(tick, 1000);
  }

  // 二讀：點字詞看注釋、點句子看語譯
  function r2Need(lesson) { var c = scaffoldCount(lesson); return Math.min(4, c.notes + c.trs); }
  function r2FootInner(lesson, p) {
    var seen = Object.keys(p.r2.seen), n = seen.filter(function (k) { return k[0] === "n"; }).length, t = seen.length - n, need = r2Need(lesson), ok = seen.length >= need || view.preview;
    return '<p class="q">已經查看 <span class="tnum">' + n + "</span> 個注釋、<span class=\"tnum\">" + t + "</span> 句" + (lesson.genre === "classical" ? "語譯" : "解說") + "。</p>" +
      '<div class="row"><button class="btn primary" data-action="go" data-stage="r3"' + (ok ? "" : " disabled") + '>進入三讀 →</button><span class="muted small">' +
      (ok ? "不懂的地方都查過了，就往下走。" : "至少再查 " + (need - seen.length) + " 個不確定的地方。") + "</span></div>";
  }
  function updateR2Foot() {
    var el = $("#r2foot"); if (el && view.stage === "r2") el.innerHTML = r2FootInner(curLesson(), curProgress());
  }
  function stageR2(lesson, p) {
    var c = scaffoldCount(lesson);
    var tip = "點有<b>虛線</b>的字詞，會出現注釋。" + (c.trs ? "點句子（或句尾的小圓圈）" + (lesson.genre === "classical" ? "，會出現這一句的語譯。" : "，會出現難句的解說。") : "") + "先自己猜，再點開來對照。";
    return intro("第二次讀・注釋與語譯", "遇到不懂的地方，點一下", tip) +
      articleHTML(lesson, "plain", { notes: true, tr: true, seen: p.r2.seen, open: view.open }) +
      '<div class="sheet panel stage-foot" id="r2foot">' + r2FootInner(lesson, p) + "</div>";
  }

  // 三讀：分段結構＋重點加粗
  function verSeg(list, cur) {
    return '<div class="seg no-print" role="group" aria-label="呈現方式">' + list.map(function (v) {
      return '<button data-action="ver" data-v="' + v[0] + '" aria-pressed="' + (cur === v[0] ? "true" : "false") + '">' + v[1] + "</button>";
    }).join("") + "</div>";
  }
  function stageR3(lesson, p) {
    var ver = view.ver === "plain" ? "both" : view.ver;
    return intro("第三次讀・結構與重點", "看出文章怎麼組成、重點在哪裡", "每一段左邊標出它在全文中的角色，下面有段落大意；<b class=\"kp\">畫線加粗</b>的是重點句。注釋和語譯一樣可以點。") +
      '<div class="row">' + verSeg([["both", "結構＋重點"], ["struct", "只看分段結構"], ["bold", "只看重點加粗"]], ver) + "</div>" +
      articleHTML(lesson, ver, { notes: true, tr: true, seen: p.r2.seen, open: view.open }) +
      '<div class="sheet panel stage-foot"><p class="q">讀了三遍，現在你讀懂了幾成？</p>' + rateHTML("r3", p.r3.rate, false) +
      '<div class="row"><button class="btn primary" data-action="go" data-stage="sf"' + (p.r3.rate ? "" : " disabled") + '>開始整理結構 →</button><span class="muted small">接下來要靠記憶和理解，把結構填回去。</span></div></div>';
  }

  // 結構填空
  function stageSF(lesson, p) {
    var spec = fillSpec(lesson, "sf");
    return intro("整理・結構填空", "把每一段的重點填回去", "每一列是文章的一個部分。從下面的詞語庫選出正確的詞放進空格，詞語比空格多，要仔細分辨。") +
      refHTML(lesson, "需要時回頭看文章（重點加粗版）") +
      '<div class="sheet panel">' + structHTML(lesson, p.sf, spec, false) + "</div>" +
      fillFootHTML("sf", p.sf, spec, "下一步：心智圖", "mm");
  }
  // 心智圖填空
  function stageMM(lesson, p) {
    var spec = fillSpec(lesson, "mm");
    return intro("整理・心智圖填空", "把全文畫成一張圖", "中間是主題，往外是分支和細節。把空格補上，這張圖就是你讀完這篇文章的筆記。") +
      refHTML(lesson, "需要時回頭看文章（重點加粗版）") +
      '<div class="sheet panel">' + mindmapHTML(lesson, p.mm, spec, false) + "</div>" +
      fillFootHTML("mm", p.mm, spec, "下一步：我學到了", "learn");
  }

  // 我學到了
  var LEARN_MIN = 15;
  function learnLen(t) { return (t || "").replace(/\s/g, "").length; }
  function stageLearn(lesson, p) {
    var r = lesson.reflect || {}, n = learnLen(p.learn.text);
    return intro("回想・我學到了", "用自己的話寫下來", esc(r.prompt || "讀完這篇文章，你學到什麼？")) +
      '<div class="sheet panel"><div class="starters" role="group" aria-label="開頭句">' + (r.starters || []).map(function (s) {
        return '<button class="pill" data-action="starter" data-s="' + esc(s) + '">' + esc(s) + "…</button>";
      }).join("") + '</div><label class="field">我學到了<textarea class="big" id="learnText" maxlength="600" placeholder="可以點上面的開頭句，再接著寫。至少寫 ' + LEARN_MIN + ' 個字。">' + esc(p.learn.text) + "</textarea></label></div>" +
      '<div class="sheet panel stage-foot"><div class="row"><button class="btn primary" id="learnNext" data-action="go" data-stage="quiz"' + (n >= LEARN_MIN || view.preview ? "" : " disabled") + '>下一步：選擇題 →</button><span class="muted small" id="learnCount"></span></div></div>';
  }
  function bindLearn(lesson, p) {
    var ta = $("#learnText"); if (!ta) return;
    function upd() {
      p.learn.text = ta.value; persist();
      var n = learnLen(ta.value), ok = n >= LEARN_MIN || view.preview;
      $("#learnNext").disabled = !ok;
      $("#learnCount").textContent = n >= LEARN_MIN ? "已寫 " + n + " 個字。" : "已寫 " + n + " 個字，再寫 " + (LEARN_MIN - n) + " 個字。";
    }
    ta.addEventListener("input", upd); upd();
  }

  // 選擇題：第一次答錯給提示，第二次答錯公布答案
  function qState(p, i) { return p.quiz.ans[i] || (p.quiz.ans[i] = { picks: [], done: false }); }
  function questionHTML(lesson, p, i, review) {
    var q = lesson.questions[i], a = p.quiz.ans[i] || { picks: [], done: false }, right = a.picks.indexOf(q.a) >= 0;
    var opts = '<div class="opts">' + q.o.map(function (o, k) {
      var cls = "opt" + (a.done && k === q.a ? " right" : (a.picks.indexOf(k) >= 0 && k !== q.a ? " wrong" : ""));
      return '<button class="' + cls + '" data-action="pick" data-q="' + i + '" data-o="' + k + '"' + (a.done || review || a.picks.indexOf(k) >= 0 ? " disabled" : "") + '><span class="k">' + LETTERS[k] + "</span><span>" + esc(o) + "</span></button>";
    }).join("") + "</div>";
    var coach = "";
    if (a.done) {
      coach = right
        ? '<div class="coach exp" role="status"><b>' + (a.picks.length === 1 ? "答對了！" : "第二次答對了。") + "</b>" + esc(q.e) + "</div>"
        : '<div class="coach miss" role="status"><b>正確答案是 ' + LETTERS[q.a] + "。</b>" + esc(q.e) + "</div>";
    } else if (a.picks.length === 1) coach = '<div class="coach hint" role="status"><b>再想一次。提示：</b>' + esc(q.h) + "</div>";
    return '<div class="row" style="gap:6px"><span class="chip solid">第 ' + (i + 1) + " 題</span>" + (q.k ? '<span class="chip">' + esc(q.k) + "</span>" : "") + (q.src ? '<span class="chip c1">' + esc(q.src) + "</span>" : "") + "</div>" +
      '<p class="q-stem">' + esc(q.q) + "</p>" + opts + coach;
  }
  function dotsHTML(lesson, p, cur) {
    return '<div class="dots" aria-hidden="true">' + lesson.questions.map(function (q, i) {
      var a = p.quiz.ans[i], cls = "";
      if (a && a.done) cls = a.picks[0] === q.a ? "full" : (a.picks[1] === q.a ? "half" : "zero");
      return '<i class="' + cls + (i === cur ? " cur" : "") + '"></i>';
    }).join("") + "</div>";
  }
  function stageQuiz(lesson, p) {
    var n = lesson.questions.length, st = quizStats(lesson, p);
    if (st.answered >= n && p.quiz.i >= n) {
      return intro("檢核・選擇題", "全部作答完成", "下面是你的作答和解析。") +
        '<div class="sheet panel">' + lesson.questions.map(function (q, i) { return '<div class="review-q">' + questionHTML(lesson, p, i, true) + "</div>"; }).join("") + "</div>" +
        '<div class="sheet panel stage-foot"><div class="row"><button class="btn primary" data-action="go" data-stage="think">下一步：深度提問 →</button></div></div>';
    }
    var i = Math.min(p.quiz.i, n - 1), a = p.quiz.ans[i] || { done: false };
    return intro("檢核・選擇題", "回到文本找證據，再作答", "每題有兩次機會。第一次答錯會給提示，請回文章找線索再選。") +
      refHTML(lesson, "回文章找答案") +
      '<div class="sheet panel" id="quizPanel"><div class="spread"><span class="muted small tnum">第 ' + (i + 1) + " / " + n + " 題</span>" + dotsHTML(lesson, p, i) + "</div>" + questionHTML(lesson, p, i, false) + "</div>" +
      '<div class="sheet panel stage-foot"><div class="row"><button class="btn primary" data-action="next-q"' + (a.done ? "" : " disabled") + ">" + (i === n - 1 ? "下一步：深度提問 →" : "下一題 →") + '</button><span class="muted small">' + (a.done ? "" : "選一個最適合的答案。") + "</span></div></div>";
  }

  // 深度提問：沒有標準答案的開放題，把文章和自己的生活、想法連起來
  function deepOf(lesson) { return lesson.deep || []; }
  function thinkOf(p) { return p.think || (p.think = { ans: {} }); }
  function themeChip(k) { return '<span class="chip ' + (THEME_CLS[k] || "") + '">' + esc(k) + "</span>"; }
  function themesOf(lesson) {
    var seen = {}, out = [];
    deepOf(lesson).forEach(function (d) { if (!seen[d.k]) { seen[d.k] = 1; out.push(d.k); } });
    return out.sort(function (a, b) { return THEMES.indexOf(a) - THEMES.indexOf(b); });
  }
  function deepLeft(lesson, p) {
    var ans = thinkOf(p).ans;
    return deepOf(lesson).filter(function (d, i) { return learnLen(ans[i]) < DEEP_MIN; }).length;
  }
  function stageThink(lesson, p) {
    var ans = thinkOf(p).ans;
    return intro("學習單・深度提問", "把文章和自己連起來", "這幾題沒有標準答案。先回文章找根據，再寫出你自己的想法和理由，每題至少寫 " + DEEP_MIN + " 個字。") +
      refHTML(lesson, "回文章找根據") +
      deepOf(lesson).map(function (d, i) {
        return '<div class="sheet panel deep-q"><div class="row" style="gap:6px"><span class="chip solid">第 ' + (i + 1) + " 題</span>" + themeChip(d.k) + "</div>" +
          '<p class="q-stem">' + esc(d.q) + "</p>" +
          ((d.tips || []).length ? '<details class="tips"' + (view.open["tip" + i] ? " open" : "") + ' data-toggle="tip' + i + '"><summary>不知道怎麼下筆？看思考提示</summary><ol>' + d.tips.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ol></details>" : "") +
          ((d.starters || []).length ? '<div class="starters" role="group" aria-label="開頭句">' + d.starters.map(function (x) { return '<button class="pill" data-action="starter" data-target="deepText' + i + '" data-s="' + esc(x) + '">' + esc(x) + "…</button>"; }).join("") + "</div>" : "") +
          '<label class="field">我的想法<textarea class="big deep-text" id="deepText' + i + '" data-i="' + i + '" maxlength="800" placeholder="寫出你的想法和理由，至少 ' + DEEP_MIN + ' 個字。">' + esc(ans[i] || "") + '</textarea></label><span class="muted small deep-count" id="deepCount' + i + '"></span></div>';
      }).join("") +
      '<div class="sheet panel stage-foot"><div class="row"><button class="btn primary" id="thinkNext" data-action="go" data-stage="done"' + (!deepLeft(lesson, p) || view.preview ? "" : " disabled") + '>完成，看結果 →</button><span class="muted small" id="thinkLeft"></span></div></div>';
  }
  function bindThink(lesson, p) {
    var ans = thinkOf(p).ans;
    function count(ta) {
      var n = learnLen(ta.value);
      $("#deepCount" + ta.dataset.i).textContent = n >= DEEP_MIN ? "已寫 " + n + " 個字。" : "已寫 " + n + " 個字，再寫 " + (DEEP_MIN - n) + " 個字。";
    }
    function foot() {
      var left = deepLeft(lesson, p);
      $("#thinkNext").disabled = !!left && !view.preview;
      $("#thinkLeft").textContent = left ? "還有 " + left + " 題沒寫滿 " + DEEP_MIN + " 個字。" : "每一題都寫好了。";
    }
    $$(".deep-text").forEach(function (ta) {
      ta.addEventListener("input", function () { ans[+ta.dataset.i] = ta.value; persist(); count(ta); foot(); });
      count(ta);
    });
    foot();
  }

  // 完成
  function barRow(label, a, b, color) {
    return '<div class="bar-row"><span>' + label + '</span><div class="bar-track"><div class="bar-fill" style="--c:var(' + color + ");width:" + pct(a, b) + '%"></div></div><span class="tnum">' + (Math.round(a * 10) / 10) + " / " + b + "</span></div>";
  }
  function resultHTML(lesson, p) {
    var s = lessonScore(lesson, p);
    var grow = p.r1.rate && p.r3.rate ? '<p>讀懂的程度：一讀「' + RATES[p.r1.rate - 1] + "」 → 三讀「" + RATES[p.r3.rate - 1] + "」" + (p.r3.rate > p.r1.rate ? "，進步了！" : "") + "</p>" : "";
    var wrong = lesson.questions.map(function (q, i) { return i; }).filter(function (i) { var a = p.quiz.ans[i]; return a && a.done && a.picks[0] !== lesson.questions[i].a; });
    return '<div class="sheet panel"><div class="row" style="gap:24px;align-items:center"><div class="score-seal"><span class="score-big tnum">' + s.total + "</span><small>總分</small></div>" +
      '<div class="bars">' + barRow("選擇題", s.quiz.pts, s.quiz.n, "--c1") + barRow("結構填空", s.sf.first, s.sf.n, "--c2") + barRow("心智圖", s.mm.first, s.mm.n, "--c3") +
      '<p class="muted small">選擇題占 50 分（第二次才答對算一半），結構填空和心智圖各占 25 分（以第一次對答案為準）。</p></div></div>' + grow + "</div>" +
      '<div class="sheet panel"><h3>我學到了</h3><p class="quote">' + esc(p.learn.text || "（沒有填寫）") + "</p></div>" +
      (deepOf(lesson).length ? '<div class="sheet panel"><div class="spread"><h3>深度提問</h3><span class="muted small">這幾題不計分，重點是你的想法和理由。</span></div>' +
        deepOf(lesson).map(function (d, i) {
          return '<div class="review-q"><div class="row" style="gap:6px"><span class="chip solid">第 ' + (i + 1) + " 題</span>" + themeChip(d.k) + "</div><p><b>" + esc(d.q) + '</b></p><p class="quote">' + esc(thinkOf(p).ans[i] || "（還沒寫）") + "</p></div>";
        }).join("") + (deepLeft(lesson, p) && !view.preview ? '<div><button class="btn small" data-action="go" data-stage="think">回去把深度提問寫完</button></div>' : "") + "</div>" : "") +
      (wrong.length ? '<div class="sheet panel"><h3>第一次沒答對的題目</h3>' + wrong.map(function (i) { return '<div class="review-q">' + questionHTML(lesson, p, i, true) + "</div>"; }).join("") + "</div>" : "");
  }
  // 完成頁的「接著讀」：難度和學習重點相近的文章
  function pairHTML(lesson, who) {
    var list = pairsOf(lesson);
    if (!list.length) return "";
    return '<div class="sheet panel"><div class="spread"><h3>接著讀</h3><span class="muted small">難度和學習重點相近的文章</span></div>' +
      list.map(function (x) {
        var l = lessonById(x.id), st = statusOf(view.preview ? null : who, l);
        return '<div class="pair-row"><div><div class="row" style="gap:6px">' + chipsOf(l) +
          (st.kind === "done" ? '<span class="chip good">已完成</span>' : st.kind === "doing" ? '<span class="chip">讀到一半</span>' : "") + "</div>" +
          "<p><b>" + esc(nameOf(l)) + "</b>" + (l.author ? ' <span class="muted small nowrap">' + esc(l.author) + "</span>" : "") + '</p><p class="small">' + esc(x.why) + "</p></div>" +
          '<button class="btn small" data-action="' + (view.preview ? "preview" : "open") + '" data-id="' + esc(l.id) + '">' + (st.kind === "done" ? "看結果" : st.kind === "doing" ? "繼續讀" : "讀這篇") + " →</button></div>";
      }).join("") + "</div>";
  }
  function stageDone(lesson, p) {
    var who = me(), submit = "";
    if (!view.preview && who && who.classCode) {
      submit = p.submitState === "done" ? '<span class="chip good">已繳交給老師 ' + esc(fmtTime(p.submittedAt)) + '</span><button class="btn small" data-action="submit">重新繳交</button>'
        : p.submitState === "sending" ? '<span class="chip">繳交中…</span>'
        : '<button class="btn primary" data-action="submit">繳交給老師</button>' + (p.submitState === "error" ? '<span class="chip bad">' + esc(p.submitError || "繳交失敗") + "</span>" : "");
    }
    return intro("完成", "〈" + esc(lesson.title) + "〉讀完了", "三遍閱讀、兩張整理圖表、選擇題和深度提問都完成了。") + resultHTML(lesson, p) + pairHTML(lesson, who) +
      '<div class="sheet panel stage-foot"><div class="row">' + submit +
      '<button class="btn' + (submit ? "" : " primary") + '" data-action="read" data-id="' + esc(lesson.id) + '">複習：三種版本自由切換</button>' +
      '<button class="btn" data-action="sheet" data-mode="mine" data-id="' + esc(lesson.id) + '">我的學習單</button>' +
      '<button class="btn" data-action="nav" data-view="' + (view.preview ? "teacher" : "home") + '">' + (view.preview ? "回教師端" : "回文章庫") + "</button>" +
      (view.preview ? "" : '<button class="btn ghost" data-action="redo" data-id="' + esc(lesson.id) + '">' + (view.confirmRedo === lesson.id ? "確定清除這篇的紀錄，重新開始？" : "重新讀一次") + "</button>") + "</div></div>";
  }

  // 複習／教師：三種版本自由切換
  function renderRead() {
    var lesson = curLesson();
    if (!lesson) { view.name = "home"; return renderHome(); }
    var seen = {};
    app.innerHTML = '<div class="stack"><header class="sheet lesson-head"><div><div class="row" style="gap:6px">' + chipsOf(lesson) + "</div><h1>" + esc(lesson.title) + '</h1><p class="by">' + esc([lesson.sub, lesson.author].filter(Boolean).join("・")) + "</p></div>" +
      '<div class="row no-print">' + fsCtl() + '<button class="btn small" data-action="nav" data-view="' + (view.from === "teacher" ? "teacher" : "home") + '">' + (view.from === "teacher" ? "回教師端" : "回文章庫") + "</button></div></header>" +
      '<div class="row no-print">' + verSeg(VERSIONS, view.ver) +
      '<button class="pill" data-action="toggle-notes" aria-pressed="' + (view.notesOn ? "true" : "false") + '">點字看注釋語譯</button>' +
      (view.notesOn ? '<button class="pill" data-action="toggle-alltr" aria-pressed="' + (view.allTr ? "true" : "false") + '">語譯全部展開</button>' : "") +
      (view.from === "teacher" ? '<button class="pill" data-action="toggle-project" aria-pressed="' + (document.body.classList.contains("project") ? "true" : "false") + '">投影大字</button>' : "") + "</div>" +
      articleHTML(lesson, view.ver, { notes: view.notesOn, tr: view.notesOn, seen: seen, open: view.open, allTr: view.allTr }) + "</div>";
  }

  // ------------------------------------------------------------ 學習單（畫面上看，也可以列印或存成 PDF）
  // sheetMode：blank 空白、key 教師解答、mine 自己的作答、local 這台裝置上某位學生、sub 線上繳交的紀錄
  var SEC_NUM = ["一", "二", "三", "四", "五", "六", "七", "八"];
  function setSheetOpt() { var m = view.sheetMode; view.sheetOpt = { text: m === "blank", tips: m === "blank" || m === "key", quiz: true }; }
  function findSub() {
    var k = view.sheetSub, list = k && online.subs[k.code] || [];
    for (var i = 0; i < list.length; i++) if (String(list[i].seat) === String(k.seat) && list[i].questId === view.lessonId) return list[i];
    return null;
  }
  // 把三種來源（自己的紀錄、這台裝置的學生、線上繳交）整理成同一種格式
  function sheetModel(lesson) {
    var mode = view.sheetMode, m = { mode: mode, key: mode === "key", who: null, has: false }, p = null;
    if (mode === "mine") { p = curProgress(); m.who = view.preview ? null : me(); }
    else if (mode === "local") { var pr = store.profiles[view.sheetWho]; if (pr) { m.who = pr; p = pr.lessons[lesson.id] || null; } }
    if (p) {
      m.has = true; m.r1 = p.r1.rate; m.r3 = p.r3.rate; m.sfFirst = p.sf.first; m.mmFirst = p.mm.first; m.learn = p.learn.text;
      m.deep = deepOf(lesson).map(function (d, i) { return thinkOf(p).ans[i] || ""; });
      m.picks = {}; Object.keys(p.quiz.ans).forEach(function (i) { m.picks[i] = p.quiz.ans[i].picks; });
      m.finished = p.finished; m.score = p.finished ? lessonScore(lesson, p) : null;
    } else if (mode === "sub") {
      var sub = findSub(), r = sub && sub.record;
      if (r) {
        var c = classByCode(sub.code), lv = r.levels || {}, part = function (L) { return { first: (lv[L] || {}).first || 0, n: (lv[L] || {}).n || 0 }; };
        m.has = true; m.who = { seat: sub.seat, name: sub.name, className: c ? c.name : "" };
        m.r1 = r.r1; m.r3 = r.r3; m.sfFirst = r.sfFirst; m.mmFirst = r.mmFirst; m.learn = r.learn != null ? r.learn : r.reflectionText;
        m.deep = deepOf(lesson).map(function (d, i) { return r.deep && r.deep[i] && r.deep[i].a || ""; });
        m.picks = r.picks || {}; m.finished = r.finished || sub.at;
        m.score = { total: sub.score, quiz: part(1), sf: part(2), mm: part(3) };
      }
    }
    return m;
  }
  // flow：窄螢幕看的不分頁版本先畫幾行；min、max：排進 A4 頁面時最少、最多幾行；w：分配空位時的比重
  function linesHTML(flow, min, max, w) {
    var x = ""; for (var i = 0; i < flow; i++) x += "<i></i>";
    return '<div class="ws-lines" aria-hidden="true" data-min="' + min + '" data-max="' + max + '" data-w="' + (w || 1) + '">' + x + "</div>";
  }
  function rateBoxes(label, v) {
    return '<div class="ws-rate"><span class="lab">' + label + "</span>" + RATES.map(function (r, i) { return "<span>" + (v === i + 1 ? "■" : "□") + " " + r + "</span>"; }).join("") + "</div>";
  }
  function sheetFill(lesson, kind, m) {
    var spec = fillSpec(lesson, kind), first = kind === "sf" ? m.sfFirst : m.mmFirst;
    var reveal = m.key ? true : (m.has && first ? { first: first } : "paper");
    return (reveal === "paper" ? '<p class="ws-bank"><b>詞語庫</b>' + spec.bank.map(function (w) { return "<span>" + esc(w) + "</span>"; }).join("") + "</p>" : "") +
      (kind === "sf" ? '<div class="ws-rows">' + structHTML(lesson, null, spec, reveal) + "</div>" : mindmapHTML(lesson, null, spec, reveal)) +
      (reveal !== "paper" && !m.key ? '<p class="muted small">綠色是第一次就填對的，橘色是後來才訂正的。</p>' : "");
  }
  function sheetDeep(lesson, m, opt) {
    return deepOf(lesson).map(function (d, i) {
      var a = m.has ? m.deep[i] : "";
      return '<div class="ws-q"><p class="ws-qt"><b>' + (i + 1) + ".</b> " + themeChip(d.k) + " " + esc(d.q) + "</p>" +
        (opt.tips && (d.tips || []).length ? '<ul class="ws-tips">' + d.tips.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul>" : "") +
        (m.key ? '<p class="ws-guide"><b>引導方向</b>　' + esc(d.guide || "") + "</p>" : a ? '<p class="ws-ans">' + esc(a) + "</p>" : m.has ? '<p class="muted small">（還沒寫）</p>' : linesHTML(6, 3, 14, 1)) + "</div>";
    }).join("");
  }
  function sheetQuiz(lesson, m) {
    return lesson.questions.map(function (q, i) {
      var picks = m.has && m.picks && m.picks[i] || [], res = "", showKey = m.key || picks.length > 0;
      if (picks.length) {
        var ok1 = picks[0] === q.a, ok2 = picks[1] === q.a;
        res = '<p class="ws-res ' + (ok1 ? "good" : ok2 ? "half" : "bad") + '">' + (ok1 ? "一次答對" : ok2 ? "第二次答對（先選 " + LETTERS[picks[0]] + "）" :
          "沒有答對（選了 " + picks.map(function (k) { return LETTERS[k]; }).join("、") + "）") + "</p>";
      }
      // 選項都很短就併排（四個一列或兩個一列），省下來的高度留給書寫欄位
      var longest = Math.max.apply(null, q.o.map(function (o) { return o.length; })) + (showKey ? 2 : 0);
      return '<div class="ws-mc' + (showKey ? " keyed" : "") + '"><p>' + (showKey ? "" : '<span class="ws-paren">（　　）</span>') + "<b>" + (i + 1) + ".</b> " + (q.src ? '<span class="muted small">〔' + esc(q.src) + "〕</span> " : "") + esc(q.q) +
        '</p><ol class="ans-list' + (longest <= 6 ? " o4" : longest <= 17 ? " o2" : "") + '" type="A">' +
        q.o.map(function (o, k) { return "<li" + (showKey && k === q.a ? ' class="right"' : "") + ">" + esc(o) + (showKey && k === q.a ? "　✓" : "") + "</li>"; }).join("") + "</ol>" + res +
        (m.key ? '<p class="small"><b>解析</b>　' + esc(q.e) + "</p>" : "") + "</div>";
    }).join("");
  }
  function renderSheet() {
    var lesson = curLesson();
    if (!lesson) { view.name = "home"; return renderHome(); }
    if (!view.sheetOpt) setSheetOpt();
    var m = sheetModel(lesson), opt = view.sheetOpt, who = m.who, teacherModes = m.mode === "blank" || m.mode === "key";
    var pill = function (k, label) { return '<button class="pill" data-action="sheet-opt" data-k="' + k + '" aria-pressed="' + (opt[k] ? "true" : "false") + '">' + label + "</button>"; };
    var tools = '<div class="ws-tools no-print"><button class="btn small" data-action="sheet-back">← 回上一頁</button>' +
      (teacherModes ? '<div class="seg" role="group" aria-label="版本"><button data-action="sheet-mode" data-v="blank" aria-pressed="' + (m.mode === "blank" ? "true" : "false") + '">空白學習單</button><button data-action="sheet-mode" data-v="key" aria-pressed="' + (m.key ? "true" : "false") + '">教師解答</button></div>' : "") +
      pill("text", "附上文章") + pill("tips", "附上思考提示") + pill("quiz", "附上選擇題") +
      (IN_FRAME ? "" : '<button class="btn small primary" data-action="print">列印／存成 PDF</button>') + '<span class="muted small" id="wsCount"></span></div>' +
      (IN_FRAME ? '<p class="callout no-print">預覽頁叫不出列印視窗。用正式網址或單一檔案版打開這一頁，就會有「列印／存成 PDF」的按鈕。</p>' : "") +
      (!teacherModes && !m.has ? '<p class="callout no-print">找不到這份作答紀錄，下面是空白的學習單。</p>' : "");
    var u = function (v, cls) { return "<u" + (cls ? ' class="' + cls + '"' : "") + ">" + esc(v || "") + "</u>"; };
    var head = '<header class="ws-head"><div class="ws-top"><span class="eyebrow">國中閱讀學習站・學習單' + (m.key ? "（教師解答）" : "") + "</span>" +
      (m.key ? "" : '<div class="ws-info"><span>班級 ' + u(who && who.className) + "</span><span>座號 " + u(who && who.seat, "s") + "</span><span>姓名 " + u(who && who.name) + "</span><span>日期 " + u(m.has && m.finished ? fmtTime(m.finished).split(" ")[0] : "") + "</span></div>") + "</div>" +
      "<h1>" + esc(lesson.title) + (lesson.sub ? '<small>　' + esc(lesson.sub) + "</small>" : "") + "</h1>" +
      '<p class="by">' + esc([bylineOf(lesson), "出處：" + lesson.source].filter(Boolean).join("・")) + "</p>" +
      (m.score ? '<p class="ws-score tnum"><b>總分 ' + esc(m.score.total) + "</b>　選擇題 " + m.score.quiz.first + "/" + m.score.quiz.n + "　結構填空 " + m.score.sf.first + "/" + m.score.sf.n + "　心智圖 " + m.score.mm.first + "/" + m.score.mm.n + '<span class="muted small">（第一次就答對的數量）</span></p>' : "") + "</header>";
    // 順序跟網站上的關卡一樣；每一項是 [代號, 標題, 提示, 內容]
    var secs = [];
    if (opt.text) secs.push(["read", "讀文章", "先安靜讀一遍，再回頭讀第二、第三遍。", articleHTML(lesson, "plain", { noTitle: true }).replace('class="reading sheet', 'class="reading')]);
    if (!m.key) secs.push(["rate", "我讀懂了多少", "讀完第一遍和第三遍，各勾一次。", rateBoxes("第一遍", m.has ? m.r1 : 0) + rateBoxes("第三遍", m.has ? m.r3 : 0)]);
    secs.push(["sf", "文章結構", m.key || (m.has && m.sfFirst) ? "" : "從詞語庫選詞填進空格。", sheetFill(lesson, "sf", m)]);
    secs.push(["mm", "心智圖", m.key || (m.has && m.mmFirst) ? "" : "從詞語庫選詞填進空格。", sheetFill(lesson, "mm", m)]);
    if (!m.key) secs.push(["learn", "我學到了", "", '<p class="ws-qt">' + esc(lesson.reflect.prompt) + "</p>" + (m.has && m.learn ? '<p class="ws-ans">' + esc(m.learn) + "</p>" : linesHTML(5, 3, 9, 0.8))]);
    if (opt.quiz) secs.push(["quiz", "選擇題", m.key || m.has ? "" : "把答案的代號寫在括號裡。", sheetQuiz(lesson, m)]);
    if (deepOf(lesson).length) secs.push(["deep", "深度提問", "沒有標準答案。先回文章找根據，再寫出自己的想法和理由。", sheetDeep(lesson, m, opt)]);
    var secsHTML = secs.map(function (x, i) {
      return '<section class="ws-sec" data-k="' + x[0] + '"><h2><span class="no">' + SEC_NUM[i] + '</span><span class="sep">、</span>' + x[1] + (x[2] ? " <small>" + x[2] + "</small>" : "") + "</h2>" + x[3] + "</section>";
    }).join("");
    sheetSrc = { head: head, secs: secsHTML, lines: !m.key && !m.has, name: nameOf(lesson), key: m.key, classical: lesson.genre === "classical" };
    app.innerHTML = '<div class="stack ws-wrap">' + tools + '<div class="ws-pages" id="wsPages"><div class="ws-scale"></div></div>' +
      '<article class="paper">' + head + secsHTML + '<footer class="ws-foot"><span>國中閱讀學習站</span><span>〈' + esc(nameOf(lesson)) + "〉學習單</span></footer></article></div>";
    pageRule("@page { size: A4 portrait; margin: 0; }");
    layoutSheet();
  }

  // ------------------------------------------------------------ 學習單的 A4 排版
  // 把學習單一頁一頁排進固定大小的 A4：同一大題不跨頁；每一頁剩下的高度補成書寫格線，
  // 沒有書寫欄位的頁面補一塊筆記欄。排完以後畫面上的 .pg 就是印出來的每一頁。
  // 書寫格線一行 42px（約 1.1 公分），為了湊成整數行可以在 39～48px 之間調整；GAP 是大題的間距；空位至少 166px（標題加三行）才補筆記欄
  var LINE = 42, LINE_MIN = 39, LINE_MAX = 48, GAP = 18, NOTE_MIN = 166;
  var ITEMS = { quiz: [".ws-mc", ""], deep: [".ws-q", ""], sf: [".fill-row", ".ws-rows"] };   // 一整頁都放不下時，可以切開的小題
  var READ_NOTE = ["閱讀筆記", "不懂的詞語、想問的問題、喜歡的句子，記在這裡。", "不懂的字詞、自己試著翻譯的句子、想問的問題，記在這裡。"];
  var NOTES = { read: READ_NOTE, rate: READ_NOTE, quiz: ["訂正", "答錯的題目，回文章找出根據，寫下正確的答案和理由。"], other: ["筆記", "老師講解的重點、自己想補充的，記在這裡。"] };
  var sheetSrc = null, sheetTimer = 0;
  function mk(tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; return e; }
  function box(e) { return e.getBoundingClientRect(); }
  function setLines(el, n, pitch) { var x = ""; for (var i = 0; i < n; i++) x += "<i></i>"; el.innerHTML = x; el.style.height = (n * (pitch || LINE)) + "px"; }
  function areaOf(el) { return { n: el.children.length, max: +el.getAttribute("data-max") || 99, w: +el.getAttribute("data-w") || 1, h: parseFloat(el.style.height) || 0 }; }
  // 把多出來的高度換成行數，分給這一頁的書寫欄位：行數少的先拿，拿到上限為止。
  // 回傳每一欄最後有幾行（rows）、每一行多高（pitch）、分完還剩多少（left）
  function shareRows(areas, free) {
    var rows = areas.map(function (a) { return a.n; }), base = 0, cap = 0, avail = free;
    areas.forEach(function (a) { base += a.n; cap += a.max; avail += a.h; });
    if (!base) return { rows: rows, pitch: LINE, left: free };
    var want = Math.round(avail / LINE);
    if (avail / want < LINE_MIN) want--;
    want = Math.max(base, Math.min(want, cap));
    for (var extra = want - base; extra > 0; extra--) {
      var best = -1, bv = 1e9;
      areas.forEach(function (a, i) { var v = rows[i] / a.w; if (rows[i] < a.max && v < bv) { bv = v; best = i; } });
      rows[best]++;
    }
    var pitch = Math.min(avail / want, LINE_MAX);
    return { rows: rows, pitch: pitch, left: avail - want * pitch };
  }
  function pageRule(css) {
    var st = document.getElementById("pageRule");
    if (!css) { if (st) st.parentNode.removeChild(st); return; }
    if (!st) { st = mk("style"); st.id = "pageRule"; document.head.appendChild(st); }
    if (st.textContent !== css) st.textContent = css;
  }
  // 把一段文字從第 n 行後面切開：回傳前 n 行（新的段落），原來的 p 留下後面的行
  function splitPara(p, n, lh) {
    var top = box(p).top, w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT, null, false), nodes = [], total = 0, t;
    while ((t = w.nextNode())) if (t.nodeValue.length) { nodes.push([t, total]); total += t.nodeValue.length; }
    if (!total) return null;
    var r = document.createRange();
    function at(k) { var i = nodes.length - 1; while (i > 0 && nodes[i][1] > k) i--; return [nodes[i][0], k - nodes[i][1]]; }
    function lineOf(k) {   // 第 k 個字排在第幾行（從 0 算起）
      var a = at(k); r.setStart(a[0], a[1]); r.setEnd(a[0], a[1] + 1);
      var rc = r.getClientRects()[0];
      return rc ? Math.floor((rc.top + rc.height / 2 - top) / lh) : (k > 0 ? lineOf(k - 1) : 0);
    }
    var lo = 0, hi = total - 1;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (lineOf(mid) >= n) hi = mid; else lo = mid + 1; }
    var cut = at(lo), a = p.cloneNode(false);
    r.setStart(p, 0); r.setEnd(cut[0], cut[1]);
    a.appendChild(r.extractContents());
    a.classList.add("part-a"); p.classList.add("part-b");
    return a;
  }
  function buildPages(scale, src, dens) {
    scale.innerHTML = "";
    var tmp = mk("div"); tmp.innerHTML = src.head + src.secs;
    var head = tmp.firstElementChild, secs = [].slice.call(tmp.children, 1);
    var pages = [], frames = [], fi = -1, cur = null, sig = [];
    [].forEach.call(tmp.querySelectorAll(".mm"), function (e) { e.classList.add("mm-h"); });
    [].forEach.call(tmp.querySelectorAll(".ws-lines"), function (e) { setLines(e, +e.getAttribute("data-min"), LINE_MIN); });   // 先用最少的行數、最窄的行距排，排完再補
    [].forEach.call(tmp.querySelectorAll(".reading"), function (e) {
      e.classList.add("d-" + dens);
      if (e.classList.contains("verse") && e.querySelectorAll(".sent").length > 16) e.classList.add("two");   // 長詩排成兩欄
    });

    // 一頁 = 一個放內容的框（.pg-col）＋頁尾。頁尾先放好字，量高度的時候才不會少算
    function addPage() {
      var pg = mk("section", "pg"), col = mk("div", "pg-col"), foot = mk("footer", "pg-foot");
      col._pg = pages.length;
      foot.innerHTML = "<span>國中閱讀學習站・學習單" + (src.key ? "（教師解答）" : "") + "</span><span></span>";
      pg.appendChild(col); pg.appendChild(foot); scale.appendChild(pg); pages.push(pg); frames.push(col);
      if (pages.length === 1) col.appendChild(head);
    }
    function next() { fi++; if (fi >= frames.length) addPage(); cur = frames[fi]; }
    function fits() { var l = cur.lastElementChild; return !l || box(l).bottom <= box(cur).bottom + 0.6; }
    function empty() { return !cur.firstElementChild || (cur.children.length === 1 && cur.firstElementChild === head); }
    function put(node) { cur.appendChild(node); if (fits()) return true; cur.removeChild(node); return false; }
    function shrink(node) {   // 最後的辦法：空白的一整頁也放不下，就縮小到剛好放得下
      var room = box(cur).bottom - box(node).top, h = box(node).height;
      if (h > room && room > 0) node.style.zoom = Math.max(0.4, Math.floor(room / h * 1000) / 1000);
    }
    function placeWhole(sec) {
      while (!put(sec)) {
        if (empty() && cur._pg > 0) { cur.appendChild(sec); shrink(sec); return; }
        next();
      }
    }
    function contOf(part, sel) { return sel ? part.querySelector(sel) : part; }
    // 把大題的小題一個一個放進去；cross = false 時要整題放在這一頁（放不下就復原，回傳 false），cross = true 時放不下的接到下一頁
    function span(sec, spec, cross) {
      var fi0 = fi, cont = contOf(sec, spec[1]), items = [].slice.call(cont.querySelectorAll(":scope > " + spec[0])), parts = [sec], part = sec, i = 0;
      items.forEach(function (x) { cont.removeChild(x); });
      for (;;) {
        var i0 = i, fresh = empty();
        cur.appendChild(part);
        while (i < items.length) { cont.appendChild(items[i]); if (!fits()) { cont.removeChild(items[i]); break; } i++; }
        if (i === i0 && fresh && cur._pg > 0) { cont.appendChild(items[i++]); shrink(part); }   // 一小題就比一整頁高
        if (i >= items.length) return true;
        if (!cross) {
          parts.forEach(function (p) { if (p.parentNode) p.parentNode.removeChild(p); });
          cont = contOf(sec, spec[1]); items.forEach(function (x) { cont.appendChild(x); });
          fi = fi0; cur = frames[fi];
          return false;
        }
        if (i === i0) cur.removeChild(part);
        else {
          part = sec.cloneNode(false); part.classList.add("cont"); parts.push(part);
          var more = mk("p", "ws-more"); more.textContent = "（接上一頁）" + sec.querySelector("h2").textContent.replace(/\s+/g, " ").split(" ")[0]; part.appendChild(more);
          if (spec[1]) part.appendChild(contOf(sec, spec[1]).cloneNode(false));
          cont = contOf(part, spec[1]);
        }
        next();
      }
    }
    function placeSec(sec) {
      var k = sec.getAttribute("data-k"), spec = ITEMS[k];
      if (k === "read" && !sec.querySelector(".reading.two")) return placeRead(sec);
      if (put(sec)) return;
      if (!spec) return placeWhole(sec);
      if (span(sec, spec, false)) return;
      if (!empty()) { next(); if (put(sec) || span(sec, spec, false)) return; }
      span(sec, spec, true);
    }
    // 文章可以跨頁：一段一段放，放不下的那一段從行與行之間切開
    function placeRead(sec) {
      var art = sec.querySelector(".reading"), verse = art.classList.contains("verse"), items = [].slice.call(art.children), part = sec, body = art, i = 0, guard = 0;
      items.forEach(function (x) { art.removeChild(x); });
      var fresh = empty();
      cur.appendChild(part);
      while (i < items.length && guard++ < 300) {
        var it = items[i], rest = null, limit = box(cur).bottom + 0.6;
        body.appendChild(it);
        if (fits()) { i++; continue; }
        if (!it.classList.contains("para")) { body.removeChild(it); rest = it; }
        else if (verse) {
          var sents = [].slice.call(it.children), keep = 0;
          while (keep < sents.length && box(sents[keep]).bottom <= limit) keep++;
          if (sents.length - keep < 2) keep = sents.length - 2;
          if (keep < 2) { body.removeChild(it); rest = it; }
          else { rest = it.cloneNode(false); for (var j = keep; j < sents.length; j++) rest.appendChild(sents[j]); it.classList.add("part-a"); }
        } else {
          var lh = parseFloat(getComputedStyle(it).lineHeight), total = Math.round(box(it).height / lh), n = Math.floor((limit - box(it).top) / lh), a = null;
          if (total - n < 2) n = total - 2;      // 不讓最後一行單獨掉到下一頁
          if (n >= 2) a = splitPara(it, n, lh);   // 也不讓第一行單獨留在頁尾
          if (a) {
            body.insertBefore(a, it); body.removeChild(it);
            if (Math.abs(box(a).height - n * lh) > 1.5 || !fits()) {   // 切完行數對不上：整段移到下一頁
              while (a.lastChild) it.insertBefore(a.lastChild, it.firstChild);
              it.classList.remove("part-b"); body.removeChild(a);
            }
          } else body.removeChild(it);
          rest = it;
        }
        items[i] = rest;
        if (!body.firstElementChild) {
          if (fresh && cur._pg > 0) { body.appendChild(rest); shrink(part); i++; continue; }   // 空白的一整頁也放不下
          cur.removeChild(part);
        } else {
          part = sec.cloneNode(false); part.classList.add("cont");
          body = art.cloneNode(false); part.appendChild(body);
        }
        next(); fresh = empty();
        cur.appendChild(part);
      }
    }
    // 每一頁剩下的高度：先分給書寫格線；沒有書寫欄位（或都夠長了）就補筆記欄；零頭平均分給每一行
    function fillFrame(f) {
      var last = f.lastElementChild; if (!last) return;
      var free = function () { return box(f).bottom - box(f.lastElementChild).bottom; }, left;
      f.classList.add("loose");                       // 放得下就用寬鬆的填空列
      if (free() < -0.6) f.classList.remove("loose");
      left = free();
      if (src.lines) {
        var areas = [].slice.call(f.querySelectorAll(".ws-lines")), sh = shareRows(areas.map(areaOf), left);
        if (sh.left >= NOTE_MIN) {
          var txt = NOTES[last.getAttribute("data-k")] || NOTES.other, note = mk("section", "ws-sec note");
          note.setAttribute("data-k", "note");
          note.innerHTML = "<h2>" + txt[0] + " <small>" + (src.classical && txt[2] || txt[1]) + '</small></h2><div class="ws-lines" aria-hidden="true"></div>';
          areas.forEach(function (a, i) { setLines(a, sh.rows[i], sh.pitch); });
          setLines(note.lastElementChild, 3, LINE_MIN);
          f.appendChild(note); areas.push(note.lastElementChild);
          sh = shareRows(areas.map(areaOf), free());
        }
        areas.forEach(function (a, i) { setLines(a, sh.rows[i], sh.pitch); });
        left = free();
      }
      if (left > 6 && f.querySelector(':scope > [data-k="sf"], :scope > [data-k="mm"], :scope > [data-k="quiz"]')) f.classList.add("stretch");
    }
    // 排版以前先算：後面幾大題在哪裡換頁最好。每一種換法都算一次分數（頁數最重要，其次是空位怎麼用、同一類的題目有沒有在同一頁）
    function planBreaks(rest, readEnd) {
      var n = rest.length, ks = [], hs = [], grow = [], ar = [], y0 = cur.lastElementChild ? box(cur.lastElementChild).bottom - box(cur).top : 0, H = box(cur).height, best = null;
      rest.forEach(function (sec) {   // 量每一大題最省要多高、換成寬鬆的填空列會再多多少
        cur.appendChild(sec); hs.push(box(sec).height);
        cur.classList.add("loose"); grow.push(box(sec).height - hs[hs.length - 1]); cur.classList.remove("loose");
        cur.removeChild(sec);
        ks.push(sec.getAttribute("data-k")); ar.push([].map.call(sec.querySelectorAll(".ws-lines"), areaOf));
      });
      for (var mask = 0; mask < (1 << n); mask++) {
        var fr = [{ ks: readEnd ? ["read"] : [], used: y0, ar: [], grow: 0 }], F = fr[0], at = {}, cost = 0, bits = 0, j;
        for (j = 0; j < n; j++) {
          var forced = mask >> j & 1;
          bits += forced;
          if (F.used > 0 && (forced || F.used + GAP + hs[j] > H + 0.6)) { F = { ks: [], used: 0, ar: [], grow: 0 }; fr.push(F); }
          F.used += (F.used > 0 ? GAP : 0) + hs[j]; F.grow += grow[j]; F.ks.push(ks[j]); F.ar = F.ar.concat(ar[j]); at[ks[j]] = fr.length - 1;
        }
        fr.forEach(function (X, xi) {
          var left = H - X.used, has = function (k) { return X.ks.indexOf(k) >= 0; }, fill = has("sf") || has("mm");
          if (left < 0) { cost += 3000; return; }
          if (left >= X.grow) left -= X.grow; else cost += 6;        // 這一頁只放得下最省的填空列
          if (fill && (has("learn") || has("quiz") || has("deep"))) cost += 60;   // 填空和後面的題目擠在同一頁
          if (fill && (has("read") || has("rate") && readEnd)) cost += 40;   // 填空和文章擠在同一頁（不附文章時，自評和填空放一起沒關係）
          if (X.ks.length === 1 && has("learn")) cost += 60;          // 「我學到了」自己占一頁
          if (!src.lines) { cost += left / 50; return; }
          var sh = shareRows(X.ar, left);
          sh.rows.forEach(function (r, i) {
            if (X.ar[i].w === 1 && r < 4) cost += 10 * (4 - r);       // 深度提問每題最好有四行以上
            if (X.ar[i].w < 1 && r < 4) cost += 6;                    // 「我學到了」最好也有四行
          });
          left = sh.left;
          if (left >= NOTE_MIN) cost += (xi === 0 && readEnd ? 10 + left / 16 : 24 + left / 8);   // 要補筆記欄；文章那一頁的閱讀筆記比較用得到
          else if (fill || has("quiz")) cost += left / 16;
          else cost += left / 5;
        });
        cost += 100 * fr.length + bits * 0.5;
        if (at.sf !== undefined && at.sf !== at.mm) cost += 80;       // 文章結構和心智圖是同一類，最好同一頁
        if (readEnd && at.rate) cost += 40;                           // 自評要緊跟在文章後面
        if (at.quiz !== undefined && at.learn !== undefined && at.quiz !== at.learn) cost += 30;
        if (!best || cost < best[0] - 1e-6) best = [cost, mask];
      }
      return best ? best[1] : 0;
    }

    next();
    var rest = secs.slice(), readEnd = false;
    if (rest.length && rest[0].getAttribute("data-k") === "read") { placeSec(rest.shift()); sig.push("read" + fi); readEnd = true; }
    var plan = planBreaks(rest, readEnd);
    rest.forEach(function (sec, j) {
      if ((plan >> j & 1) && !empty()) next();
      placeSec(sec); sig.push(sec.getAttribute("data-k") + fi);
    });
    frames.forEach(fillFrame);
    // 詩句折行的數量也算進結果：行距放寬以後多折了幾行，就不算「排法一樣」
    var wraps = 0;
    [].forEach.call(scale.querySelectorAll(".reading.verse .sent"), function (e) { if (box(e).height > parseFloat(getComputedStyle(e).lineHeight) * 1.5) wraps++; });
    sig.push("w" + wraps);
    pages.forEach(function (pg, i) {
      pg.lastElementChild.lastElementChild.textContent = "〈" + src.name + "〉　第 " + (i + 1) + " 頁，共 " + pages.length + " 頁";
    });
    return pages.length + "|" + sig.join(",");
  }
  function fitSheet() {
    var host = $("#wsPages"); if (!host || !sheetSrc) return;
    var w = host.clientWidth, pw = 210 * 96 / 25.4;   // A4 的寬度
    host.firstElementChild.style.setProperty("--z", w ? Math.min(1, Math.floor(w / pw * 1000) / 1000) : 1);
  }
  function layoutSheet() {
    var host = $("#wsPages"), src = sheetSrc;
    if (!host || !src) return;
    var scale = host.firstElementChild, dens = ["28", "30", "32", "36", "40"], pick = 0, built = 0;
    host.classList.add("measuring"); scale.style.setProperty("--z", "1");
    // 文章的行距有五種鬆緊。先用最緊的排一次當基準，再一級一級放寬：頁數不變、每一大題也還在原來那一頁，就用寬鬆的
    var base = buildPages(scale, src, dens[0]);
    for (var i = 1; i < dens.length; i++) { built = i; if (buildPages(scale, src, dens[i]) === base) pick = i; else break; }
    if (built !== pick) buildPages(scale, src, dens[pick]);
    host.classList.remove("measuring");
    host.setAttribute("data-ready", document.fonts && document.fonts.status === "loading" ? "0" : "1");
    var count = $("#wsCount"); if (count) count.textContent = "列印是 A4 直式，共 " + scale.children.length + " 頁";
    fitSheet();
  }
  // 字型是邊用邊載入的；載完以後字的寬度會變，要重排一次
  function relayoutSheet() {
    clearTimeout(sheetTimer);
    sheetTimer = setTimeout(function () { if (view.name === "sheet" && $("#wsPages")) layoutSheet(); }, 40);
  }

  // ------------------------------------------------------------ home（文章庫）
  function statusOf(who, lesson) {
    var p = who && who.lessons[lesson.id];
    if (!p) return { kind: "new" };
    if (p.finished) return { kind: "done", score: p.score == null ? lessonScore(lesson, p).total : p.score, p: p };
    return { kind: "doing", idx: stageIndex(p.stage), p: p };
  }
  function cardHTML(lesson, who) {
    var st = statusOf(who, lesson), assigned = who && who.assigned && who.assigned.indexOf(lesson.id) >= 0;
    var state = st.kind === "done" ? '<span style="color:var(--good)">已完成</span><span class="muted">看結果、複習三種版本 →</span>'
      : st.kind === "doing" ? "<span>讀到「" + STAGES[st.idx][1] + '」</span><span class="bar"><span style="width:' + pct(st.idx, STAGES.length - 1) + '%"></span></span><span>繼續 →</span>'
      : '<span class="muted">' + lessonChars(lesson) + " 字・約 " + (lesson.minutes || 20) + " 分鐘</span><span style=\"margin-left:auto\">開始 →</span>";
    return '<button class="card' + (st.kind === "done" ? " done" : "") + (assigned ? " assigned" : "") + '" data-action="open" data-id="' + esc(lesson.id) + '">' +
      (st.kind === "done" ? '<span class="stamp tnum" aria-label="總分 ' + st.score + '">' + st.score + "</span>" : "") +
      '<span class="t"' + (st.kind === "done" ? ' style="padding-right:52px"' : "") + ">" + esc(lesson.title) + '</span><span class="s">' + esc([lesson.sub, lesson.author].filter(Boolean).join("・")) + "</span>" +
      '<span class="meta"><span class="chip">' + GENRE_NAME[lesson.genre] + "</span>" + themesOf(lesson).map(themeChip).join("") + '</span><span class="src">' + esc(lesson.source) + '</span><span class="state">' + state + "</span></button>";
  }
  function pillRow(label, action, items, cur) {
    return '<div class="filter-row"><span class="lab">' + label + "</span>" + items.map(function (it) {
      return '<button class="pill" data-action="' + action + '" data-v="' + it[0] + '" aria-pressed="' + (cur === it[0] ? "true" : "false") + '">' + it[1] + "</button>";
    }).join("") + "</div>";
  }
  function renderHome() {
    var who = me(), hasAssigned = !!(who && who.assigned && who.assigned.length);
    if (view.cat === "assigned" && !hasAssigned) view.cat = "all";
    var count = {}; LESSONS.forEach(function (l) { count[l.category] = (count[l.category] || 0) + 1; });
    var catItems = [["all", "全部 " + LESSONS.length]].concat(hasAssigned ? [["assigned", "老師指派 " + who.assigned.length]] : [], CATS.filter(function (c) { return count[c[0]]; }).map(function (c) { return [c[0], c[1] + " " + count[c[0]]]; }));
    var genresUsed = GENRES.filter(function (g) { return LESSONS.some(function (l) { return l.genre === g[0]; }); });
    var themesUsed = THEMES.filter(function (t) { return LESSONS.some(function (l) { return themesOf(l).indexOf(t) >= 0; }); });
    if (view.theme !== "all" && themesUsed.indexOf(view.theme) < 0) view.theme = "all";
    var match = function (l) {
      if (view.genre !== "all" && l.genre !== view.genre) return false;
      if (view.theme !== "all" && themesOf(l).indexOf(view.theme) < 0) return false;
      if (view.cat === "assigned") return who.assigned.indexOf(l.id) >= 0;
      return view.cat === "all" || l.category === view.cat;
    };
    var groups = CATS.map(function (c) {
      var list = LESSONS.filter(function (l) { return l.category === c[0] && match(l); });
      if (hasAssigned) list.sort(function (a, b) { return (who.assigned.indexOf(b.id) >= 0) - (who.assigned.indexOf(a.id) >= 0); });
      return list.length ? '<div class="cat-head"><h2>' + c[1] + '</h2><span class="muted small">' + CAT_NOTE[c[0]] + "・" + list.length + ' 篇</span></div><div class="lib-grid">' + list.map(function (l) { return cardHTML(l, who); }).join("") + "</div>" : "";
    }).join("");
    app.innerHTML = '<div class="stack"><section class="sheet hero"><span class="eyebrow">國中閱讀學習站</span><h1>一篇文章，讀三遍</h1>' +
      "<p>第一遍只讀原文；第二遍點開注釋和語譯；第三遍看結構和重點。接著把結構和心智圖填回去，寫下學到什麼，用選擇題檢查自己，最後在學習單的深度提問裡，把文章和自己的生活連起來。</p>" +
      '<div class="flow-strip" aria-hidden="true"><span><b>一讀</b> 原文</span><i>→</i><span><b>二讀</b> 注釋語譯</span><i>→</i><span><b>三讀</b> 結構重點</span><i>→</i><span>結構填空</span><i>→</i><span>心智圖</span><i>→</i><span>我學到了</span><i>→</i><span>選擇題</span><i>→</i><span>深度提問</span></div>' +
      (memoryOnly ? '<p class="callout" style="margin-top:12px">這個瀏覽器不能儲存資料，關掉分頁後紀錄會消失。</p>' : "") + "</section>" +
      '<section class="filters">' + pillRow("來源", "cat", catItems, view.cat) + pillRow("文體", "genre", [["all", "全部"]].concat(genresUsed), view.genre) +
      (themesUsed.length ? pillRow("主題", "theme", [["all", "全部"]].concat(themesUsed.map(function (t) { return [t, t]; })), view.theme) : "") + "</section>" +
      (groups || '<p class="muted">這個分類目前沒有文章，換一個條件看看。</p>') + "</div>";
  }

  // ------------------------------------------------------------ profile
  function afterLogin(msg) {
    var pending = view.pending; view.pending = null;
    if (pending) openLesson(pending); else { view.name = "home"; render(); }
    if (msg) toast(msg);
  }
  function renderProfile() {
    var ids = Object.keys(store.profiles);
    var list = ids.length ? ids.map(function (id) {
      var p = store.profiles[id], done = Object.keys(p.lessons).filter(function (k) { return p.lessons[k].finished; }).length;
      return '<button class="card' + (store.current === id ? " done" : "") + '" data-action="pick-profile" data-id="' + esc(id) + '"><span class="t">' + (p.seat ? esc(p.seat) + " 號 " : "") + esc(p.name) + '</span><span class="s">' + esc(p.className || (p.grade || 7) + " 年級・自己練習") + "・完成 " + done + " 篇</span></button>";
    }).join("") : '<p class="muted">這台裝置還沒有學生。</p>';
    app.innerHTML = '<section class="sheet panel narrow"><div><span class="eyebrow">開始閱讀</span><h1>你是誰？</h1></div>' +
      '<p class="muted">選自己的名字繼續上次的進度。第一次來就新增一位，紀錄會存在這台裝置。</p><div class="lib-grid">' + list + "</div>" +
      '<form id="codeJoin" class="stack" autocomplete="off"><h3>老師給了班級代碼？</h3><div class="row"><label class="field" style="flex:1 1 200px">班級代碼<input type="text" id="jCode" maxlength="8" placeholder="例如 K7QX2M" style="text-transform:uppercase"></label>' +
      '<button class="btn primary" type="submit" style="align-self:flex-end">加入班級</button></div></form>' +
      '<h3>自己練習</h3><form id="newProfile" class="stack" autocomplete="off">' +
      '<div class="row"><label class="field" style="flex:2 1 200px">名字<input type="text" id="pfName" maxlength="20" required placeholder="例如：705 班 12 號 王小明"></label>' +
      '<label class="field" style="flex:1 1 120px">年級<select id="pfGrade"><option value="7" selected>七年級</option><option value="8">八年級</option><option value="9">九年級</option></select></label></div>' +
      '<div><button class="btn primary" type="submit">新增並開始</button></div></form></section>';
    $("#codeJoin").addEventListener("submit", function (e) {
      e.preventDefault();
      var code = $("#jCode").value.trim().toUpperCase(); if (!code) return;
      view.joinCode = code; view.name = "join"; online.joinClass = null; online.joinError = ""; render();
    });
    $("#newProfile").addEventListener("submit", function (e) {
      e.preventDefault();
      var name = $("#pfName").value.trim(); if (!name) return;
      var id = "s" + Date.now().toString(36);
      store.profiles[id] = { id: id, name: name, grade: +$("#pfGrade").value, created: Date.now(), lessons: {} };
      store.current = id; save(); afterLogin("歡迎，" + name + "！");
    });
  }

  // ------------------------------------------------------------ journey（我的歷程）
  function renderJourney() {
    var who = me();
    if (!who) { view.name = "profile"; return renderProfile(); }
    var rows = LESSONS.filter(function (l) { return who.lessons[l.id]; });
    var done = rows.filter(function (l) { return who.lessons[l.id].finished; });
    var avg = done.length ? Math.round(done.reduce(function (s, l) { return s + statusOf(who, l).score; }, 0) / done.length) : 0;
    var chars = done.reduce(function (s, l) { return s + lessonChars(l); }, 0);
    var stat = function (n, label) { return '<div class="sheet panel" style="flex:1 1 140px;gap:2px"><span class="score-big tnum" style="font-size:2.2rem;color:var(--accent)">' + n + '</span><span class="muted small">' + label + "</span></div>"; };
    var list = rows.length ? rows.map(function (l) {
      var p = who.lessons[l.id];
      if (!p.finished) return '<div class="sheet panel"><div class="spread"><div><div class="row" style="gap:6px">' + chipsOf(l) + "</div><h3>" + esc(l.title) + '</h3></div><button class="btn small primary" data-action="open" data-id="' + esc(l.id) + '">繼續：' + STAGES[stageIndex(p.stage)][1] + " →</button></div></div>";
      var s = lessonScore(l, p);
      return '<div class="sheet panel"><div class="spread"><div><div class="row" style="gap:6px">' + chipsOf(l) + '<span class="chip">' + esc(fmtTime(p.finished)) + " 完成</span>" + (who.classCode ? (p.submitState === "done" ? '<span class="chip good">已繳交</span>' : '<span class="chip c3">還沒繳交</span>') : "") + "</div><h3>" + esc(l.title) + "</h3></div>" +
        '<div class="row"><span class="stamp tnum" style="position:static">' + s.total + '</span><button class="btn small" data-action="open" data-id="' + esc(l.id) + '">看結果</button><button class="btn small" data-action="read" data-id="' + esc(l.id) + '">複習</button><button class="btn small" data-action="sheet" data-mode="mine" data-id="' + esc(l.id) + '">學習單</button></div></div>' +
        '<p class="muted small tnum">選擇題 ' + s.quiz.first + "/" + s.quiz.n + " 題一次答對・結構填空 " + s.sf.first + "/" + s.sf.n + "・心智圖 " + s.mm.first + "/" + s.mm.n +
        (p.r1.rate && p.r3.rate ? "・讀懂程度：" + RATES[p.r1.rate - 1] + " → " + RATES[p.r3.rate - 1] : "") + "</p>" +
        (p.learn.text ? '<p class="quote">' + esc(p.learn.text) + "</p>" : "") + "</div>";
    }).join("") : '<p class="muted">還沒有開始任何一篇。到文章庫挑一篇吧。</p>';
    app.innerHTML = '<div class="stack"><div><span class="eyebrow">我的歷程</span><h1>' + esc(who.name) + ' 的閱讀紀錄</h1></div><div class="row" style="align-items:stretch">' +
      stat(done.length, "完成的文章") + stat(avg, "平均總分") + stat(chars, "讀完的字數") + "</div>" + list + "</div>";
  }

  // ------------------------------------------------------------ online class（沿用閱讀闖關站的 Google Apps Script 後端）
  var CONFIG = window.JHR_CONFIG || {};
  var online = { classes: null, subs: {}, loading: false, error: "", joinClass: null, joinError: "" };
  function apiUrl() { return (store.api || CONFIG.apiUrl || store.teacher.api || "").trim(); }
  function teacherApi() { return (store.teacher.api || CONFIG.apiUrl || "").trim(); }
  var API_ERR = {
    class_not_found: "找不到這個班級代碼，請再確認一次。",
    quest_not_assigned: "這篇文章不是老師指派的。",
    wrong_key: "教師密碼不對。",
    missing_fields: "座號、姓名或文章沒有填。",
    missing_name: "請輸入班級名稱。",
    missing_quests: "請至少勾選一篇文章。",
    record_too_large: "紀錄太大，無法繳交。",
    no_api: "還沒有填 Apps Script 網址。"
  };
  function apiErrText(e) {
    var m = e && e.message || String(e);
    return API_ERR[m] || (/fetch|network|Load failed|JSON|Unexpected token/i.test(m) ? "連不上繳交伺服器。請確認網址是以 /exec 結尾，而且 Apps Script「管理部署作業」的存取權是「所有人」。" : "發生錯誤：" + m);
  }
  function apiGet(base, params) {
    if (!base) return Promise.reject(new Error("no_api"));
    var qs = Object.keys(params).map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(params[k]); }).join("&");
    return fetch(base + (base.indexOf("?") >= 0 ? "&" : "?") + qs, { redirect: "follow" })
      .then(function (r) { return r.json(); })
      .then(function (d) { if (!d.ok) throw new Error(d.error || "unknown"); return d; });
  }
  function apiPost(base, body) {
    if (!base) return Promise.reject(new Error("no_api"));
    // 不設 Content-Type（text/plain），瀏覽器就不會先送 CORS 預檢，Apps Script 才收得到
    return fetch(base, { method: "POST", body: JSON.stringify(body), redirect: "follow" })
      .then(function (r) { return r.json(); })
      .then(function (d) { if (!d.ok) throw new Error(d.error || "unknown"); return d; });
  }
  function siteBase() {
    if (store.teacher.site) return store.teacher.site.trim();
    if (CONFIG.siteUrl) return CONFIG.siteUrl;
    if (/^https?:/.test(location.protocol) && !/claude\.ai|claudeusercontent/.test(location.host)) return location.origin + location.pathname;
    return "";
  }
  function joinLink(code) {
    var base = siteBase(); if (!base) return "";
    var link = base + (base.indexOf("?") >= 0 ? "&" : "?") + "c=" + encodeURIComponent(code);
    if (!CONFIG.apiUrl && teacherApi()) link += "&api=" + encodeURIComponent(teacherApi());
    return link;
  }
  function qrSVG(text, cell) {
    if (!window.qrcode || !text) return "";
    var qr = window.qrcode(0, "M"); qr.addData(text); qr.make();
    return qr.createSvgTag({ cellSize: cell || 4, margin: 2, scalable: true });
  }
  function readLaunchParams() {
    try {
      var q = new URLSearchParams(location.search), c = q.get("c"), a = q.get("api");
      if (a && /^https:\/\/script\.google\.com\//.test(a)) { store.api = a; save(); }
      if (c) { view.name = "join"; view.joinCode = c.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8); }
    } catch (e) { /* no query access */ }
  }
  function titlesOf(ids) { return ids.map(function (id) { var l = lessonById(id); return l ? "〈" + esc(nameOf(l)) + "〉" : esc(id); }).join("、"); }
  function renderJoin() {
    var code = view.joinCode || "";
    if (!online.joinClass || online.joinClass.code !== code) {
      if (!online.joinError) {
        app.innerHTML = '<section class="sheet panel narrow"><span class="eyebrow">加入班級</span><h1>正在找班級 ' + esc(code) + "…</h1></section>";
        apiGet(apiUrl(), { action: "class", code: code }).then(function (d) {
          online.joinClass = d["class"]; online.joinError = ""; if (view.name === "join") render();
        }, function (e) { online.joinError = apiErrText(e); if (view.name === "join") render(); });
        return;
      }
      app.innerHTML = '<section class="sheet panel narrow"><span class="eyebrow">加入班級</span><h1>沒辦法加入 ' + esc(code) + "</h1><p>" + esc(online.joinError) + "</p>" +
        '<div class="row"><button class="btn primary" data-action="join-retry">再試一次</button><button class="btn ghost" data-action="nav" data-view="profile">改用其他方式開始</button></div></section>';
      return;
    }
    var c = online.joinClass;
    app.innerHTML = '<section class="sheet panel narrow"><span class="eyebrow">加入班級・' + esc(c.code) + "</span><h1>" + esc(c.name) + "</h1>" +
      '<p class="muted">老師指派的文章：' + titlesOf(c.quests) + "</p>" +
      '<form id="joinForm" class="stack" autocomplete="off"><div class="row">' +
      '<label class="field" style="flex:1 1 100px">座號<input type="text" id="jSeat" inputmode="numeric" maxlength="4" required placeholder="例如 12"></label>' +
      '<label class="field" style="flex:2 1 180px">姓名<input type="text" id="jName" maxlength="20" required placeholder="你的名字"></label></div>' +
      '<div><button class="btn primary" type="submit">開始閱讀</button></div></form>' +
      '<p class="muted small">紀錄會先存在這台裝置，讀完一篇後按「繳交給老師」。</p></section>';
    $("#joinForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var seat = $("#jSeat").value.trim(), name = $("#jName").value.trim(); if (!seat || !name) return;
      var id = "c_" + c.code + "_" + seat, pr = store.profiles[id];
      if (!pr) pr = store.profiles[id] = { id: id, lessons: {}, created: Date.now() };
      pr.name = name; pr.seat = seat; pr.grade = c.grade || 7; pr.classCode = c.code; pr.className = c.name; pr.assigned = c.quests.slice();
      store.current = id; save();
      try { history.replaceState(null, "", location.pathname); } catch (err) { /* ignore */ }
      view.cat = "assigned"; afterLogin("歡迎，" + seat + " 號 " + name + "！");
    });
  }
  function buildRecord(lesson, p) {
    var s = lessonScore(lesson, p), picks = {};
    Object.keys(p.quiz.ans).forEach(function (i) { picks[i] = p.quiz.ans[i].picks; });
    var deep = deepOf(lesson).map(function (d, i) { return { k: d.k, a: thinkOf(p).ans[i] || "" }; });
    // 試算表的「反思」欄：我學到了，後面接深度提問的回答，老師直接看試算表也讀得到
    var sheetText = p.learn.text + (deep.some(function (d) { return d.a; }) ? "\n\n【深度提問】" + deep.map(function (d, i) { return "\n" + (i + 1) + "（" + d.k + "）" + d.a; }).join("") : "");
    return {
      questId: lesson.id, title: lesson.title, site: "jh", score: s.total,
      // 試算表的「層次一～三」欄位依序放：選擇題、結構填空、心智圖（第一次就答對的比例）
      levels: { 1: { first: s.quiz.first, n: s.quiz.n }, 2: { first: s.sf.first, n: s.sf.n }, 3: { first: s.mm.first, n: s.mm.n }, 4: { first: 0, n: 0 } },
      wrongCount: s.quiz.n - s.quiz.first, reflectionText: sheetText, learn: p.learn.text, deep: deep,
      quizPoints: s.quiz.pts, picks: picks, r1: p.r1.rate, r3: p.r3.rate, sfChecks: p.sf.checks, mmChecks: p.mm.checks,
      sfFirst: p.sf.first, mmFirst: p.mm.first, looked: Object.keys(p.r2.seen).length, started: p.started, finished: p.finished
    };
  }
  function submitLesson() {
    var who = me(), lesson = curLesson(), p = curProgress();
    if (!who || !who.classCode || !lesson || !p || !p.finished || view.preview) return;
    p.submitState = "sending"; p.submitError = ""; save(); render();
    apiPost(apiUrl(), { action: "submit", code: who.classCode, seat: who.seat, name: who.name, questId: lesson.id, record: buildRecord(lesson, p) })
      .then(function (d) { p.submitState = "done"; p.submittedAt = d.at || new Date().toISOString(); save(); render(); toast("已繳交給老師！"); },
        function (e) { p.submitState = "error"; p.submitError = apiErrText(e); save(); render(); toast("繳交沒有成功。"); });
  }

  // ------------------------------------------------------------ teacher
  function renderTeacher() {
    var tabs = [["texts", "文章與解答"], ["local", "本機紀錄"], ["class", "線上班級"]];
    var body = { texts: teacherTexts, local: teacherLocal, "class": teacherClass }[view.teacherTab]();
    app.innerHTML = '<div class="stack"><div><span class="eyebrow">教師端</span><h1>文章、解答與班級</h1></div>' +
      '<div class="tabs" role="tablist">' + tabs.map(function (t) { return '<button role="tab" data-action="ttab" data-v="' + t[0] + '" aria-selected="' + (view.teacherTab === t[0] ? "true" : "false") + '">' + t[1] + "</button>"; }).join("") + "</div>" + body + "</div>";
    bindTeacher();
    if (view.teacherTab === "class" && teacherApi() && store.teacher.key && online.classes === null && !online.loading && !online.error) loadClasses();
  }
  function teacherTexts() {
    var lesson = lessonById(view.tLesson) || LESSONS[0];
    if (!lesson) return '<p class="muted">還沒有任何文章。</p>';
    var c = scaffoldCount(lesson), blankP = newProgress();
    var select = '<label class="field" style="max-width:520px">選一篇文章<select id="tLesson">' + CATS.map(function (cat) {
      var list = LESSONS.filter(function (l) { return l.category === cat[0]; });
      return list.length ? '<optgroup label="' + cat[1] + '">' + list.map(function (l) { return '<option value="' + esc(l.id) + '"' + (l.id === lesson.id ? " selected" : "") + ">" + esc(l.title) + (l.sub ? "（" + esc(l.sub) + "）" : "") + "</option>"; }).join("") + "</optgroup>" : "";
    }).join("") + "</select></label>";
    var qs = lesson.questions.map(function (q, i) {
      return '<div class="review-q"><div class="row" style="gap:6px"><span class="chip solid">第 ' + (i + 1) + " 題</span>" + (q.k ? '<span class="chip">' + esc(q.k) + "</span>" : "") + (q.src ? '<span class="chip c1">' + esc(q.src) + "</span>" : "") + "</div><p><b>" + esc(q.q) + '</b></p><ol class="ans-list" type="A">' +
        q.o.map(function (o, k) { return "<li" + (k === q.a ? ' class="right"' : "") + ">" + esc(o) + (k === q.a ? "　✓" : "") + "</li>"; }).join("") + '</ol><p class="small"><b>提示</b>　' + esc(q.h) + '</p><p class="small"><b>解析</b>　' + esc(q.e) + "</p></div>";
    }).join("");
    return select +
      '<div class="sheet panel"><div class="row" style="gap:6px">' + chipsOf(lesson) + "</div><h2>" + esc(lesson.title) + (lesson.sub ? '<span class="muted" style="font-size:.7em">　' + esc(lesson.sub) + "</span>" : "") + "</h2>" +
      '<p class="muted small">' + esc(bylineOf(lesson)) + (bylineOf(lesson) ? "・" : "") + "出處：" + esc(lesson.source) + "・" + lessonChars(lesson) + " 字・注釋 " + c.notes + " 個・語譯或解說 " + c.trs + " 句</p>" +
      '<div class="row"><button class="btn primary" data-action="read" data-from="teacher" data-id="' + esc(lesson.id) + '">三種版本・投影閱讀</button><button class="btn" data-action="preview" data-id="' + esc(lesson.id) + '">以學生身分試做（不記錄）</button></div>' +
      (pairsOf(lesson).length ? '<div class="pair-list small"><b>相近的文章</b>（學生讀完這篇，完成頁會推薦接著讀）<ul>' + pairsOf(lesson).map(function (x) {
        var l = lessonById(x.id);
        return '<li><button class="linkish" data-action="tlesson" data-id="' + esc(l.id) + '">〈' + esc(nameOf(l)) + "〉</button><span class=\"muted\">（" + esc(CAT_NAME[l.category]) + "）</span>" + esc(x.why) + "</li>";
      }).join("") + "</ul></div>" : "") + "</div>" +
      '<div class="sheet panel"><h3>段落結構</h3><div class="tablewrap"><table class="summary-table"><thead><tr><th>段落</th><th>小標</th><th>大意</th></tr></thead><tbody>' +
      lesson.sections.map(function (s) { return "<tr><td><b>" + esc(s.label) + "</b></td><td>" + esc(s.title) + "</td><td>" + esc(s.summary) + "</td></tr>"; }).join("") + "</tbody></table></div></div>" +
      '<div class="sheet panel"><h3>結構填空解答</h3>' + structHTML(lesson, blankP.sf, null, true) + '<p class="muted small">干擾詞：' + esc((lesson.structFill.extra || []).join("、")) + "</p></div>" +
      '<div class="sheet panel"><h3>心智圖解答</h3>' + mindmapHTML(lesson, blankP.mm, null, true) + '<p class="muted small">干擾詞：' + esc((lesson.mindmap.extra || []).join("、")) + "</p></div>" +
      '<div class="sheet panel"><h3>「我學到了」的提問</h3><p>' + esc(lesson.reflect.prompt) + '</p><p class="muted small">開頭句：' + esc((lesson.reflect.starters || []).join("／")) + "</p></div>" +
      '<div class="sheet panel"><div class="spread"><h3>學習單・深度提問</h3><div class="row"><button class="btn small primary" data-action="sheet" data-mode="blank" data-id="' + esc(lesson.id) + '">學習單（可列印）</button><button class="btn small" data-action="sheet" data-mode="key" data-id="' + esc(lesson.id) + '">教師解答</button></div></div>' +
      '<p class="muted small">沒有標準答案，學生每題至少寫 ' + DEEP_MIN + " 個字。「引導方向」只給老師看。</p>" +
      deepOf(lesson).map(function (d, i) {
        return '<div class="review-q"><div class="row" style="gap:6px"><span class="chip solid">第 ' + (i + 1) + " 題</span>" + themeChip(d.k) + "</div><p><b>" + esc(d.q) + "</b></p>" +
          ((d.tips || []).length ? '<p class="small"><b>思考提示</b>　' + d.tips.map(esc).join("／") + "</p>" : "") + '<p class="small"><b>引導方向</b>　' + esc(d.guide || "") + "</p></div>";
      }).join("") + "</div>" +
      '<div class="sheet panel"><h3>選擇題與解析</h3>' + qs + "</div>";
  }
  function teacherLocal() {
    var rows = [];
    Object.keys(store.profiles).forEach(function (id) {
      var pr = store.profiles[id];
      LESSONS.forEach(function (l) { if (pr.lessons[l.id]) rows.push({ id: id, pr: pr, l: l, p: pr.lessons[l.id] }); });
    });
    var table = rows.length ? '<div class="tablewrap"><table class="summary-table"><thead><tr><th>學生</th><th>文章</th><th>進度</th><th>選擇題</th><th>結構</th><th>心智圖</th><th>讀懂程度</th><th>我學到了</th><th>深度提問</th></tr></thead><tbody>' +
      rows.map(function (r) {
        var s = lessonScore(r.l, r.p), fin = !!r.p.finished;
        return "<tr><td>" + (r.pr.seat ? esc(r.pr.seat) + " 號 " : "") + esc(r.pr.name) + (r.pr.className ? '<br><span class="muted small">' + esc(r.pr.className) + "</span>" : "") + "</td><td>〈" + esc(nameOf(r.l)) + "〉</td>" +
          '<td class="tnum">' + (fin ? "<b>" + s.total + " 分</b>" : "讀到" + STAGES[stageIndex(r.p.stage)][1]) + '</td><td class="tnum">' + (fin ? s.quiz.first + "/" + s.quiz.n : "—") + '</td><td class="tnum">' + (r.p.sf.first ? s.sf.first + "/" + s.sf.n : "—") + '</td><td class="tnum">' + (r.p.mm.first ? s.mm.first + "/" + s.mm.n : "—") + "</td>" +
          "<td>" + (r.p.r1.rate ? RATES[r.p.r1.rate - 1] : "—") + (r.p.r3.rate ? " → " + RATES[r.p.r3.rate - 1] : "") + '</td><td class="learned-cell">' + esc(r.p.learn.text || "") + '</td><td class="tnum">' + (deepOf(r.l).length - deepLeft(r.l, r.p)) + "/" + deepOf(r.l).length +
          ' 題<br><button class="btn small" data-action="sheet" data-mode="local" data-who="' + esc(r.id) + '" data-id="' + esc(r.l.id) + '">學習單</button></td></tr>';
      }).join("") + '</tbody></table></div><p class="muted small">選擇題、結構、心智圖欄位是「第一次就答對／總數」。按「學習單」可以看這位學生完整的作答和深度提問。</p>'
      : '<p class="muted">這台裝置還沒有學生的閱讀紀錄。</p>';
    return '<div class="sheet panel"><h3>這台裝置上的閱讀紀錄</h3><p class="muted small">學生沒有加入線上班級時，紀錄只存在他使用的那台裝置。要收全班的結果，請用「線上班級」。</p>' + table + "</div>" +
      (Object.keys(store.profiles).length ? '<div><button class="btn small" data-action="clear-local">' + (view.confirmClear ? "確定清除這台裝置上所有學生和紀錄？再按一次就清除" : "清除這台裝置的學生和紀錄") + "</button></div>" : "");
  }
  function loadClasses() {
    online.loading = true; online.error = ""; render();
    apiGet(teacherApi(), { action: "classes", key: store.teacher.key }).then(function (d) {
      online.classes = d.classes; online.loading = false; render();
    }, function (e) { online.loading = false; online.error = apiErrText(e); render(); });
  }
  function loadSubs(code) {
    online.loading = true; online.error = ""; render();
    apiGet(teacherApi(), { action: "list", code: code, key: store.teacher.key }).then(function (d) {
      online.subs[code] = d.submissions; online.loading = false; render();
    }, function (e) { online.loading = false; online.error = apiErrText(e); render(); });
  }
  function isJhClass(c) { return c.quests.some(function (id) { return /^jh-/.test(id); }); }
  function classByCode(code) { return (online.classes || []).filter(function (c) { return c.code === code; })[0]; }
  function teacherClass() {
    var t = store.teacher, connected = !!teacherApi() && !!t.key;
    var err = online.error ? '<p class="callout" style="border-color:var(--bad)">' + esc(online.error) + "</p>" : "";
    var setup = '<div class="sheet panel"><div class="spread"><h3>繳交伺服器設定</h3>' + (connected ? '<span class="chip good">已設定</span>' : '<span class="chip">尚未設定</span>') + "</div>" +
      '<p class="muted small">和國小的「閱讀闖關站」共用同一個 Google 試算表和 Apps Script，不需要重新部署。把那邊用的 /exec 網址和教師密碼填在這裡就可以；還沒建立過的話，步驟在 GitHub 專案的 backend/README.md。這些設定只存在這台電腦。</p>' +
      '<form id="setupForm" class="stack" autocomplete="off"><div class="row">' +
      '<label class="field" style="flex:2 1 300px">Apps Script 網址<input type="url" id="tApi" autocomplete="off" spellcheck="false" inputmode="url" value="' + esc(t.api || CONFIG.apiUrl || "") + '" placeholder="https://script.google.com/macros/s/…/exec"></label>' +
      '<label class="field" style="flex:1 1 160px">教師密碼<input type="password" id="tKey" autocomplete="new-password" value="' + esc(t.key) + '"></label></div>' +
      '<label class="field">學生用的網站網址（QR code 會連到這裡）<input type="text" id="tSite" value="' + esc(t.site || siteBase()) + '" placeholder="例如 https://你的帳號.github.io/reading-quest/jh/"></label>' +
      '<div class="row"><button class="btn primary" type="submit">儲存並讀取班級</button></div></form></div>';
    if (!connected) return err + setup;
    var create = '<div class="sheet panel"><h3>建立班級、指派文章</h3><form id="classForm" class="stack" autocomplete="off"><div class="row">' +
      '<label class="field" style="flex:2 1 220px">班級名稱<input type="text" id="cName" maxlength="40" required placeholder="例如：705 國文閱讀"></label>' +
      '<label class="field" style="flex:1 1 120px">年級<select id="cGrade"><option value="7" selected>七年級</option><option value="8">八年級</option><option value="9">九年級</option></select></label></div>' +
      CATS.map(function (cat) {
        var list = LESSONS.filter(function (l) { return l.category === cat[0]; });
        return list.length ? '<fieldset style="border:0;padding:0;margin:0"><legend class="small" style="font-weight:700;margin-bottom:4px">' + cat[1] + '</legend><div class="pick-list">' +
          list.map(function (l) { return '<label><input type="checkbox" name="cLesson" value="' + esc(l.id) + '"><span>' + esc(nameOf(l)) + ' <span class="muted small">' + GENRE_NAME[l.genre] + "</span></span></label>"; }).join("") + "</div></fieldset>" : "";
      }).join("") + '<div><button class="btn primary" type="submit">建立並產生 QR code</button></div></form></div>';
    var mine = (online.classes || []).filter(isJhClass), others = (online.classes || []).length - mine.length;
    var list = online.classes === null ? '<p class="muted">' + (online.loading ? "讀取中…" : "還沒讀取。") + "</p>" :
      mine.length ? '<div class="tablewrap"><table class="summary-table"><thead><tr><th>班級</th><th>代碼</th><th>指派文章</th><th></th></tr></thead><tbody>' +
        mine.map(function (c) {
          return "<tr><td>" + esc(c.name) + '</td><td class="tnum"><b>' + esc(c.code) + "</b></td><td>" + titlesOf(c.quests) + "</td>" +
            '<td><button class="btn small' + (view.cls === c.code ? " primary" : "") + '" data-action="pick-class" data-code="' + esc(c.code) + '">打開</button></td></tr>';
        }).join("") + "</tbody></table></div>" : '<p class="muted">還沒有國中站的班級，先在上面建立一個。</p>';
    var classes = '<div class="sheet panel"><div class="spread"><h3>我的班級</h3><button class="btn small" data-action="load-classes">重新整理</button></div>' + list +
      (others > 0 ? '<p class="muted small">另有 ' + others + " 個國小閱讀闖關站的班級，請到那個站查看。</p>" : "") + "</div>";
    return err + classPanel() + create + classes + '<details class="sheet panel"><summary>繳交伺服器設定</summary>' + setup.replace('<div class="sheet panel">', "<div>") + "</details>";
  }
  function classPanel() {
    var c = classByCode(view.cls); if (!c) return "";
    var link = joinLink(c.code), subs = online.subs[c.code];
    var qr = link ? '<div class="qr" aria-label="加入班級的 QR code">' + qrSVG(link, 5) + "</div>" : '<p class="callout">請先在下方設定「學生用的網站網址」，才能產生 QR code。</p>';
    var subsHTML = !subs ? '<p class="muted">' + (online.loading ? "讀取中…" : "按「讀取繳交紀錄」看學生交了什麼。") + "</p>" :
      !subs.length ? '<p class="muted">還沒有學生繳交。</p>' :
      '<div class="tablewrap"><table class="summary-table"><thead><tr><th>座號</th><th>姓名</th><th>文章</th><th>總分</th><th>選擇題</th><th>結構</th><th>心智圖</th><th>讀懂程度</th><th>我學到了</th><th>深度提問</th><th>繳交時間</th></tr></thead><tbody>' +
      subs.slice().sort(function (a, b) { return (+a.seat || 0) - (+b.seat || 0) || String(a.questId).localeCompare(String(b.questId)); }).map(function (s) {
        var r = s.record || {}, lv = r.levels || {}, l = lessonById(s.questId);
        var cell = function (L) { var x = lv[L]; return '<td class="tnum">' + (x && x.n ? x.first + "/" + x.n : "—") + "</td>"; };
        return '<tr><td class="tnum">' + esc(s.seat) + "</td><td>" + esc(s.name) + "</td><td>" + (l ? "〈" + esc(nameOf(l)) + "〉" : esc(s.questId)) + '</td><td class="tnum"><b>' + esc(s.score) + "</b></td>" + cell(1) + cell(2) + cell(3) +
          "<td>" + (r.r1 ? RATES[r.r1 - 1] : "—") + (r.r3 ? " → " + RATES[r.r3 - 1] : "") + '</td><td class="learned-cell">' + esc(r.learn != null ? r.learn : r.reflectionText || "") + '</td><td class="tnum">' +
          (l && r.deep ? r.deep.filter(function (d) { return d && d.a; }).length + "/" + r.deep.length + " 題<br>" : "") +
          (l ? '<button class="btn small" data-action="sheet" data-mode="sub" data-code="' + esc(c.code) + '" data-seat="' + esc(s.seat) + '" data-id="' + esc(l.id) + '">學習單</button>' : "—") +
          '</td><td class="tnum">' + esc(fmtTime(s.at)) + "</td></tr>";
      }).join("") + '</tbody></table></div><p class="muted small">選擇題、結構、心智圖欄位是「第一次就答對／總數」。按「學習單」可以看這位學生完整的作答和深度提問，也可以列印。試算表裡的「層次一、二、三」依序就是這三欄，「反思」欄是學生寫的「我學到了」和深度提問的回答。</p>';
    return '<div class="sheet panel"><div class="spread"><div><span class="eyebrow">班級代碼 ' + esc(c.code) + "</span><h2>" + esc(c.name) + "</h2></div>" +
      '<div class="row"><button class="btn" data-action="qr-big">投影 QR code</button><button class="btn primary" data-action="load-subs">讀取繳交紀錄</button></div></div>' +
      '<div class="class-head">' + qr + '<div class="stack" style="gap:8px;min-width:0"><p>學生用手機或平板掃描 QR code，輸入座號和姓名就能開始。也可以打開下面的網址，或在「選擇學生」頁輸入班級代碼 <b>' + esc(c.code) + "</b>。</p>" +
      '<p class="muted small">指派的文章：' + titlesOf(c.quests) + "</p>" +
      (link ? '<code class="link-box" id="joinLinkBox">' + esc(link) + '</code><div><button class="btn small" data-action="copy-link">複製網址</button></div>' : "") + "</div></div>" +
      "<h3>繳交紀錄</h3>" + subsHTML + "</div>" +
      (view.qrBig && link ? '<div class="qr-overlay" data-action="qr-close" role="dialog" aria-label="投影 QR code"><div class="qr-sheet"><h1>' + esc(c.name) + '</h1><div class="qr big">' + qrSVG(link, 10) + '</div><p class="qr-code-text">班級代碼 <b>' + esc(c.code) + '</b></p><p class="muted">點一下任何地方關閉</p></div></div>' : "");
  }
  function bindTeacher() {
    var sel = $("#tLesson"); if (sel) sel.addEventListener("change", function () { view.tLesson = sel.value; render(); });
    var setup = $("#setupForm");
    if (setup) setup.addEventListener("submit", function (e) {
      e.preventDefault();
      store.teacher.api = $("#tApi").value.trim(); store.teacher.key = $("#tKey").value; store.teacher.site = $("#tSite").value.trim();
      save(); online.classes = null; online.error = "";
      if (store.teacher.api && store.teacher.key) loadClasses(); else render();
    });
    var cf = $("#classForm");
    if (cf) cf.addEventListener("submit", function (e) {
      e.preventDefault();
      var picked = $$('input[name="cLesson"]:checked', cf).map(function (x) { return x.value; });
      if (!picked.length) { toast("請至少勾選一篇文章。"); return; }
      online.loading = true; online.error = ""; var name = $("#cName").value.trim(), grade = +$("#cGrade").value;
      render();
      apiPost(teacherApi(), { action: "createClass", key: store.teacher.key, name: name, grade: grade, quests: picked }).then(function (d) {
        online.loading = false; online.classes = (online.classes || []).concat([d["class"]]); view.cls = d["class"].code; render(); toast("班級建立好了，代碼 " + d["class"].code); window.scrollTo(0, 0);
      }, function (err) { online.loading = false; online.error = apiErrText(err); render(); });
    });
  }

  // ------------------------------------------------------------ render + routing
  function render() {
    // 重畫不改變捲動位置；要換畫面位置的動作，會在 render() 之後自己捲。
    var sx = window.pageXOffset, sy = window.pageYOffset;
    closePop();
    var who = me();
    $("#whoChip").textContent = who ? (who.seat ? who.seat + " 號 " : "") + who.name : "選擇學生";
    $("#navTeacher").hidden = !!(who && who.classCode);
    $$(".mainnav button").forEach(function (b) {
      var active = b.dataset.view === view.name || (b.dataset.view === "home" && (view.name === "lesson" && !view.preview || view.name === "read" && view.from !== "teacher" || view.name === "sheet" && view.sheetBack === "lesson" && !view.preview)) || (b.dataset.view === "teacher" && (view.preview && view.name === "lesson" || view.name === "read" && view.from === "teacher" || view.name === "sheet" && (view.sheetMode !== "mine" || view.preview))) ||
        (b.dataset.view === "journey" && view.name === "sheet" && view.sheetBack === "journey");
      if (active) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    });
    if (!(view.name === "read" && view.from === "teacher")) document.body.classList.remove("project");
    if (view.name !== "lesson") { clearInterval(r1Timer); }
    if (view.name !== "sheet") { pageRule(""); sheetSrc = null; }
    document.body.classList.toggle("in-lesson", view.name === "lesson");
    ({ home: renderHome, profile: renderProfile, lesson: renderLesson, read: renderRead, sheet: renderSheet, journey: renderJourney, teacher: renderTeacher, join: renderJoin }[view.name] || renderHome)();
    syncRoute();
    if (window.pageXOffset !== sx || window.pageYOffset !== sy) window.scrollTo(sx, sy);
  }
  function routeOf() {
    if (view.name === "lesson" && !view.preview) return "lesson=" + view.lessonId;
    if (view.name === "read" && view.from !== "teacher") return "read=" + view.lessonId;
    if (view.name === "sheet") return view.sheetMode === "mine" && !view.preview ? "sheet=" + view.lessonId : "teacher";
    return ["journey", "teacher", "profile"].indexOf(view.name) >= 0 ? view.name : "";
  }
  function syncRoute() {
    if (view.name === "join") return;
    var want = routeOf(), cur = location.hash.replace(/^#/, "");
    if (want === cur) return;
    try { history.pushState(null, "", want ? "#" + want : location.pathname + location.search); } catch (e) { /* sandboxed preview */ }
  }
  function applyRoute(forced) {
    var h = typeof forced === "string" ? forced : location.hash.replace(/^#/, ""), m, who = me();
    view.preview = false; view.from = "";
    if ((m = /^(lesson|read|sheet)=(.+)$/.exec(h)) && lessonById(m[2]) && who) {
      view.lessonId = m[2];
      var p = who.lessons[m[2]];
      if (m[1] === "sheet" && p) { view.name = "sheet"; view.sheetMode = "mine"; view.sheetBack = "lesson"; view.stage = p.stage; setSheetOpt(); return; }
      if (m[1] === "read" && p && p.finished) { view.name = "read"; return; }
      if (!p) { p = who.lessons[m[2]] = newProgress(); save(); }
      view.name = "lesson"; view.stage = p.stage; return;
    }
    view.name = ["journey", "teacher", "profile"].indexOf(h) >= 0 ? h : "home";
  }

  // ------------------------------------------------------------ events
  function goNav(name) {
    view.name = name; view.preview = false; view.confirmRedo = null; view.confirmClear = false; view.open = {};
    if (name !== "read") view.from = "";
    render(); window.scrollTo(0, 0);
  }
  function openRead(id, from) {
    var lesson = lessonById(id); if (!lesson) return;
    if (from !== "teacher") {
      var who = me(), p = who && who.lessons[id];
      if (!p || !p.finished) return openLesson(id);
    }
    view.lessonId = id; view.from = from || ""; view.name = "read"; view.preview = false; view.ver = from === "teacher" ? "plain" : "both"; view.notesOn = from !== "teacher"; view.allTr = false; view.open = {};
    render(); window.scrollTo(0, 0);
  }
  var actions = {
    nav: function (el) { goNav(el.dataset.view); },
    open: function (el) { openLesson(el.dataset.id); },
    preview: function (el) { openLesson(el.dataset.id, true); },
    tlesson: function (el) { view.tLesson = el.dataset.id; render(); window.scrollTo(0, 0); },
    read: function (el) { openRead(el.dataset.id, el.dataset.from || (view.preview ? "teacher" : "")); },
    go: function (el) { advanceTo(el.dataset.stage); },
    rate: function (el) { var p = curProgress(); p[el.dataset.which].rate = +el.dataset.v; persist(); render(); },
    tr: function (el) {
      var sid = el.dataset.sid; view.open[sid] = !view.open[sid];
      if (view.open[sid]) markSeen("t:" + sid);
      render();
      var b = $('.tr-btn[data-sid="' + sid + '"]'); if (b && el.classList.contains("tr-btn")) { try { b.focus({ preventScroll: true }); } catch (e) { b.focus(); } }
    },
    note: function (el) { openNote(el); },
    ver: function (el) { view.ver = el.dataset.v; render(); },
    fs: function (el) { store.prefs.fs = Math.max(0, Math.min(FS.length - 1, (store.prefs.fs == null ? 1 : store.prefs.fs) + (+el.dataset.d))); save(); applyFontSize(); render(); },
    blank: function (el) { fillTapBlank(view.stage, +el.dataset.i); },
    bank: function (el) { fillPick(view.stage, +el.dataset.b); },
    "fill-check": function (el) { fillCheck(el.dataset.kind); },
    "fill-reveal": function (el) { fillReveal(el.dataset.kind); },
    starter: function (el) {
      var ta = document.getElementById(el.dataset.target || "learnText"); if (!ta) return;
      ta.value = ta.value + (ta.value && !/\n$/.test(ta.value) ? "\n" : "") + el.dataset.s;
      ta.dispatchEvent(new Event("input")); ta.focus();
      try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) { /* ignore */ }
    },
    pick: function (el) {
      var p = curProgress(), lesson = curLesson(), i = +el.dataset.q, a = qState(p, i), o = +el.dataset.o;
      if (a.done || a.picks.indexOf(o) >= 0) return;
      a.picks.push(o);
      if (o === lesson.questions[i].a || a.picks.length >= 2) a.done = true;
      persist(); render();
    },
    "next-q": function () {
      var p = curProgress(), lesson = curLesson();
      p.quiz.i = Math.min(p.quiz.i, lesson.questions.length - 1) + 1; persist();
      if (p.quiz.i >= lesson.questions.length) advanceTo("think"); else { render(); showTop($("#quizPanel")); }
    },
    submit: function () { submitLesson(); },
    redo: function (el) {
      var id = el.dataset.id, who = me();
      if (view.confirmRedo !== id) { view.confirmRedo = id; render(); return; }
      view.confirmRedo = null; if (who) { delete who.lessons[id]; save(); } openLesson(id);
    },
    sheet: function (el) {
      var id = el.dataset.id; if (!lessonById(id)) return;
      if (view.name !== "sheet") view.sheetBack = view.name;
      if (view.name !== "lesson") view.preview = false;
      view.lessonId = id; view.sheetMode = el.dataset.mode || "blank"; view.sheetWho = el.dataset.who || null;
      view.sheetSub = el.dataset.code ? { code: el.dataset.code, seat: el.dataset.seat } : null;
      setSheetOpt(); view.name = "sheet"; render(); window.scrollTo(0, 0);
    },
    "sheet-mode": function (el) { view.sheetMode = el.dataset.v === "key" ? "key" : "blank"; setSheetOpt(); render(); },
    "sheet-opt": function (el) { view.sheetOpt[el.dataset.k] = !view.sheetOpt[el.dataset.k]; render(); },
    "sheet-back": function () {
      var to = view.sheetBack || "home";
      if (to === "lesson" && curLesson() && curProgress()) { view.name = "lesson"; render(); window.scrollTo(0, 0); } else goNav(to === "lesson" || to === "sheet" ? "home" : to);
    },
    print: function () { try { window.print(); } catch (e) { toast("這個視窗不能列印，請用正式網址打開。"); } },
    cat: function (el) { view.cat = el.dataset.v; render(); },
    theme: function (el) { view.theme = el.dataset.v; render(); },
    genre: function (el) { view.genre = el.dataset.v; render(); },
    "pick-profile": function (el) { store.current = el.dataset.id; save(); afterLogin("歡迎回來，" + store.profiles[el.dataset.id].name + "！"); },
    ttab: function (el) { view.teacherTab = el.dataset.v; view.confirmClear = false; render(); },
    "toggle-notes": function () { view.notesOn = !view.notesOn; if (!view.notesOn) view.allTr = false; render(); },
    "toggle-alltr": function () { view.allTr = !view.allTr; render(); },
    "toggle-project": function () { document.body.classList.toggle("project"); render(); },
    "join-retry": function () { online.joinError = ""; online.joinClass = null; render(); },
    "load-classes": function () { loadClasses(); },
    "pick-class": function (el) { view.cls = view.cls === el.dataset.code ? null : el.dataset.code; render(); window.scrollTo(0, 0); },
    "load-subs": function () { if (view.cls) loadSubs(view.cls); },
    "qr-big": function () { view.qrBig = true; render(); },
    "qr-close": function () { view.qrBig = false; render(); },
    "copy-link": function () {
      var box = $("#joinLinkBox"); if (!box) return;
      var text = box.textContent;
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { toast("已複製網址。"); }, function () { toast("複製沒有成功，請手動選取網址。"); });
      else toast("請手動選取網址複製。");
    },
    "clear-local": function () {
      if (!view.confirmClear) { view.confirmClear = true; render(); return; }
      view.confirmClear = false; store.profiles = {}; store.current = null; save(); render(); toast("已清除。");
    }
  };
  document.addEventListener("click", function (e) {
    var el = e.target.closest ? e.target.closest("[data-action]") : null;
    if (!el) { if (pop) closePop(); return; }
    if (el.disabled) return;
    var name = el.dataset.action;
    if (name !== "note" && pop) closePop();
    if (actions[name]) actions[name](el, e);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") { closePop(); return; }
    if ((e.key === "Enter" || e.key === " ") && e.target.classList && e.target.classList.contains("nw")) { e.preventDefault(); openNote(e.target); }
  });
  document.addEventListener("toggle", function (e) {
    var k = e.target.getAttribute && e.target.getAttribute("data-toggle"); if (k) view.open[k] = e.target.open;
  }, true);
  window.addEventListener("resize", closePop);
  window.addEventListener("resize", fitSheet);
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", relayoutSheet);
  window.addEventListener("popstate", function () { applyRoute(); render(); });

  // ------------------------------------------------------------ boot
  // 放在 Claude 的預覽頁時，頁面一更新就會整頁重載。這裡把學生資料和所在的畫面交給預覽頁保管，
  // 重載後接回來（教師密碼不交出去）。一般網站沒有 window.claude，會照平常的方式直接啟動。
  var hot = window.claude && window.claude.hot, started = false;
  function start(saved) {
    if (started) return;
    started = true;
    if (saved && saved.profiles && typeof saved.profiles === "object" && (memoryOnly || !Object.keys(store.profiles).length)) {
      store.profiles = saved.profiles; store.current = saved.current || null;
      if (saved.prefs) store.prefs = saved.prefs;
      save();
    }
    applyFontSize();
    applyRoute(saved && typeof saved.route === "string" && !location.hash ? saved.route : null);
    readLaunchParams();
    render();
  }
  if (hot && typeof hot.snapshot === "function") {
    try { hot.snapshot(function () { return { profiles: store.profiles, current: store.current, prefs: store.prefs, route: routeOf() }; }); } catch (e) { /* 沒有也沒關係 */ }
  }
  if (hot && typeof hot.ready === "function") {
    try { hot.ready(start); } catch (e2) { /* 下面的保險會啟動 */ }
    setTimeout(function () { start(null); }, 1500);
  } else start(hot && hot.data);
})();
