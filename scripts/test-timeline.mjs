import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { contentTestFixture } from "./content-test-fixture.mjs";
import { articlePath, hasArticle } from "../tools/site-manager/lib/articles.mjs";
import { toPublishedContent, validateContent } from "../tools/site-manager/lib/content.mjs";
import { parseTimelineDate, parseTimelinePeriod, resolveTimeline, timelineDefaults, timelineSources, validateTimeline } from "../tools/site-manager/public/timeline-options.mjs";

const execFileAsync = promisify(execFile);
const publicationDate = "2026-12-13";
const item = (id, values = {}) => ({ id, title: id, published: true, featured: false, summary: `${id} 摘要`, highlights: [], tags: [], links: [], ...values });
const manualEvent = (id, values = {}) => ({ id, title: id, published: true, start: "2026-02-20", kind: "milestone", ...values });

assert.equal(parseTimelineDate("2024年2月29日").iso, "2024-02-29");
assert.equal(parseTimelineDate(" ２０２４．２．２９ ").iso, "2024-02-29");
assert.equal(parseTimelineDate("2024年").precision, "year");
assert.equal(parseTimelineDate("2024/3").label, "2024年3月");
assert.equal(parseTimelineDate("2000-02-29").upper, parseTimelineDate("2000-02").upper);
for (const invalid of ["2023-02-29", "1900年2月29日", "2024-13", "2024.04.31", "0000", "2024-00-01", "春季 2024", "2024-2.1", "2024-09-02T12:00:00+08:00"]) {
  assert.equal(parseTimelineDate(invalid), null, `${invalid} 不是有效日期`);
}
for (const [value, start, end, ongoing, expected] of [
  ["2026.09 - 2029.06（预计）", "2026-09", "2029-06", false, true],
  ["2022年9月—2026年6月", "2022-09", "2026-06", false, false],
  ["2024-02-29~2025-03-01", "2024-02-29", "2025-03-01", false, false],
  ["2024年9月至今", "2024-09", undefined, true, false],
  ["2022-2025", "2022", "2025", false, false],
  ["预计 2028年", "2028", undefined, false, true],
  ["2025-03-01", "2025-03-01", undefined, false, false],
]) {
  const parsed = parseTimelinePeriod(value);
  assert.deepEqual([parsed.start.iso, parsed.end?.iso, parsed.ongoing, parsed.expected], [start, end, ongoing, expected]);
}
assert.equal(parseTimelinePeriod("2024年9月—6月"), null, "不能从省略年份的日期猜测结束时间");
assert.equal(parseTimelinePeriod("2022.09 - 不确定"), null);

const fixture = contentTestFixture();
fixture.meta.lastUpdated = publicationDate;
fixture.website = { timeline: { visible: false, sources: Object.keys(timelineSources), selection: "featured", includeArchived: false, ganttLimit: 1, milestoneLimit: 3, order: "desc", view: "calendar", calendarYear: 2026, appearance: { fontFamily: "serif", titleSize: 32, bodySize: 15, metaSize: 13, rowHeight: 40, nodeSize: 8, lineWidth: 1, light: { text: "#123456", projects: "#073D58" }, dark: { line: "#184857" } }, manual: [
  manualEvent("manual-private", { title: "不能公开的手工事件", published: false, start: "" }),
  manualEvent("manual-empty-draft", { title: "", published: false, start: "", end: "", kind: "interval" }),
  manualEvent("manual-point", { start: "2024-02-29", section: "education" }),
  manualEvent("manual-award-section", { section: "awards" }),
  manualEvent("manual-award-link", { url: "/awards/#section-awards" }),
  manualEvent("manual-award-absolute", { url: "https://lytcnaorevision2018.github.io/%61wards/" }),
  manualEvent("manual-award-escaped", { url: "/%2561wards/" }),
  manualEvent("manual-archive", { archived: true }),
  manualEvent("manual-interval", { kind: "interval", start: "2024-03-01", end: "2024-03-20" }),
  manualEvent("manual-future", { start: "2027-03" }),
] } };
fixture.education = [
  item("expected-degree", { featured: true, period: "2026.09 - 2029.06（预计）" }),
  item("ongoing-degree", { featured: true, period: "2025年8月—至今" }),
  item("publication-only", { period: "2022-05 - 2023-07" }),
  item("bad-order", { featured: true, period: "2026.09 - 2025.05" }),
  item("private-without-date", { title: "不能公开的私密条目", published: false }),
];
fixture.awards = [item("public-award", { featured: true, category: "honor", date: "2024年" })];
fixture.projects = [
  item("override-inclusion", { period: "2025.02-2026.12", timeline: { included: true, start: "2025-02-28", end: "2026-01", kind: "interval" }, readingMode: "page", pageSlug: "selected-project" }),
  item("override-uses-source-end", { featured: true, period: "2022.09 - 2026.06", timeline: { start: "2023-09", end: "" } }),
  item("forced-point", { featured: true, period: "2024.09-2026.12", timeline: { kind: "milestone" } }),
  item("forced-interval", { featured: true, period: "2024", timeline: { kind: "interval" } }),
  item("override-exclusion", { featured: true, period: "2024", timeline: { included: false } }),
  item("archived-project", { archived: true, featured: true, period: "2024" }),
];

