/* 支撑压力区扫描 - 纯静态站。快照信息每次都加时间戳取最新；两个大扫描文件用快照发布时间做缓存键，同一份快照不再重复下载，换快照才重新取。*/
"use strict";
/* 发布时如仓库名不是 support-resistance-zones，改这里。*/
const REPO = "morriseliu/support-resistance-zones";
const $ = (id) => document.getElementById(id);

let DATA = { A: [], US: [] };
let FULL = { A: null, US: null }; // 全量扫描，仅「全部支压位」点开时才下载
let MANIFEST = null;
let curMarket = "A";
let curDanger = "support";
let curSupKind = "all";
let curView = "danger";
let selected = null;
let lastRowKey = null;

// 量能标签（2026-12-13 用户要求）：危险区汇总名单旁标注该股是否已在量能变体站
// 的放量/缩量名单里，在哪边标哪边，都不在就不标，一眼看出既没放量也没缩量的。
// 名单取量能变体站同一快照日的 a_scan/us_scan（in_expansion_list /
// in_contraction_list 由那边发布时算好，美股只含完好支撑）。两站快照日对不上
// 或取不到时一律不标，绝不拿别的日期的名单顶替。
const VOL_BASE = "https://morriseliu.github.io/support-resistance-zones-volume/data/";
let VOL_TAGS = { A: null, US: null };

function volTagMap(rows) {
  const m = new Map();
  (rows || []).forEach((r) => {
    if (r.in_expansion_list) m.set(r.symbol, '<span class="tag exp">放量</span>');
    else if (r.in_contraction_list) m.set(r.symbol, '<span class="tag con">缩量</span>');
  });
  return m;
}

function volTag(r) {
  const m = VOL_TAGS[r.market];
  let t = m ? (m.get(r.symbol) || "") : "";
  if (r.market === "A" && r.mild_volume) t += '<span class="tag exp">温和放量</span>';
  return t;
}

async function loadVolTags() {
  VOL_TAGS = { A: null, US: null };
  if (!MANIFEST) return;
  let vm;
  try { vm = await fetchJSON(bust(VOL_BASE + "manifest.json"), "量能名单"); }
  catch (e) { return; }
  const ver = encodeURIComponent(vm.generated_at || "");
  const jobs = [];
  if (vm.snapshot_date_a && vm.snapshot_date_a === MANIFEST.snapshot_date_a) {
    jobs.push(fetchJSON(VOL_BASE + "a_danger.json?v=" + ver, "量能名单").catch(() => fetchJSON(VOL_BASE + "a_scan.json?v=" + ver, "量能名单"))
      .then((rows) => { VOL_TAGS.A = volTagMap(rows); }).catch(() => {}));
  }
  if (vm.snapshot_date_us && vm.snapshot_date_us === MANIFEST.snapshot_date_us) {
    jobs.push(fetchJSON(VOL_BASE + "us_danger.json?v=" + ver, "量能名单").catch(() => fetchJSON(VOL_BASE + "us_scan.json?v=" + ver, "量能名单"))
      .then((rows) => { VOL_TAGS.US = volTagMap(rows); }).catch(() => {}));
  }
  await Promise.all(jobs);
  renderDanger();
}

function findVisibleRow(key) {
  if (!key) return null;
  const tbody = curView === "danger" ? $("dangerRows") : $("rows");
  return tbody ? tbody.querySelector('[data-key="' + key + '"]') : null;
}

function bust(url) {
  const sep = url.includes("?") ? "&" : "?";
  return url + sep + "t=" + Date.now();
}

function fmtPct(x) {
  if (x === null || x === undefined) return "—";
  return (x * 100).toFixed(2) + "%";
}

// 入选价标注（2026-12-14 用户要求）：只标 A 股支撑名单，每只都标。入选价 =
// 首次进入支撑危险区那天的收盘价（发布时算好存 entry_date/entry_close，离开
// 名单再回来按回来那天重算，从 2026-12-14 起记，不回填之前）；今日涨跌
// today_pct 也是发布时按 K 线最后两根算的。较入选价 = 当前收盘/入选价-1，
// 这里现算。两个涨跌都写；没有入选记录就不标。只展示事实，不打分、不给信号。
function fmtSignedPct(x) {
  if (x === null || x === undefined) return "—";
  return (x > 0 ? "+" : "") + (x * 100).toFixed(2) + "%";
}
function pctSpan(x) {
  const cls = x === null || x === undefined ? "" : x > 0 ? "pctUp" : x < 0 ? "pctDown" : "";
  return '<span class="' + cls + '">' + fmtSignedPct(x) + "</span>";
}
function entryMeta(r) {
  if (!r.entry_close || r.close === null || r.close === undefined) return "";
  const cum = r.close / r.entry_close - 1;
  const d = (r.entry_date || "").split("-");
  const dTxt = d.length === 3 ? Number(d[1]) + "月" + Number(d[2]) + "日" : (r.entry_date || "");
  return "入选价 <b>" + r.entry_close.toFixed(2) + "</b>（" + dTxt + "）· 较入选价 " + pctSpan(cum);
}
function todayLine(r) {
  if (r.today_pct === null || r.today_pct === undefined) return "";
  return '<div class="today">今日 ' + pctSpan(r.today_pct) + "</div>";
}


