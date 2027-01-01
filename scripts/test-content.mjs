import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { contentRevision, resolvedWebsiteProfile, resolvedWebsiteText, websiteTextDefaults, sectionKeys, documentItems, documentOwner, toPublishedContent, validateContent } from "../tools/site-manager/lib/content.mjs";
import { createItemId, normalizeLegacyItemIds } from "../tools/site-manager/public/item-ids.mjs";
import { parseTags, taxonomyTerms, matchesTaxonomy } from "../tools/site-manager/public/content-taxonomy.mjs";
import { contentTestFixture } from "./content-test-fixture.mjs";

const source = JSON.parse(await readFile(new URL("../_data/site_content.json", import.meta.url), "utf8"));

// Use a stable baseline for rule tests. The current site content is checked separately.
function copy() {
  return contentTestFixture();
}

function expectError(content, pattern) {
  const errors = validateContent(content);
  assert.ok(errors.some((error) => pattern.test(error)), `未发现预期错误 ${pattern}：\n${errors.join("\n")}`);
}

assert.deepEqual(validateContent(source), [], "当前公开内容必须通过校验");

{
  assert.deepEqual(parseTags(" 最优传输，习题;最优传输；LaTeX\nC++ "), ["最优传输", "习题", "LaTeX", "C++"]);
  const items = [
    { course: " 概率论 ", tags: ["习题", "LaTeX", "习题"] },
    { course: "", tags: [] },
    { tags: ["C++", "C#", "<script>"] },
    { course: "最优传输", tags: ["LaTeX"] }
  ];
  assert.deepEqual(taxonomyTerms(items), { courses: ["概率论", "最优传输"], tags: ["习题", "LaTeX", "C++", "C#", "<script>"] });
  assert.equal(items.filter(item => matchesTaxonomy(item, {course: ""})).length, 2, "旧条目能按未分类筛选");
  assert.equal(items.filter(item => matchesTaxonomy(item, {tag: "LaTeX"})).length, 2);
  assert.equal(items.filter(item => matchesTaxonomy(item, {course: "最优传输", tag: "LaTeX"})).length, 1, "分类与标签取交集");
  assert.equal(items.filter(item => matchesTaxonomy(item, {course: "概率论", tag: "C++"})).length, 0);
  assert.equal(items.filter(item => matchesTaxonomy(item, {course: null, tag: null})).length, 4);
  const content = copy();
  content.notes.push({id:"tag-validation", title:"标签校验", published:false, featured:false, highlights:[], tags:[null], links:[]});
  expectError(content, /每个标签必须是文字/);
  content.notes.at(-1).tags = ["最优传输", "C++", "C#", "<script>"];
  assert.deepEqual(validateContent(content), []);
  content.notes.at(-1).published = true;
  assert.deepEqual(toPublishedContent(content).notes.at(-1).tags, content.notes.at(-1).tags, "标签名称与字符原样保留，渲染时转义");
}

{
  const content = copy();
  const award = { id: "category-test", title: "分类兼容测试", published: true, featured: false, highlights: [], tags: [], links: [] };
  content.awards = [award];
  for (const category of [undefined, "award", "honor", "competition", "scholarship"]) {
    if (category === undefined) delete award.category;
    else award.category = category;
    assert.deepEqual(validateContent(content), [], `新三分类与旧资料应可保存：${category}`);
    assert.deepEqual(toPublishedContent(content, "2026-11-22").awards, [award], "公开资料保留手动分类，不修改原条目");
  }
  for (const category of ["", "other", "__proto__", null, 1]) {
    award.category = category;
    expectError(content, /请选择荣誉称号、竞赛奖项或奖学金/);
  }
}

