import { createItemId } from "./item-ids.mjs";
import { appearanceDefaults, displayContrast, isDisplayColor } from "./display-options.mjs";
import { timelineDefaults, timelineSources, timelineViews, timelineFonts, timelineAppearanceDefaults, timelineAppearanceFields, timelineColorFields, resolveTimeline } from "./timeline-options.mjs";

const escapeHtml = (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const sansStack = '"Noto Sans SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei", "Hiragino Sans GB", "Segoe UI", Arial, sans-serif';
const fontStacks = { inherit: sansStack, sans: sansStack, serif: '"Noto Serif SC", "Source Han Serif SC", "Songti SC", SimSun, Georgia, serif', mono: `"Cascadia Mono", "SFMono-Regular", Consolas, "Liberation Mono", monospace, ${sansStack}` };
const defaultSeries = { education: "#21646b", projects: "#435e8b", experiences: "#94552f", awards: "#76519b", talks: "#6b652c", notes: "#246881", outsideResearch: "#8c4f67", custom: "#52676a" };
const darkSeries = { education: "#98d6d0", projects: "#b0c8ec", experiences: "#e8bb98", awards: "#d2b8e8", talks: "#d4ce98", notes: "#9ecfe2", outsideResearch: "#e1b3c9", custom: "#c3d1cf" };
const autoSources = Object.fromEntries(Object.entries(timelineSources).filter(([key]) => key !== "custom"));
const choose = (choices, value) => Object.entries(choices).map(([key, label]) => `<option value="${escapeHtml(key)}"${value === key ? " selected" : ""}>${escapeHtml(label)}</option>`).join("");

export function createTimelineEditor({ getContent, getSiteUrl, onDirty, onMessage }) {
  let host;
  let previewTheme = "light";
  let previewView;
  let previewSource = "all";
  let sourceFilter = "all";
  const settings = () => ({ ...structuredClone(timelineDefaults), ...getContent().website?.timeline });
  function editable() {
    const website = getContent().website ||= {};
    website.timeline ||= {};
    return website.timeline;
  }
  const valueOf = (input) => input.type === "checkbox" ? input.checked : input.type === "number" ? (input.value === "" ? undefined : Number(input.value)) : input.value;
  const field = (name, label, value, { type = "text", help = "", attrs = "", wide = false, scope = "setting" } = {}) => `<label class="field${wide ? " field--wide" : ""}"><span>${escapeHtml(label)}</span><input type="${type}" data-timeline-${scope}="${name}" value="${escapeHtml(value ?? "")}" ${attrs}>${help ? `<span class="field-help">${escapeHtml(help)}</span>` : ""}</label>`;
  const toggle = (name, label, checked, scope = "setting") => `<label class="toggle"><input type="checkbox" data-timeline-${scope}="${name}"${checked ? " checked" : ""}>${escapeHtml(label)}</label>`;
  const select = (name, label, value, options, scope = "setting") => `<label class="field"><span>${escapeHtml(label)}</span><select data-timeline-${scope}="${name}">${choose(options, value)}</select></label>`;

  function sourceRows() {
    const content = getContent();
    return Object.entries(autoSources).filter(([key]) => sourceFilter === "all" || sourceFilter === key).map(([key, label]) => {
      const items = content[key] || [];
      if (!items.length) return "";
      return `<details class="timeline-source-group"${sourceFilter !== "all" ? " open" : ""}><summary>${escapeHtml(label)} · ${items.length} 条</summary>${items.map(item => {
        const t = item.timeline || {};
        const inclusion = t.included === undefined ? "auto" : t.included ? "yes" : "no";
        return `<article class="timeline-item-editor" data-timeline-source-section="${key}" data-timeline-source-id="${escapeHtml(item.id)}">
          <div class="timeline-item-heading"><div><h3>${escapeHtml(item.title)}</h3><p class="field-help">${item.published ? "已选择公开" : "本地草稿，不进入公开时间轴"}${item.archived ? " · 已归档" : ""} · 原时间：${escapeHtml(item.period || item.date || "尚未填写")}</p></div><button class="button button--quiet" type="button" data-timeline-reset-source>恢复自动设置</button></div>
          <div class="form-grid">${select("included", "时间轴纳入方式", inclusion, { auto: "跟随时间轴的来源与精选设置", yes: "单独选入时间轴", no: "不进入时间轴" }, "source")}${select("kind", "图形类型", t.kind || "auto", { auto: "自动识别区间或事件", interval: "持续经历（甘特条带）", milestone: "单个事件（里程碑）" }, "source")}
          ${field("start", "开始／事件时间", t.start, { scope: "source", help: "留空沿用原时间；支持 2026、2026-12、2026-12-13。" })}${field("end", "结束时间", t.end, { scope: "source", help: "里程碑无需填写。留空可沿用原结束时间。" })}
          ${select("ongoing", "进行中状态", t.ongoing === undefined ? "auto" : t.ongoing ? "yes" : "no", {auto:"跟随原时间",yes:"进行中",no:"已结束／固定日期"}, "source")}${select("expected", "预计状态", t.expected === undefined ? "auto" : t.expected ? "yes" : "no", {auto:"跟随原时间",yes:"预计／计划",no:"确认时间"}, "source")}</div>
        </article>`;
      }).join("")}</details>`;
    }).join("") || '<p class="field-help">这个来源暂时没有条目。可以先在原栏目添加，或在下方手工添加事件。</p>';
  }

  function manualRows() {
    return (settings().manual || []).map(item => `<article class="timeline-item-editor" data-timeline-manual-id="${escapeHtml(item.id)}">
      <div class="timeline-item-heading"><h3>${escapeHtml(item.title || "未命名事件")}</h3><button class="button button--quiet" type="button" data-timeline-remove-manual>删除此事件</button></div>
      <div class="form-grid">${field("title", "事件标题", item.title, { scope: "manual", wide: true })}${select("kind", "图形类型", item.kind || "milestone", { milestone: "里程碑", interval: "持续经历" }, "manual")}${select("section", "所属栏目／类别", item.section || "custom", { custom: "独立手工事件", ...timelineSources }, "manual")}
      ${field("start", "开始／事件时间", item.start, { scope: "manual", help: "支持年份、年月或完整日期；公开前请填写。" })}${field("end", "结束时间", item.end, { scope: "manual", help: "持续经历需填结束时间，或勾选进行中。" })}
      ${toggle("ongoing", "进行中", item.ongoing, "manual")}${toggle("expected", "预计／计划", item.expected, "manual")}
      <label class="field field--wide"><span>简短摘要（可留空）</span><textarea data-timeline-manual="summary">${escapeHtml(item.summary)}</textarea></label>
      ${field("url", "详情网址（可留空）", item.url, { scope: "manual", wide: true, help: "可填写已有公开页面或外部网页、外部 PDF 地址。站内 PDF 请先在原栏目上传，再引用对应页面。" })}
      ${toggle("published", "公开发布此事件", item.published, "manual")}${toggle("archived", "已归档", item.archived, "manual")}</div>
    </article>`).join("") || '<p class="field-help">暂无手工事件。自动同步已有内容之外，也可以单独记录入学、阶段成果或其他里程碑。</p>';
  }

  function effectivePalette(theme) {
    const website = getContent().website?.appearance?.[theme] || {};
    const base = { ...appearanceDefaults[theme], ...website, heading: website.heading || website.text || appearanceDefaults[theme].heading };
    return { ...(theme === "dark" ? darkSeries : defaultSeries), ...base, line: theme === "dark" ? "#bdc1c4" : "#f2f3f3", ...settings().appearance?.[theme] };
  }

  function appearancePanel() {
    const appearance = settings().appearance || {};
    return `<details class="timeline-settings-detail"><summary>字体、字号、颜色与图形尺寸</summary>
      <p class="field-help">只调整时间轴。未设置的文字颜色跟随网站配色；字体可跟随网站或使用本机预设，不需要下载网络字体。</p>
      <div class="form-grid">${select("fontFamily", "时间轴字体", appearance.fontFamily || timelineAppearanceDefaults.fontFamily || "inherit", timelineFonts, "appearance")}
      ${Object.entries(timelineAppearanceFields).map(([key, definition]) => field(key, `${definition.label}（像素）`, appearance[key] ?? timelineAppearanceDefaults[key], { type: "number", scope: "appearance", attrs: `min="${definition.min}" max="${definition.max}" step="1"` })).join("")}</div>
      ${["light", "dark"].map(theme => `<details class="timeline-palette" data-timeline-palette="${theme}"><summary>${theme === "light" ? "浅色主题" : "深色主题"}颜色</summary><div class="timeline-color-grid">${Object.entries(timelineColorFields).map(([key, label]) => {
        const override = appearance[theme]?.[key] || "";
        const color = effectivePalette(theme)[key] || "#52676a";
        return `<div class="timeline-color-field"><span>${escapeHtml(label)}</span><input type="color" aria-label="${theme === "light" ? "浅色" : "深色"}${escapeHtml(label)}选色" data-timeline-color-picker="${key}" value="${isDisplayColor(color) ? color : "#52676a"}"><input type="text" data-timeline-color="${key}" value="${escapeHtml(override)}" placeholder="跟随默认" aria-label="${theme === "light" ? "浅色" : "深色"}${escapeHtml(label)}颜色值" maxlength="7"><button class="button button--quiet" type="button" data-timeline-reset-color="${key}" aria-label="${theme === "light" ? "浅色" : "深色"}${escapeHtml(label)}恢复默认">默认</button></div>`;
      }).join("")}</div></details>`).join("")}
      <button class="button button--secondary" type="button" data-timeline-reset-appearance>恢复全部默认外观</button></details>`;
  }

  function render(target) {
    host = target;
    const config = settings();
    host.innerHTML = `<div class="section-heading"><div><h1>时间轴与可视化</h1><p>从原栏目自动选取经历和成果，也可以手工添加事件、修正时间。保存草稿并发布后，首页按这里的设置展示。</p></div></div>
      <section class="settings-card"><h2>整体显示</h2>${toggle("visible", "在首页整体显示时间轴", config.visible)}<p class="field-help">这是时间轴独立的总开关。关闭后整块隐藏，来源选择、手工事件、日期修正和外观设置保留；不会改动原栏目与简历。</p>
      <div class="form-grid">${field("title", "模块标题", config.title)}${select("view", "默认展示方式", config.view, timelineViews)}${select("position", "首页位置", config.position, { before: "个人介绍之后、栏目模块之前", after: "栏目模块之后" })}${select("order", "事件排序", config.order, { desc: "最近的在前", asc: "较早的在前" })}
      <label class="field field--wide"><span>模块说明（可留空）</span><textarea data-timeline-setting="description">${escapeHtml(config.description || "")}</textarea></label>
      ${toggle("allowViewSwitch", "允许访客切换展示方式", config.allowViewSwitch)}${toggle("allowFilter", "允许访客按来源筛选", config.allowFilter)}${toggle("showSummary", "显示事件摘要", config.showSummary)}
      ${field("ganttLimit", "甘特经历数量", config.ganttLimit, { type: "number", attrs: 'min="1" max="30"' })}${field("milestoneLimit", "里程碑数量", config.milestoneLimit, { type: "number", attrs: 'min="1" max="30"' })}
      ${field("rangeStart", "图表范围开始（可留空）", config.rangeStart, { help: "留空根据事件计算；支持年份、年月或完整日期。" })}${field("rangeEnd", "图表范围结束（可留空）", config.rangeEnd, { help: "图表裁剪范围不会改变条目的原始日期。" })}${field("calendarYear", "活动日历默认年份（可留空）", config.calendarYear, { type: "number", attrs: 'min="1" max="9999"', help: "留空选择最近有精确日期的年份。日历不猜测缺失的月或日。" })}</div></section>
      <section class="settings-card"><h2>自动同步来源</h2><div class="settings-toggles">${Object.entries(autoSources).map(([key,label]) => `<label class="toggle"><input type="checkbox" data-timeline-source-toggle="${key}"${config.sources.includes(key) ? " checked" : ""}>${escapeHtml(label)}</label>`).join("")}</div>
      <div class="form-grid">${select("selection", "默认选取范围", config.selection, { featured: "已公开且选中“在首页展示”的条目", published: "全部公开条目" })}${toggle("includeArchived", "时间轴也纳入已归档条目", config.includeArchived)}</div><p class="field-help">时间轴的来源选择独立于首页普通栏目模块。单条仍可设为选入或排除；未公开内容不参与。荣誉全站总开关关闭时，关联奖项不会进入时间轴。</p></section>
      <section class="settings-card"><h2>逐条选择与时间修正</h2><p class="field-help">这里的修正只用于时间轴，原栏目中填写的日期和简历时间保留。自动解析不了的时间会在预览中提示，不会生成猜测日期。</p><label class="field"><span>筛选待调整的栏目</span><select data-timeline-editor-filter>${choose({ all: "全部栏目", ...autoSources }, sourceFilter)}</select></label><div data-timeline-source-rows>${sourceRows()}</div></section>
      <section class="settings-card"><div class="timeline-item-heading"><h2>手工事件与经历</h2><button class="button button--primary" type="button" data-timeline-add-manual>新增手工事件</button></div><div data-timeline-manual-rows>${manualRows()}</div></section>
      <section class="settings-card">${appearancePanel()}</section>
      <section class="settings-card"><div class="timeline-item-heading"><h2>展示预览</h2><button class="button button--secondary" type="button" data-timeline-preview-theme>${previewTheme === "light" ? "预览深色" : "预览浅色"}</button></div><div data-timeline-preview aria-live="polite"></div></section>`;
    updatePreview();
  }

  function updatePreview() {
    const target = host?.querySelector("[data-timeline-preview]");
    if (!target) return;
    const config = settings();
    let resolved;
    try { resolved = resolveTimeline(getContent()); }
    catch (error) { target.innerHTML = `<p class="field-help">${escapeHtml(error.message)}</p>`; return; }
    const palette = effectivePalette(previewTheme);
    const appearance = { ...timelineAppearanceDefaults, ...config.appearance };
    const color = key => isDisplayColor(palette[key]) ? palette[key] : "#52676a";
    const css = [`--tmp-font:${fontStacks[appearance.fontFamily] || "inherit"}`, ...Object.entries(timelineAppearanceFields).map(([key, {min, max}]) => `--tmp-${key}:${Number.isFinite(appearance[key]) ? Math.min(max, Math.max(min, appearance[key])) : timelineAppearanceDefaults[key]}px`), ...["text","heading","muted","link","background","line"].map(key=>`--tmp-${key}:${color(key)}`)].join(";");
    const hasIntervals = resolved.intervals.length > 0;
    const hasMilestones = resolved.milestones.length > 0;
    const hasCalendar = resolved.calendarEvents.length > 0 || Boolean(config.calendarYear);
    const availableViews = Object.fromEntries(Object.entries(timelineViews).filter(([key]) => key === "combined" ? hasIntervals && hasMilestones : key === "gantt" ? hasIntervals : key === "timeline" ? hasMilestones : hasCalendar));
    let initialView = config.view;
    if (!Object.hasOwn(availableViews, initialView)) initialView = "combined";
    if (initialView === "combined" && !hasIntervals) initialView = hasMilestones ? "timeline" : "calendar";
    else if (initialView === "combined" && !hasMilestones) initialView = "gantt";
    const canSwitch = config.allowViewSwitch && [hasIntervals, hasMilestones, hasCalendar].filter(Boolean).length > 1;
    if (!canSwitch || !Object.hasOwn(availableViews, previewView)) previewView = undefined;
    const selectedView = previewView || initialView;
    const filterNodes = canSwitch ? [...resolved.intervals, ...resolved.milestones, ...resolved.calendarEvents] : initialView === "calendar" ? resolved.calendarEvents : initialView === "gantt" ? resolved.intervals : initialView === "timeline" ? resolved.milestones : [...resolved.intervals, ...resolved.milestones];
    const filterSources = (resolved.sources || []).filter(source => filterNodes.some(node => node.section === source.key));
    const canFilter = config.allowFilter && filterSources.length > 1;
    if (!canFilter || !filterSources.some(source => source.key === previewSource)) previewSource = "all";
    const selected = entries => (entries || []).filter(node => previewSource === "all" || node.section === previewSource);
    const itemTitle = node => {
      let url = "";
      try {
        const resolvedUrl = new URL(node.url, getSiteUrl?.() || getContent().meta?.siteUrl || "https://lytcnaorevision2018.github.io/");
        if (node.url && ["http:", "https:"].includes(resolvedUrl.protocol)) url = resolvedUrl.href;
      } catch {}
      return url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" title="在公开网站打开；本地修改发布后生效">${escapeHtml(node.title)}</a>` : escapeHtml(node.title);
    };
    const intervals = selected(resolved.intervals);
    const milestones = selected(resolved.milestones);
    const years = resolved.calendarYears || [];
    const calendarYear = config.calendarYear || years.at(-1);
    const calendarEvents = selected(resolved.calendarEvents).filter(node => !calendarYear || node.date.startsWith(String(calendarYear).padStart(4, "0")));
    const intervalHtml = intervals.length ? intervals.map(node => `<div class="timeline-preview-interval" style="--tmp-kind:${color(node.section)}"><div><strong>${itemTitle(node)}</strong><small>${escapeHtml(node.periodLabel)}</small>${config.showSummary && node.summary ? `<p>${escapeHtml(node.summary)}</p>` : ""}</div><div class="timeline-preview-track"><span style="left:${Number(node.left) || 0}%;width:${Math.max(0.8,Number(node.width) || 0)}%"></span></div></div>`).join("") : '<p class="timeline-preview-empty">当前没有符合条件的持续经历。</p>';
    const milestoneHtml = milestones.length ? `<ol class="timeline-preview-events">${milestones.map(node => `<li style="--tmp-kind:${color(node.section)}"><time>${escapeHtml(node.startLabel)}${node.expected ? "（预计）" : ""}</time><div><small>${escapeHtml(node.sectionLabel)}</small><strong>${itemTitle(node)}</strong>${config.showSummary && node.summary ? `<p>${escapeHtml(node.summary)}</p>` : ""}</div></li>`).join("")}</ol>` : '<p class="timeline-preview-empty">当前没有符合条件的里程碑。</p>';
    const lowContrast = ["text","heading","muted","link"].filter(key => isDisplayColor(palette[key]) && isDisplayColor(palette.background) && displayContrast(palette[key],palette.background) < 4.5).map(key=>timelineColorFields[key]);
    target.innerHTML = `<p class="field-help">${config.visible ? "首页时间轴已启用" : "首页时间轴已整体关闭；下方仍可预览已保留的设置"} · ${resolved.entries?.length || 0} 条符合条件。</p>${lowContrast.length ? `<p class="timeline-editor-warning">当前预览的${escapeHtml(lowContrast.join("、"))}与背景对比度偏低，可调整颜色以便阅读。</p>` : ""}
      <div class="timeline-manager-preview" style="${escapeHtml(css)}"><h3>${escapeHtml(config.title || timelineDefaults.title)}</h3>${config.description ? `<p>${escapeHtml(config.description)}</p>` : ""}
      <div class="timeline-preview-actions">${canSwitch ? Object.entries(availableViews).map(([key,label]) => `<button class="button button--quiet" type="button" data-timeline-preview-view="${key}" aria-pressed="${selectedView === key}">${escapeHtml(label)}</button>`).join("") : ""}${canFilter ? `<label>来源 <select data-timeline-preview-source>${choose({all:"全部来源",...Object.fromEntries(filterSources.map(source=>[source.key,source.label]))},previewSource)}</select></label>` : ""}</div>
      ${selectedView === "gantt" || selectedView === "combined" ? `<h4>经历一览</h4><div class="timeline-preview-range">${escapeHtml(resolved.range?.startLabel || "")} — ${escapeHtml(resolved.range?.endLabel || "")}</div>${intervalHtml}` : ""}
      ${selectedView === "timeline" || selectedView === "combined" ? `<h4>精选里程碑</h4>${milestoneHtml}` : ""}
      ${selectedView === "calendar" ? `<h4>活动日历 · ${calendarYear || "尚无精确日期"}</h4><p>只统计精确到日的事件；完整页面提供按年查看的日历方格。</p>${calendarEvents.length ? `<ul>${calendarEvents.map(node=>{ const detail = resolved.entries.find(entry=>entry.key===node.key); return `<li>${escapeHtml(node.date)}${detail?.expected ? "（预计）" : ""} · ${itemTitle(node)}${config.showSummary && detail?.summary ? `<p>${escapeHtml(detail.summary)}</p>` : ""}</li>`; }).join("")}</ul>` : '<p class="timeline-preview-empty">这个年份暂无精确到日的事件。</p>'}` : ""}</div>
      <p class="field-help">预览使用本地设置；标题链接在公开网站打开，新增页面与修改需发布后才会生效。</p>${(resolved.issues || []).length ? `<details class="timeline-editor-issues" open><summary>待补充或未纳入的记录（${resolved.issues.length}）</summary><ul>${resolved.issues.map(issue=>`<li>${escapeHtml(issue.title || issue.id)}：${escapeHtml(issue.reason)}</li>`).join("")}</ul></details>` : ""}`;
  }

  function handleInput(event) {
    const input = event.target;
    let handled = true;
    if (input.dataset.timelineSetting) {
      const key = input.dataset.timelineSetting;
      const value = valueOf(input);
      if (value === undefined) delete editable()[key]; else editable()[key] = value;
      if (key === "view") previewView = undefined;
    } else if (input.dataset.timelineSourceToggle) {
      const sources = new Set(settings().sources);
      if (input.checked) sources.add(input.dataset.timelineSourceToggle); else sources.delete(input.dataset.timelineSourceToggle);
      editable().sources = [...sources];
    } else if (input.dataset.timelineSource) {
      const row = input.closest("[data-timeline-source-id]");
      const item = getContent()[row.dataset.timelineSourceSection].find(item=>item.id === row.dataset.timelineSourceId);
      const timeline = item.timeline ||= {};
      const key = input.dataset.timelineSource;
      if (["included","ongoing","expected"].includes(key)) { if (input.value === "auto") delete timeline[key]; else timeline[key] = input.value === "yes"; }
      else timeline[key] = valueOf(input);
    } else if (input.dataset.timelineManual) {
      const id = input.closest("[data-timeline-manual-id]").dataset.timelineManualId;
      const item = (editable().manual || []).find(item => item.id === id);
      item[input.dataset.timelineManual] = valueOf(input);
      if (input.dataset.timelineManual === "title") input.closest("article").querySelector("h3").textContent = input.value || "未命名事件";
    } else if (input.dataset.timelineAppearance) {
      const key = input.dataset.timelineAppearance;
      const appearance = editable().appearance ||= {};
      const value = valueOf(input);
      if (value === undefined) delete appearance[key]; else appearance[key] = value;
    } else if (input.dataset.timelineColor || input.dataset.timelineColorPicker) {
      const theme = input.closest("[data-timeline-palette]").dataset.timelinePalette;
      const key = input.dataset.timelineColor || input.dataset.timelineColorPicker;
      const appearance = editable().appearance ||= {};
      const palette = appearance[theme] ||= {};
      const value = input.value.trim();
      if (value) palette[key] = value; else delete palette[key];
      const row = input.closest(".timeline-color-field");
      const textInput = row.querySelector('[data-timeline-color]');
      if (input.dataset.timelineColorPicker) textInput.value = value;
      else if (isDisplayColor(value)) row.querySelector('[type="color"]').value = value;
      else if (!value) row.querySelector('[type="color"]').value = effectivePalette(theme)[key] || "#52676a";
      textInput.setAttribute("aria-invalid",String(Boolean(value && !isDisplayColor(value))));
    } else handled = false;
    if (handled) { delete editable().rendered; onDirty(); updatePreview(); }
    return handled;
  }

  function handleChange(event) {
    const input = event.target;
    if (input.hasAttribute("data-timeline-editor-filter")) {
      sourceFilter = input.value;
      host.querySelector("[data-timeline-source-rows]").innerHTML = sourceRows();
      return true;
    }
    if (input.hasAttribute("data-timeline-preview-source")) {
      const focused = host.ownerDocument.activeElement === input;
      previewSource = input.value; updatePreview();
      if (focused) host.querySelector("[data-timeline-preview-source]")?.focus({ preventScroll: true });
      return true;
    }
    return false;
  }

  function handleClick(event) {
    const button = event.target.closest("button");
    if (!button) return false;
    if (button.hasAttribute("data-timeline-add-manual")) {
      (editable().manual ||= []).push({id:createItemId("timeline"),title:"新里程碑",kind:"milestone",section:"custom",start:"",end:"",summary:"",url:"",published:false,archived:false,ongoing:false,expected:false});
      host.querySelector("[data-timeline-manual-rows]").innerHTML = manualRows();
      host.querySelector('[data-timeline-manual-id]:last-child input')?.focus();
    } else if (button.hasAttribute("data-timeline-remove-manual")) {
      const id = button.closest("[data-timeline-manual-id]").dataset.timelineManualId;
      editable().manual = (editable().manual || []).filter(item=>item.id!==id);
      host.querySelector("[data-timeline-manual-rows]").innerHTML = manualRows();
    } else if (button.hasAttribute("data-timeline-reset-source")) {
      const row = button.closest("[data-timeline-source-id]");
      delete getContent()[row.dataset.timelineSourceSection].find(item=>item.id===row.dataset.timelineSourceId).timeline;
      host.querySelector("[data-timeline-source-rows]").innerHTML = sourceRows();
    } else if (button.hasAttribute("data-timeline-reset-appearance")) {
      delete editable().appearance; delete editable().rendered; onDirty(); render(host); onMessage("时间轴外观已恢复默认，事件和日期设置保留。"); return true;
    } else if (button.hasAttribute("data-timeline-reset-color")) {
      const theme = button.closest("[data-timeline-palette]").dataset.timelinePalette;
      const key = button.dataset.timelineResetColor;
      const palette = editable().appearance?.[theme];
      if (palette) delete palette[key];
      const row = button.closest(".timeline-color-field");
      row.querySelector('[data-timeline-color]').value = "";
      row.querySelector('[data-timeline-color]').removeAttribute("aria-invalid");
      row.querySelector('[type="color"]').value = effectivePalette(theme)[key] || "#52676a";
    } else if (button.dataset.timelinePreviewView) {
      const focused = host.ownerDocument.activeElement === button;
      previewView = button.dataset.timelinePreviewView; updatePreview();
      if (focused) host.querySelector('[data-timeline-preview-view][aria-pressed="true"]')?.focus({ preventScroll: true });
      return true;
    } else if (button.hasAttribute("data-timeline-preview-theme")) {
      previewTheme = previewTheme === "light" ? "dark" : "light";
      button.textContent = previewTheme === "light" ? "预览深色" : "预览浅色";
      updatePreview(); return true;
    } else return false;
    delete editable().rendered; onDirty(); updatePreview(); return true;
  }
  return { render, handleInput, handleClick, handleChange };
}