function zoneText(z) {
  if (!z) return "";
  const dates = z.touches.map((t) => t.date).join(" / ");
  let s = z.lo.toFixed(2) + " – " + z.hi.toFixed(2) + " · " + z.n_touches + " 次 · " + dates;
  if (z.flipped) s += '<span class="tag flip">翻转</span>';
  if (z.flipped && z.hold_status === "invalid") s += '<span class="tag">未托住</span>';
  if (z.flipped && z.hold_status === "unverifiable") s += '<span class="tag">未验证</span>';
  if (z.crossed_edge) s += '<span class="tag">已穿区沿</span>';
  if (z.weekly_same_price) s += '<span class="tag wk">日周同价</span>';
  return '<div class="zone' + (z.flipped ? " flipZone" : "") + '">' + s + "</div>";
}

function tradingDaysBetween(fromDate, toDate) {
  // 仅按周一至周五计（不含节假日，属近似口径，见代码注释）；用于过期提示。
  let n = 0;
  const d = new Date(fromDate + "T00:00:00");
  const end = new Date(toDate + "T00:00:00");
  while (d < end) {
    d.setDate(d.getDate() + 1);
    const w = d.getDay();
    if (w !== 0 && w !== 6) n++;
  }
  return n;
}

function renderBanner() {
  const el = $("banner");
  if (!MANIFEST) {
    el.className = "banner stale";
    el.innerHTML = "<b>快照未发布。</b>暂无已核验的扫描快照数据。";
    return;
  }
  const m = MANIFEST;
  const today = new Date();
  const todayStr = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
  const oldest = [m.snapshot_date_us, m.snapshot_date_a].filter(Boolean).sort()[0];
  const age = oldest ? tradingDaysBetween(oldest, todayStr) : 999;
  const stale = age > 2;
  el.className = "banner" + (stale ? " stale" : "");
  const val = m.validation || {};
  const valText = val.status === "PASS"
    ? '<span class="ok">校验通过</span>'
    : '<span class="bad">校验：' + (val.status || "未知") + "</span>";
  el.innerHTML =
    "快照：A 股 <b>" + (m.snapshot_date_a || "—") + "</b> · 美股 <b>" + (m.snapshot_date_us || "—") + "</b> · " + valText +
    '<br><span class="dim">生成 ' + (m.generated_at || "—") + "（UTC）· 成功取数 A 股 " + (m.a_success ?? "—") + "/" + (m.a_universe ?? "—") +
    " · 美股 " + (m.us_success ?? "—") + "/" + (m.us_universe ?? "—") +
    (val.checked_at ? " · 校验 " + val.checked_at : "") + (val.details ? " · " + val.details : "") + "</span>" +
    (stale ? '<br><b class="bad">过期提示：快照已超过 2 个交易日未更新（最早快照日 ' + oldest + "，距今约 " + age + " 个交易日），请以最新快照发布为准，旧数据不得当作新数据使用。</b>" : "");
  $("actionsLink").href = "https://github.com/" + REPO + "/actions/workflows/refresh.yml";
}

function allZones(r) {
  return (r.supports || []).concat(r.resistances || [], r.flipped_supports || [], r.flipped_resistances || []);
}

// 支撑危险区分两类（2026-11-30 用户要求）：完好支撑 = 危险区里没有翻转区；
// 翻转支撑 = 危险区里含有翻转区（同时有完好区的也归在翻转支撑里）。两类互不重叠，
// 只数相加等于支撑危险区总数。完好区按新规则计：跌破区下沿的完好区不算。
// 翻转区按托住验证规则计（2026-11-30 用户采纳）：未托住/未验证的翻转区不算。
// 危险距离口径 2026-12-12 起支撑侧由 3% 改为 1%（两仓库同改，见 NEAR_PCT_CHANGE_20261212.md）。
// 2026-12-12 晚更正（刘：只改支撑）：压力侧恢复 3%，支撑侧 2027-01-01 改为 2%。
function hasFlippedSupport(r) {
  return (r.flipped_supports || []).some((z) => z.distance <= 0.02 && z.hold_status !== "invalid" && z.hold_status !== "unverifiable");
}
function hasCountableSupport(r) {
  return (r.supports || []).some((z) => z.distance <= 0.02 && !(z.dir === "S" && z.position === "crossed_below"));
}

