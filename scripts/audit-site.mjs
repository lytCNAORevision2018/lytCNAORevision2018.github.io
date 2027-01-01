import { access, readFile, readdir, stat } from "node:fs/promises";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseTalkDocumentPdf, resolvedWebsiteProfile, talkDocumentFiles, validateContent, documentItems } from "../tools/site-manager/lib/content.mjs";
import { auditArticleFiles, articleFiles, renderBody } from "../tools/site-manager/lib/articles.mjs";
import { readingSections, awardCategory, awardCategories } from "../tools/site-manager/public/content-options.mjs";
import { collectPublishedBodyImages, pointsToBodyImages, verifyBodyImageFile } from "../tools/site-manager/lib/body-images.mjs";
import { maxBodyImageBytes } from "../tools/site-manager/public/body-images.mjs";
import { resolveTimeline } from "../tools/site-manager/public/timeline-options.mjs";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(scriptDirectory, "..");
const expectedOrigin = "https://lytcnaorevision2018.github.io";
const expectedSite = new URL(expectedOrigin);
const ignoredDirectories = new Set([".git", ".site-manager", "_site", "node_modules", "tmp", "vendor"]);
const textExtensions = new Set([".html", ".md", ".markdown", ".json", ".scss", ".yml", ".yaml"]);
const forbiddenTemplateAssets = new Set([
  "images/500x300.png",
  "images/bio-photo.jpg",
  "images/bio-photo-2.jpg",
  "images/editing-talk.png",
  "images/profile.png"
]);
const errors = [];
const allowedExternalLinks = new Set();

function parseAuditLink(value, base = expectedSite) {
  const normalized = typeof value === "string" ? value.trim().replace(/&amp;/gi, "&") : "";
  if (!normalized) return null;
  try { return new URL(normalized, base); } catch { return null; }
}

function isHttpLink(url) {
  return url !== null && (url.protocol === "http:" || url.protocol === "https:");
}

function isSiteLink(url) {
  return isHttpLink(url) && url.hostname.replace(/\.$/u, "") === expectedSite.hostname;
}

function recognizePdf(url) {
  if (!isHttpLink(url)) return false;
  let target = url.pathname + url.search + url.hash;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try { target = decodeURIComponent(target); } catch { break; }
  }
  return /\.pdf(?:$|[/?#&=])/i.test(target)
    || /(?:^|[?&#])(?:format|type|download|file|filename)=[^&#]*\bpdf\b/i.test(target)
    || /application\/pdf/i.test(target);
}

function allowExternalLink(value) {
  const url = parseAuditLink(value);
  if (isHttpLink(url) && !isSiteLink(url) && !url.username && !url.password) allowedExternalLinks.add(url.href);
}

async function collectReadingLinks(content) {
  for (const key of readingSections) for (const item of content[key] || []) {
    if (!item.published) continue;
    for (const link of item.links || []) allowExternalLink(link.url);
    if (item.body && item.readingMode !== "external" && item.readingMode !== "summary") {
      try {
        for (const url of (await renderBody(item.body, item.bodyFormat || "markdown")).links) allowExternalLink(url);
      }
      catch (error) { fail(`“${item.title}”正文：${error.message}`); }
    }
  }
  for (const key of ["education", "awards", "skills"]) for (const item of content[key] || []) if (item.published) {
    for (const link of item.links || []) allowExternalLink(link.url);
  }
  for (const item of content.website?.timeline?.manual || []) if (item.published) allowExternalLink(item.url);
}

function fail(message) {
  errors.push(message);
}

function publicPdfPaths(content) {
  return new Set(documentItems(content).filter((talk) => talk.published && talk.documentMode === "pdf" && parseTalkDocumentPdf(talk.documentPdf)?.itemId === talk.documentOwner).map((talk) => talk.documentPdf));
}

function allowedPdfUrl(url, allowed) {
  if (!isHttpLink(url) || url.username || url.password) return false;
  if (isSiteLink(url)) return url.origin === expectedOrigin && !url.search && allowed.has(url.pathname);
  return allowedExternalLinks.has(url.href);
}

async function auditPdfFile(path, root, allowed) {
  const name = `/${relative(root, path).replaceAll("\\", "/")}`;
  if (!allowed.has(name)) { fail(`存在未选择公开的 PDF：${name}`); return; }
  const bytes = await readFile(path);
  if (bytes.length > 20 * 1024 * 1024 || bytes.subarray(0, 5).toString("ascii") !== "%PDF-" || !bytes.includes(Buffer.from("%%EOF"))) fail(`PDF 文件不完整或超过 20 MB：${name}`);
}

async function auditTalkDocumentTree(root, content) {
  const expected = new Set(documentItems(content).filter((talk) => talk.published).flatMap(talkDocumentFiles));
  const files = await walk(resolve(root, "images", "talk-documents"), { ignore: new Set() });
  const actual = new Set(files.map((path) => `/${relative(root, path).replaceAll("\\", "/")}`));
  for (const file of expected) if (!actual.has(file)) fail(`公开讲义文件不存在：${file}`);
  for (const file of actual) if (!expected.has(file)) fail(`存在未选择公开的讲义文件：${file}`);
}

async function auditBodyImageTree(root, content) {
  let approved;
  try { approved = await collectPublishedBodyImages(content); }
  catch (error) { fail(error.message); return new Set(); }
  const actual = new Set();
  async function visit(directory) {
    if (!(await exists(directory))) return;
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        await visit(path);
        continue;
      }
      const reference = `/${relative(root, path).replaceAll("\\", "/")}`;
      if (!entry.isFile() || !approved.has(reference)) {
        fail(`存在未选择公开的正文图片文件：${reference}`);
        continue;
      }
      actual.add(reference);
      try {
        if ((await stat(path)).size > maxBodyImageBytes) throw new Error(`正文图片超过 5 MB：${reference}`);
        verifyBodyImageFile(await readFile(path), reference);
      } catch (error) { fail(error.message); }
    }
  }
  await visit(resolve(root, "images", "body-images"));
  for (const reference of approved) if (!actual.has(reference)) fail(`公开正文图片不存在：${reference}`);
  return approved;
}

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function walk(directory, { ignore = ignoredDirectories } = {}) {
  const files = [];
  if (!(await exists(directory))) return files;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && ignore.has(entry.name)) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(path, { ignore }));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