assert.equal(timelineDefaults.visible, false);
assert.equal(timelineDefaults.allowViewSwitch, false);
assert.equal(timelineDefaults.title, "经历与进展");
assert.equal(timelineDefaults.position, "before");
assert.deepEqual([timelineDefaults.ganttLimit, timelineDefaults.milestoneLimit], [6, 5]);
assert.equal(timelineDefaults.sources.includes("awards"), false);
assert.equal(Object.hasOwn(timelineSources, "custom"), false);
assert.deepEqual(validateContent(fixture), []);
const before = structuredClone(fixture);
const original = resolveTimeline(fixture);
const get = (result, id) => result.entries.find(node => node.id === id);
assert.deepEqual(fixture, before, "读取、预览不能修改输入");
assert.equal(original.asOf, publicationDate);
assert.equal(get(original, "expected-degree").expected, true);
assert.equal(get(original, "expected-degree").end, "2029-06");
assert.equal(get(original, "ongoing-degree").ongoing, true);
assert.equal(get(original, "ongoing-degree").end, publicationDate, "进行中条目延续至发布基准日而非系统时间");
assert.match(get(original, "ongoing-degree").periodLabel, /至今/);
assert.equal(get(original, "manual-future").expected, true, "无明确标记的未来事件展示为预计");
assert.equal(get(original, "override-inclusion").url, "/reading/projects/selected-project/");
assert.equal(get(original, "override-uses-source-end").end, "2026-06", "空白覆盖字段沿用原日期");
assert.equal(get(original, "forced-point").kind, "milestone");
assert.equal(get(original, "forced-point").end, "");
for (const id of ["override-exclusion", "archived-project", "manual-archive", "publication-only", "manual-private", "private-without-date", "forced-interval", "bad-order"]) assert.equal(get(original, id), undefined, `${id} 不应进入当前展示`);
assert.deepEqual(original.issues.filter(({ section }) => section === "education").map(({ id }) => id), ["bad-order"]);
assert.deepEqual(original.issues.filter(({ section }) => section === "projects").map(({ id }) => id), ["forced-interval"]);
assert.equal(original.calendarEvents.find(event => event.key === "education:manual-point").date, "2024-02-29");
assert.equal(original.calendarEvents.find(event => event.key === "custom:manual-interval").date, "2024-03-01");
assert.ok(!original.calendarEvents.some(({ key }) => ["education:expected-degree", "awards:public-award", "custom:manual-future"].includes(key)), "日历不会为年月或年份记录编造日期");
assert.deepEqual(original.calendarYears, [2024, 2025, 2026]);
assert.equal(original.intervals.length, 1);
assert.equal(original.milestones.length, 3);
assert.ok(original.intervals.every(node => node.kind === "interval"));
assert.ok(original.milestones.every(node => node.kind === "milestone"));
assert.ok(original.intervals.every(node => !original.milestones.some(other => node.key === other.key)));
assert.ok(original.entries.every(node => node.left >= 0 && node.left <= 100 && node.width >= 0 && node.left + node.width <= 100.000001));
assert.equal(resolveTimeline(fixture, { asOf: "2027-01-01" }).entries.find(node => node.id === "ongoing-degree").end, "2027-01-01");