function renderTable() {
  const q = ($("search").value || "").trim().toLowerCase();
  const f = $("zoneFilter").value;
  if (!FULL[curMarket]) {
    $("countText").textContent = "正在加载全量数据……";
    $("rows").innerHTML = "";
    loadFull(curMarket);
    return;
  }
  let rows = FULL[curMarket].slice();
  if (q) rows = rows.filter((r) => (r.symbol + " " + (r.name || "")).toLowerCase().includes(q));
  if (f === "valid") rows = rows.filter((r) => r.has_valid_zone);
  if (f === "none") rows = rows.filter((r) => !r.has_valid_zone);
  if (f === "weekly") rows = rows.filter((r) => allZones(r).some((z) => z.weekly_same_price));
  $("countText").textContent = "共 " + rows.length + " 只";
  $("rows").innerHTML = rows.map((r) => {
    const sup = (r.supports || []).map(zoneText).join("") || (r.has_valid_zone ? "" : "无有效区");
    const res = (r.resistances || []).map(zoneText).join("");
    const flipS = (r.flipped_supports || []).map(zoneText).join("");
    const flipR = (r.flipped_resistances || []).map(zoneText).join("");
    const supHtml = sup + flipS;
    const resHtml = res + flipR;
    const dist =
      "支撑 " + fmtPct(r.nearest_support_distance) + " / 压力 " + fmtPct(r.nearest_resistance_distance);
    const cur = r.currency === "CNY" ? "元" : "$";
    return '<tr class="clickable" data-key="' + r.market + ":" + r.symbol + '"><td><b>' + r.symbol + "</b><br>" + (r.name || "") + "</td><td>" + (r.close === null ? "数据未取到" : r.close.toFixed(2) + " " + cur) + "</td><td>" + (supHtml || "无有效区") + "</td><td>" + (resHtml || "无有效区") + "</td><td>" + dist + "</td></tr>";
  }).join("");
  document.querySelectorAll("#rows tr").forEach((tr) => {
    tr.addEventListener("click", () => showDetail(tr.getAttribute("data-key")));
  });
}

function renderView() {
  $("dangerSection").style.display = (curView === "danger" || curView === "new") ? "block" : "none";
  if (curView === "new") renderDanger();
  $("allSection").style.display = curView === "all" ? "block" : "none";
  $("historySection").style.display = curView === "history" ? "block" : "none";
  $("removedSection").style.display = curView === "removed" ? "block" : "none";
  if (curView === "removed") renderRemoved();
}

/* 历史回顾：每天早上开盘前截取的两臂名单（2026-12-01 起，仅 A 股）。
   数据文件 data/paper_lists.json 由早晨截取任务汇总生成，点进本视图时才取。*/
let HISTORY = null;
const _histNow = new Date();
let histYear = _histNow.getFullYear(), histMonth = _histNow.getMonth();
let histDate = null;

function histDateStr(y, m, d) {
  return y + "-" + String(m + 1).padStart(2, "0") + "-" + String(d).padStart(2, "0");
}

async function loadHistory() {
  if (HISTORY) { renderCalendar(); renderHistoryLists(); return; }
  $("calHint").textContent = "正在加载历史名单……";
  try {
    HISTORY = await fetchJSON(bust("data/paper_lists.json"), "历史名单");
    try { await loadRemoved(); } catch (e) { /* 移走记录取不到不挡名单 */ }
  } catch (e) {
    $("calHint").textContent = "历史名单取不到：" + e.message + "，请稍后重试。";
    throw e;
  }
  const keys = Object.keys(HISTORY.dates || {}).sort();
  if (keys.length) {
    histDate = keys[keys.length - 1];
    const parts = histDate.split("-").map(Number);
    histYear = parts[0]; histMonth = parts[1] - 1;
  }
  $("calHint").textContent = "";
  renderCalendar(); renderHistoryLists();
}

