import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  renderBody,
  articleFiles,
  auditArticleFiles,
  syncArticleFiles,
  hasArticle,
} from "../tools/site-manager/lib/articles.mjs";
import {
  documentOwner,
  validateContent,
  toPublishedContent,
  documentItems,
} from "../tools/site-manager/lib/content.mjs";
import {
  identifyLink,
  awardCategory,
  readingSections,
} from "../tools/site-manager/public/content-options.mjs";
import { contentTestFixture } from "./content-test-fixture.mjs";
const publishedSource = JSON.parse(
  await readFile(
    new URL("../_data/site_content.json", import.meta.url),
    "utf8",
  ),
);
assert.deepEqual(validateContent(publishedSource), [], "当前公开内容必须通过校验");
const base = contentTestFixture();
const entry = (id, extra = {}) => ({
  id,
  title: "中文课程与实践",
  published: true,
  featured: false,
  highlights: [],
  tags: [],
  links: [],
  ...extra,
});

const markdown = await renderBody(
  "## 第一讲\n\n中文 $x^2$、\\(y+1\\)。\n\n$$\n\\int_0^1 x^2\\,dx=\\frac{1}{3}\n$$\n\n| 周次 | 内容 |\n| --- | --- |\n| 1 | 基础 |\n\n```js\nconst x = '<script>';\n```\n\n[预印本](https://arxiv.org/abs/2301.12345v2)\n\n[报告](https://materials.invalid/report.pdf)\n\n<script>alert(1)</script>\n\n{{ site.secret }}",
);
assert.match(markdown.html, /katex-mathml/);
assert.match(markdown.html, /katex-display/);
assert.match(markdown.html, /<table>/);
assert.match(markdown.html, /rel="noopener noreferrer"/);
assert.ok(!markdown.html.includes("<script>"));
assert.equal(markdown.toc[0].title, "第一讲");
assert.equal(markdown.links.length, 2);
assert.match((await renderBody("\\[a+b\\]")).html, /katex-display/);
assert.ok(
  !(await renderBody("`$not math$`\n\n```tex\n$x$\n```")).html.includes(
    "katex",
  ),
);
await assert.rejects(
  renderBody("$\\notARealCommand{x}$"),
  /Undefined control sequence/,
);
await assert.rejects(renderBody("[越界](/%2e%2e/private)"), /不安全/);
await assert.rejects(renderBody("[旧路径](/files/a.pdf)"), /不安全/);
await assert.rejects(renderBody("x".repeat(200001)), /200000/);

const tex = String.raw`\documentclass{ctexart}
\usepackage{amsmath,amssymb}
\newcommand{\RR}{\mathbb{R}}
\title{中文讲义}\author{测试作者}
\begin{document}\maketitle
\section{课程介绍}令 $x\in\RR$。
\subsection{推导}
\begin{align}a&=b+c\\d&=e+f\end{align}
\begin{itemize}\item 第一项\item 第二项\end{itemize}
\begin{tabular}{cc}主题&材料\\中文&说明\end{tabular}
\href{https://arxiv.org/abs/math/0309136v1}{阅读预印本}
\end{document}`;
const latex = await renderBody(tex, "latex");
assert.match(latex.html, /课程介绍/);
assert.match(latex.html, /katex-display/);
assert.match(latex.html, /<table>/);
assert.match(latex.html, /第一项/);
assert.equal(latex.links[0], "https://arxiv.org/abs/math/0309136v1");
const theorem = await renderBody(
  String.raw`\documentclass{article}\newtheorem{theorem}{定理}\begin{document}\begin{theorem}If $a=b$, then $b=a$.\end{theorem}\begin{proof}Obvious.\end{proof}\end{document}`,
  "latex",
);
assert.match(theorem.html, /定理 1/);
assert.match(theorem.html, /Obvious/);
assert.match(
  (
    await renderBody(
      String.raw`\begin{document}$a<b$, $a\&b$\end{document}`,
      "latex",
    )
  ).html,
  /katex/,
);
const references = await renderBody(
  String.raw`\documentclass{article}\begin{document}\section{引言}\label{sec:intro}第 \ref{sec:intro} 节。\begin{equation}\label{eq:one}a=b\end{equation}见式 \eqref{eq:one}。\end{document}`,
  "latex",
);
assert.match(references.html, /href="#part-1"/);
assert.match(references.html, /id="equation-1"/);
assert.match(references.html, /href="#equation-1"/);
await assert.rejects(
  renderBody(
    String.raw`\begin{document}参见 \ref{missing}\end{document}`,
    "latex",
  ),
  /未找到交叉引用/,
);
const tagged = await renderBody(
  String.raw`\begin{document}\begin{equation}\label{eq:a}a=b\tag{A}\end{equation}见 \eqref{eq:a}\end{document}`,
  "latex",
);
assert.match(tagged.html, />\(A\)<\/a>/);
await assert.rejects(
  renderBody(
    String.raw`\begin{document}\begin{align}a&=b\label{one}\\c&=d\label{two}\end{align}\end{document}`,
    "latex",
  ),
  /多个标签/,
);
for (const source of [
  String.raw`\input{/etc/passwd}`,
  String.raw`\write18{echo test}`,
  String.raw`\begin{document}\unknownCommand{不可丢弃}\end{document}`,
  String.raw`\begin{document}\begin{tikzpicture}\draw (0,0)--(1,1);\end{tikzpicture}\end{document}`,
])
  await assert.rejects(renderBody(source, "latex"));