const filtered = structuredClone(fixture);
Object.assign(filtered.website.timeline, { order: "asc", includeArchived: true, selection: "published", showSummary: false, sources: ["education", "projects"] });
const all = resolveTimeline(filtered);
assert.ok(get(all, "archived-project"));
assert.ok(get(all, "publication-only"));
assert.ok(get(all, "manual-archive"));
assert.equal(get(all, "public-award"), undefined, "禁用自动来源后不混入该栏目的条目");
assert.ok(get(all, "manual-award-section"), "手工事件独立于自动来源选择");
assert.ok(all.entries.every(({ summary }) => summary === ""));
assert.equal(all.entries[0].start, "2022-05");

const clipped = structuredClone(fixture);
Object.assign(clipped.website.timeline, { rangeStart: "2025-07", rangeEnd: "2025-10-03", order: "asc", ganttLimit: 30 });
const constrained = resolveTimeline(clipped);
const spanning = get(constrained, "override-inclusion");
assert.equal(spanning.start, "2025-02-28");
assert.equal(spanning.end, "2026-01");
assert.equal(spanning.left, 0);
assert.equal(spanning.width, 100);
assert.equal(get(constrained, "manual-point"), undefined, "范围外里程碑不会标在轴边界");
assert.equal(get(constrained, "expected-degree"), undefined, "整个区间不重叠时不展示");
assert.ok(!constrained.calendarEvents.some(event => event.key === spanning.key), "裁切不能把轴外的开始事件放入日历");
assert.deepEqual([constrained.range.start, constrained.range.end, constrained.range.startLabel, constrained.range.endLabel], ["2025-07-01", "2025-10-03", "2025年7月", "2025年10月3日"]);

const hiddenAwards = structuredClone(fixture);
hiddenAwards.website.awards = { visible: false };
const hidden = resolveTimeline(hiddenAwards);
for (const id of ["public-award", "manual-award-section", "manual-award-link", "manual-award-absolute", "manual-award-escaped"]) assert.equal(get(hidden, id), undefined);
assert.ok(hidden.sources.every(source => source.key !== "awards"));
hiddenAwards.website.awards.visible = true;
assert.deepEqual(resolveTimeline(hiddenAwards), original, "重新开启奖项后恢复原选项与链接");

const draftWithStaleRendered = structuredClone(fixture);
draftWithStaleRendered.website.timeline.rendered = { version: 1, entries: [{ title: "不能发布的伪造生成产物" }] };
const published = toPublishedContent(draftWithStaleRendered, publicationDate);
const timeline = published.website.timeline;
assert.equal(timeline.visible, false);
assert.ok(timeline.rendered.entries.length, "关闭展示后仍保留可再次开启的公共时间轴数据");
assert.ok(timeline.manual.every(event => event.published === true));
assert.ok(!JSON.stringify(timeline).includes("不能公开的手工事件"));
assert.ok(!timeline.rendered.issues.some(({ id }) => id === "manual-private" || id === "manual-empty-draft"));
assert.equal(published.education.some(entry => entry.id === "private-without-date"), false);
assert.equal(draftWithStaleRendered.website.timeline.manual.length, fixture.website.timeline.manual.length);
assert.deepEqual(timeline.rendered, original);
assert.deepEqual(toPublishedContent(published, publicationDate), published, "重复生成必须完全一致");
assert.deepEqual(validateContent(published), []);
assert.equal(toPublishedContent(contentTestFixture(), publicationDate).website?.timeline, undefined, "旧资料不应自动公开时间轴");

const oldViewSwitch = structuredClone(fixture);
oldViewSwitch.website.timeline.allowViewSwitch = true;
assert.deepEqual(validateContent(oldViewSwitch), [], "旧草稿仍可保存原有视图切换字段");
const oldViewPublished = toPublishedContent(oldViewSwitch, publicationDate).website.timeline;
assert.equal(oldViewPublished.allowViewSwitch, true);
assert.deepEqual(oldViewPublished.rendered, original, "兼容字段不改变解析结果");

for (const [view, blankSeries, event] of [
  ["gantt", "intervals", manualEvent("only-milestone")],
  ["timeline", "milestones", manualEvent("only-interval", { kind: "interval", start: "2024-06", end: "2025-07" })],
  ["calendar", "calendarEvents", manualEvent("month-is-not-day", { start: "2026-02" })],
]) {
  const sparse = contentTestFixture();
  sparse.website = { timeline: { visible: true, view, manual: [event] } };
  const chosen = toPublishedContent(sparse, publicationDate).website.timeline;
  assert.equal(chosen.view, view, "选中的视图即使没有相应数据也不得被改写");
  assert.equal(chosen.rendered.entries.length, 1, "其他类型的数据需留给管理器预览");
  assert.deepEqual(chosen.rendered[blankSeries], [], "模型不为选中的空视图生成替代数据");
}