function renderCalendar() {
  if (!HISTORY) return;
  const dates = HISTORY.dates || {};
  $("calMonth").textContent = histYear + "年" + (histMonth + 1) + "月";
  let html = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"].map((w) => '<div class="wd">' + w + "</div>").join("");
  const lead = (new Date(histYear, histMonth, 1).getDay() + 6) % 7;
  for (let i = 0; i < lead; i++) html += '<div class="calDay empty"></div>';
  const dim = new Date(histYear, histMonth + 1, 0).getDate();
  for (let d = 1; d <= dim; d++) {
    const ds = histDateStr(histYear, histMonth, d);
    const has = !!dates[ds] || !!(REMOVED && REMOVED[ds]);
    const cls = "calDay" + (has ? " has" : " dim") + (ds === histDate ? " sel" : "");
    html += has
      ? '<button type="button" class="' + cls + '" data-date="' + ds + '">' + d + "</button>"
      : '<div class="' + cls + '">' + d + "</div>";
  }
  $("calGrid").innerHTML = html;
  $("calGrid").querySelectorAll("button.calDay").forEach((btn) => {
    btn.addEventListener("click", () => {
      histDate = btn.getAttribute("data-date");
      renderCalendar(); renderHistoryLists();
    });
  });
}

function historyRows(items) {
  return items.map((r) => '<tr><td><b>' + r.symbol + "</b><br>" + (r.name || "") + "</td><td>" + (r.close === null ? "数据未取到" : r.close.toFixed(2) + " 元") + "</td><td>" + fmtPct(r.nearest_support_distance) + "</td></tr>").join("");
}

function renderHistoryLists() {
  if (!HISTORY) return;
  const entry = histDate ? HISTORY.dates[histDate] : null;
  if (!entry) {
    $("historyMeta").textContent = "这天没有名单。";
    $("historyIntactTitle").textContent = "";
    $("historyFlippedTitle").textContent = "";
    $("historyIntactRows").innerHTML = "";
    $("historyFlippedRows").innerHTML = "";
    $("historyNote").textContent = "";
    renderHistoryRemoved(histDate);
    return;
  }
  const parts = histDate.split("-").map(Number);
  $("historyMeta").innerHTML = "<b>" + parts[0] + "年" + parts[1] + "月" + parts[2] + "日</b>名单（快照 " + entry.snapshot_date_a + "，校验 " + (entry.validation_status || "—") + "）· 完好臂 <b>" + entry.intact.length + "</b> 只 · 翻转臂 <b>" + entry.flipped.length + "</b> 只";
  $("historyIntactTitle").textContent = "完好臂（" + entry.intact.length + " 只）";
  $("historyFlippedTitle").textContent = "翻转臂（" + entry.flipped.length + " 只）";
  $("historyIntactRows").innerHTML = historyRows(entry.intact);
  $("historyFlippedRows").innerHTML = historyRows(entry.flipped);
  $("historyNote").textContent = HISTORY.excluded_note || "";
  renderHistoryRemoved(REMOVED && REMOVED[histDate] ? histDate : entry.snapshot_date_a);
}