await assert.rejects(
  renderBody(
    String.raw`\begin{document}\includegraphics{C:/private/avatar.png}\end{document}`,
    "latex",
  ),
);
await assert.rejects(
  renderBody(
    String.raw`\begin{document}\href{javascript:alert(1)}{unsafe}\end{document}`,
    "latex",
  ),
);

for (const url of [
  "https://arxiv.org/abs/2301.12345v2",
  "https://arxiv.org/html/2301.12345v2",
  "https://arxiv.org/pdf/2301.12345.pdf",
  "https://arxiv.org/abs/math/0309136v1",
  "https://export.arxiv.org/pdf/hep-th/9901001",
])
  assert.equal(identifyLink(url).kind, "arxiv", url);
assert.equal(
  identifyLink("https://arxiv.org.evil.invalid/abs/2301.12345").kind,
  "web",
);
assert.equal(
  identifyLink("https://arxiv.org/pdf/2301.12345", "pdf").kind,
  "pdf",
);
assert.equal(identifyLink("https://github.com/person/project").kind, "code");
assert.equal(identifyLink("https://materials.invalid/report.pdf").kind, "pdf");
for (const [item, expected] of [
  [{ title: "优秀毕业生" }, "honor"],
  [{ title: "校级三好学生" }, "honor"],
  [{ title: "数学建模竞赛一等奖" }, "competition"],
  [{ title: "竞赛优秀组织奖项" }, "competition"],
  [{ title: "学习优秀奖学金" }, "scholarship"],
  [{ title: "创新创业一等奖学金" }, "scholarship"],
  [{ title: "Scholarship for Excellence" }, "scholarship"],
  [{ title: "学习优秀奖学金", category: "award" }, "scholarship"],
  [{ title: "数学建模竞赛一等奖", category: "award" }, "competition"],
  [{ title: "优秀毕业生", category: "award" }, "competition"],
  [{ title: "学习优秀奖学金", category: "competition" }, "competition"],
  [{ title: "竞赛一等奖", category: "scholarship" }, "scholarship"],
  [{ title: "学习优秀奖学金", category: "honor" }, "honor"],
]) assert.equal(awardCategory(item), expected, JSON.stringify(item));