function displayPath(path) {
  return relative(repositoryRoot, path).replaceAll("\\", "/");
}

function extractAttribute(html, tagPattern, attribute) {
  const match = html.match(tagPattern);
  if (!match) return "";
  return match[0].match(new RegExp(`${attribute}=["']([^"']*)["']`, "i"))?.[1] || "";
}

function documentUrlPath(siteDirectory, filePath) {
  const relativePath = relative(siteDirectory, filePath).replaceAll("\\", "/");
  if (relativePath === "index.html") return "/";
  if (relativePath.endsWith("/index.html")) return `/${relativePath.slice(0, -"index.html".length)}`;
  return `/${relativePath}`;
}

async function resolveBuiltTarget(siteDirectory, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  const relativePath = decoded.replace(/^\/+/, "");
  const candidates = [];
  if (!relativePath || decoded.endsWith("/")) candidates.push(resolve(siteDirectory, relativePath, "index.html"));
  else {
    candidates.push(resolve(siteDirectory, relativePath));
    if (!extname(relativePath)) {
      candidates.push(resolve(siteDirectory, `${relativePath}.html`));
      candidates.push(resolve(siteDirectory, relativePath, "index.html"));
    }
  }
  const rootPrefix = `${siteDirectory}${sep}`;
  for (const candidate of candidates) {
    if (candidate !== siteDirectory && !candidate.startsWith(rootPrefix)) continue;
    if (await exists(candidate) && (await stat(candidate)).isFile()) return true;
  }
  return false;
}

function contentLinks(content) {
  const links = [];
  for (const url of Object.values(content.profile?.links || {})) {
    if (url) links.push(url);
  }
  for (const key of ["education", "projects", "experiences", "awards", "talks", "notes", "outsideResearch", "skills"]) {
    for (const item of content[key] || []) {
      for (const link of item.links || []) if (link.url) links.push(link.url);
    }
  }
  for (const item of content.website?.timeline?.manual || []) if (item.published && item.url) links.push(item.url);
  for (const item of content.website?.timeline?.rendered?.entries || []) if (item.url) links.push(item.url);
  return links;
}