function renderDanger() {
  const all = DATA[curMarket] || [];
  const ns = all.filter((r) => r.in_support_danger).length;
  const nr = all.filter((r) => r.in_resistance_danger).length;
  const nns = all.filter((r) => r.in_support_danger && r.is_new_danger).length;
  const nnr = all.filter((r) => r.in_resistance_danger && r.is_new_danger).length;
  const nFlip = all.filter((r) => r.in_support_danger && hasFlippedSupport(r)).length;
  const nIntact = ns - nFlip;
  $("dangerSummary").innerHTML = "<b>" + (curMarket === "A" ? "A 股" : "美股") + "</b> · 支撑危险区 <b>" + ns + "</b> 只（新增 " + nns + " · 完好 " + nIntact + " · 翻转 " + nFlip + "）· 压力危险区 <b>" + nr + "</b> 只（新增 " + nnr + "）";
  // 分类子选项只在支撑危险区视图下显示；压力视图下隐藏。
  $("supKindTabs").style.display = curDanger === "support" ? "flex" : "none";
  document.querySelectorAll("#supKindTabs button").forEach((b) => {
    const k = b.getAttribute("data-kind");
    b.textContent = k === "all" ? "全部（" + ns + "）" : k === "intact" ? "完好支撑（" + nIntact + "）" : "翻转支撑（" + nFlip + "）";
    b.classList.toggle("on", k === curSupKind);
  });
  const key = curDanger === "support" ? "in_support_danger" : "in_resistance_danger";
  // 只显示当前市场，不混两个市场。
  let rows = DATA[curMarket].filter((r) => r[key]);
  if (curView === "new") rows = rows.filter((r) => r.is_new_danger);
  if (curDanger === "support") {
    if (curSupKind === "intact") rows = rows.filter((r) => !hasFlippedSupport(r));
    if (curSupKind === "flipped") rows = rows.filter((r) => hasFlippedSupport(r));
  }
  rows.sort((a, b) => {
    const cum = (r) => (r.entry_close && r.close != null) ? r.close / r.entry_close - 1 : null;
    const ca = cum(a), cb = cum(b);
    if (ca !== null && cb !== null) return cb - ca; // 较纳入日跌得少在前(-1%在前,-6%在后)
    if (ca !== null) return -1; if (cb !== null) return 1;
    const da = curDanger === "support" ? a.nearest_support_distance : a.nearest_resistance_distance;
    const db = curDanger === "support" ? b.nearest_support_distance : b.nearest_resistance_distance;
    return (da ?? 9) - (db ?? 9);
  });
  $("dangerRows").innerHTML = rows.map((r) => {
    const zones = curDanger === "support"
      ? (r.supports || []).concat(r.flipped_supports || [])
      : (r.resistances || []).concat(r.flipped_resistances || []);
    const nearPct = curDanger === "support" ? 0.02 : 0.03;
    const near = zones.filter((z) => z.distance <= nearPct).map(zoneText).join("");
    const d = curDanger === "support" ? r.nearest_support_distance : r.nearest_resistance_distance;
    const cur = r.currency === "CNY" ? "元" : "$";
    const showEntry = curMarket === "A" && curDanger === "support";
    const meta = [];
    if (showEntry && entryMeta(r)) meta.push(entryMeta(r));
    meta.push((curDanger === "support" ? "距支撑区 " : "距压力区 ") + "<b>" + fmtPct(d) + "</b>");
    return '<div class="card" data-key="' + r.market + ":" + r.symbol + '">'
      + '<div class="cardTop"><div><span class="sym">' + r.symbol + '</span><span class="name">' + (r.name || "") + "</span>"
      + (r.is_new_danger ? '<span class="tag new">新增</span>' : "") + volTag(r) + "</div>"
      + '<div class="price"><b>' + (r.close === null ? "数据未取到" : r.close.toFixed(2) + " " + cur) + "</b>"
      + (showEntry ? todayLine(r) : "") + "</div></div>"
      + '<div class="meta">' + meta.join(" · ") + "</div>"
      + (near ? '<div class="zones">' + near + "</div>" : "")
      + "</div>";
  }).join("") || '<div class="empty">暂无进入该危险区的票。</div>';
  document.querySelectorAll("#dangerRows .card").forEach((el) => {
    el.addEventListener("click", () => showDetail(el.getAttribute("data-key")));
  });
}