const categoryDraft = contentTestFixture();
categoryDraft.website = { timeline: { manual: [
  manualEvent("category-public", { section: "custom", category: "  志愿服务 <实践>  " }),
  manualEvent("category-empty", { section: "custom", category: " " }),
  manualEvent("category-other-source", { section: "education", category: "类别暂未启用" }),
  manualEvent("category-legacy", { category: "旧事件补填的类别" }),
  manualEvent("category-private", { section: "custom", category: "本地草稿私密类别", published: false, start: "" }),
  manualEvent("category-max-accepted", { section: "custom", category: "类".repeat(60) }),
] } };
assert.deepEqual(validateContent(categoryDraft), []);
const publishedCategories = JSON.parse(JSON.stringify(toPublishedContent(categoryDraft, publicationDate))).website.timeline;
assert.deepEqual(publishedCategories.manual, categoryDraft.website.timeline.manual.filter(event => event.published));
const categoryRendered = publishedCategories.rendered;
assert.equal(get(categoryRendered, "category-public").section, "custom");
assert.equal(get(categoryRendered, "category-public").sectionLabel, "志愿服务 <实践>");
assert.equal(categoryRendered.calendarEvents.find(event => event.key === "custom:category-public").sectionLabel, "志愿服务 <实践>");
assert.deepEqual(categoryRendered.sources.find(source => source.key === "custom"), { key: "custom", label: "手动事件", count: 4 });
assert.equal(get(categoryRendered, "category-empty").sectionLabel, "手动事件");
assert.equal(Object.hasOwn(publishedCategories.manual.find(event => event.id === "category-legacy"), "section"), false);
assert.equal(get(categoryRendered, "category-legacy").section, "custom");
assert.equal(get(categoryRendered, "category-legacy").sectionLabel, "旧事件补填的类别");
assert.equal(get(categoryRendered, "category-other-source").sectionLabel, "教育经历");
assert.doesNotMatch(JSON.stringify(publishedCategories), /本地草稿私密类别|category-private/);

for (const [change, expected] of [
  [{ view: "year" }, /view/],
  [{ allowViewSwitch: "false" }, /allowViewSwitch/],
  [{ calendarYear: "2026" }, /日历年份/],
  [{ sources: ["education", "education"] }, /重复或未知/],
  [{ sources: ["custom"] }, /重复或未知/],
  [{ rangeStart: "2025", rangeEnd: "2024-12-31" }, /终点早于起点/],
  [{ rangeStart: "2023-02-29" }, /范围起点/],
  [{ ganttLimit: 31 }, /甘特图显示数量/],
  [{ milestoneLimit: 0 }, /里程碑显示数量/],
  [{ appearance: { fontFamily: "invalid" } }, /字体/],
  [{ appearance: { rowHeight: 31 } }, /行高/],
  [{ appearance: { lineWidth: 4.2 } }, /粗细/],
  [{ appearance: { dark: { text: "#abcd" } } }, /颜色/],
  [{ appearance: { light: { unknown: "#123456" } } }, /未知/],
  [{ manual: [manualEvent("category-type", { section: "custom", category: 12 })] }, /自定义类别/],
  [{ manual: [manualEvent("category-too-long", { section: "custom", category: "类".repeat(61) })] }, /自定义类别/],
  [{ manual: [manualEvent("missing-title", { title: "" })] }, /公开标题/],
  [{ manual: [manualEvent("missing-date", { start: "" })] }, /开始日期/],
  [{ manual: [manualEvent("bad-date", { start: "2026-2" })] }, /开始日期/],
  [{ manual: [manualEvent("bad-end", { kind: "interval", start: "2027", end: "2026" })] }, /早于开始/],
  [{ manual: [manualEvent("bad-ongoing", { kind: "interval", end: "2026-12", ongoing: true })] }, /不能同时填写/],
  [{ manual: [manualEvent("bad-url", { url: "javascript:alert(1)" })] }, /链接/],
  [{ manual: [manualEvent("same-id"), manualEvent("same-id")] }, /ID 重复/],
  [{ manual: [manualEvent("public-award", { section: "awards" })] }, /ID 重复/],
]) {
  const content = { ...fixture, website: { timeline: { ...fixture.website.timeline, ...change } } };
  assert.ok(validateTimeline(content).some(error => expected.test(error)), `${JSON.stringify(change)} 应报告 ${expected}`);
}
const malformedOverride = structuredClone(fixture);
malformedOverride.projects[0].timeline = { included: "true", kind: "auto", start: "2026-02-29", unknown: true };
assert.match(validateTimeline(malformedOverride).join("\n"), /纳入选择.*开关值/);
assert.match(validateTimeline(malformedOverride).join("\n"), /开始日期/);
assert.match(validateTimeline(malformedOverride).join("\n"), /未知设置/);