{
  const ids = new Set();
  const content = copy();
  for (const key of sectionKeys) {
    content[key] ||= [];
    for (let index = 0; index < 100; index += 1) {
      const id = createItemId(key);
      assert.match(id, /^[a-z0-9][a-z0-9-]{0,63}$/, `${key} 自动生成的编号必须通过统一校验`);
      assert.ok(!ids.has(id), "连续新增条目不能产生重复编号");
      ids.add(id);
    }
    content[key].push({ id: createItemId(key), title: "自动编号测试", published: false, featured: false, highlights: [], tags: [], links: [] });
  }
  assert.deepEqual(validateContent(content), []);
}

{
  const content = copy();
  assert.ok(!Object.hasOwn(toPublishedContent(content, "2026-12-03"), "cvDocuments"), "旧版资料不被强制插入简历附件");
  content.cvDocuments = [];
  assert.deepEqual(validateContent(content), [], "管理器保存的空简历附件列表合法");
  assert.deepEqual(toPublishedContent(content, "2026-12-03").cvDocuments, [], "空简历附件列表应保留，不能误判为旧版迁移失败");
  content.profile.jobIntention = "研究助理 / 数据分析\n苏州 / 上海";
  const note = content.notes[0] || {id:"cv-note",title:"笔记",published:true,featured:false,highlights:[],tags:[],links:[]};
  if (!content.notes.length) content.notes.push(note);
  note.showInCv = true;
  const resume = { id: "cv-document", title: "PDF 简历", published: false, featured: false, highlights: [], tags: [], links: [], documentMode: "pdf", documentPdf: `/images/talk-documents/${documentOwner("cvDocuments", "cv-document")}/doc-0123456789abcdefabcd/document.pdf`, documentPages: [] };
  content.cvDocuments = [resume];
  assert.deepEqual(validateContent(content), []);
  assert.deepEqual(toPublishedContent(content, "2026-12-03").cvDocuments, [], "简历PDF草稿不能公开");
  resume.published = true;
  const published = toPublishedContent(content, "2026-12-03");
  assert.equal(published.profile.jobIntention, content.profile.jobIntention);
  assert.equal(published.notes.find(item => item.id === note.id).showInCv, true);
  assert.equal(published.cvDocuments[0].documentPdf, resume.documentPdf);
  assert.equal(documentItems(published).find(item => item.id === resume.id).documentOwner, documentOwner("cvDocuments", resume.id));
  resume.documentPdf = `/images/talk-documents/${documentOwner("notes", "cv-document")}/doc-0123456789abcdefabcd/document.pdf`;
  expectError(content, /不安全的原 PDF/);
  resume.documentPdf = "";
  expectError(content, /先上传简历 PDF/);
  resume.documentPages = { page: "malformed" };
  expectError(content, /讲义页必须是数组/);
  resume.documentPages = [];
  resume.published = false;
  content.cvDocuments.push({...resume,id:"cv-document-two"});
  expectError(content, /最多保留一份/);
  content.cvDocuments.pop();
  note.showInCv = "on";
  expectError(content, /简历展示开关/);
  note.showInCv = false;
  content.profile.jobIntention = ["意向"];
  expectError(content, /求职意向必须是文字/);
}