function drawChart(canvas, kl, rec) {
  const ctx = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  const padL = 56, padR = 10, padT = 14, padB = 22;
  const volH = 70, priceH = H - volH - padT - padB;
  const n = kl.date.length;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) { lo = Math.min(lo, kl.low[i]); hi = Math.max(hi, kl.high[i]); }
  const zones = allZones(rec);
  zones.forEach((z) => { lo = Math.min(lo, z.lo); hi = Math.max(hi, z.hi); });
  const span = (hi - lo) || 1;
  lo -= span * 0.04; hi += span * 0.04;
  const px = (i) => padL + (i / Math.max(n - 1, 1)) * (W - padL - padR);
  const py = (v) => padT + ((hi - v) / (hi - lo)) * priceH;
  const cw = Math.max(1, (W - padL - padR) / n * 0.7);
  // 区色带：支撑蓝、压力/翻转橙、第二道及更远支撑灰虚线
  const supList = (rec.supports || []).slice();
  const resList = (rec.resistances || []).concat(rec.flipped_resistances || []);
  const flipSup = rec.flipped_supports || [];
  function band(z, color, fill, dashed, label) {
    ctx.fillStyle = fill;
    ctx.fillRect(padL, py(z.hi), W - padL - padR, py(z.lo) - py(z.hi));
    ctx.strokeStyle = color; ctx.lineWidth = 1.4;
    ctx.setLineDash(dashed ? [5, 4] : []);
    ctx.beginPath(); ctx.moveTo(padL, py(z.hi)); ctx.lineTo(W - padR, py(z.hi)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(padL, py(z.lo)); ctx.lineTo(W - padR, py(z.lo)); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = color; ctx.font = "12px sans-serif"; ctx.textAlign = "left";
    ctx.fillText(label, padL + 4, Math.max(py(z.hi) - 4, 12));
  }
  supList.forEach((z, i) => {
    if (i === 0) band(z, "#2563eb", "rgba(37,99,235,0.12)", false,
      "支撑 " + z.lo.toFixed(2) + "–" + z.hi.toFixed(2) + " · " + z.n_touches + "次 · " + z.first_touch + "～" + z.last_touch);
    else band(z, "#6b7280", "rgba(107,114,128,0.08)", true,
      "支撑 " + z.lo.toFixed(2) + "–" + z.hi.toFixed(2) + " · " + z.n_touches + "次");
  });
  flipSup.forEach((z) => {
    if (z.hold_status === "invalid" || z.hold_status === "unverifiable") {
      band(z, "#6b7280", "rgba(107,114,128,0.08)", true,
        "翻转区（未托住） " + z.lo.toFixed(2) + "–" + z.hi.toFixed(2) + " · " + z.n_touches + "次");
    } else {
      band(z, "#d97706", "rgba(217,119,6,0.10)", false,
        "翻转支撑 " + z.lo.toFixed(2) + "–" + z.hi.toFixed(2) + " · " + z.n_touches + "次");
    }
  });
  resList.forEach((z) => band(z, "#d97706", "rgba(217,119,6,0.12)", false,
    (z.flipped ? "翻转压力 " : "压力 ") + z.lo.toFixed(2) + "–" + z.hi.toFixed(2) + " · " + z.n_touches + "次 · " + z.first_touch + "～" + z.last_touch));
  // K 线
  for (let i = 0; i < n; i++) {
    const up = kl.close[i] >= kl.open[i];
    const c = up ? "#e05252" : "#2ca06a";
    ctx.strokeStyle = c; ctx.fillStyle = c; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(px(i), py(kl.high[i])); ctx.lineTo(px(i), py(kl.low[i])); ctx.stroke();
    const y1 = py(Math.max(kl.open[i], kl.close[i])), y2 = py(Math.min(kl.open[i], kl.close[i]));
    ctx.fillRect(px(i) - cw / 2, y1, cw, Math.max(1, y2 - y1));
  }
  // 价格轴
  for (let k = 0; k <= 4; k++) {
    const v = lo + ((hi - lo) * k) / 4;
    ctx.fillStyle = "#4b5563"; ctx.font = "11px sans-serif"; ctx.textAlign = "left";
    ctx.strokeStyle = "#e5e7eb"; ctx.beginPath(); ctx.moveTo(padL, py(v)); ctx.lineTo(W - padR, py(v)); ctx.stroke();
  }
  // 成交量
  const vTop = padT + priceH + 8, vBot = H - padB;
  let vmax = 0; for (let i = 0; i < n; i++) vmax = Math.max(vmax, kl.volume[i] || 0);
  for (let i = 0; i < n; i++) {
    const up = kl.close[i] >= kl.open[i];
    ctx.fillStyle = up ? "#e05252" : "#2ca06a";
    const h = vmax ? ((kl.volume[i] || 0) / vmax) * (vBot - vTop) : 0;
    ctx.fillRect(px(i) - cw / 2, vBot - h, cw, h);
  }
  ctx.fillStyle = "#4b5563"; ctx.fillText("成交量", 4, vTop + 10);
  // 日期轴
  ctx.fillStyle = "#4b5563"; ctx.textAlign = "center";
  const step = Math.max(1, Math.floor(n / 6));
  for (let i = 0; i < n; i += step) ctx.fillText(kl.date[i].slice(0, 7), px(i), H - 6);
}

async function showDetail(key) {
  const [market, symbol] = key.split(":");
  const rec = DATA[market].find((r) => r.symbol === symbol) || (FULL[market] || []).find((r) => r.symbol === symbol);
  if (!rec) return;
  selected = rec;
  lastRowKey = key;
  $("detail").style.display = "block";
  $("detailTitle").textContent = rec.symbol + " " + (rec.name || "") + "（" + (market === "A" ? "A 股" : "美股") + "）";
  $("detailMeta").innerHTML = "收盘价 " + (rec.close === null ? "数据未取到" : rec.close.toFixed(2)) + " · 快照日 " + (MANIFEST ? (market === "A" ? MANIFEST.snapshot_date_a : MANIFEST.snapshot_date_us) : "—")
    + (market === "A" && entryMeta(rec) ? " · " + entryMeta(rec) + " · 今日 " + pctSpan(rec.today_pct) : "");
  // 图在列表上方：先立刻把图滚到视野顶部，K 线画好后再滚一次（不平滑滚动，避免被拉到页面底部）。
  $("detail").scrollIntoView({ behavior: "auto", block: "start" });
  // 取 K 线失败时显示真实原因（HTTP 状态 / 网络错误），并重试一次；再失败就明说，不留空白图。
  let kl = null;
  let lastErr = null;
  for (let attempt = 0; attempt < 2 && !kl; attempt++) {
    try {
      const url = bust("data/kline/" + market.toLowerCase() + "/" + symbol + ".json");
      const resp = await fetch(url);
      if (!resp.ok) throw new Error("HTTP " + resp.status + "（" + url.split("?")[0] + "）");
      kl = await resp.json();
    } catch (e) {
      lastErr = e;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 600));
    }
  }
  if (!kl) {
    $("detailMeta").textContent += " · K 线数据未取到：" + (lastErr ? lastErr.message : "未知错误") + "。请把页面关掉重新打开再试一次。";
    return;
  }
  try {
    drawChart($("chart"), kl, rec);
  } catch (e) {
    $("detailMeta").textContent += " · 画图失败：" + e.message + "。";
    return;
  }
  $("detail").scrollIntoView({ behavior: "auto", block: "start" });
}

