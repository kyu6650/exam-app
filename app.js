/* 재경관리사 기출문제 풀이 앱 */
(function () {
  "use strict";

  var EXAMS = (window.EXAM_DATA && window.EXAM_DATA.exams) || [];
  /* 2025/2026년 치 기출만 노출 */
  EXAMS = EXAMS.filter(function (e) { return e.y === 2025 || e.y === 2026; });
  var LS_WRONG = "jf_wrong_v1";
  var LS_HIST = "jf_history_v1";
  var HIST_MAX = 50;
  var LS_STATS = "jf_stats_v1";
  var LS_PROG = "jf_progress_v1";

  function $(id) { return document.getElementById(id); }

  function show(screenId) {
    var screens = document.querySelectorAll(".screen");
    for (var i = 0; i < screens.length; i++) screens[i].classList.remove("on");
    $(screenId).classList.add("on");
    if (screenId === "screen-home") syncHomeHints();
    window.scrollTo(0, 0);
  }

  /* ---------- 저장소 ---------- */
  function loadWrong() {
    try {
      var raw = JSON.parse(localStorage.getItem(LS_WRONG) || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch (e) { return []; }
  }
  function saveWrong(list) {
    localStorage.setItem(LS_WRONG, JSON.stringify(list));
  }
  function addWrong(id, no) {
    var key = id + "#" + no;
    var list = loadWrong();
    if (list.indexOf(key) === -1) { list.push(key); saveWrong(list); }
  }
  function loadHistory() {
    try {
      var raw = JSON.parse(localStorage.getItem(LS_HIST) || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch (e) { return []; }
  }
  function saveHistory(list) {
    if (list.length > HIST_MAX) list = list.slice(0, HIST_MAX);
    localStorage.setItem(LS_HIST, JSON.stringify(list));
  }
  /* ---------- 진행 중 세션 저장 (새로고침·종료 후 이어풀기) ---------- */
  function loadProgress() {
    try {
      var raw = JSON.parse(localStorage.getItem(LS_PROG) || "null");
      if (!raw || raw.v !== 1 || !Array.isArray(raw.keys) || !raw.keys.length) return null;
      if (typeof raw.idx !== "number" || !raw.answers || typeof raw.answers !== "object" ||
          !raw.graded || typeof raw.graded !== "object") return null;
      return raw;
    } catch (e) { return null; }
  }
  function saveProgress() {
    if (!session) return;
    try {
      localStorage.setItem(LS_PROG, JSON.stringify({
        v: 1, label: session.label || "", idx: session.idx,
        keys: session.items.map(function (it) { return it.examId + "#" + it.q.no; }),
        answers: session.answers, graded: session.graded
      }));
    } catch (e) {}
  }
  function clearProgress() {
    try { localStorage.removeItem(LS_PROG); } catch (e) {}
  }
  /* 저장된 진행을 현재 데이터로 검증해 복원한다. 실패 시 저장을 버리고 false. */
  function restoreProgress() {
    var prog = loadProgress();
    if (!prog) return false;
    var items = [];
    for (var i = 0; i < prog.keys.length; i++) {
      var parts = String(prog.keys[i]).split("#");
      var q = parts.length === 2 ? findQ(parts[0], parseInt(parts[1], 10)) : null;
      if (!q) { clearProgress(); return false; }
      var e = examById(parts[0]);
      items.push({ examId: parts[0], examLabel: e ? e.label : parts[0], q: q });
    }
    var answers = {}, graded = {};
    Object.keys(prog.answers).forEach(function (k) {
      var idx = parseInt(k, 10), v = prog.answers[k];
      if (idx >= 0 && idx < items.length && typeof v === "number" && v >= 1 && v <= items[idx].q.o.length) {
        answers[idx] = v;
        if (prog.graded[k]) graded[idx] = true;
      }
    });
    session = makeSession(items);
    session.label = prog.label || "이어서 풀기";
    session.idx = Math.max(0, Math.min(prog.idx, items.length - 1));
    session.answers = answers;
    session.graded = graded;
    renderQuestion();
    show("screen-solve");
    saveProgress(); /* 걸러낸 무효 항목·clamp된 idx를 저장소에도 반영 */
    return true;
  }

  /* ---------- 데이터 유틸 ---------- */
  function examById(id) {
    for (var i = 0; i < EXAMS.length; i++) if (EXAMS[i].id === id) return EXAMS[i];
    return null;
  }
  function findQ(id, no) {
    var e = examById(id);
    if (!e) return null;
    for (var i = 0; i < e.qs.length; i++) if (e.qs[i].no === no) return e.qs[i];
    return null;
  }
  /* 세션 문항: {examId, examLabel, q} 형태 */
  function makeSession(items) {
    return { items: items, idx: 0, answers: {}, graded: {} };
  }
  /* 문항별 통계: 키 = examId#문항번호, 값 = {attempts, correct} */
  function loadStats() {
    try { return JSON.parse(localStorage.getItem(LS_STATS)) || {}; } catch (e) { return {}; }
  }
  function statSuffix(it) {
    var st = loadStats()[it.examId + "#" + it.q.no];
    return st && st.attempts ? " · 누적 " + st.attempts + "회 · 정답 " + st.correct + "회" : "";
  }
  /* 1회차 기록 — 답을 확정한 뒤 호출 */
  function markStat(sess, idx, correct) {
    var it = sess.items[idx];
    var stats = loadStats();
    var key = it.examId + "#" + it.q.no;
    var rec = stats[key] || { attempts: 0, correct: 0 };
    rec.attempts += 1;
    if (correct) rec.correct += 1;
    stats[key] = rec;
    try { localStorage.setItem(LS_STATS, JSON.stringify(stats)); } catch (e) {}
  }
  /* q.d 전처리: 캐리지리턴만 \n으로 정규화.
     표 정렬용 전각공백(U+3000)· 들여쓰기 공백은 그대로 보존하고,
     줄바꿈 렌더링은 .qdata의 white-space:pre-wrap에 위임한다. */
  function formatData(s) {
    return String(s).replace(/\r\n?/g, "\n");
  }
  /* 문제 지문·선택지의 인라인 마커(ㄱ., ㄴ., (1), (가))를 새 줄로 분리한다.
     표(q.d)에는 적용하지 않는다. */
  function formatQuestion(s) {
    var t = String(s).replace(/\r\n?/g, "\n");
    t = t.replace(/([^\s(（])\s*(\(\s*\d{1,2}\s*[).])/g, "$1\n$2");
    t = t.replace(/([^\s(（])\s*(\(\s*[가-힣]\s*[).])/g, "$1\n$2");
    t = t.replace(/([^\s(（])\s*([ㄱ-ㅎ]\s*[).])/g, "$1\n$2");
    return t.replace(/\n{3,}/g, "\n\n").replace(/^[^\S\n]*\n+/, "");
  }
  /* 해설(e)을 구조화 HTML로 변환: 첫 줄 요약, 정답 사유, 선지별 분석(①~),
     [계산 과정] 번호 목록, [핵심 개념]. 텍스트는 이스케이프 후 조립한다. */
  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function formatExpl(s) {
    var lines = String(s).replace(/\r\n?/g, "\n").split("\n");
    var html = "", mode = "body", seen = false, inOpts = false, inCalc = false;
    function closeLists() {
      if (inOpts) { html += "</ul>"; inOpts = false; }
      if (inCalc) { html += "</ol>"; inCalc = false; }
    }
    lines.forEach(function (raw) {
      var line = raw.trim();
      if (!line) return;
      if (line.indexOf("[계산 과정]") === 0) {
        closeLists();
        html += '<h4>계산 과정</h4>';
        var m = line.match(/^\[계산 과정\]\s*(.*)$/);
        if (m && m[1]) html += "<p>" + escapeHtml(m[1]) + "</p>";
        mode = "calc"; seen = true;
        return;
      }
      if (line.indexOf("[핵심 개념]") === 0) {
        closeLists();
        html += '<h4>핵심 개념</h4>';
        var rest = line.slice("[핵심 개념]".length).trim();
        if (rest) html += "<p>" + escapeHtml(rest) + "</p>";
        mode = "body"; seen = true;
        return;
      }
      if (line.indexOf("정답 사유:") === 0) {
        closeLists();
        html += '<h4>정답 사유</h4><p>' + escapeHtml(line.slice("정답 사유:".length).trim()) + "</p>";
        mode = "body"; seen = true;
        return;
      }
      if (mode === "calc" && /^\d+\)\s*/.test(line)) {
        if (!inCalc) { html += "<ol>"; inCalc = true; }
        html += "<li>" + escapeHtml(line.replace(/^\d+\)\s*/, "")) + "</li>";
        seen = true;
        return;
      }
      if (/^[①②③④⑤⑥⑦⑧⑨⑩]/.test(line)) {
        if (inCalc) { html += "</ol>"; inCalc = false; }
        if (!inOpts) { html += '<h4>선지별 분석</h4><ul class="expl-opts">'; inOpts = true; }
        html += "<li>" + escapeHtml(line) + "</li>";
        seen = true;
        return;
      }
      closeLists();
      if (!seen) { html += '<p class="expl-lead">' + escapeHtml(line) + "</p>"; }
      else html += "<p>" + escapeHtml(line) + "</p>";
      seen = true;
    });
    closeLists();
    return html;
  }
  /* ---------- 목록 화면 ---------- */
  var state = { mode: null, level: 0, year: null, stack: [] };

  function buildListItem(label, sub, onClick) {
    var item = document.createElement("div");
    item.className = "list-item";
    var btn = document.createElement("button");
    btn.className = "btn";
    btn.textContent = label;
    if (sub) {
      var small = document.createElement("small");
      small.textContent = sub;
      btn.appendChild(document.createElement("br"));
      btn.appendChild(small);
    }
    btn.addEventListener("click", onClick);
    item.appendChild(btn);
    return item;
  }

  function renderList(title, items) {
    $("list-title").textContent = title;
    var body = $("list-body");
    body.innerHTML = "";
    if (!items.length) {
      var empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = "항목이 없습니다.";
      body.appendChild(empty);
    } else {
      items.forEach(function (it) { body.appendChild(it); });
    }
    show("screen-list");
  }
  function openMode(mode) {
    state.mode = mode;
    state.level = 0;
    state.year = null;
    state.stack = [];
    if (mode === "year") {
      var years = {};
      EXAMS.forEach(function (e) {
        if (!years[e.y]) years[e.y] = [];
        years[e.y].push(e);
      });
      var ys = Object.keys(years).sort().reverse();
      var items = ys.map(function (y) {
        return buildListItem(y + "년", years[y].length + "회차", function () {
          state.year = y;
          var examItems = years[y].slice().sort(function (a, b) { return a.id < b.id ? 1 : -1; }).map(function (e) {
            return buildListItem(e.label, e.qs.length + "문항", function () {
              startSession(e.qs.map(function (q) { return { examId: e.id, examLabel: e.label, q: q }; }), e.label);
            });
          });
          renderList(y + "년", examItems);
        });
      });
      renderList("년도를 선택하세요", items);
    } else if (mode === "subject") {
      var subs = {};
      EXAMS.forEach(function (e) { e.qs.forEach(function (q) { subs[q.s] = (subs[q.s] || 0) + 1; }); });
      renderList("과목을 선택하세요", Object.keys(subs).sort().map(function (s) {
        return buildListItem(s, subs[s] + "문항", function () {
          var items = [];
          EXAMS.forEach(function (e) {
            e.qs.forEach(function (q) {
              if (q.s === s) items.push({ examId: e.id, examLabel: e.label, q: q });
            });
          });
          startSession(items, s + " 전체");
        });
      }));
    } else if (mode === "type") {
      var types = {};
      EXAMS.forEach(function (e) { e.qs.forEach(function (q) { types[q.t] = (types[q.t] || 0) + 1; }); });
      var order = ["개념", "계산", "복합"];
      var ts = order.filter(function (t) { return types[t]; });
      Object.keys(types).forEach(function (t) { if (ts.indexOf(t) === -1) ts.push(t); });
      renderList("유형을 선택하세요", ts.map(function (t) {
        return buildListItem(t, types[t] + "문항", function () {
          var items = [];
          EXAMS.forEach(function (e) {
            e.qs.forEach(function (q) {
              if (q.t === t) items.push({ examId: e.id, examLabel: e.label, q: q });
            });
          });
          startSession(items, t + " 전체");
        });
      }));
    } else if (mode === "wrong") {
      var wrongList = loadWrong();
      var wItems = [];
      wrongList.forEach(function (key) {
        var parts = key.split("#");
        var q = findQ(parts[0], parseInt(parts[1], 10));
        if (q) {
          var e = examById(parts[0]);
          wItems.push({ examId: parts[0], examLabel: e ? e.label : parts[0], q: q });
        }
      });
      if (!wItems.length) { renderList("오답묶음", []); return; }
      startSession(wItems, "오답 재풀이");
    }
  }
  /* ---------- 풀이 화면 ---------- */
  var session = null;

  function startSession(items, label) {
    if (!items.length) return;
    session = makeSession(items);
    session.label = label;
    clearProgress();
    renderQuestion();
    show("screen-solve");
  }

  function renderQuestion() {
    var it = session.items[session.idx];
    var q = it.q;
    $("solve-progress").textContent = (session.idx + 1) + " / " + session.items.length;
    $("q-meta").textContent = it.examLabel + " · " + q.no + "번 · " + q.s + " · " + q.t + statSuffix(it);
    $("q-text").textContent = formatQuestion(q.q);
    var dataEl = $("q-data");
    if (q.d) { dataEl.textContent = formatData(q.d); dataEl.style.display = ""; }
    else { dataEl.textContent = ""; dataEl.style.display = "none"; }
    var imgEl = $("q-img");
    if (q.img) { imgEl.src = q.img; imgEl.alt = "표 자료 (PDF 원본 이미지)"; imgEl.style.display = ""; }
    else { imgEl.removeAttribute("src"); imgEl.style.display = "none"; }

    var opts = $("q-opts");
    opts.innerHTML = "";
    var sel = session.answers[session.idx];
    var done = !!session.graded[session.idx];
    q.o.forEach(function (txt, i) {
      var n = i + 1;
      var div = document.createElement("div");
      div.className = "opt";
      var num = document.createElement("span");
      num.className = "num";
      num.textContent = String(n);
      var span = document.createElement("span");
      span.className = "txt";
      span.textContent = formatQuestion(txt);
      div.appendChild(num);
      div.appendChild(span);
      if (done) {
        div.classList.add("lock");
        if (n === sel) div.classList.add(n === q.a ? "ok" : "no");
        else if (n === q.a) div.classList.add("ok");
      } else if (sel === n) {
        div.classList.add("sel");
      }
      if (!done) {
        div.addEventListener("click", function () { pickOption(n); });
      }
      opts.appendChild(div);
    });

    var fb = $("q-feedback");
    fb.className = "feedback";
    if (done && sel) {
      var selText = q.o[sel - 1] || "";
      var ansText = q.o[q.a - 1] || "";
      if (sel === q.a) {
        fb.classList.add("ok");
        fb.textContent = "정답입니다." + (selText ? " " + selText : "");
      } else {
        fb.classList.add("no");
        fb.textContent = "오답입니다. 정답 " + q.a + "번" + (ansText ? ": " + ansText : "")
          + (selText ? " · 선택 " + sel + "번: " + selText : "");
      }
    } else {
      fb.textContent = "";
    }
    fb.style.display = fb.textContent ? "" : "none";
    var expl = $("q-expl");
    if (done && sel) {
      $("expl-body").innerHTML = q.e ? formatExpl(q.e) : "해설 미제공";
      expl.classList.remove("open");
      expl.querySelector(".expl-label").textContent = "해설 보기";
      expl.style.display = "";
    } else {
      $("expl-body").textContent = "";
      expl.classList.remove("open");
      expl.style.display = "none";
    }
    $("btn-confirm").style.display = done ? "none" : "";
    $("btn-confirm").disabled = !sel;
    $("btn-prev").disabled = session.idx === 0;
    $("btn-next").textContent = session.idx === session.items.length - 1 ? "결과 보기" : "다음 문제";
  }

  /* 선택만 반영 — 채점하지 않고 확정 버튼만 활성화한다. */
  function pickOption(n) {
    if (!session || session.graded[session.idx]) return;
    session.answers[session.idx] = n;
    saveProgress();
    renderQuestion();
  }

  /* 확정 버튼 — 선택한 답으로 결정하고 채점·통계를 기록한다. */
  function confirmAnswer() {
    if (!session) return;
    var idx = session.idx;
    if (session.graded[idx] || !session.answers[idx]) return;
    session.graded[idx] = true;
    markStat(session, idx, session.answers[idx] === session.items[idx].q.a);
    /* 오답은 세션을 마치지 않아도 즉시 오답묶음에 저장한다. */
    if (session.answers[idx] !== session.items[idx].q.a) addWrong(session.items[idx].examId, session.items[idx].q.no);
    saveProgress();
    renderQuestion();
  }

  function goPrev() {
    if (!session) return;
    if (session.idx > 0) { session.idx--; saveProgress(); renderQuestion(); }
  }
  function goNext() {
    if (!session) return;
    if (session.idx < session.items.length - 1) { session.idx++; saveProgress(); renderQuestion(); }
    else finishSession();
  }

  /* ---------- 결과 화면 ---------- */
  var lastWrongs = [];

  function finishSession() {
    var s = session;
    var total = 0;
    var ok = 0;
    lastWrongs = [];
    s.items.forEach(function (it, i) {
      var sel = s.answers[i];
      /* 미응답 문항은 오답·총점·이력 집계에서 제외한다. */
      if (!sel) return;
      total++;
      if (sel === it.q.a) ok++;
      else {
        lastWrongs.push({ it: it, sel: sel });
        addWrong(it.examId, it.q.no);
      }
      if (!s.graded[i]) markStat(s, i, sel === it.q.a);
    });

    $("res-pct").textContent = (total ? Math.round(ok / total * 100) : 0) + "%";
    $("res-frac").textContent = ok + " / " + total + "문항 정답";
    $("res-total").textContent = String(total);
    $("res-ok").textContent = String(ok);
    $("res-no").textContent = String(total - ok);

    var wt = $("res-wrong-title");
    var wb = $("res-wrong");
    wb.innerHTML = "";
    if (lastWrongs.length) {
      wt.style.display = "";
      lastWrongs.forEach(function (w) {
        var div = document.createElement("div");
        div.className = "wrong-item";
        var meta = document.createElement("div");
        meta.className = "wa";
        meta.textContent = w.it.examLabel + " · " + w.it.q.no + "번 · " + w.it.q.s;
        var qt = document.createElement("div");
        qt.className = "wq";
        qt.textContent = formatQuestion(w.it.q.q);
        var ans = document.createElement("div");
        ans.className = "wa";
        ans.appendChild(document.createTextNode("내 답 "));
        var br = document.createElement("b");
        br.className = "r";
        br.textContent = w.sel ? w.sel + "번" : "미응답";
        ans.appendChild(br);
        ans.appendChild(document.createTextNode(" · 정답 "));
        var bg = document.createElement("b");
        bg.className = "g";
        bg.textContent = w.it.q.a + "번";
        ans.appendChild(bg);
        div.appendChild(meta);
        div.appendChild(qt);
        div.appendChild(ans);
        wb.appendChild(div);
      });
    } else {
      wt.style.display = "none";
    }
    $("res-retry-wrong").style.display = lastWrongs.length ? "" : "none";

    var hist = loadHistory();
    hist.unshift({ label: s.label, ok: ok, total: total, time: new Date().toISOString() });
    saveHistory(hist);
    clearProgress();
    session = null;
    show("screen-result");
  }

  /* ---------- 이력 화면 ---------- */
  function renderHistory() {
    var hist = loadHistory();
    var body = $("hist-body");
    body.innerHTML = "";
    if (!hist.length) {
      var empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = "아직 풀이 이력이 없습니다.";
      body.appendChild(empty);
    } else {
      hist.forEach(function (h) {
        var div = document.createElement("div");
        div.className = "hist-item";
        var left = document.createElement("div");
        var l1 = document.createElement("div");
        l1.className = "hl";
        l1.textContent = h.label || "연습";
        var l2 = document.createElement("div");
        l2.className = "ht";
        var d = new Date(h.time);
        l2.textContent = (isNaN(d.getTime()) ? "" : d.toLocaleString() + " · ") + (h.total || 0) + "문항";
        left.appendChild(l1);
        left.appendChild(l2);
        var score = document.createElement("div");
        score.className = "hs";
        score.textContent = (h.ok || 0) + " / " + (h.total || 0);
        div.appendChild(left);
        div.appendChild(score);
        body.appendChild(div);
      });
    }
    show("screen-history");
  }

  /* ---------- 초기화 ---------- */
  function syncHomeHints() {
    var wc = loadWrong().length;
    $("wrong-count-hint").textContent = wc ? "저장된 오답 " + wc + "문항" : "";
  }

  function init() {
    var modeBtns = document.querySelectorAll("[data-mode]");
    for (var i = 0; i < modeBtns.length; i++) {
      modeBtns[i].addEventListener("click", function () {
        openMode(this.getAttribute("data-mode"));
      });
    }
    $("list-back").addEventListener("click", function () { show("screen-home"); });
    $("solve-quit").addEventListener("click", function () {
      if (confirm("풀이를 종료할까요? 진행 상태는 저장되어, 다시 열면 이어서 풀 수 있습니다.")) {
        saveProgress();
        session = null;
        show("screen-home");
      }
    });
    $("btn-prev").addEventListener("click", goPrev);
    $("btn-next").addEventListener("click", goNext);
    $("btn-confirm").addEventListener("click", confirmAnswer);
    $("expl-toggle").addEventListener("click", function () {
      var open = $("q-expl").classList.toggle("open");
      this.querySelector(".expl-label").textContent = open ? "해설 접기" : "해설 보기";
    });
    $("go-history").addEventListener("click", renderHistory);
    $("hist-back").addEventListener("click", function () { show("screen-home"); });
    $("hist-clear").addEventListener("click", function () {
      if (confirm("풀이 이력을 모두 삭제할까요?")) {
        saveHistory([]);
        renderHistory();
      }
    });
    $("res-home").addEventListener("click", function () { show("screen-home"); });
    $("res-retry-wrong").addEventListener("click", function () {
      if (!lastWrongs.length) return;
      startSession(lastWrongs.map(function (w) { return w.it; }), "오답 재풀이");
    });
    syncHomeHints();
    // 새로고침·종료 시에도 진행 상태가 남아 있으면 이어서 풀이
    window.addEventListener("beforeunload", saveProgress);
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) saveProgress();
    });
    restoreProgress();
  }

  init();
})();