const content = structuredClone(base);
for (const section of readingSections) {
  const owner = documentOwner(section, "shared-id");
  content[section].push(
    entry("shared-id", {
      body:
        section === "notes"
          ? tex
          : "## 中文阅读\n\n公式 $x^2$。\n\n{% endraw %}{{ site.secret }}",
      bodyFormat: section === "notes" ? "latex" : "markdown",
      documentMode: "pdf",
      documentPdf: `/images/talk-documents/${owner}/doc-0123456789abcdefabcd/document.pdf`,
    }),
  );
}
assert.equal(
  new Set(
    documentItems(content)
      .filter((i) => i.id === "shared-id")
      .map((i) => i.documentOwner),
  ).size,
  readingSections.length,
  "不同栏目相同编号的附件不得串用",
);
assert.deepEqual(validateContent(content), []);
const forged = structuredClone(content);
forged.notes.at(-1).documentPdf = forged.experiences.at(-1).documentPdf;
assert.ok(validateContent(forged).some((e) => /不安全的原 PDF/.test(e)));
content.outsideResearch.push(
  entry("private-blog", { published: false, body: "不公开的博客草稿", course: "私密分类", tags: ["私密标签"] }),
);
content.notes.at(-1).course = "最优传输与应用";
content.notes.at(-1).tags = ["中文 标签", "C++", "C#", "<script>", "A&B"];
const files = await articleFiles(toPublishedContent(content, "2026-11-22"));
assert.equal(files.size, readingSections.length);
const blog = files.get("outsideresearch/shared-id/index.html");
assert.match(blog, /&#123;% endraw %}/);
assert.ok(!blog.includes("{% endraw %}"));
assert.ok(![...files.values()].some((v) => v.includes("不公开的博客草稿")));
const noteFront = files.get("notes/shared-id/index.html").split("---\n")[1];
assert.match(noteFront, /layout: single/);
assert.match(noteFront, /categories: \["最优传输与应用"\]/, "管理器分类交给模板原生页脚使用");
assert.match(noteFront, /tags: \["中文 标签","C\+\+","C#","<script>","A&B"\]/, "原生标签保留中文、空格与符号");
assert.ok(![...files.values()].some(value => /私密分类|私密标签/.test(value)), "未公开标签不进入网页元数据");
// A series may cross sections and continue through public archived and external entries.
const seriesContent = structuredClone(content);
const seriesName = "最优传输 & 应用";
const makeEpisode = (id, title, seriesOrder, extra = {}) => entry(id, {
  title, series: seriesName, seriesOrder, readingMode: "page", ...extra
});
seriesContent.talks.push(makeEpisode("series-intro", "系列第一篇", 1, { pageSlug: "intro" }));
seriesContent.notes.push(makeEpisode("series-note", "系列第二篇", 2, { archived: true }));
seriesContent.notes.push(makeEpisode("series-private", "系列未公开篇", 3, { published: false }));
seriesContent.notes.push(makeEpisode("series-summary", "系列摘要条目", 3, { readingMode: "summary" }));
seriesContent.outsideResearch.push(makeEpisode("series-external", "系列外部后续", 4, {
  readingMode: "external", links: [{ label: "读原文", url: "https://example.org/episode" }]
}));
seriesContent.outsideResearch.push(makeEpisode("series-appendix", "系列无序附录", undefined, { series: ` ${seriesName} ` }));
assert.deepEqual(validateContent(seriesContent), []);
const seriesFiles = await articleFiles(toPublishedContent(seriesContent, "2026-11-22"));
const seriesNote = seriesFiles.get("notes/series-note/index.html");
assert.match(seriesNote, /系列目录 · 最优传输 &amp; 应用/);
assert.match(seriesNote, /aria-current="page">第 2 篇 · 系列第二篇/);
assert.match(seriesNote, /上一篇<\/span><a href="\/reading\/talks\/intro\/">第 1 篇 · 系列第一篇/);
assert.match(seriesNote, /下一篇<\/span><a href="https:\/\/example.org\/episode" target="_blank" rel="noopener noreferrer">第 4 篇 · 系列外部后续/);
const directory = seriesNote.match(/<details>.*?<\/details>/s)[0];
assert.match(directory, /系列第一篇.*系列第二篇.*系列外部后续.*系列无序附录/s);
assert.doesNotMatch(seriesNote, /系列未公开篇|系列摘要条目/);
assert.equal(seriesFiles.get("notes/shared-id/index.html"), files.get("notes/shared-id/index.html"), "旧文章的产物保持兼容");
seriesContent.talks.at(-1).published = false;
const seriesWithoutIntro = await articleFiles(toPublishedContent(seriesContent, "2026-11-22"));
assert.doesNotMatch(seriesWithoutIntro.get("notes/series-note/index.html"), /系列第一篇|上一篇/);
assert.ok(!seriesWithoutIntro.has("talks/intro/index.html"));

const withCvFile = structuredClone(content);
withCvFile.cvDocuments = [entry("resume-file", {documentMode:"pdf",documentPdf:`/images/talk-documents/${documentOwner("cvDocuments","resume-file")}/doc-0123456789abcdefabcd/document.pdf`})];
withCvFile.cvMaterials = [entry("cv-supporting-file", {documentMode:"pdf",documentPdf:`/images/talk-documents/${documentOwner("cvMaterials","cv-supporting-file")}/doc-0123456789abcdefabcd/document.pdf`})];
assert.deepEqual(validateContent(withCvFile), []);
assert.deepEqual(await articleFiles(toPublishedContent(withCvFile, "2026-12-03")), files, "简历和支撑材料均不额外生成独立阅读页");
assert.ok(hasArticle({ readingMode: "page" }));
assert.equal(hasArticle({ body: "正文", readingMode: "external" }), false);
const retained = structuredClone(content);
retained.notes.at(-1).readingMode = "external";
retained.notes.at(-1).links = [
  { label: "外部阅读", url: "https://arxiv.org/abs/2301.12345" },
];
assert.equal(
  toPublishedContent(retained, "2026-11-22").notes.at(-1).body,
  undefined,
  "外链模式保留在本机的正文不可夹带公开",
);
assert.ok(retained.notes.at(-1).body, "公开投影不能删除本机源码");
retained.notes.at(-1).links[0].kind = "web";
assert.equal(
  toPublishedContent(retained, "2026-11-22").notes.at(-1).links[0].resolvedKind,
  "web",
  "人工指定网页应覆盖 arXiv 自动识别",
);
const isolated = await mkdtemp(join(tmpdir(), "reading-audit-"));
try {
  await syncArticleFiles(isolated, content);
  assert.deepEqual(await auditArticleFiles(isolated, content), []);
  const file = join(isolated, "reading", "notes/shared-id/index.html");
  await writeFile(file,(await readFile(file,"utf8")).replaceAll("\n","\r\n"));
  assert.deepEqual(await auditArticleFiles(isolated,content),[],"Windows 换行转换不得造成内容不一致误报");
  await writeFile(file, "unexpected");
  assert.ok(
    (await auditArticleFiles(isolated, content)).some((e) => /不一致/.test(e)),
  );
  content.notes.at(-1).published = false;
  await syncArticleFiles(isolated, content);
  assert.deepEqual(await auditArticleFiles(isolated, content), []);
  await assert.rejects(readFile(file), /ENOENT/);
} finally {
  await rm(isolated, { recursive: true, force: true });
}
console.log(
  "Markdown / 中文公式、单文件 LaTeX、arXiv 与手动链接类型、附件归属、独立页同步和隐私审计测试通过。",
);