let DATA_VER = "";

// 取数失败时重试一次（手机网络抖动常见），并报出真实原因，不笼统说“检查网络”。
async function fetchJSON(url, label) {
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error("HTTP " + resp.status);
      return await resp.json();
    } catch (e) {
      lastErr = e;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 600));
    }
  }
  throw new Error(label + "取不到（" + (lastErr ? lastErr.message : "未知错误") + "）");
}

async function loadFull(market) {
  if (FULL[market] || !MANIFEST) return;
  const ver = DATA_VER;
  const file = market === "A" ? "data/a_scan.json" : "data/us_scan.json";
  try {
    const rows = await fetchJSON(file + "?v=" + ver, market === "A" ? "A 股数据" : "美股数据");
    if (ver !== DATA_VER) return; // 快照已换，旧全量作废
    FULL[market] = rows;
    if (curView === "all" && curMarket === market) renderTable();
  } catch (e) {
    if (curView === "all" && curMarket === market) $("countText").textContent = "全量数据取不到（" + e.message + "），请点手动刷新重试。";
  }
}

async function loadAll() {
  const m = await fetchJSON(bust("data/manifest.json"), "快照信息");
  MANIFEST = m;
  renderBanner();
  // 快照换了就先清空旧数据：没取到的市场宁可显示为空，也不能把旧快照的数据顶着新日期显示。
  const ver = m.generated_at ? encodeURIComponent(m.generated_at) : encodeURIComponent((m.snapshot_date_us || "") + "_" + (m.snapshot_date_a || ""));
  if (ver !== DATA_VER) { DATA = { A: [], US: [] }; FULL = { A: null, US: null }; DATA_VER = ver; }
  // 先只下危险区名单文件（约全量扫描的 1/4），两个市场并行取，名单先出来；
  // 全量扫描等点开「全部支压位」再下。旧快照没有危险区文件时回退全量。
  const loadMarket = async (dangerFile, scanFile, label) => {
    try { return await fetchJSON("data/" + dangerFile + "?v=" + ver, label); }
    catch (e) { return await fetchJSON("data/" + scanFile + "?v=" + ver, label); }
  };
  const [aRes, usRes] = await Promise.allSettled([
    loadMarket("a_danger.json", "a_scan.json", "A 股数据"),
    loadMarket("us_danger.json", "us_scan.json", "美股数据"),
  ]);
  const errs = [];
  if (aRes.status === "fulfilled") DATA.A = aRes.value; else errs.push(aRes.reason.message);
  if (usRes.status === "fulfilled") DATA.US = usRes.value; else errs.push(usRes.reason.message);
  renderBanner(); renderView(); renderDanger();
  if (curView === "all") renderTable();
  loadVolTags();
  if (errs.length) throw new Error(errs.join("；"));
}