{
  const content = copy();
  assert.ok(!Object.hasOwn(toPublishedContent(content, "2026-12-13"), "cvMaterials"), "旧版资料无需新增支撑材料列表");
  const material = (id, published, mode) => {
    const prefix = `/images/talk-documents/${documentOwner("cvMaterials", id)}/doc-0123456789abcdefabcd/`;
    return { id, title: id, category: "证明材料", published, featured: false, highlights: [], tags: [], links: [],
      documentMode: mode, documentPdf: `${prefix}document.pdf`, documentPages: mode === "images" ? [`${prefix}page-001.jpg`] : [] };
  };
  const original = material("material-original", true, "pdf");
  const images = material("material-images", true, "images");
  const draft = material("material-private", false, "pdf");
  content.cvMaterials = [original, images, draft];
  assert.deepEqual(validateContent(content), [], "支撑材料允许多份，并各自指定原件或图片");
  const projected = toPublishedContent(content, "2026-12-13");
  assert.deepEqual(projected.cvMaterials.map((entry) => entry.id), [original.id, images.id]);
  assert.equal(projected.cvMaterials[0].documentPdf, original.documentPdf);
  assert.equal(projected.cvMaterials[1].documentPdf, undefined, "图片模式不包含原 PDF");
  assert.deepEqual(projected.cvMaterials[1].documentPages, images.documentPages);
  assert.equal(documentItems(projected).find(({ id }) => id === original.id).documentOwner, documentOwner("cvMaterials", original.id));
  assert.equal(images.documentPdf.endsWith("/document.pdf"), true, "本机保留原文件引用");

  const wrongOwner = structuredClone(content);
  wrongOwner.cvMaterials[0].documentPdf = original.documentPdf.replace(documentOwner("cvMaterials", original.id), documentOwner("cvDocuments", original.id));
  expectError(wrongOwner, /不安全的原 PDF/);
  const missing = structuredClone(content);
  delete missing.cvMaterials[0].documentPdf;
  expectError(missing, /先上传支撑材料 PDF/);
  const featured = structuredClone(content);
  featured.cvMaterials[0].featured = true;
  expectError(featured, /首页精选/);
  expectError({ ...content, website: { home: { sections: [{ key: "cvMaterials", title: "材料", visible: true, limit: 2, source: "published", description: "" }] } } }, /未知栏目/);
}

{
  const content = copy();
  assert.equal(toPublishedContent(content, "2026-12-13").website, undefined, "旧版发布不需要新增任何外观设置");
  const cv = { visible: false, sections: { jobIntention: false, notes: true, materials: false } };
  const appearance = { light: { text: "#13243A", muted: "#484E62" }, dark: { heading: "#DFE8FD", link: "#C6DBFF" } };
  content.website = { cv, appearance };
  assert.deepEqual(validateContent(content), []);
  assert.deepEqual(toPublishedContent(content, "2026-12-13").website, { cv, appearance });
  assert.deepEqual(toPublishedContent(content, "2026-12-13").education, content.education, "关闭简历不改变共享资料的公开状态");
  for (const badCv of [{ visible: "false" }, { sections: { materials: "off" } }, { sections: { other: true } }, { other: true }, []]) {
    expectError({ ...content, website: { cv: badCv } }, /简历/);
  }
  for (const badAppearance of [{ light: { text: "#123" } }, { dark: { link: "#111111; color: red" } }, { light: { text: false } }, { dark: { other: "#FFFFFF" } }, { sepia: {} }, { light: [] }]) {
    expectError({ ...content, website: { appearance: badAppearance } }, /颜色|配色|主题|外观/);
  }
  delete appearance.dark;
  assert.deepEqual(validateContent(content), []);
  assert.equal(toPublishedContent(content, "2026-12-13").website.appearance.dark, undefined, "恢复默认后不继续发布旧颜色");
}

{
  const content = copy();
  const award = { id: "award-global-display", title: "公开奖项", category: "competition", published: true, featured: true, highlights: [], tags: [], links: [] };
  content.awards = [award, { ...award, id: "award-private", title: "未公开奖项", published: false, featured: false }];
  const home = { sections: [{ key: "awards", title: "荣誉与奖项", description: "", visible: true, source: "featured", limit: 2 }] };
  const cv = { sections: { awards: false } };
  content.website = { home, cv };
  assert.deepEqual(validateContent(content), [], "旧资料没有全站开关仍然有效");
  assert.equal(toPublishedContent(content, "2026-12-13").website.awards, undefined);
  for (const visible of [false, true]) {
    content.website.awards = { visible };
    assert.deepEqual(validateContent(content), []);
    const published = toPublishedContent(content, "2026-12-13");
    assert.deepEqual(published.website, { home, cv, awards: { visible } }, "总开关与原有显示设置应随发布并独立保留");
    assert.deepEqual(published.awards, [award], "展示设置不会修改已选中的公开或首页精选状态，也不会公开草稿");
    assert.equal(content.awards.length, 2, "本机保留未公开条目");
  }
  for (const awards of [null, [], true, {}, { visible: "false" }, { visible: false, unknown: true }]) {
    expectError({ ...content, website: { ...content.website, awards } }, /荣誉与奖项/);
  }
}