const linkFixture = structuredClone(fixture);
linkFixture.projects = [
  item("legacy-page", { featured: true, body: "旧正文", date: "2024", pageSlug: "" }),
  item("explicit-slug", { featured: true, readingMode: "page", date: "2024", pageSlug: "my-stable-url" }),
  item("notes-as-images", { featured: true, date: "2024", documentPages: ["/images/talk-documents/example/doc/page-001.jpg"] }),
  item("only-summary", { featured: true, body: "不公开为详情页", readingMode: "summary", date: "2024" }),
  item("external-only", { featured: true, body: "同时存在旧正文", readingMode: "external", date: "2024", links: [{ label: "论文", url: "https://arxiv.org/abs/2501.01001" }] }),
  item("only-list", { featured: true, date: "2024" }),
  item("only-archive-list", { featured: true, archived: true, date: "2024" }),
];
linkFixture.website.timeline.includeArchived = true;
const resolvedLinks = resolveTimeline(linkFixture);
for (const [index, url] of ["/reading/projects/legacy-page/", "/reading/projects/my-stable-url/", "/reading/projects/notes-as-images/", "", "https://arxiv.org/abs/2501.01001", "/projects/", "/archived/"].entries()) {
  const source = linkFixture.projects[index];
  assert.equal(get(resolvedLinks, source.id).url, url);
  if (hasArticle(source)) assert.equal(get(resolvedLinks, source.id).url, articlePath("projects", source));
}

const datesFixture = structuredClone(fixture);
datesFixture.projects = [
  item("typical-projected-schedule", { featured: true, period: "2024-02 至 2028-06" }),
  item("range-to-ongoing", { featured: true, period: "2024-02 至 2028-06（预计）", timeline: { ongoing: true } }),
  item("range-to-point", { featured: true, period: "2024-02 至 2028-06（预计）", timeline: { kind: "milestone" } }),
  item("future-manual-end", { featured: true, period: "2024-02 至今", timeline: { end: "2028-06" } }),
  item("completed-earlier", { featured: true, period: "2024-02 至 2028-06（预计）", timeline: { end: "2026-06" } }),
  item("future-end-confirmed", { featured: true, period: "2024-02 至 2028-06（预计）", timeline: { expected: false } }),
  item("past-but-previously-expected", { featured: true, period: "2024-02 至 2026-06（预计）" }),
  item("inferred-ongoing-off", { featured: true, period: "2024-02 至今", timeline: { ongoing: false } }),
];
const dates = resolveTimeline(datesFixture);
for (const [id, kind, ongoing, expected, end] of [
  ["typical-projected-schedule", "interval", false, true, "2028-06"],
  ["range-to-ongoing", "interval", true, false, publicationDate],
  ["range-to-point", "milestone", false, false, ""],
  ["future-manual-end", "interval", false, true, "2028-06"],
  ["completed-earlier", "interval", false, false, "2026-06"],
  ["future-end-confirmed", "interval", false, false, "2028-06"],
  ["past-but-previously-expected", "interval", false, true, "2026-06"],
  ["inferred-ongoing-off", "milestone", false, false, ""],
]) {
  const node = get(dates, id);
  assert.deepEqual([node.kind, node.ongoing, node.expected, node.end], [kind, ongoing, expected, end], id);
}