async function auditSource() {
  const contentPath = resolve(repositoryRoot, "_data", "site_content.json");
  const content = JSON.parse(await readFile(contentPath, "utf8"));
  await collectReadingLinks(content);
  const allowedPdfs = publicPdfPaths(content);
  for (const message of validateContent(content)) fail(`内容数据：${message}`);
  if (content.website?.timeline) {
    const timeline = content.website.timeline;
    if ((timeline.manual || []).some(item => item.published !== true)) fail("公开时间轴设置包含未选择公开的手工事件。");
    if (JSON.stringify(timeline.rendered) !== JSON.stringify(resolveTimeline(content))) fail("时间轴生成结果与原栏目、公开状态或日期设置不一致，请通过管理器重新发布。");
  }

  if (!content.meta?.siteUrl?.startsWith("https://") || !content.meta.siteUrl.endsWith("/")) {
    fail("meta.siteUrl 必须是以 / 结尾的 HTTPS 地址。");
  }
  if (/example\.com|name@name\.com|lorem ipsum|name name/i.test(JSON.stringify(content))) {
    fail("公开内容仍包含模板占位信息。");
  }

  const allFiles = await walk(repositoryRoot);
  for (const path of allFiles) {
    const name = displayPath(path);
    if (forbiddenTemplateAssets.has(name) || name.startsWith("_drafts/") || name.startsWith("_data/comments/")) {
      fail(`仓库仍包含模板占位资源：${name}`);
    }
    if (extname(path).toLowerCase() === ".pdf") await auditPdfFile(path, repositoryRoot, allowedPdfs);
  }

  const publicSourceRoots = ["_data", "_includes", "_layouts", "_pages"].map((path) => resolve(repositoryRoot, path));
  const publicSourceFiles = (await Promise.all(publicSourceRoots.map((path) => walk(path, { ignore: new Set() })))).flat();
  publicSourceFiles.push(resolve(repositoryRoot, "_config.yml"));
  for (const path of publicSourceFiles) {
    if (!textExtensions.has(extname(path).toLowerCase())) continue;
    const text = await readFile(path, "utf8");
    const name = displayPath(path);
    if (/name name|name@name\.com|github university|paper title number|teaching experience|skill 1|your name|lorem ipsum/i.test(text)) {
      fail(`${name} 仍包含模板占位信息。`);
    }
    for (const match of (name === "_data/site_content.json" ? "" : text).matchAll(/(?:https?:\/\/|\/)[^\s"'<>]*\.pdf(?:[?#][^\s"'<>]*)?/gi)) {
      if (!allowedPdfUrl(parseAuditLink(match[0]), allowedPdfs)) fail(`${name} 含有未选择公开的 PDF 引用：${match[0]}`);
    }
    if (/\b(?:paperurl|slidesurl|bibtexurl)\b|Download (?:Paper|Slides|Bibtex)/i.test(text)) {
      fail(`${name} 仍保留旧的下载模板字段。`);
    }
    if (/\bjavascript\s*:/i.test(text)) fail(`${name} 含有 javascript: 地址。`);
    if (/href\s*=\s*["'][^"']*\/files\//i.test(text)) fail(`${name} 含有不受控的 /files/ 链接。`);
  }

  const config = await readFile(resolve(repositoryRoot, "_config.yml"), "utf8");
  const configUrl = config.match(/^url\s*:\s*([^\s#]+)/m)?.[1] || "";
  if (configUrl !== expectedOrigin) fail(`_config.yml 的 url 必须是 ${expectedOrigin}。`);
  if (!/^locale\s*:\s*["']?zh-CN["']?\s*$/m.test(config)) fail("_config.yml 的 locale 必须是 zh-CN。");
  if (/^\s*-\s+files\s*$/m.test(config)) fail("_config.yml 不得强制发布 files 目录。");

  const themeSource = await readFile(resolve(repositoryRoot, "_sass", "_themes.scss"), "utf8");
  const baseSource = await readFile(resolve(repositoryRoot, "_sass", "layout", "_base.scss"), "utf8");
  const managerCss = await readFile(resolve(repositoryRoot, "tools", "site-manager", "public", "app.css"), "utf8");
  for (const font of ["Noto Sans SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei"]) {
    if (!themeSource.includes(`"${font}"`)) fail(`网站字体栈缺少 ${font}。`);
    if (!managerCss.includes(`"${font}"`)) fail(`管理器字体栈缺少 ${font}。`);
  }
  if (!/body\s*\{[\s\S]*?font-family:\s*\$global-font-family/m.test(baseSource)) fail("正文没有使用指定的全局字体栈。");

  const pageFiles = await walk(resolve(repositoryRoot, "_pages"), { ignore: new Set() });
  const permalinks = new Set(["/"]);
  for (const path of pageFiles) {
    if (!textExtensions.has(extname(path).toLowerCase())) continue;
    const text = await readFile(path, "utf8");
    const permalink = text.match(/^permalink:\s*["']?([^\s"']+)/m)?.[1];
    if (permalink) permalinks.add(permalink);
  }
  async function sourceLinkExists(url) {
    let pathname;
    try { pathname = decodeURIComponent(url.pathname); } catch { return false; }
    if (permalinks.has(pathname) || permalinks.has(pathname.endsWith("/index.html") ? pathname.slice(0, -10) : pathname + "/")) return true;
    return resolveBuiltTarget(repositoryRoot, url.pathname);
  }
  for (const link of contentLinks(content)) {
    const url = parseAuditLink(link);
    if (recognizePdf(url) && !allowedPdfUrl(url, allowedPdfs)) fail(`时间轴或资料链接引用了未选择公开的 PDF：${link}`);
    if (isSiteLink(url) && !(await sourceLinkExists(url))) fail(`站内链接不存在：${link}`);
  }
  if (content.profile.avatar && !content.profile.avatar.includes("://")) {
    const avatarPath = resolve(repositoryRoot, "images", content.profile.avatar);
    if (!(await exists(avatarPath))) fail(`头像文件不存在：images/${content.profile.avatar}`);
  }
  const websiteAvatar = content.website?.profile?.avatar;
  if (websiteAvatar && !websiteAvatar.includes("://")) {
    if (!(await exists(resolve(repositoryRoot, "images", websiteAvatar)))) fail(`网站独立头像文件不存在：images/${websiteAvatar}`);
  }
  await auditTalkDocumentTree(repositoryRoot, content);
  await auditBodyImageTree(repositoryRoot, content);
  try { for(const error of await auditArticleFiles(repositoryRoot,content))fail(error); }catch(error){fail(error.message);}
  for(const key of readingSections)for(const item of content[key] || [])if(item.published && item.body && item.readingMode !== "external" && item.readingMode !== "summary") {
    try { for(const url of (await renderBody(item.body,item.bodyFormat || "markdown")).links) {
      const link = parseAuditLink(url);
      if (!isSiteLink(link)) continue;
      const pathname = decodeURIComponent(link.pathname);
      if (pathname.startsWith("/images/talk-documents/") && !documentItems(content).filter(i=>i.published).flatMap(talkDocumentFiles).includes(pathname)) fail(`正文引用了未选择公开的附件：${pathname}`);
      if (recognizePdf(link) && !allowedPdfUrl(link, allowedPdfs)) fail(`正文引用了未选择公开的 PDF：${url}`);
      if (!(await sourceLinkExists(link))) fail(`正文站内链接不存在：${url}`);
    }}catch(error){fail(error.message);}
  }
}

async function auditBuiltSite(siteDirectory) {
  const managedContent = JSON.parse(await readFile(resolve(repositoryRoot, "_data", "site_content.json"), "utf8"));
  await collectReadingLinks(managedContent);
  try {
    const expected = await articleFiles(managedContent);
    for(const file of await walk(resolve(siteDirectory,"reading"),{ignore:new Set()}))if(!expected.has(relative(resolve(siteDirectory,"reading"),file).replaceAll("\\","/")))fail(`成品存在未选择公开的独立内容页：${file}`);
    for(const path of expected.keys())if(!(await exists(resolve(siteDirectory,"reading",path))))fail(`成品缺少独立内容页：reading/${path}`);
  }catch(error){fail(error.message);}
  const allowedPdfs = publicPdfPaths(managedContent);
  await auditTalkDocumentTree(siteDirectory, managedContent);
  const approvedBodyImages = await auditBodyImageTree(siteDirectory, managedContent);
  const files = await walk(siteDirectory, { ignore: new Set() });
  for (const path of files) {
    if (extname(path).toLowerCase() === ".pdf") await auditPdfFile(path, siteDirectory, allowedPdfs);
  }

  const htmlFiles = files.filter((path) => extname(path).toLowerCase() === ".html");
  if (htmlFiles.length === 0) fail("构建目录中没有 HTML 页面。");
  for (const path of htmlFiles) {
    const html = await readFile(path, "utf8");
    const name = relative(siteDirectory, path).replaceAll("\\", "/");
    const isRedirect = /http-equiv=["']refresh["']/i.test(html);
    const timeline = managedContent.website?.timeline;
    const timelineData = timeline?.rendered;
    const isHome = documentUrlPath(siteDirectory, path) === "/";
    const timelineExpected = isHome && timeline?.visible === true && timelineData?.entries?.length > 0;
    const timelineFound = /\bid=["']home-timeline["']/.test(html);
    if (timelineFound !== Boolean(timelineExpected)) fail(`${name} 的首页时间轴整体显示状态与设置不一致。`);
    const timelineKeys = [...html.matchAll(/\bdata-timeline-key\s*=\s*["']([^"']+)["']/gi)].map(match => match[1]);
    const timelinePanels = [...html.matchAll(/<section\b[^>]*\bdata-timeline-panel\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/section>/gi)];
    if (/<[^>]*\bdata-timeline-view\s*=/i.test(html)) fail(`${name} 仍包含应仅留在本地的时间轴样式切换按钮。`);
    if (timelineKeys.length && !timelineExpected) fail(`${name} 在首页时间轴关闭或无公开条目时仍输出事件。`);
    if (timelinePanels.length && !timelineExpected) fail(`${name} 在首页时间轴关闭或无公开条目时仍输出面板。`);
    if (timelineExpected) {
      const view = timeline.view || "combined";
      const selectedPanels = view === "combined" ? ["gantt", "timeline"] : [view];
      const panelNodes = { gantt: timelineData.intervals || [], timeline: timelineData.milestones || [], calendar: timelineData.calendarEvents || [] };
      const expectedKeys = new Set(selectedPanels.flatMap(panel => panelNodes[panel] || []).map(item => item.key));
      const actualPanels = timelinePanels.map(match => match[1]);
      if (JSON.stringify(actualPanels) !== JSON.stringify(selectedPanels)) fail(`${name} 的首页时间轴输出了非所选样式，或缺少所选样式。`);
      for (const [, panel, panelHtml] of timelinePanels) {
        const actual = [...panelHtml.matchAll(/\bdata-timeline-key\s*=\s*["']([^"']+)["']/gi)].map(match => match[1]).sort();
        const expected = (panelNodes[panel] || []).map(item => item.key).sort();
        if (JSON.stringify(actual) !== JSON.stringify(expected)) fail(`${name} 的首页时间轴面板 ${panel} 包含重复、遗漏或不属于该样式的事件。`);
      }
      if (timelineKeys.length !== expectedKeys.size) fail(`${name} 的首页时间轴包含重复或位于面板外的事件。`);
      for (const key of expectedKeys) if (!timelineKeys.includes(key)) fail(`${name} 的首页时间轴缺少所选样式中的公开事件：${key}`);
      for (const key of timelineKeys) if (!expectedKeys.has(key)) fail(`${name} 存在非当前公开时间轴的事件：${key}`);
      if (!(await exists(resolve(siteDirectory,"assets/js/timeline.js")))) fail("构建产物缺少时间轴交互脚本。");
    }
    const awardsHidden = managedContent.website?.awards?.visible === false;
    if (awardsHidden) {
      if (/class="award-group"|id="section-(?:cv-)?awards"/.test(html)) fail(`${name} 在全站关闭荣誉与奖项后仍显示荣誉条目。`);
      if (/data-timeline-section=["']awards["']/.test(html)) fail(`${name} 在全站关闭荣誉与奖项后仍输出关联时间轴事件。`);
      const managedNavigation = html.match(/<nav\b[^>]*aria-label=["']主导航["'][^>]*>[\s\S]*?<\/nav>/i)?.[0] || "";
      const managedLinks = documentUrlPath(siteDirectory, path) === '/sitemap/' ? html : managedNavigation;
      if (!isRedirect && /<a\b[^>]*href=["'](?:https:\/\/lytcnaorevision2018\.github\.io)?\/awards\/["']/i.test(managedLinks)) fail(`${name} 在全站关闭荣誉与奖项后仍保留导航或地图入口。`);
      if (documentUrlPath(siteDirectory, path) === '/awards/') {
        if (!/class="awards-unavailable"/.test(html)) fail(`${name} 缺少已关闭栏目提示。`);
        if (!/<meta\b[^>]*name=["']robots["'][^>]*content=["']noindex, nofollow["']/i.test(html)) fail(`${name} 在栏目关闭后缺少 noindex。`);
      }
    }
    if(["/awards/","/cv/"].includes(documentUrlPath(siteDirectory,path))) {
      const groups=[...html.matchAll(/<div class="award-group" data-award-category="([^"]+)">([\s\S]*?)(?=<div class="award-group"|<\/section>)/g)];
      const cvAwardsHidden = documentUrlPath(siteDirectory,path) === '/cv/' && (managedContent.website?.cv?.visible === false || managedContent.website?.cv?.sections?.awards === false);
      const publishedAwards=awardsHidden || cvAwardsHidden ? [] : managedContent.awards.filter(item=>item.published);
      const expectedGroups=Object.entries(awardCategories).map(([category,label])=>({category,label,count:publishedAwards.filter(item=>awardCategory(item) === category).length})).filter(group=>group.count > 0);
      const actualGroups=groups.map(group=>({category:group[1],label:group[2].match(/^<h3>(.*?)<\/h3>/)?.[1],count:[...group[2].matchAll(/<article class="content-entry">/g)].length}));
      if(JSON.stringify(expectedGroups) !== JSON.stringify(actualGroups))fail(`${name} 的荣誉称号 / 竞赛奖项 / 奖学金分组不一致：应为 ${JSON.stringify(expectedGroups)}，实际 ${JSON.stringify(actualGroups)}`);
    }
    if (!isRedirect && !/<html\b[^>]*\blang=["']zh-CN["']/i.test(html)) fail(`${name} 缺少规范的 lang=zh-CN。`);
    if (!/<meta\b[^>]*charset=["']?utf-8/i.test(html)) fail(`${name} 缺少 UTF-8 charset。`);
    if (/\bjavascript\s*:/i.test(html)) fail(`${name} 含有 javascript: 地址。`);
    if (/<a\b[^>]*\bhref=["']\s*["']/i.test(html)) fail(`${name} 含有空的可点击链接。`);

    if (!isRedirect) {
      const title = html.match(/<title>([\s\S]*?)<\/title>/i)?.[1].trim() || "";
      if (!title) fail(`${name} 缺少页面标题。`);
      const description = extractAttribute(html, /<meta\b[^>]*\bname=["']description["'][^>]*>/i, "content");
      if (!description) fail(`${name} 缺少 meta description。`);
      const canonical = extractAttribute(html, /<link\b[^>]*\brel=["']canonical["'][^>]*>/i, "href");
      if (!canonical.startsWith(`${expectedOrigin}/`)) fail(`${name} 的 canonical 地址不正确：${canonical || "缺失"}`);
      const ogLocale = extractAttribute(html, /<meta\b[^>]*\bproperty=["']og:locale["'][^>]*>/i, "content");
      if (ogLocale !== "zh_CN") fail(`${name} 的 og:locale 必须是 zh_CN。`);
      if (!/<meta\b[^>]*\bproperty=["']og:type["'][^>]*>/i.test(html)) fail(`${name} 缺少 og:type。`);
      const ogDescription = extractAttribute(html, /<meta\b[^>]*\bproperty=["']og:description["'][^>]*>/i, "content");
      if (!ogDescription) fail(`${name} 缺少 og:description。`);
      const ogUrl = extractAttribute(html, /<meta\b[^>]*\bproperty=["']og:url["'][^>]*>/i, "content");
      if (ogUrl !== canonical) fail(`${name} 的 og:url 与 canonical 不一致。`);
      const ogImage = extractAttribute(html, /<meta\b[^>]*\bproperty=["']og:image["'][^>]*>/i, "content");
      if (!ogImage.startsWith(`${expectedOrigin}/`)) fail(`${name} 的 og:image 不是完整站点地址。`);

      let hasPersonData = false;
      for (const scriptMatch of html.matchAll(/<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
        try {
          const structuredData = JSON.parse(scriptMatch[1]);
          if (structuredData["@type"] === "Person") {
            hasPersonData = true;
            const expectedProfile = documentUrlPath(siteDirectory, path) === "/cv/" && managedContent.website?.cv?.visible !== false ? managedContent.profile : resolvedWebsiteProfile(managedContent);
            if (structuredData.name !== expectedProfile.name) fail(`${name} 的 Person JSON-LD 姓名与内容源不一致。`);
          }
        } catch {
          fail(`${name} 含有无效的 JSON-LD。`);
        }
      }
      if (!hasPersonData) fail(`${name} 缺少 Person JSON-LD。`);
    }

    const pageUrl = new URL(documentUrlPath(siteDirectory, path), `${expectedOrigin}/`);
    for (const match of html.matchAll(/<(a|link|img|script|object|iframe)\b[^>]*\b(href|src|data)=["']([^"']+)["'][^>]*>/gi)) {
      const tag = match[0];
      const value = match[3].trim();
      if (!value || value.startsWith("#") || /^(?:mailto|tel|data|blob):/i.test(value)) continue;
      const url = parseAuditLink(value, pageUrl);
      if (!url) {
        fail(`${name} 含有无效地址：${value}`);
        continue;
      }
      if (recognizePdf(url) && !allowedPdfUrl(url, allowedPdfs)) fail(`${name} 含有未选择公开的 PDF 地址：${value}`);
      if (pointsToBodyImages(url.href, expectedOrigin) && !approvedBodyImages.has(url.pathname)) fail(`${name} 引用了未选择公开的正文图片：${value}`);
      if (isSiteLink(url) && !(await resolveBuiltTarget(siteDirectory, url.pathname))) {
        fail(`${name} 的站内资源不存在：${value}`);
      }
      if (match[1].toLowerCase() === "a" && !isSiteLink(url) && /target=["']_blank["']/i.test(tag)) {
        const relValue = extractAttribute(tag, /<a\b[^>]*>/i, "rel");
        if (!/\bnoopener\b/.test(relValue) || !/\bnoreferrer\b/.test(relValue)) {
          fail(`${name} 的外部新窗口链接缺少 noopener noreferrer：${value}`);
        }
      }
    }
  }

  const sitemapPath = resolve(siteDirectory, "sitemap.xml");
  if (!(await exists(sitemapPath))) fail("构建产物缺少 XML 网站地图。");
  else {
    const sitemap = await readFile(sitemapPath, "utf8");
    const awardLocation = `<loc>${expectedOrigin}/awards/</loc>`;
    if (managedContent.website?.awards?.visible === false && sitemap.includes(awardLocation)) fail("全站关闭荣誉与奖项后，XML 网站地图仍包含栏目地址。");
    if (managedContent.website?.awards?.visible !== false && !sitemap.includes(awardLocation)) fail("荣誉与奖项开启时，XML 网站地图缺少栏目地址。");
  }

  const cssPath = resolve(siteDirectory, "assets", "css", "main.css");
  if (!(await exists(cssPath))) fail("构建产物缺少 assets/css/main.css。");
  else {
    const css = await readFile(cssPath, "utf8");
    for (const font of ["Noto Sans SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei"]) {
      if (!css.includes(font)) fail(`构建后的 CSS 缺少指定字体 ${font}。`);
    }
  }

  const manifestPath = resolve(siteDirectory, "images", "manifest.json");
  if (!(await exists(manifestPath))) fail("构建产物缺少 images/manifest.json。");
  else {
    try {
      const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
      if (manifest.name !== managedContent.meta.siteTitle) fail("Web App Manifest 名称与内容源不一致。");
    } catch {
      fail("构建后的 Web App Manifest 不是有效 JSON。");
    }
  }
}

const siteArgumentIndex = process.argv.indexOf("--site");
if (siteArgumentIndex >= 0) {
  const sitePath = process.argv[siteArgumentIndex + 1];
  if (!sitePath) fail("--site 后必须提供构建目录。");
  else await auditBuiltSite(resolve(repositoryRoot, sitePath));
} else {
  await auditSource();
}

if (errors.length > 0) {
  console.error("网站审计失败：");
  errors.forEach((message) => console.error(`- ${message}`));
  process.exitCode = 1;
} else {
  console.log(siteArgumentIndex >= 0 ? "构建产物审计通过。" : "发布前网站审计通过。");
}