$("refreshBtn").addEventListener("click", async () => {
  $("refreshNote").textContent = "正在重取……";
  try {
    await loadAll();
    $("refreshNote").textContent = "已重取最新已发布数据 " + new Date().toLocaleString("zh-CN") + "（快照日见页顶）。";
  } catch (e) {
    $("refreshNote").textContent = "重取失败：" + e.message + "，请重试。";
  }
});
document.querySelectorAll("#marketTabs button").forEach((b) => {
  b.addEventListener("click", () => {
    document.querySelectorAll("#marketTabs button").forEach((x) => x.classList.remove("on"));
    b.classList.add("on"); curMarket = b.getAttribute("data-market");
    $("detail").style.display = "none"; selected = null; lastRowKey = null;
    renderTable(); renderDanger();
  });
});
document.querySelectorAll("#viewTabs button").forEach((b) => {
  b.addEventListener("click", () => {
    document.querySelectorAll("#viewTabs button").forEach((x) => x.classList.remove("on"));
    b.classList.add("on"); curView = b.getAttribute("data-view"); renderView();
    if (curView === "history") loadHistory().catch(() => {});
  });
});
$("calPrev").addEventListener("click", () => {
  histMonth--; if (histMonth < 0) { histMonth = 11; histYear--; }
  renderCalendar();
});
$("calNext").addEventListener("click", () => {
  histMonth++; if (histMonth > 11) { histMonth = 0; histYear++; }
  renderCalendar();
});
$("closeDetail").addEventListener("click", () => {
  $("detail").style.display = "none"; selected = null;
  // 回到刚才点的那一行（居中并短暂高亮），不留在页面最上面，不用重新往下滑。
  const tr = findVisibleRow(lastRowKey);
  if (tr) {
    tr.scrollIntoView({ behavior: "auto", block: "center" });
    tr.classList.add("returned");
    setTimeout(() => tr.classList.remove("returned"), 1600);
  }
});
document.querySelectorAll("#dangerTabs button").forEach((b) => {
  b.addEventListener("click", () => {
    document.querySelectorAll("#dangerTabs button").forEach((x) => x.classList.remove("on"));
    b.classList.add("on"); curDanger = b.getAttribute("data-danger"); renderDanger();
  });
});
document.querySelectorAll("#supKindTabs button").forEach((b) => {
  b.addEventListener("click", () => {
    curSupKind = b.getAttribute("data-kind"); renderDanger();
  });
});
$("search").addEventListener("input", renderTable);
$("zoneFilter").addEventListener("change", renderTable);
loadAll().catch((e) => { renderBanner(); if (e && e.message) $("refreshNote").textContent = "初次取数失败：" + e.message + "，请点手动刷新重试。"; });

/* 今日移走 / 历史移走 (2026-12-17): data/removed.json 由发布脚本按快照日
   累积，记录完好支撑名单里被移走的股票和原因。*/
let REMOVED = null, REMOVED_US = null;
async function loadRemoved(us) {
  if (us) { if (!REMOVED_US) REMOVED_US = await fetchJSON(bust("data/removed_us.json"), "美股移走名单"); return REMOVED_US; }
  if (!REMOVED) REMOVED = await fetchJSON(bust("data/removed.json"), "移走名单");
  return REMOVED;
}
function removedRows(items) {
  if (!items.length) return '<tr><td colspan="4">这天没有移走的。</td></tr>';
  return items.map((r) => '<tr><td><b>' + r.symbol + "</b><br>" + (r.name || "") + "</td><td>" +
    (r.prev_close == null ? "—" : r.prev_close.toFixed(2)) + " → " + (r.close == null ? "—" : r.close.toFixed(2)) +
    "</td><td>" + (r.pct == null ? "—" : pctSpan(r.pct)) + "</td><td>" + r.reason +
    (r.reason === "涨离支撑区" && r.distance != null ? "（距离 " + fmtPct(r.distance) + "）" : "") + "</td></tr>").join("");
}
async function renderRemoved() {
  try {
    const hist = await loadRemoved();
    const keys = Object.keys(hist).sort();
    const key = keys[keys.length - 1];
    if (!key) { $("removedMeta").textContent = "还没有移走记录。"; return; }
    const e = hist[key];
    $("removedMeta").innerHTML = "A股 <b>" + key + "</b> 从完好支撑名单移走 <b>" + e.removed.length + "</b> 只（跟 " + e.prev_date + " 名单比）";
    $("removedRows").innerHTML = removedRows(e.removed);
    try {
      const histUs = await loadRemoved(true);
      const keysUs = Object.keys(histUs).sort();
      const keyUs = keysUs[keysUs.length - 1];
      if (keyUs) {
        $("removedUsMeta").innerHTML = "美股 <b>" + keyUs + "</b> 从完好支撑名单移走 <b>" + histUs[keyUs].removed.length + "</b> 只（跟 " + histUs[keyUs].prev_date + " 名单比）";
        $("removedUsRows").innerHTML = removedRows(histUs[keyUs].removed);
      } else { $("removedUsMeta").textContent = "美股移走记录从今晚刷新起开始记。"; }
    } catch (err) { $("removedUsMeta").textContent = "美股移走记录从今晚刷新起开始记。"; }
  } catch (err) {
    $("removedMeta").textContent = "移走名单取不到：" + err.message;
  }
}
async function renderHistoryRemoved(snapshotDate, us) {
  const title = $("historyRemovedTitle"), body = $("historyRemovedRows");
  if (!title || !body) return;
  try {
    const hist = await loadRemoved(us);
    const e = snapshotDate ? hist[snapshotDate] : null;
    if (!e) { title.textContent = "这天移走（无记录）"; body.innerHTML = ""; return; }
    title.textContent = "这天从完好支撑移走（" + e.removed.length + " 只）";
    body.innerHTML = removedRows(e.removed);
  } catch (err) { title.textContent = ""; body.innerHTML = ""; }
}