{
  const content = copy();
  const note = { id: "archived-note", title: "已归档笔记", published: true, featured: true, archived: true,
    highlights: [], tags: [], links: [], body: "保留在独立页的正文" };
  content.notes = [note];
  assert.deepEqual(validateContent(content), [], "已公开条目归档后仍可保存");
  assert.deepEqual(toPublishedContent(content, "2026-12-13").notes, [note], "归档只调整公开展示位置，保留公开正文和独立地址所需数据");
  note.archived = "true";
  expectError(content, /归档/);
  note.archived = true;
  note.published = false;
  note.featured = false;
  assert.deepEqual(toPublishedContent(content, "2026-12-13").notes, [], "私密草稿不能通过归档公开");
}

{
  const content = copy();
  content.outsideResearch.push(...[1, 2, 3].map((index) => ({ id: `outsideResearch-miv7test${index}`, title: `保留条目 ${index}`, summary: "保留原文字", published: false, featured: false, highlights: ["保留要点"], tags: [], links: [] })));
  const before = structuredClone(content);
  expectError(content, /ID 格式不正确/);
  const normalized = normalizeLegacyItemIds(content);
  assert.deepEqual(content, before, "编号兼容处理不能修改原输入");
  assert.deepEqual(validateContent(normalized), []);
  const expected = structuredClone(before);
  for (const item of expected.outsideResearch) item.id = item.id.toLowerCase();
  assert.deepEqual(normalized, expected, "只能调整已知错误编号，其余内容必须保留");
  assert.strictEqual(normalizeLegacyItemIds(normalized), normalized, "重复保存不应再次改动编号");
  normalized.outsideResearch.push({ ...normalized.outsideResearch.at(-1), id: "outsideResearch-miv7test3" });
  expectError(normalizeLegacyItemIds(normalized), /重复 ID/);
  normalized.outsideResearch.at(-1).id = "unsafe/../id";
  expectError(normalizeLegacyItemIds(normalized), /ID 格式不正确/);
}

{
  const content = copy();
  content.projects.push({
    id: "featured-private",
    title: "测试项目",
    published: false,
    featured: true,
    highlights: [],
    tags: [],
    links: []
  });
  expectError(content, /首页展示时必须同时公开发布/);
}

for (const url of [
  "https://example.org/file.pdf",
  "https://example.org/download?file=slides%252Epdf",
  "https://example.org/download?format=pdf"
]) {
  const content = copy();
  content.projects.push({
    id: "pdf-link",
    title: "测试项目",
    published: true,
    featured: false,
    highlights: [],
    tags: [],
    links: [{ label: "材料", url }]
  });
  assert.deepEqual(validateContent(content),[], "明确配置的外部 PDF 链接应当允许");
}