const linksInManual = (url) => ({ ...fixture, website: { timeline: { manual: [manualEvent("manual-with-url", { url })] } } });
for (const url of ["/files/private", "/%2566iles/private", "https://lytcnaorevision2018.github.io/FILes/private", "/images/talk-documents/sample/doc/page-001.jpg", "/notes/handout.pdf", "/notes/?format=pdf"]) {
  const content = linksInManual(url);
  assert.match(validateTimeline(content).join("\n"), /站内 PDF 和讲义/);
  assert.equal(get(resolveTimeline(content), "manual-with-url").url, "", "即使未先校验，预览也不创建不受控附件链接");
}
for (const url of ["/reading/notes/public-note/", "https://arxiv.org/pdf/2501.01001", "https://example.org/papers/example.pdf"]) {
  const content = linksInManual(url);
  assert.deepEqual(validateTimeline(content), []);
  assert.equal(get(resolveTimeline(content), "manual-with-url").url, url);
}

// Run the real source audit in a throwaway repository without touching the public data.
const auditTmpRoot = await realpath(tmpdir());
const auditRepo = await realpath(await mkdtemp(join(auditTmpRoot, "site-timeline-audit-")));
assert.equal(dirname(auditRepo), auditTmpRoot);
assert.ok(basename(auditRepo).startsWith("site-timeline-audit-"));
const checkout = fileURLToPath(new URL("../", import.meta.url));
const runAudit = () => execFileAsync(process.execPath, ["scripts/audit-site.mjs", "--source"], { cwd: auditRepo, timeout: 15_000, windowsHide: true });
const auditContent = contentTestFixture();
auditContent.meta.siteUrl = "https://lytcnaorevision2018.github.io/";
const auditExternal = manualEvent("approved-external-pdf", { url: "  HTTPS://ARXIV.ORG:443/pdf/audit-regression.pdf?one=1&two=2  " });
auditContent.website = { timeline: { visible: false, manual: [auditExternal, manualEvent("existing-source-route", { url: "https://LYTCNAOREVISION2018.GITHUB.IO:443/notes/?one=1&two=2" })] } };
const writeAuditContent = () => writeFile(join(auditRepo, "_data/site_content.json"), JSON.stringify(toPublishedContent(auditContent, publicationDate)));
try {
  await Promise.all([
    "scripts/audit-site.mjs", "tools/site-manager/lib/content.mjs", "tools/site-manager/lib/articles.mjs",
    "tools/site-manager/lib/body-images.mjs", "tools/site-manager/public/body-images.mjs", "tools/site-manager/public/blog-options.mjs",
    "tools/site-manager/public/content-options.mjs", "tools/site-manager/public/display-options.mjs", "tools/site-manager/public/timeline-options.mjs",
    "tools/site-manager/public/app.css", "tools/site-manager/vendor/reader.cjs", "_config.yml", "_sass/_themes.scss", "_sass/layout/_base.scss", "_data/website_text.json",
  ].map(async relativePath => {
    const target = join(auditRepo, relativePath);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(join(checkout, relativePath), target);
  }));
  await mkdir(join(auditRepo, "_pages"));
  await writeFile(join(auditRepo, "_pages/notes.md"), '---\npermalink: /notes/\n---\n<a href="https://arxiv.org/pdf/audit-regression.pdf?one=1&amp;two=2">PDF</a>');
  await writeAuditContent();
  assert.match((await runAudit()).stdout, /发布前网站审计通过/);

  auditContent.website.timeline.manual.push(
    manualEvent("missing-absolute-route", { url: "https://lytcnaorevision2018.github.io/reading/notes/missing-absolute/" }),
    manualEvent("missing-relative-route", { url: "/reading/notes/missing-relative/" }),
  );
  auditContent.education[0].links.push({ label: "未批准的同站 PDF", url: "HTTP://lytcnaorevision2018.github.io./unapproved%2Epdf" });
  await writeAuditContent();
  await assert.rejects(runAudit, (error) => {
    assert.match(error.stderr, /站内链接不存在：https:\/\/lytcnaorevision2018\.github\.io\/reading\/notes\/missing-absolute\//);
    assert.match(error.stderr, /站内链接不存在：\/reading\/notes\/missing-relative\//);
    assert.match(error.stderr, /未选择公开的 PDF：HTTP:\/\/lytcnaorevision2018\.github\.io\.\/unapproved%2Epdf/);
    assert.doesNotMatch(error.stderr, /audit-regression\.pdf/);
    return true;
  });
} finally {
  await rm(auditRepo, { recursive: true, force: true });
}

console.log("首页时间轴的日期精度、区间裁切、公开过滤、归档、外观、手工事件、日历及不变性检查通过。");
