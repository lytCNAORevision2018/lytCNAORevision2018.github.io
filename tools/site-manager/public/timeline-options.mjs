import { isDisplayColor, isPageSlug } from "./display-options.mjs";

export const timelineSources = Object.freeze({
  education: "教育经历",
  projects: "项目与科研",
  experiences: "实习与实践",
  awards: "荣誉与奖项",
  talks: "分享与讲座",
  notes: "笔记与习题",
  outsideResearch: "科研学习以外",
});

const sourceKeys = Object.keys(timelineSources);
const sectionLabels = Object.freeze({ ...timelineSources, custom: "手动事件" });
export const timelineDefaults = Object.freeze({
  visible: false,
  title: "经历与进展",
  description: "",
  view: "combined",
  // Kept for compatibility with saved drafts; the public page uses its configured view.
  allowViewSwitch: false,
  allowFilter: true,
  position: "before",
  sources: Object.freeze(sourceKeys.filter((key) => key !== "awards")),
  selection: "featured",
  includeArchived: false,
  showSummary: true,
  order: "desc",
  ganttLimit: 6,
  milestoneLimit: 5,
  manual: Object.freeze([]),
});

export const timelineViews = Object.freeze({ combined: "甘特图＋里程碑", gantt: "甘特图", timeline: "里程碑", calendar: "活动日历" });
export const timelineFonts = Object.freeze({ inherit: "沿用网站字体", sans: "无衬线", serif: "衬线", mono: "等宽" });
export const timelineAppearanceDefaults = Object.freeze({ fontFamily: "inherit", titleSize: 24, bodySize: 16, metaSize: 14, rowHeight: 50, nodeSize: 10, lineWidth: 2 });
export const timelineAppearanceFields = Object.freeze({
  titleSize: { label: "标题字号", min: 18, max: 40 },
  bodySize: { label: "正文字号", min: 12, max: 24 },
  metaSize: { label: "日期与说明字号", min: 12, max: 22 },
  rowHeight: { label: "甘特图行高", min: 32, max: 88 },
  nodeSize: { label: "里程碑节点大小", min: 6, max: 16 },
  lineWidth: { label: "线条粗细", min: 1, max: 4 },
});
export const timelineColorFields = Object.freeze({ text: "正文", heading: "标题", muted: "日期与说明", link: "链接", background: "背景", line: "线条", ...sectionLabels });
const records = (value) => Array.isArray(value) ? value : [];
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const clean = (value) => typeof value === "string" ? value.trim() : "";
const pad = (value, size = 2) => String(value).padStart(size, "0");
const dayMs = 86_400_000;
const idPattern = /^[a-z0-9][a-z0-9-]{0,63}$/;
const leapYear = (year) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
const monthDays = (year, month) => month === 2 ? (leapYear(year) ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;

function dayNumber(year, month, day) {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date.valueOf() / dayMs;
}

function displayDate(year, month, day) {
  return `${year}年${month === null ? "" : `${month}月`}${day === null ? "" : `${day}日`}`;
}

/** Date bounds describe the actual precision; they are not invented event dates. */
export function parseTimelineDate(value) {
  const raw = clean(value).normalize("NFKC");
  if (!raw) return null;
  const parts = raw.match(/^(\d{4})(?:([-./])(\d{1,2})(?:\2(\d{1,2}))?)?$/)
    || raw.match(/^(\d{4})\s*(年)\s*(?:(\d{1,2})\s*月\s*(?:(\d{1,2})\s*[日号])?)?$/);
  if (!parts) return null;
  const [, yearText, , monthText, dayText] = parts;
  const year = Number(yearText);
  const month = monthText === undefined ? null : Number(monthText);
  const day = dayText === undefined ? null : Number(dayText);
  if (year < 1 || (month !== null && (month < 1 || month > 12)) || (day !== null && (day < 1 || day > monthDays(year, month)))) return null;
  const isoYear = pad(year, 4);
  const isoMonth = month === null ? "" : `-${pad(month)}`;
  const isoDay = day === null ? "" : `-${pad(day)}`;
  return {
    iso: isoYear + isoMonth + isoDay,
    precision: day !== null ? "day" : month !== null ? "month" : "year",
    label: displayDate(year, month, day),
    lower: dayNumber(year, month ?? 1, day ?? 1),
    upper: dayNumber(year, month ?? 12, day ?? monthDays(year, month ?? 12)),
  };
}

function parseInputDate(value) {
  return typeof value === "string" && /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(value.trim()) ? parseTimelineDate(value) : null;
}

function markedDate(raw) {
  const expected = /^(?:预计|计划)\s*[:：]?\s*|\s*(?:\(\s*(?:预计|计划)\s*\)|(?:预计|计划))$/u;
  return { date: parseTimelineDate(raw.replace(expected, "").trim()), expected: expected.test(raw) };
}

/** Recognize complete dates and closed or explicitly ongoing ranges in legacy text. */
export function parseTimelinePeriod(value) {
  const raw = clean(value).normalize("NFKC");
  const single = markedDate(raw);
  if (single.date) return { start: single.date, end: null, ongoing: false, expected: single.expected, startExpected: single.expected, endExpected: false };
  const choices = [];
  for (const separator of raw.matchAll(/[~–—−至到-]/gu)) {
    const before = markedDate(raw.slice(0, separator.index).trim());
    if (!before.date) continue;
    const tail = raw.slice(separator.index + 1).replace(/^[–—−-]+/u, "").trim();
    if (/^(?:今|至今|现在|目前|进行中|迄今|present|ongoing)$/iu.test(tail)) {
      choices.push({ start: before.date, end: null, ongoing: true, expected: before.expected, startExpected: before.expected, endExpected: false });
      continue;
    }
    const after = markedDate(tail);
    if (after.date) choices.push({ start: before.date, end: after.date, ongoing: false, expected: before.expected || after.expected, startExpected: before.expected, endExpected: after.expected });
  }
  if (choices.length !== 1) return null;
  return choices[0];
}

function safeTimelineUrl(value) {
  const raw = clean(value);
  if (!raw || /[\s\\\u0000-\u001f\u007f]/u.test(raw) || raw.startsWith("//")) return "";
  const relative = raw.startsWith("/");
  if (!relative && !/^https?:\/\//i.test(raw)) return "";
  try {
    const url = new URL(raw, "https://timeline.invalid/");
    const decoded = decodeURIComponent(raw.split(/[?#]/u)[0]);
    if (!/^https?:$/u.test(url.protocol) || url.username || url.password || decoded.includes("\\") || decoded.split("/").includes("..")) return "";
    return raw;
  } catch { return ""; }
}

const siteHostname = "lytcnaorevision2018.github.io";
const siteOrigin = `https://${siteHostname}/`;
const awardPathPattern = /^\/(?:awards|honors-awards)(?:\/|\.html$|$)/iu;
function siteLocalPath(raw, content) {
  try {
    const base = new URL(content?.meta?.siteUrl || siteOrigin);
    const target = new URL(raw, base);
    // Absolute links to the website follow the same rules as root-relative links.
    const host = target.hostname.replace(/\.$/u, "");
    if (host !== base.hostname.replace(/\.$/u, "") && host !== siteHostname) return "";
    let path = decodeURIComponent(target.pathname);
    try { path = decodeURIComponent(path); } catch { /* already decoded */ }
    return path.replace(/\/{2,}/g, "/");
  } catch { return ""; }
}

function isAwardsUrl(raw, content) {
  return awardPathPattern.test(siteLocalPath(raw, content));
}

function controlledLocalAttachment(url, content) {
  if (!url) return false;
  const path = siteLocalPath(url, content);
  if (!path) return false;
  // Check a second decoding pass for escaped paths and the query for PDF download URLs.
  let decodedUrl = url;
  for (let pass = 0; pass < 2; pass += 1) {
    try { decodedUrl = decodeURIComponent(decodedUrl); } catch { break; }
  }
  return /^\/(?:files|images\/talk-documents)(?:\/|$)/i.test(path)
    || /\.pdf(?:$|[/?#&=])/i.test(decodedUrl)
    || /(?:^|[?&#])(?:format|type|download|file|filename)=[^&#]*\bpdf\b/i.test(decodedUrl)
    || /application\/pdf/i.test(decodedUrl);
}

function publicTimelineUrl(raw, content) {
  const url = safeTimelineUrl(raw);
  return url && !controlledLocalAttachment(url, content) ? url : "";
}

function dateConfigErrors(value, prefix, errors, { manual = false } = {}) {
  const { start, end, ongoing, expected, kind } = value;
  const starts = parseInputDate(start);
  const ends = parseInputDate(end);
  const allowedKind = manual ? ["interval", "milestone"] : ["auto", "interval", "milestone"];
  if ((manual || kind !== undefined) && !allowedKind.includes(kind)) errors.push(`${prefix}的时间轴类型不正确`);
  for (const field of ["ongoing", "expected"]) {
    if (value[field] !== undefined && typeof value[field] !== "boolean") errors.push(`${prefix}的${field === "ongoing" ? "进行中" : "预计"}必须是开关值`);
  }
  if ((start !== undefined && start !== "" && !starts) || (manual && value.published === true && !starts)) errors.push(`${prefix}的开始日期必须为有效的 YYYY、YYYY-MM 或 YYYY-MM-DD`);
  if (end !== undefined && end !== "" && !ends) errors.push(`${prefix}的结束日期必须为有效的 YYYY、YYYY-MM 或 YYYY-MM-DD`);
  if (starts && ends && starts.lower > ends.upper) errors.push(`${prefix}的结束日期早于开始日期`);
  if (ongoing === true && ends) errors.push(`${prefix}标为进行中时不能同时填写结束日期`);
  if (kind === "milestone" && (ends || ongoing === true)) errors.push(`${prefix}为单日或单点里程碑，不能填写结束日期或标为进行中`);
  if (manual && value.published === true && kind === "interval" && !ends && ongoing !== true) errors.push(`${prefix}为时间段，请填写结束日期或选择进行中`);
}

function appearanceErrors(value, errors) {
  if (!isObject(value)) { errors.push("首页时间轴外观必须是对象"); return; }
  for (const [field, setting] of Object.entries(value)) {
    if (field === "fontFamily") {
      if (!Object.hasOwn(timelineFonts, setting)) errors.push("首页时间轴字体设置不正确");
    } else if (Object.hasOwn(timelineAppearanceFields, field)) {
      const { label, min, max } = timelineAppearanceFields[field];
      if (!Number.isInteger(setting) || setting < min || setting > max) errors.push(`首页时间轴的${label}必须是 ${min} 至 ${max} 的整数`);
    } else if (field === "light" || field === "dark") {
      if (!isObject(setting)) { errors.push("首页时间轴主题颜色必须是对象"); continue; }
      for (const [key, color] of Object.entries(setting)) {
        if (!Object.hasOwn(timelineColorFields, key)) errors.push(`未知的首页时间轴配色：${key}`);
        else if (!isDisplayColor(color)) errors.push(`首页时间轴的${timelineColorFields[key]}颜色必须是六位十六进制值`);
      }
    } else errors.push(`未知的首页时间轴外观设置：${field}`);
  }
}

export function validateTimeline(content) {
  const errors = [];
  const config = content?.website?.timeline;
  if (config !== undefined) {
    if (!isObject(config)) errors.push("首页时间轴设置必须是对象");
    else {
      const allowed = new Set([...Object.keys(timelineDefaults), "calendarYear", "rangeStart", "rangeEnd", "appearance", "rendered"]);
      for (const key of Object.keys(config)) if (!allowed.has(key)) errors.push(`未知的首页时间轴设置：${key}`);
      for (const key of ["visible", "allowViewSwitch", "allowFilter", "includeArchived", "showSummary"]) {
        if (config[key] !== undefined && typeof config[key] !== "boolean") errors.push(`首页时间轴的 ${key} 必须是开关值`);
      }
      for (const [key, options] of Object.entries({ view: Object.keys(timelineViews), position: ["before", "after"], selection: ["featured", "published"], order: ["desc", "asc"] })) {
        if (config[key] !== undefined && !options.includes(config[key])) errors.push(`首页时间轴的 ${key} 设置不正确`);
      }
      for (const key of ["title", "description"]) {
        if (config[key] !== undefined && (typeof config[key] !== "string" || config[key].length > 12000 || (key === "title" && !clean(config[key])))) errors.push(`首页时间轴的${key === "title" ? "标题" : "说明"}格式不正确`);
      }
      if (config.sources !== undefined && (!Array.isArray(config.sources) || config.sources.some(key => !sourceKeys.includes(key)) || new Set(config.sources).size !== config.sources.length)) errors.push("首页时间轴来源有重复或未知栏目");
      for (const [key, label] of [["ganttLimit", "甘特图"], ["milestoneLimit", "里程碑"]]) {
        if (config[key] !== undefined && (!Number.isInteger(config[key]) || config[key] < 1 || config[key] > 30)) errors.push(`首页时间轴的${label}显示数量必须是 1 至 30 的整数`);
      }
      if (config.calendarYear !== undefined && (!Number.isInteger(config.calendarYear) || config.calendarYear < 1 || config.calendarYear > 9999)) errors.push("首页时间轴的日历年份必须是 1 至 9999 的整数");
      for (const [key, label] of [["rangeStart", "起点"], ["rangeEnd", "终点"]]) {
        if (config[key] !== undefined && config[key] !== "" && !parseInputDate(config[key])) errors.push(`首页时间轴范围${label}必须为有效的 YYYY、YYYY-MM 或 YYYY-MM-DD`);
      }
      if (parseInputDate(config.rangeStart)?.lower > parseInputDate(config.rangeEnd)?.upper) errors.push("首页时间轴范围终点早于起点");
      if (config.appearance !== undefined) appearanceErrors(config.appearance, errors);
      if (config.rendered !== undefined && (!isObject(config.rendered) || config.rendered.version !== 1)) errors.push("首页时间轴的生成结果格式不正确");
      if (config.manual !== undefined && !Array.isArray(config.manual)) errors.push("首页时间轴的手动事件必须是数组");
      const ids = new Set();
      const keys = new Set(["id", "title", "summary", "start", "end", "ongoing", "expected", "kind", "section", "category", "url", "published", "archived"]);
      for (const [index, item] of records(config.manual).entries()) {
        const prefix = `时间轴手动事件第 ${index + 1} 项`;
        if (!isObject(item)) { errors.push(`${prefix}必须是对象`); continue; }
        for (const key of Object.keys(item)) if (!keys.has(key)) errors.push(`${prefix}含有未知设置：${key}`);
        if (typeof item.id !== "string" || !idPattern.test(item.id)) errors.push(`${prefix}的 ID 格式不正确`);
        else if (ids.has(item.id) || (sourceKeys.includes(item.section) && records(content[item.section]).some(source => source?.id === item.id))) errors.push(`${prefix}的 ID 重复`);
        ids.add(item.id);
        if ((item.published === true && !clean(item.title)) || (item.title !== undefined && (typeof item.title !== "string" || item.title.length > 12000))) errors.push(`${prefix}的公开标题不能为空，且最多 12000 字`);
        if (item.summary !== undefined && (typeof item.summary !== "string" || item.summary.length > 12000)) errors.push(`${prefix}的摘要格式不正确`);
        if (item.section !== undefined && !Object.hasOwn(sectionLabels, item.section)) errors.push(`${prefix}的分类不正确`);
        if (item.category !== undefined && (typeof item.category !== "string" || item.category.length > 60)) errors.push(`${prefix}的自定义类别必须是最多 60 个字符的文字`);
        if (item.url !== undefined && (typeof item.url !== "string" || (clean(item.url) && !safeTimelineUrl(item.url)))) errors.push(`${prefix}的链接必须是有效的站内地址或 HTTP(S) 网址`);
        else if (controlledLocalAttachment(clean(item.url), content)) errors.push(`${prefix}的链接请填写公开页面地址；站内 PDF 和讲义需先通过原栏目上传，不允许直接引用 /files/ 或附件文件`);
        if (typeof item.published !== "boolean") errors.push(`${prefix}缺少“公开发布”状态`);
        if (item.archived !== undefined && typeof item.archived !== "boolean") errors.push(`${prefix}的归档状态必须是开关值`);
        dateConfigErrors(item, prefix, errors, { manual: true });
      }
    }
  }
  for (const section of sourceKeys) {
    for (const [index, item] of records(content?.[section]).entries()) {
      const value = item?.timeline;
      if (value === undefined) continue;
      const prefix = `${timelineSources[section]}第 ${index + 1} 项的时间轴设置`;
      if (!isObject(value)) { errors.push(`${prefix}必须是对象`); continue; }
      for (const key of Object.keys(value)) if (!["included", "kind", "start", "end", "ongoing", "expected"].includes(key)) errors.push(`${prefix}含有未知设置：${key}`);
      if (value.included !== undefined && typeof value.included !== "boolean") errors.push(`${prefix}的纳入选择必须是开关值`);
      dateConfigErrors(value, prefix, errors);
    }
  }
  return errors;
}

const routes = { projects: "/projects/", experiences: "/experience/", awards: "/awards/", talks: "/talks/", notes: "/notes/", outsideResearch: "/outside/" };
function itemUrl(section, item, content) {
  if (section === "education") return "";
  if (section === "awards") return routes.awards;
  if (item.readingMode === "external") return publicTimelineUrl(item.links?.[0]?.url, content);
  if (item.readingMode === "summary") return "";
  if (item.readingMode === "page" || clean(item.body) || item.documentPdf || item.documentPages?.length) {
    const slug = item.pageSlug === undefined || item.pageSlug === "" ? item.id : item.pageSlug;
    if (isPageSlug(slug)) return `/reading/${section.toLowerCase()}/${slug}/`;
  }
  return item.archived === true ? "/archived/" : (routes[section] || "");
}

function entryDates(item, manual, asOf) {
  const options = manual ? item : (item.timeline || {});
  const legacy = !manual && (parseTimelinePeriod(item.period) || parseTimelinePeriod(item.date));
  const hasStart = Boolean(clean(options.start));
  const hasEnd = Boolean(clean(options.end));
  const start = hasStart ? parseInputDate(options.start) : legacy?.start;
  const end = hasEnd ? parseInputDate(options.end) : (options.ongoing !== true && options.kind !== "milestone" ? legacy?.end : null);
  const ongoing = options.ongoing ?? (!hasEnd && options.kind !== "milestone" && legacy?.ongoing === true);
  const preferredKind = options.kind || "auto";
  const kind = preferredKind === "auto" ? (end || ongoing ? "interval" : "milestone") : preferredKind;
  if (!start || (hasEnd && !end)) return { reason: "缺少可识别的日期；可手动填写标准日期。" };
  if (kind === "interval" && ongoing && end) return { reason: "进行中条目不能同时填写结束日期。" };
  if (kind === "milestone" && ((hasEnd && end) || ongoing)) return { reason: "里程碑不能填写结束日期或标为进行中。" };
  if (end && start.lower > end.upper) return { reason: "结束日期早于开始日期。" };
  if (kind === "interval" && (!end && !ongoing)) return { reason: "时间段缺少结束日期或进行中状态。" };
  if (ongoing && (!asOf || start.lower > asOf.upper)) return { reason: "进行中条目需要有效的统计日期，且起始日期不能晚于统计日期。" };
  const actualEnd = kind === "interval" ? (end || asOf) : null;
  const expected = options.expected ?? (
    (!hasStart && legacy?.startExpected === true) ||
    (Boolean(actualEnd && !ongoing) && !hasEnd && legacy?.endExpected === true) ||
    Boolean(asOf && (start.lower > asOf.upper || (actualEnd && !ongoing && actualEnd.lower > asOf.upper)))
  );
  return { kind, start, end: actualEnd, ongoing: kind === "interval" && ongoing === true, expected: expected === true };
}

function formatDay(number) {
  return new Date(number * dayMs).toISOString().slice(0, 10);
}

function timelineRange(entries, minimum, maximum) {
  const empty = { start: "", end: "", startLabel: "", endLabel: "", ticks: [] };
  if (!entries.length && !(minimum && maximum)) return empty;
  let start = Infinity;
  let end = -Infinity;
  for (const item of entries) { start = Math.min(start, item.lower); end = Math.max(end, item.upper); }
  start = minimum?.lower ?? start;
  end = maximum?.upper ?? end;
  if (start > end) return empty;
  const span = end - start + 1;
  const precision = span > 370 ? "year" : span > 40 ? "month" : "day";
  const axisLabel = (number) => {
    const iso = formatDay(number);
    return parseTimelineDate(iso.slice(0, precision === "year" ? 4 : precision === "month" ? 7 : 10)).label;
  };
  const ticks = [];
  const labels = new Set();
  // Never duplicate a tick label when the data begin and end in the same period.
  for (let i = 0; i <= 4; i++) {
    const day = start + Math.round((end - start) * i / 4);
    const label = axisLabel(day);
    if (!labels.has(label)) { labels.add(label); ticks.push({ label, position: span === 1 ? 0 : Number(((day - start) * 100 / (span - 1)).toFixed(4)) }); }
  }
  return { start: formatDay(start), end: formatDay(end), startLabel: minimum?.label ?? axisLabel(start), endLabel: maximum?.label ?? axisLabel(end), ticks };
}

export function resolveTimeline(content, { asOf } = {}) {
  const settings = { ...timelineDefaults, ...content?.website?.timeline };
  const asOfDate = parseInputDate(asOf ?? content?.meta?.lastUpdated);
  const awardsVisible = content?.website?.awards?.visible !== false;
  const rangeStart = parseInputDate(settings.rangeStart);
  const rangeEnd = parseInputDate(settings.rangeEnd);
  const enabled = new Set(records(settings.sources));
  const entries = [];
  const issues = [];
  function add(item, section, manual = false) {
    if (item?.published !== true || (item.archived === true && settings.includeArchived !== true)) return;
    if (section === "awards" && !awardsVisible) return;
    const url = manual ? publicTimelineUrl(item.url, content) : itemUrl(section, item, content);
    const hiddenAwardsUrl = !awardsVisible && url && isAwardsUrl(url, content);
    if (manual && hiddenAwardsUrl) return;
    const title = clean(item.title);
    if (!title || typeof item.id !== "string" || !idPattern.test(item.id)) return;
    const dates = entryDates(item, manual, asOfDate);
    if (dates.reason) { issues.push({ section, id: item.id, title, reason: dates.reason }); return; }
    const { kind, start, end, ongoing, expected } = dates;
    const endLabel = ongoing ? "至今" : (end?.label ?? "");
    const customLabel = manual && section === "custom" ? clean(item.category) : "";
    const lower = start.lower;
    const upper = end?.upper ?? start.upper;
    if (upper < (rangeStart?.lower ?? -Infinity) || lower > (rangeEnd?.upper ?? Infinity)) return;
    entries.push({
      key: `${section}:${item.id}`,
      id: item.id,
      section,
      sectionLabel: customLabel || sectionLabels[section],
      title,
      summary: settings.showSummary === false ? "" : clean(item.summary),
      url: hiddenAwardsUrl ? "" : url,
      kind,
      start: start.iso,
      end: end?.iso ?? "",
      startLabel: start.label,
      endLabel,
      periodLabel: `${start.label}${endLabel ? ` — ${endLabel}` : ""}${expected ? "（预计）" : ""}`,
      ongoing,
      expected,
      lower,
      upper,
    });
  }
  for (const section of sourceKeys) {
    if (!enabled.has(section) || (section === "awards" && !awardsVisible)) continue;
    for (const item of records(content?.[section])) {
      if (item?.timeline?.included === false || (settings.selection === "featured" && item?.featured !== true && item?.timeline?.included !== true)) continue;
      add(item, section);
    }
  }
  for (const item of records(settings.manual)) add(item, Object.hasOwn(sectionLabels, item?.section) ? item.section : "custom", true);
  entries.sort((a, b) => ((a.lower - b.lower) || (a.upper - b.upper)) * (settings.order === "asc" ? 1 : -1) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  const intervalLimit = Number.isInteger(settings.ganttLimit) ? settings.ganttLimit : timelineDefaults.ganttLimit;
  const milestoneLimit = Number.isInteger(settings.milestoneLimit) ? settings.milestoneLimit : timelineDefaults.milestoneLimit;
  const range = timelineRange(entries, rangeStart, rangeEnd);
  const axisStart = range.start ? parseInputDate(range.start).lower : 0;
  const axisEnd = range.end ? parseInputDate(range.end).upper : axisStart;
  const axisSize = axisEnd - axisStart + 1;
  const asPercent = (n) => Number((Math.min(Math.max(n, 0), axisSize) * 100 / axisSize).toFixed(4));
  const nodes = entries.map(({ lower, upper, ...node }) => {
    const left = asPercent(lower - axisStart);
    const right = asPercent(upper + 1 - axisStart);
    return { ...node, left, width: Number((right - left).toFixed(4)) };
  });
  const intervals = nodes.filter(node => node.kind === "interval").slice(0, intervalLimit);
  const milestones = nodes.filter(node => node.kind === "milestone").slice(0, milestoneLimit);
  const calendarEvents = nodes.filter(node => node.start.length === 10 && (!rangeStart || parseInputDate(node.start).lower >= rangeStart.lower)).map(({ start: date, key, title, url, section, sectionLabel }) => ({ date, key, title, url, section, sectionLabel }));
  const calendarYears = [...new Set(calendarEvents.map(event => Number(event.date.slice(0, 4))))].sort((a, b) => a - b);
  const counts = new Map();
  for (const node of nodes) counts.set(node.section, (counts.get(node.section) ?? 0) + 1);
  const sources = Object.entries(sectionLabels).filter(([key]) => counts.has(key)).map(([key, label]) => ({ key, label, count: counts.get(key) }));
  return { version: 1, asOf: asOfDate?.iso || "", entries: nodes, intervals, milestones, sources, range, issues, calendarEvents, calendarYears };
}