{
  const content = copy();
  content.notes.push({
    id: "legacy-files-link",
    title: "测试笔记",
    published: true,
    featured: false,
    highlights: [],
    tags: [],
    links: [{ label: "旧文件", url: "/files/notes.txt" }]
  });
  expectError(content, /不允许指向 \/files\//);
}

{
  const content = copy();
  content.talks.push({
    id: "talk-a",
    title: "测试讲座",
    published: true,
    featured: false,
    highlights: [],
    tags: [],
    links: [],
    documentPages: [
      "/images/talk-documents/talk-a/doc-0123456789abcdefabcd/page-001.jpg",
      "/images/talk-documents/talk-b/doc-0123456789abcdefabcd/page-002.jpg"
    ]
  });
  expectError(content, /不安全的讲义页路径/);
}

{
  const content = copy();
  content.projects.push({
    id: "project-with-document",
    title: "测试项目",
    published: true,
    featured: false,
    highlights: [],
    tags: [],
    links: [],
    documentPages: ["/images/talk-documents/project-with-document/doc-0123456789abcdefabcd/page-001.jpg"]
  });
  expectError(content, /不安全的讲义页路径/);
}

{
  const content = copy();
  const first = content.education[0];
  content.education.push({ ...structuredClone(first) });
  expectError(content, /重复 ID/);
}

{
  const content = copy();
  content.projects.push({
    id: "private-project",
    title: "本机草稿项目",
    published: false,
    featured: false,
    highlights: [],
    tags: [],
    links: []
  });
  content.projects.push({
    id: "public-project",
    title: "公开项目",
    published: true,
    featured: false,
    highlights: [],
    tags: [],
    links: []
  });
  const published = toPublishedContent(content, "2026-07-11");
  assert.deepEqual(published.projects.map((item) => item.id), ["public-project"]);
  assert.equal(published.meta.lastUpdated, "2026-07-11");
  assert.equal(content.projects.length, 2, "公开筛选不得修改原草稿");
}

{
  const content = copy();
  const revision = contentRevision(content);
  assert.equal(revision, contentRevision(copy()), "同一内容必须产生稳定 revision");
  content.profile.bio = `${content.profile.bio} `;
  assert.notEqual(revision, contentRevision(content), "内容变化后 revision 必须变化");
}

{
  const content = copy();
  const formal = structuredClone(content.profile);
  content.website = { profile: { name: "网站展示名", summary: "", researchInterests: [] } };
  assert.deepEqual(validateContent(content), []);
  assert.equal(resolvedWebsiteProfile(content).name, "网站展示名");
  assert.equal(resolvedWebsiteProfile(content).summary, "", "空的独立简介应隐藏原简介，不能意外回退");
  assert.equal(resolvedWebsiteProfile(content).email, formal.email, "未独立设置的字段继续同步");
  assert.deepEqual(content.profile, formal, "独立网站形象不得改动简历资料");
  const published = toPublishedContent(content, "2026-11-21");
  assert.equal(published.website.profile.name, "网站展示名", "网站设置必须随内容发布");
  delete content.website.profile.name;
  assert.equal(resolvedWebsiteProfile(content).name, formal.name, "移除独立设置应恢复同步");
  content.website.profile.avatar = "javascript:alert(1)";
  expectError(content, /网站头像地址格式/);
  content.website.profile.avatar = "https://assets.invalid/slides.pdf";
  expectError(content, /网站头像不允许指向 PDF/);
}

{
  const content = copy();
  const section = { key: "awards", title: "部分荣誉", description: "", visible: true, source: "published", limit: 2 };
  content.website = { home: { introduction: "首页的独立介绍", sections: [section] } };
  assert.deepEqual(validateContent(content), []);
  content.website.home.sections.push({ ...section });
  expectError(content, /首页模块重复/);
  content.website.home.sections.pop();
  section.limit = 0;
  expectError(content, /显示数量/);
  section.limit = 2;
  section.source = "private";
  expectError(content, /内容来源/);
  section.source = "published";
  section.key = "unknown";
  expectError(content, /未知栏目/);
}

{
  const content = copy();
  assert.equal(resolvedWebsiteText(content).footer.updated.mode, "publish");
  content.website = { text: structuredClone(websiteTextDefaults) };
  const text = content.website.text;
  text.footer.updated = { visible: true, mode: "manual", date: "2026-10-15", label: "资料更新", format: "chinese" };
  text.footer.creditsVisible = false;
  text.home.more = { visible: false, label: "更多记录" };
  text.pages.awards = { visible: false, text: "保留但不显示的说明" };
  assert.deepEqual(validateContent(content), []);
  const published = toPublishedContent(content, "2026-11-21");
  assert.equal(published.meta.lastUpdated, "2026-11-21", "真实发布日期继续独立记录");
  assert.equal(published.website.text.footer.updated.date, "2026-10-15", "手动展示日期不能被发布日期覆盖");
  assert.equal(published.website.text.footer.creditsVisible, false);
  text.footer.updated.date = "2026-02-30";
  expectError(content, /有效的 YYYY-MM-DD/);
  text.footer.updated.date = "";
  expectError(content, /有效的 YYYY-MM-DD/);
  text.footer.updated.visible = false;
  assert.deepEqual(validateContent(content), [], "隐藏时间时可以暂不填写手动日期");
  text.footer.updated.visible = true;
  text.footer.updated.mode = "publish";
  assert.deepEqual(validateContent(content), []);
  text.home.cv.label = "";
  expectError(content, /首页文字 cv 不能为空/);
  text.home.cv.visible = false;
  assert.deepEqual(validateContent(content), []);
}

{
  const content = copy();
  const prefix = "/images/talk-documents/pdf-choice/doc-0123456789abcdefabcd/";
  const talk = {id:"pdf-choice",title:"可选择的讲义",published:true,featured:false,highlights:[],tags:[],links:[],documentMode:"images",documentPages:[`${prefix}page-001.jpg`],documentPdf:`${prefix}document.pdf`};
  content.talks.push(talk);
  assert.deepEqual(validateContent(content),[]);
  const images = toPublishedContent(content,"2026-11-21");
  assert.equal(images.talks.at(-1).documentPdf,undefined,"图片模式不得泄露原 PDF 地址");
  assert.equal(images.talks.at(-1).documentPages.length,1);
  talk.documentMode="pdf";
  assert.deepEqual(validateContent(content),[]);
  const pdf = toPublishedContent(content,"2026-11-21");
  assert.equal(pdf.talks.at(-1).documentPdf,`${prefix}document.pdf`);
  assert.deepEqual(pdf.talks.at(-1).documentPages,[],"PDF 模式只发布原文件");
  assert.equal(talk.documentPages.length,1,"投影不得破坏本机切换资料");
  talk.published=false;
  assert.equal(toPublishedContent(content,"2026-11-21").talks.some(item=>item.id===talk.id),false);
  talk.documentPdf="/images/talk-documents/other/doc-0123456789abcdefabcd/document.pdf";
  expectError(content,/不安全的原 PDF 路径/);
  talk.documentPdf=`${prefix}../document.pdf`;
  expectError(content,/不安全的原 PDF 路径/);
  talk.documentPdf=`${prefix}document.pdf`;
  talk.documentMode="other";
  expectError(content,/展示方式不正确/);
  talk.documentMode="images";
  talk.documentPages=[];
  expectError(content,/先生成页面图片/);
  talk.documentMode="pdf";
  assert.deepEqual(validateContent(content),[]);
}

{
  const content = copy();
  const entry = { id:"series-entry", title:"连载测试", published:true, featured:false, highlights:[], tags:[], links:[], series:"一个持续更新的系列", seriesOrder:2, body:"## 第二篇\n\n正文", bodyFormat:"markdown" };
  for (const key of ["notes", "talks", "outsideResearch"]) {
    content[key] = [structuredClone(entry)];
    assert.deepEqual(validateContent(content), [], `${key} 支持连载`);
  }
  const published = toPublishedContent(content);
  assert.equal(published.notes[0].seriesOrder, 2);
  assert.equal(published.notes[0].body, entry.body);
  content.notes[0].seriesOrder = "2";
  expectError(content, /系列篇序/);
  content.notes[0].seriesOrder = 0;
  expectError(content, /系列篇序/);
  content.notes[0].seriesOrder = 1;
  content.notes[0].series = "";
  expectError(content, /先填写系列名称/);
  content.notes[0].series = 123;
  expectError(content, /系列名称/);
  content.notes[0].series = "长".repeat(121);
  expectError(content, /系列名称/);
  delete content.notes[0].seriesOrder;
  delete content.notes[0].series;
  assert.deepEqual(validateContent(content), [], "旧单篇不必设置系列");
}

console.log("内容模型、独立设置、博客系列与 PDF / 图片展示选择测试通过。");
