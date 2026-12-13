import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { articleFiles, articlePath, auditArticleFiles, syncArticleFiles } from "../tools/site-manager/lib/articles.mjs";
import { toPublishedContent, validateContent } from "../tools/site-manager/lib/content.mjs";
import { readingSections } from "../tools/site-manager/public/content-options.mjs";
import { contentTestFixture } from "./content-test-fixture.mjs";

const content = contentTestFixture();
const entry = (id, overrides = {}) => ({
  id, title: `条目 ${id}`, summary: "公开摘要", published: true, featured: false,
  tags: [], highlights: [], links: [], readingMode: "page", ...overrides
});
for (const section of readingSections) {
  const record = entry(`${section.toLowerCase()}-id`, { pageSlug: "my-item" });
  content[section].push(record);
  assert.equal(articlePath(section, record), `/reading/${section.toLowerCase()}/my-item/`);
}
content.notes[0] = { ...content.notes[0], archived: true, listDisplay: "summary", body: "## 正文", highlights: ["支撑要点"], tags: ["分类筛选"] };
content.notes.push(
  entry("legacy-id", { body: "旧笔记正文", readingMode: "auto" }),
  entry("blank-slug", { pageSlug: "" }),
  entry("private-id", { pageSlug: "private-page", published: false }),
  entry("summary-id", { pageSlug: "summary-page", readingMode: "summary", body: "隐藏的正文" }),
  entry("external-id", { pageSlug: "external-page", readingMode: "external", links: [{ label: "外部资料", url: "https://example.com/paper" }] }),
  entry("auto-id", { pageSlug: "empty-auto", readingMode: "auto", body: "    " })
);
assert.deepEqual(validateContent(content), []);
const published = toPublishedContent(content, "2026-12-13");
assert.equal(published.notes[0].archived, true, "公开归档不撤回独立页面");
assert.equal(published.notes[0].pageSlug, "my-item");
assert.equal(published.notes.find(item => item.id === "summary-id").body, undefined);
const files = await articleFiles(published);
assert.equal(files.size, readingSections.length + 2);
for (const section of readingSections) {
  const key = section.toLowerCase();
  const html = files.get(`${key}/my-item/index.html`);
  assert.ok(html, `已生成 ${section} 的自定义独立页`);
  assert.ok(html.includes(`permalink: /reading/${key}/my-item/`));
  assert.ok(html.includes(`| where: "id", "${key}-id"`), "附件继续依原条目编号查找");
}
assert.match(files.get("notes/my-item/index.html"), /href="\/archived\/#archive-notes"/);
assert.match(files.get("notes/my-item/index.html"), /支撑要点/, "标题摘要列表收起的要点仍能在详情阅读");
assert.doesNotMatch(files.get("notes/my-item/index.html"), /^tags:|^categories:/m, "归档独立页不链接已从活动归档移除的分类或标签");
assert.match(files.get("notes/my-item/index.html"), /分类筛选/, "归档标签仍作为正文元信息保留");
assert.match(files.get("notes/legacy-id/index.html"), /permalink: \/reading\/notes\/legacy-id\//);
assert.match(files.get("notes/blank-slug/index.html"), /permalink: \/reading\/notes\/blank-slug\//);

const invalid = structuredClone(content);
for (const value of ["../bad", "带中文", "AbC", "-blank", "a".repeat(65), "con", "aux", "nul", "com1", "lpt9", null, { value: "slug" }]) {
  invalid.notes[0].pageSlug = value;
  assert.ok(validateContent(invalid).some(error => /独立网址名称格式不正确/.test(error)), `拒绝非法网址名称 ${JSON.stringify(value)}`);
  await assert.rejects(articleFiles(invalid), /独立网址名称不安全/);
}
invalid.notes[0].pageSlug = "legacy-id";
assert.ok(validateContent(invalid).some(error => /独立网址名称.*重复/.test(error)), "同栏目自定义名称不能覆盖旧条目默认网址");
await assert.rejects(articleFiles(invalid), /独立网址重复/);

const output = await mkdtemp(join(tmpdir(), "site-item-links-"));
try {
  await syncArticleFiles(output, published);
  const previousFile = join(output, "reading", "notes", "my-item", "index.html");
  await readFile(previousFile);
  published.notes[0].title = "改名后的笔记";
  assert.equal(articlePath("notes", published.notes[0]), "/reading/notes/my-item/", "改标题保留旧网址");
  published.notes[0].pageSlug = "updated-slug";
  await syncArticleFiles(output, published);
  assert.deepEqual(await auditArticleFiles(output, published), []);
  await assert.rejects(readFile(previousFile), { code: "ENOENT" });
  assert.match(await readFile(join(output, "reading", "notes", "updated-slug", "index.html"), "utf8"), /改名后的笔记/);
} finally {
  await rm(output, { recursive: true, force: true });
}
console.log("独立网址自定义、归档保留、旧数据兼容及名称冲突检查通过。");
