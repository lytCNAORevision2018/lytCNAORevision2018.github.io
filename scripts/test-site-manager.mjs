import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  access,
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile
} from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { contentTestFixture } from "./content-test-fixture.mjs";

const execFileAsync = promisify(execFile);
const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const sourceRepository = resolve(scriptDirectory, "..");
const excludedCopyDirectories = new Set([".git", ".site-manager", "_site", "node_modules"]);
const baselineTalkId = "baseline-talk";
const baselineDocumentId = "doc-0123456789abcdefabcd";
const baselinePage = `/images/talk-documents/${baselineTalkId}/${baselineDocumentId}/page-001.jpg`;
const onePixelPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64"
);

function delay(milliseconds) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));
}

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function run(command, args, options = {}) {
  const result = await execFileAsync(command, args, {
    cwd: options.cwd,
    env: options.env,
    windowsHide: true,
    timeout: options.timeout || 120000,
    maxBuffer: 16 * 1024 * 1024
  });
  return { stdout: result.stdout.trim(), stderr: result.stderr.trim() };
}

async function git(repository, args, options = {}) {
  return run("git", args, { ...options, cwd: repository });
}

function minimalPdf() {
  const parts = ["%PDF-1.4\n"];
  const offsets = [0];
  const addObject = (number, body) => {
    offsets[number] = Buffer.byteLength(parts.join(""), "ascii");
    parts.push(`${number} 0 obj\n${body}\nendobj\n`);
  };
  addObject(1, "<< /Type /Catalog /Pages 2 0 R >>");
  addObject(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  addObject(3, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 72 72] /Contents 4 0 R >>");
  addObject(4, "<< /Length 0 >>\nstream\nendstream");
  const xrefOffset = Buffer.byteLength(parts.join(""), "ascii");
  parts.push("xref\n0 5\n");
  parts.push("0000000000 65535 f \n");
  for (let number = 1; number <= 4; number += 1) {
    parts.push(`${String(offsets[number]).padStart(10, "0")} 00000 n \n`);
  }
  parts.push(`trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
  return Buffer.from(parts.join(""), "ascii");
}

async function freePort() {
  const probe = http.createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const address = probe.address();
  const port = typeof address === "object" && address ? address.port : 0;
  await new Promise((resolveClose, rejectClose) => probe.close((error) => error ? rejectClose(error) : resolveClose()));
  assert.ok(port >= 1024, "未能分配测试端口");
  return port;
}

async function createFakePdfTools(root) {
  const directory = join(root, "fake-pdf-tools");
  await mkdir(directory, { recursive: true });
  const pdfinfoSource = `#!/usr/bin/env node\nif (!process.argv.includes("-v")) process.stdout.write("Pages:          1\\n");\n`;
  const pdftoppmSource = `#!/usr/bin/env node\nimport { writeFileSync } from "node:fs";\nif (!process.argv.includes("-v")) writeFileSync(\`${"${process.argv.at(-1)}"}-1.jpg\`, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));\n`;
  for (const [name, source] of [["pdfinfo", pdfinfoSource], ["pdftoppm", pdftoppmSource]]) {
    const executablePath = join(directory, name);
    await writeFile(executablePath, source, "utf8");
    await chmod(executablePath, 0o755);
    if (process.platform === "win32") {
      await writeFile(
        `${executablePath}.cmd`,
        `@echo off\r\n"${process.execPath}" "%~dp0${name}" %*\r\n`,
        "utf8"
      );
    }
  }
  return directory;
}

async function copyWorkingTree(target, { synthetic = false } = {}) {
  await cp(sourceRepository, target, {
    recursive: true,
    filter(source) {
      const path = relative(sourceRepository, source).split(sep).join("/");
      if (!path) return true;
      if (synthetic && (path === "_data/site_content.json" || path === "reading" ||
          path === "images/talk-documents" || path === "images/body-images" || /^images\/(?:profile-user|website-profile)\./.test(path))) return false;
      return !path.split("/").some((part) => excludedCopyDirectories.has(part));
    }
  });
}

function baselineTalk() {
  return {
    id: baselineTalkId,
    title: "已发布讲义基线",
    event: "隔离集成测试",
    location: "本机",
    date: "2026-07-12",
    summary: "用于验证讲义从公开改为不公开时的本地缓存事务。",
    highlights: [],
    tags: [],
    links: [],
    documentPages: [baselinePage],
    featured: false,
    published: true
  };
}

async function createScenario(root, { withBaselineTalk = false, initialContent } = {}) {
  const repository = join(root, "repository");
  const origin = join(root, "origin.git");
  await copyWorkingTree(repository, { synthetic: initialContent !== undefined });

  const contentPath = join(repository, "_data", "site_content.json");
  const content = initialContent ? structuredClone(initialContent) : JSON.parse(await readFile(contentPath, "utf8"));
  content.meta.siteUrl = "https://127.0.0.1:1/";
  content.profile.avatar = "";
  for (const name of Object.keys(content.profile.links || {})) content.profile.links[name] = "";
  if (withBaselineTalk) {
    content.talks = (content.talks || []).filter((talk) => talk.id !== baselineTalkId);
    content.talks.push(baselineTalk());
    const pagePath = join(repository, ...baselinePage.slice(1).split("/"));
    await mkdir(dirname(pagePath), { recursive: true });
    await writeFile(pagePath, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  }
  await writeFile(contentPath, `${JSON.stringify(content, null, 2)}\n`, "utf8");

  await run("git", ["init", "--bare", "--initial-branch=master", origin], { cwd: root });
  await run("git", ["init", "--initial-branch=master"], { cwd: repository });
  await git(repository, ["config", "user.name", "Site Manager Integration Test"]);
  await git(repository, ["config", "user.email", "site-manager-test@example.invalid"]);
  await git(repository, ["config", "commit.gpgsign", "false"]);
  await git(repository, ["add", "-A"]);
  await git(repository, ["commit", "-m", "test baseline"]);
  await git(repository, ["remote", "add", "origin", origin]);
  await git(repository, ["push", "-u", "origin", "master"]);
  const { stdout: baseCommit } = await git(repository, ["rev-parse", "HEAD"]);
  return { repository, origin, baseCommit };
}

async function startManager(scenario, root) {
  const port = await freePort();
  const fakePdfTools = await createFakePdfTools(root);
  const localAppData = join(root, "local-app-data");
  await mkdir(localAppData, { recursive: true });
  const child = spawn(process.execPath, ["tools/site-manager/server.mjs", "--no-open"], {
    cwd: scenario.repository,
    env: {
      ...process.env,
      GITHUB_TOKEN: "",
      GH_TOKEN: "",
      LOCALAPPDATA: localAppData,
      USERPROFILE: localAppData,
      ProgramFiles: localAppData,
      PATH: `${fakePdfTools}${delimiter}${process.env.PATH || ""}`,
      SITE_MANAGER_PORT: String(port)
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true
  });
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  let output = "";
  let settled = false;
  const ready = new Promise((resolveReady, rejectReady) => {
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      rejectReady(new Error(`管理器启动超时。\n${output}`));
    }, 30000);
    const inspect = (chunk) => {
      output += chunk;
      const match = output.match(new RegExp(`http://127\\.0\\.0\\.1:${port}/#([A-Za-z0-9_-]+)`));
      if (!match || settled) return;
      settled = true;
      clearTimeout(timer);
      resolveReady(match[1]);
    };
    child.stdout.on("data", inspect);
    child.stderr.on("data", (chunk) => { output += chunk; });
    child.once("exit", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      rejectReady(new Error(`管理器提前退出（${code}）。\n${output}`));
    });
  });
  let token;
  try {
    token = await ready;
  } catch (error) {
    if (child.exitCode === null) child.kill();
    throw error;
  }
  const baseUrl = `http://127.0.0.1:${port}`;

  async function request(path, { method = "GET", body, timeout = 120000 } = {}) {
    const headers = { Authorization: `Bearer ${token}` };
    if (!["GET", "HEAD"].includes(method)) {
      headers.Origin = baseUrl;
      headers["Content-Type"] = "application/json";
    }
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeout)
    });
    const text = await response.text();
    let payload;
    try {
      payload = text ? JSON.parse(text) : {};
    } catch {
      throw new Error(`接口 ${method} ${path} 返回非 JSON 内容：${text}`);
    }
    return { status: response.status, payload };
  }

  async function stop() {
    if (child.exitCode !== null) return;
    try {
      await request("/api/shutdown", { method: "POST", body: {}, timeout: 5000 });
      await Promise.race([once(child, "exit"), delay(5000)]);
    } catch {
      // The process is force-stopped below if graceful shutdown is unavailable.
    }
    if (child.exitCode === null) {
      child.kill();
      await Promise.race([once(child, "exit"), delay(5000)]);
    }
  }

  return { child, token, port, baseUrl, request, stop, output: () => output };
}

function draftPagePath(repository, page) {
  const relativePage = page.replace(/^\/images\/talk-documents\//, "");
  return join(repository, ".site-manager", "talk-documents", ...relativePage.split("/"));
}

function publicPagePath(repository, page) {
  return join(repository, ...page.replace(/^\//, "").split("/"));
}

async function remoteMaster(scenario) {
  const { stdout } = await run("git", ["--git-dir", scenario.origin, "rev-parse", "refs/heads/master"]);
  return stdout;
}

async function validationBranches(scenario) {
  const { stdout } = await run("git", [
    "--git-dir",
    scenario.origin,
    "for-each-ref",
    "--format=%(refname)",
    "refs/heads/site-manager-validation"
  ]);
  return stdout ? stdout.split(/\r?\n/).filter(Boolean) : [];
}

async function assertCandidateState(scenario) {
  const { stdout: head } = await git(scenario.repository, ["rev-parse", "HEAD"]);
  const { stdout: aheadText } = await git(scenario.repository, ["rev-list", "--count", `${scenario.baseCommit}..HEAD`]);
  assert.equal(Number(aheadText), 1, "候选历史必须始终只有一个提交");
  const { stdout: parentLine } = await git(scenario.repository, ["rev-list", "--parents", "-n", "1", head]);
  assert.deepEqual(parentLine.split(/\s+/).slice(1), [scenario.baseCommit], "候选提交必须直接基于 origin/master");

  const receipt = JSON.parse(await readFile(join(scenario.repository, ".site-manager", "pending-publish.json"), "utf8"));
  assert.equal(receipt.managerPendingPublishVersion, 1);
  assert.equal(receipt.commit, head);
  assert.equal(receipt.baseCommit, scenario.baseCommit);
  assert.equal(receipt.bootstrapMode, false);
  const { stdout: committedContentText } = await git(scenario.repository, ["show", `${head}:_data/site_content.json`]);
  const publishedRevision = createHash("sha256")
    .update(JSON.stringify(JSON.parse(committedContentText)))
    .digest("hex");
  assert.equal(receipt.publishedRevision, publishedRevision, "候选收据必须绑定公开内容 revision");
  assert.equal(await remoteMaster(scenario), scenario.baseCommit, "候选失败不得推进远端 master");
  assert.deepEqual(await validationBranches(scenario), [], "失败后必须清理远端候选分支");
  return { head, receipt };
}

async function testMediaAndCandidateTransactions(root) {
  const scenarioRoot = join(root, "media-candidate");
  await mkdir(scenarioRoot, { recursive: true });
  const scenario = await createScenario(scenarioRoot, { withBaselineTalk: true });
  const manager = await startManager(scenario, scenarioRoot);
  try {
    const initial = await manager.request("/api/content");
    assert.equal(initial.status, 200, JSON.stringify(initial.payload));

    const converted = await manager.request("/api/talk-document", {
      method: "POST",
      body: {
        itemId: "unsaved-talk",
        mimeType: "application/pdf",
        data: minimalPdf().toString("base64"),
        baseRevision: initial.payload.revision
      }
    });
    assert.equal(converted.status, 200, JSON.stringify(converted.payload));
    assert.equal(converted.payload.pages.length, 1);
    const unsavedPage = converted.payload.pages[0];
    const unsavedDraftPage = draftPagePath(scenario.repository, unsavedPage);
    assert.ok(await exists(unsavedDraftPage), "PDF 转换页面应先写入本机缓存");

    const avatar = await manager.request("/api/avatar", {
      method: "POST",
      body: {
        mimeType: "image/png",
        data: onePixelPng.toString("base64"),
        baseRevision: initial.payload.revision
      }
    });
    assert.equal(avatar.status, 200, JSON.stringify(avatar.payload));
    assert.ok(await exists(unsavedDraftPage), "上传头像不得清理尚未写入完整草稿的 PDF 页面");
    const preview = await fetch(`${manager.baseUrl}/preview${unsavedPage.replace(/^\/images/, "")}?token=${encodeURIComponent(manager.token)}`);
    assert.equal(preview.status, 200, "头像上传后 PDF 页面仍应可预览");

    const beforeWebsiteAvatar = await manager.request("/api/content");
    assert.ok(beforeWebsiteAvatar.payload.websiteProfileFields.some((field) => field.key === "name"));
    assert.ok(beforeWebsiteAvatar.payload.homeDefaults.some((section) => section.key === "awards"));
    assert.equal(beforeWebsiteAvatar.payload.websiteTextDefaults.footer.updated.mode, "publish");
    assert.equal(beforeWebsiteAvatar.payload.websiteTextDefaults.misc.sitemap.label, "站点地图");
    const websiteAvatar = await manager.request("/api/avatar", {
      method: "POST",
      body: { scope: "website", mimeType: "image/png", data: onePixelPng.toString("base64"), baseRevision: beforeWebsiteAvatar.payload.revision }
    });
    assert.equal(websiteAvatar.status, 200, JSON.stringify(websiteAvatar.payload));
    assert.equal(websiteAvatar.payload.avatar, "website-profile.png");
    assert.ok(await exists(join(scenario.repository, "images", "profile-user.png")), "网站头像不得删除简历头像");
    const websitePreview = await fetch(`${manager.baseUrl}/preview/avatar/website?token=${encodeURIComponent(manager.token)}`);
    assert.equal(websitePreview.status, 200, "独立头像在发布前即可预览");
    assert.equal((await fetch(`${manager.baseUrl}/preview/avatar/website`)).status, 401, "头像预览需要有效会话");
    const websiteHead = await fetch(`${manager.baseUrl}/preview/avatar/website?token=${encodeURIComponent(manager.token)}`, { method: "HEAD" });
    assert.equal(websiteHead.status, 200);
    assert.equal((await websiteHead.arrayBuffer()).byteLength, 0);
    assert.equal((await fetch(`${manager.baseUrl}/preview/avatar/website?token=${encodeURIComponent(manager.token)}`, { method: "POST" })).status, 405);
    const afterWebsiteAvatar = await manager.request("/api/content");
    assert.equal(afterWebsiteAvatar.payload.content.profile.avatar, "profile-user.png");
    assert.equal(afterWebsiteAvatar.payload.content.website.profile.avatar, "website-profile.png");
    const removedWebsiteAvatar = await manager.request("/api/avatar/remove", {
      method: "POST", body: { scope: "website", baseRevision: afterWebsiteAvatar.payload.revision }
    });
    assert.equal(removedWebsiteAvatar.status, 200, JSON.stringify(removedWebsiteAvatar.payload));
    assert.equal(await exists(join(scenario.repository, "images", "website-profile.png")), false);
    assert.ok(await exists(join(scenario.repository, "images", "profile-user.png")), "移除独立头像后，简历头像仍应保留");

    const working = await manager.request("/api/content");
    assert.equal(working.status, 200, JSON.stringify(working.payload));
    const unpublished = structuredClone(working.payload.content);
    const talk = unpublished.talks.find((item) => item.id === baselineTalkId);
    assert.ok(talk, "隔离仓库应包含已发布讲义基线");
    talk.published = false;
    talk.featured = false;
    const saved = await manager.request("/api/content", {
      method: "PUT",
      body: {
        content: unpublished,
        baseRevision: working.payload.revision,
        baseCommit: working.payload.baseCommit
      }
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.payload));
    const baselineDraftPage = draftPagePath(scenario.repository, baselinePage);
    assert.equal(await exists(baselineDraftPage), false, "发布前基线讲义不应预先存在于 draft cache");
    assert.ok(await exists(publicPagePath(scenario.repository, baselinePage)), "发布前公开讲义页面必须存在");

    const firstPublish = await manager.request("/api/publish", {
      method: "POST",
      body: { revision: saved.payload.revision, commitMessage: "candidate one" }
    });
    assert.equal(firstPublish.status, 503, JSON.stringify(firstPublish.payload));
    assert.match(firstPublish.payload.message, /origin|GitHub/i);
    assert.ok(await exists(baselineDraftPage), "讲义改为不公开时，候选阶段必须先把公开页面物化到 draft cache");
    const firstCandidate = await assertCandidateState(scenario);

    const retryWorking = await manager.request("/api/content");
    assert.equal(retryWorking.status, 200, JSON.stringify(retryWorking.payload));
    const retryContent = structuredClone(retryWorking.payload.content);
    retryContent.profile.motto = `${retryContent.profile.motto || ""} retry`.trim();
    const retrySaved = await manager.request("/api/content", {
      method: "PUT",
      body: {
        content: retryContent,
        baseRevision: retryWorking.payload.revision,
        baseCommit: retryWorking.payload.baseCommit
      }
    });
    assert.equal(retrySaved.status, 200, JSON.stringify(retrySaved.payload));
    const secondPublish = await manager.request("/api/publish", {
      method: "POST",
      body: { revision: retrySaved.payload.revision, commitMessage: "candidate amended" }
    });
    assert.equal(secondPublish.status, 503, JSON.stringify(secondPublish.payload));
    const secondCandidate = await assertCandidateState(scenario);
    assert.notEqual(secondCandidate.head, firstCandidate.head, "重试内容变化后应 amend 原候选，而非复用旧提交");

    const receiptPath = join(scenario.repository, ".site-manager", "pending-publish.json");
    const tamperedReceipt = { ...secondCandidate.receipt, commit: scenario.baseCommit };
    await writeFile(receiptPath, `${JSON.stringify(tamperedReceipt, null, 2)}\n`, "utf8");
    const beforeRejectedHead = (await git(scenario.repository, ["rev-parse", "HEAD"])).stdout;
    const latest = await manager.request("/api/content");
    const rejected = await manager.request("/api/publish", {
      method: "POST",
      body: { revision: latest.payload.revision, commitMessage: "must reject bad receipt" }
    });
    assert.equal(rejected.status, 409, JSON.stringify(rejected.payload));
    assert.match(rejected.payload.message, /收据/);
    assert.equal((await git(scenario.repository, ["rev-parse", "HEAD"])).stdout, beforeRejectedHead);
    assert.equal(await remoteMaster(scenario), scenario.baseCommit);
    assert.deepEqual(await validationBranches(scenario), []);
  } finally {
    await manager.stop();
  }
}

async function startConcurrentHeadTrigger(repository) {
  let triggered = false;
  let triggerError;
  const server = http.createServer((request, response) => {
    void (async () => {
      if (!triggered) {
        triggered = true;
        try {
          await git(repository, ["commit", "--allow-empty", "-m", "external concurrent HEAD change"]);
        } catch (error) {
          triggerError = error;
        }
      }
      response.writeHead(triggerError ? 500 : 200, {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Length": request.method === "HEAD" ? 0 : 2
      });
      response.end(request.method === "HEAD" ? undefined : "ok");
    })().catch((error) => {
      triggerError = error;
      response.writeHead(500);
      response.end();
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}/`,
    wasTriggered: () => triggered,
    error: () => triggerError,
    close: () => new Promise((resolveClose, rejectClose) => server.close((error) => error ? rejectClose(error) : resolveClose()))
  };
}

async function testPdfDisplayChoices(root) {
  const scenarioRoot = join(root, "pdf-display");
  await mkdir(scenarioRoot, { recursive: true });
  const scenario = await createScenario(scenarioRoot);
  const manager = await startManager(scenario, scenarioRoot);
  const bytes = minimalPdf();
  const upload = async (itemId, mode, revision) => {
    const result = await manager.request("/api/talk-document", {method:"POST",body:{itemId,mode,mimeType:"application/pdf",data:bytes.toString("base64"),baseRevision:revision}});
    assert.equal(result.status,200,JSON.stringify(result.payload));
    return result.payload;
  };
  const item = (id, document, published) => ({id,title:`讲义 ${id}`,published,featured:false,highlights:[],tags:[],links:[],documentMode:document.mode,documentPdf:document.pdf,documentPages:document.pages});
  const save = async content => {
    const working = await manager.request("/api/content");
    const result = await manager.request("/api/content", {method:"PUT",body:{content,baseRevision:working.payload.revision,baseCommit:working.payload.baseCommit}});
    assert.equal(result.status,200,JSON.stringify(result.payload));
    return result.payload;
  };
  const publishCandidate = async revision => {
    const result = await manager.request("/api/publish",{method:"POST",body:{revision,commitMessage:"PDF choice candidate"}});
    assert.equal(result.status,503,JSON.stringify(result.payload));
    assert.match(result.payload.message,/origin|GitHub/i);
    await assertCandidateState(scenario);
  };
  try {
    const initial = (await manager.request("/api/content")).payload;
    const pdf = await upload("choice-talk","pdf",initial.revision);
    assert.deepEqual(pdf.pages,[],"原 PDF 模式不得强制生成图片");
    const previewUrl = `${manager.baseUrl}/preview${pdf.pdf.replace(/^\/images/,"")}?token=${encodeURIComponent(manager.token)}`;
    const preview = await fetch(previewUrl);
    assert.equal(preview.status,200);
    assert.equal(preview.headers.get("content-type"),"application/pdf");
    assert.deepEqual(Buffer.from(await preview.arrayBuffer()),bytes);
    const head = await fetch(previewUrl,{method:"HEAD"});
    assert.equal(head.status,200);
    assert.equal((await head.arrayBuffer()).byteLength,0);
    assert.equal((await fetch(previewUrl.split("?")[0])).status,401);
    assert.equal((await fetch(previewUrl,{method:"POST"})).status,405);
    const rejected = await manager.request("/api/talk-document",{method:"POST",body:{itemId:"choice-talk",mode:"pdf",mimeType:"application/pdf",data:Buffer.from("%PDF-incomplete").toString("base64")}});
    assert.equal(rejected.status,422,"损坏原文件必须被拒绝");
    const images = await upload("image-talk","images",initial.revision);
    assert.equal(images.pages.length,1);
    assert.ok(await exists(draftPagePath(scenario.repository,images.pdf)),"图片模式也应在本机保留原件");
    const privatePdf = await upload("private-talk","pdf",initial.revision);
    const content = structuredClone(initial.content);
    content.talks.push(item("choice-talk",pdf,true),item("image-talk",images,true),item("private-talk",privatePdf,false));
    let saved = await save(content);
    await publishCandidate(saved.revision);
    let publicContent = JSON.parse(await readFile(join(scenario.repository,"_data/site_content.json"),"utf8"));
    assert.ok(await exists(publicPagePath(scenario.repository,pdf.pdf)),"原 PDF 模式应暂存实际原文件");
    assert.equal(await exists(publicPagePath(scenario.repository,images.pdf)),false,"图片模式不得发布原文件");
    assert.equal(await exists(publicPagePath(scenario.repository,privatePdf.pdf)),false,"未公开 PDF 不得进入公开目录");
    assert.equal(publicContent.talks.find(talk=>talk.id==="image-talk").documentPdf,undefined);
    assert.equal(publicContent.talks.some(talk=>talk.id==="private-talk"),false);
    const committedPaths = (await git(scenario.repository,["ls-tree","-r","--name-only","HEAD"])).stdout;
    assert.ok(committedPaths.includes(pdf.pdf.slice(1)));
    assert.ok(!committedPaths.includes(images.pdf.slice(1)));
    assert.ok(!committedPaths.includes(privatePdf.pdf.slice(1)));
    const inUseRemoval = await manager.request("/api/talk-document/remove", {method:"POST",body:{itemId:"choice-talk",documentId:pdf.documentId,baseRevision:saved.revision}});
    assert.equal(inUseRemoval.status,409,"取消上传不能删除已保存草稿正在使用的原件");

    const orphanPdf = join(scenario.repository,"images","talk-documents","orphan","doc-0123456789abcdefabcd","document.pdf");
    await mkdir(dirname(orphanPdf),{recursive:true});
    await writeFile(orphanPdf,bytes);
    await assert.rejects(run(process.execPath,["scripts/audit-site.mjs","--source"],{cwd:scenario.repository}),error=>/未选择公开的 PDF/.test(error.stderr));
    await rm(orphanPdf);

    // The managed directory is rebuilt before auditing; use an unmanaged PDF to
    // exercise an audit failure and the publisher's rollback transaction.
    const rogue = join(scenario.repository,"images","unmanaged-document.pdf");
    await mkdir(dirname(rogue),{recursive:true});
    await writeFile(rogue,bytes);
    const beforeHead = (await git(scenario.repository,["rev-parse","HEAD"])).stdout;
    const beforeContent = await readFile(join(scenario.repository,"_data/site_content.json"));
    const blocked = await manager.request("/api/publish",{method:"POST",body:{revision:saved.revision}});
    assert.notEqual(blocked.status,200);
    assert.match(blocked.payload.message,/未选择公开的 PDF/);
    assert.equal((await git(scenario.repository,["rev-parse","HEAD"])).stdout,beforeHead);
    assert.deepEqual(await readFile(join(scenario.repository,"_data/site_content.json")),beforeContent,"审计失败必须恢复公开内容");
    assert.ok(await exists(publicPagePath(scenario.repository,pdf.pdf)),"审计失败必须恢复公开原件");
    await rm(rogue);

    await rm(draftPagePath(scenario.repository,pdf.pdf));
    content.talks.find(talk=>talk.id==="choice-talk").published=false;
    saved = await save(content);
    await publishCandidate(saved.revision);
    assert.equal(await exists(publicPagePath(scenario.repository,pdf.pdf)),false,"取消公开应清除当前公开原件");
    assert.ok(await exists(draftPagePath(scenario.repository,pdf.pdf)),"取消公开必须先保留本机唯一原件");
    const converted = await manager.request("/api/talk-document",{method:"POST",body:{itemId:"choice-talk",documentId:pdf.documentId,mode:"images",baseRevision:saved.revision}});
    assert.equal(converted.status,200,JSON.stringify(converted.payload));
    Object.assign(content.talks.find(talk=>talk.id==="choice-talk"),item("choice-talk",converted.payload,true));
    saved = await save(content);
    await publishCandidate(saved.revision);
    assert.ok(await exists(publicPagePath(scenario.repository,converted.payload.pages[0])));
    assert.equal(await exists(publicPagePath(scenario.repository,converted.payload.pdf)),false,"从原件切回图片应再次隐藏 PDF");
    publicContent = JSON.parse(await readFile(join(scenario.repository,"_data/site_content.json"),"utf8"));
    assert.equal(publicContent.talks.find(talk=>talk.id==="choice-talk").documentMode,"images");
    assert.equal(await remoteMaster(scenario),scenario.baseCommit,"隔离验证不得正式发布");
  } finally { await manager.stop(); }
}

async function testConcurrentHeadStopsPublish(root) {
  const scenarioRoot = join(root, "concurrent-head");
  await mkdir(scenarioRoot, { recursive: true });
  const scenario = await createScenario(scenarioRoot);
  const manager = await startManager(scenario, scenarioRoot);
  const trigger = await startConcurrentHeadTrigger(scenario.repository);
  try {
    const working = await manager.request("/api/content");
    assert.equal(working.status, 200, JSON.stringify(working.payload));
    const content = structuredClone(working.payload.content);
    content.meta.siteUrl = trigger.url;
    const saved = await manager.request("/api/content", {
      method: "PUT",
      body: {
        content,
        baseRevision: working.payload.revision,
        baseCommit: working.payload.baseCommit
      }
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.payload));

    const publish = await manager.request("/api/publish", {
      method: "POST",
      body: { revision: saved.payload.revision, commitMessage: "must stop on concurrent HEAD" }
    });
    assert.equal(publish.status, 409, JSON.stringify(publish.payload));
    assert.ok(trigger.wasTriggered(), "外部 HEAD 变化触发器必须在发布准备期执行");
    assert.equal(trigger.error(), undefined);
    assert.match(publish.payload.message, /HEAD|发布准备/);
    const { stdout: localHead } = await git(scenario.repository, ["rev-parse", "HEAD"]);
    assert.notEqual(localHead, scenario.baseCommit, "外部工具应已改变本地 HEAD");
    assert.equal(await remoteMaster(scenario), scenario.baseCommit, "并发 HEAD 变化不得推送 master");
    assert.deepEqual(await validationBranches(scenario), [], "并发 HEAD 变化不得遗留或推送候选分支");
    assert.equal(await exists(join(scenario.repository, ".site-manager", "pending-publish.json")), false);
  } finally {
    await trigger.close();
    await manager.stop();
  }
}

async function testLegacyItemIds(root) {
  const scenarioRoot = join(root, "legacy-item-ids");
  await mkdir(scenarioRoot, { recursive: true });
  const scenario = await createScenario(scenarioRoot);
  const manager = await startManager(scenario, scenarioRoot);
  try {
    const initial = await manager.request("/api/content");
    assert.equal(initial.status, 200);
    const legacy = structuredClone(initial.payload.content);
    legacy.outsideResearch.push(...[1, 2, 3].map((index) => ({ id: `outsideResearch-miv7test${index}`, title: `原页面条目 ${index}`, summary: "不能丢失的正文", published: false, featured: false, highlights: ["保留要点"], tags: [], links: [] })));
    const expected = structuredClone(legacy);
    for (const item of expected.outsideResearch) item.id = item.id.toLowerCase();
    const save = (content, revision) => manager.request("/api/content", { method: "PUT", body: { content, baseRevision: revision, baseCommit: initial.payload.baseCommit } });
    const saved = await save(legacy, initial.payload.revision);
    assert.equal(saved.status, 200, JSON.stringify(saved.payload));
    const working = await manager.request("/api/content");
    assert.deepEqual(working.payload.content, expected, "旧页面的三项内容应完整保存，只修正编号大小写");
    assert.equal(saved.payload.revision, working.payload.revision);
    const repeated = await save(legacy, saved.payload.revision);
    assert.equal(repeated.status, 200, "尚未刷新的旧页面应能继续保存");
    assert.equal(repeated.payload.revision, saved.payload.revision);
    assert.equal((await save(legacy, initial.payload.revision)).status, 409, "兼容编号不能绕过并发保存保护");
    const duplicate = structuredClone(legacy);
    duplicate.outsideResearch.push({ ...duplicate.outsideResearch.at(-1), id: "outsideresearch-miv7test3" });
    const collision = await save(duplicate, saved.payload.revision);
    assert.equal(collision.status, 422);
    assert.ok(collision.payload.details.some((message) => /重复 ID/.test(message)));
    assert.deepEqual((await manager.request("/api/content")).payload.content, expected, "失败保存不能改动草稿");
    assert.equal(await remoteMaster(scenario), scenario.baseCommit, "修复保存不能自动公开内容");
  } finally { await manager.stop(); }
}

async function testReadingAndPracticeDocuments(root) {
  const scenarioRoot=join(root,"reading-and-practice");
  await mkdir(scenarioRoot,{recursive:true});
  const scenario=await createScenario(scenarioRoot);
  const manager=await startManager(scenario,scenarioRoot);
  const pdfServer=http.createServer((request,response)=>{response.writeHead(200,{"Content-Type":"application/pdf"});response.end(request.method === "HEAD" ? undefined : minimalPdf());});
  pdfServer.listen(0,"127.0.0.1");await once(pdfServer,"listening");
  const pdfUrl=`http://127.0.0.1:${pdfServer.address().port}/external.pdf`;
  const item=(id,extra={})=>({id,title:`阅读测试 ${id}`,summary:"课程与实践的独立阅读页",published:true,featured:false,highlights:[],tags:[],links:[],...extra});
  const save=async content=>{const current=(await manager.request("/api/content")).payload;const saved=await manager.request("/api/content",{method:"PUT",body:{content,baseRevision:current.revision,baseCommit:current.baseCommit}});assert.equal(saved.status,200,JSON.stringify(saved.payload));return saved.payload;};
  const candidate=async revision=>{const result=await manager.request("/api/publish",{method:"POST",body:{revision}});assert.equal(result.status,503,JSON.stringify(result.payload));assert.match(result.payload.message,/origin|GitHub/i);await assertCandidateState(scenario);};
  try {
    const initial=(await manager.request("/api/content")).payload;
    const upload=async(sectionKey,mode)=>{const result=await manager.request("/api/talk-document",{method:"POST",body:{sectionKey,itemId:"shared-id",mode,mimeType:"application/pdf",data:minimalPdf().toString("base64"),baseRevision:initial.revision}});assert.equal(result.status,200,JSON.stringify(result.payload));return result.payload;};
    const practice=await upload("experiences","pdf");
    const notes=await upload("notes","images");
    assert.notEqual(practice.pdf.split("/")[3],notes.pdf.split("/")[3],"跨栏目同编号附件应独立");
    const content=structuredClone(initial.content);
    content.experiences.push(item("shared-id",{course:"实习专题",body:"## 实践过程\n\n公式 $x^2$。",bodyFormat:"markdown",documentMode:practice.mode,documentPdf:practice.pdf,documentPages:practice.pages,links:[{label:"外部报告",url:pdfUrl,kind:"pdf"}]}));
    content.notes.push(item("shared-id",{course:"课程主页",body:String.raw`\documentclass{ctexart}\begin{document}\section{中文讲义}公式 $x^2$。\end{document}`,bodyFormat:"latex",documentMode:notes.mode,documentPdf:notes.pdf,documentPages:notes.pages}));
    content.outsideResearch.push(item("blog-record",{body:"## 一段记录\n\n生活博客正文。",course:"随笔"}),item("private-record",{published:false,body:"保密草稿"}));
    content.projects.push(item("external-paper",{readingMode:"external",body:"保留的正文入口",links:[{label:"arXiv",url:"https://arxiv.org/abs/2301.12345",kind:"arxiv"}]}));
    let saved=await save(content);
    assert.equal((await manager.request("/api/render-body",{method:"POST",body:{body:content.notes.at(-1).body,bodyFormat:"latex"}})).status,200);
    assert.equal((await manager.request("/api/render-body",{method:"POST",body:{body:String.raw`\begin{document}\unknownCommand{x}\end{document}`,bodyFormat:"latex"}})).status,422);
    const forged=structuredClone(content);forged.notes.at(-1).documentPdf=practice.pdf;
    const rejected=await manager.request("/api/content",{method:"PUT",body:{content:forged,baseRevision:saved.revision}});assert.equal(rejected.status,422);
    const remove=await manager.request("/api/talk-document/remove",{method:"POST",body:{sectionKey:"experiences",itemId:"shared-id",documentId:practice.documentId,baseRevision:saved.revision}});assert.equal(remove.status,409);
    await candidate(saved.revision);
    const readingFile=join(scenario.repository,"reading/notes/shared-id/index.html");
    assert.match(await readFile(readingFile,"utf8"),/katex-mathml/);
    assert.ok(await exists(join(scenario.repository,"reading/experiences/shared-id/index.html")));
    assert.ok(await exists(join(scenario.repository,"reading/outsideresearch/blog-record/index.html")));
    assert.equal(await exists(join(scenario.repository,"reading/outsideresearch/private-record/index.html")),false);
    assert.equal(await exists(join(scenario.repository,"reading/projects/external-paper/index.html")),false);
    assert.ok(await exists(publicPagePath(scenario.repository,practice.pdf)));
    assert.equal(await exists(publicPagePath(scenario.repository,notes.pdf)),false);
    const before=await readFile(readingFile);
    content.notes.at(-1).body += " 后续修改";saved=await save(content);
    const rogue=join(scenario.repository,"images/unmanaged-reading.pdf");await writeFile(rogue,minimalPdf());
    const failed=await manager.request("/api/publish",{method:"POST",body:{revision:saved.revision}});
    assert.match(failed.payload.message,/未选择公开的 PDF/);
    assert.deepEqual(await readFile(readingFile),before,"失败应恢复独立阅读页");await rm(rogue);
    content.notes.at(-1).published=false;saved=await save(content);await candidate(saved.revision);
    assert.equal(await exists(readingFile),false,"取消公开应移除独立页");
    assert.match((await manager.request("/api/content")).payload.content.notes.at(-1).body,/后续修改/);
    assert.ok(await exists(draftPagePath(scenario.repository,notes.pages[0])),"取消公开应保留本地附件");
    const privateBad=item("unsupported-tex",{published:false,body:String.raw`\begin{document}\unknownCommand{x}\end{document}`,bodyFormat:"latex"});
    content.notes.push(privateBad);saved=await save(content);
    privateBad.published=true;saved=await save(content);
    const blocked=await manager.request("/api/publish",{method:"POST",body:{revision:saved.revision}});
    assert.match(blocked.payload.message,/不支持|unknownCommand/);
    assert.equal(await remoteMaster(scenario),scenario.baseCommit,"隔离验证不得更新真实或模拟公开分支");
  }finally{await manager.stop();await new Promise(resolve=>pdfServer.close(resolve));}
}

async function testCvDocumentPublication(root) {
  const scenarioRoot = join(root, "cv-pdf");
  await mkdir(scenarioRoot, { recursive: true });
  const scenario = await createScenario(scenarioRoot);
  const manager = await startManager(scenario, scenarioRoot);
  const contentPath = join(scenario.repository, "_data", "site_content.json");
  const bytes = minimalPdf();
  const itemId = "test-resume";
  const readPublicContent = async () => JSON.parse(await readFile(contentPath, "utf8"));
  const publish = (revision) => manager.request("/api/publish", { method: "POST", body: { revision } });
  const publishCandidate = async (revision) => {
    const result = await publish(revision);
    assert.equal(result.status, 503, JSON.stringify(result.payload));
    assert.match(result.payload.message, /origin|GitHub/i);
    return assertCandidateState(scenario);
  };
  try {
    const initial = await manager.request("/api/content");
    assert.equal(initial.status, 200, JSON.stringify(initial.payload));
    const content = structuredClone(initial.payload.content);
    const upload = await manager.request("/api/talk-document", {
      method: "POST",
      body: {
        sectionKey: "cvDocuments",
        itemId,
        mode: "pdf",
        mimeType: "application/pdf",
        data: bytes.toString("base64"),
        baseRevision: initial.payload.revision
      }
    });
    assert.equal(upload.status, 200, JSON.stringify(upload.payload));
    const { pdf, pages, mode } = upload.payload;
    const localFile = draftPagePath(scenario.repository, pdf);
    const publicFile = publicPagePath(scenario.repository, pdf);
    const resume = {
      id: itemId,
      title: "PDF 简历",
      published: false,
      featured: false,
      highlights: [],
      tags: [],
      links: [],
      documentMode: mode,
      documentPdf: pdf,
      documentPages: pages
    };
    content.cvDocuments = [resume];
    const materialSection = initial.payload.sections.find(({ key }) => key === "cvMaterials");
    assert.ok(materialSection?.fields.some(({ type }) => type === "talkPdf"), "管理器内容接口应提供支撑材料附件字段");
    const uploadMaterial = async (id, mode, attachment = {}) => {
      const result = await manager.request("/api/talk-document", {
        method: "POST",
        body: { sectionKey: "cvMaterials", itemId: id, mode, mimeType: "application/pdf",
          data: bytes.toString("base64"), ...attachment, baseRevision: initial.payload.revision }
      });
      assert.equal(result.status, 200, JSON.stringify(result.payload));
      return result.payload;
    };
    const firstMaterialId = "test-transcript";
    const original = await uploadMaterial(firstMaterialId, "pdf");
    const secondMaterialId = "test-certificate";
    const originalToConvert = await uploadMaterial(secondMaterialId, "pdf");
    const images = await uploadMaterial(secondMaterialId, "images", { documentId: originalToConvert.documentId, data: undefined });
    assert.equal(images.pages.length, 1, "已有支撑材料原文件可以转成页面图片");
    const privateId = "test-private-support";
    const privateUpload = await uploadMaterial(privateId, "pdf");
    const makeMaterial = (id, attachment, published) => ({
      id, title: id, category: "测试证明", published, featured: false, highlights: [], tags: [], links: [],
      documentMode: attachment.mode, documentPdf: attachment.pdf, documentPages: attachment.pages
    });
    const material = makeMaterial(firstMaterialId, original, false);
    const materialImages = makeMaterial(secondMaterialId, images, true);
    const materialPrivate = makeMaterial(privateId, privateUpload, false);
    content.cvMaterials = [material, materialImages, materialPrivate];
    const preview = async (reference) => fetch(`${manager.baseUrl}${reference.replace("/images/", "/preview/")}?token=${encodeURIComponent(manager.token)}`);
    const pdfPreview = await preview(original.pdf);
    assert.equal(pdfPreview.status, 200);
    assert.equal(pdfPreview.headers.get("content-type"), "application/pdf");
    assert.deepEqual(Buffer.from(await pdfPreview.arrayBuffer()), bytes, "附件预览使用本机原件");
    const imagePreview = await preview(images.pages[0]);
    assert.equal(imagePreview.status, 200);
    assert.equal(imagePreview.headers.get("content-type"), "image/jpeg");
    await imagePreview.arrayBuffer();
    const linkedPublicFile = (reference) => publicPagePath(scenario.repository, reference);
    const linkedDraftFile = (reference) => draftPagePath(scenario.repository, reference);
    const save = async (base) => {
      const result = await manager.request("/api/content", {
        method: "PUT",
        body: { content, baseRevision: base.revision, baseCommit: base.baseCommit }
      });
      assert.equal(result.status, 200, JSON.stringify(result.payload));
      return result.payload;
    };
    let saved = await save(initial.payload);
    assert.equal((await manager.request("/api/content")).payload.content.cvDocuments[0].documentPdf, pdf);
    assert.deepEqual(await readFile(localFile), bytes);
    assert.equal(await exists(publicFile), false, "保存简历草稿不能写入公开目录");
    const unchangedPublic = await readPublicContent();
    assert.deepEqual(unchangedPublic.cvDocuments, initial.payload.content.cvDocuments, "保存草稿后，公开资料仍使用上次发布的简历");
    assert.deepEqual(unchangedPublic.cvMaterials, initial.payload.content.cvMaterials, "保存草稿后，公开资料仍使用上次发布的支撑材料");
    assert.deepEqual((await manager.request("/api/content")).payload.content.cvMaterials, content.cvMaterials);
    assert.equal(await exists(linkedPublicFile(original.pdf)), false);
    assert.equal(await exists(linkedPublicFile(images.pages[0])), false);

    resume.published = true;
    material.published = true;
    saved = await save(saved);
    assert.equal(await exists(publicFile), false, "仅保存公开选择仍不能发布文件");
    const candidate = await publishCandidate(saved.revision);
    assert.deepEqual(await readFile(publicFile), bytes);
    assert.equal((await readPublicContent()).cvDocuments[0].documentPdf, pdf);
    const paths = (await git(scenario.repository, ["ls-tree", "-r", "--name-only", candidate.head])).stdout.split(/\r?\n/);
    assert.ok(paths.includes(pdf.slice(1)), "候选提交应包含简历原文件");
    assert.ok(!paths.some((path) => /^reading\/(?:cvdocuments|cvmaterials)\//.test(path)), "简历附件和支撑材料不另生成阅读页");
    assert.deepEqual((await readPublicContent()).cvMaterials.map(({ id }) => id), [firstMaterialId, secondMaterialId]);
    assert.deepEqual(await readFile(linkedPublicFile(original.pdf)), bytes);
    assert.ok(paths.includes(original.pdf.slice(1)), "候选提交含原 PDF 模式文件");
    assert.ok(paths.includes(images.pages[0].slice(1)), "候选提交含图片模式页面");
    for (const localOnly of [images.pdf, privateUpload.pdf]) {
      assert.ok(!paths.includes(localOnly.slice(1)), "图片模式或私密支撑材料的原 PDF 不进入候选提交");
      assert.equal(await exists(linkedPublicFile(localOnly)), false);
      assert.deepEqual(await readFile(linkedDraftFile(localOnly)), bytes);
    }

    resume.published = false;
    material.published = false;
    saved = await save(saved);
    const rogue = join(scenario.repository, "images", "unmanaged-cv.pdf");
    await writeFile(rogue, bytes);
    const beforeContent = await readFile(contentPath);
    const blocked = await publish(saved.revision);
    assert.match(blocked.payload.message, /未选择公开的 PDF/);
    assert.deepEqual(await readFile(contentPath), beforeContent, "撤下失败应保留上一版公开资料");
    assert.deepEqual(await readFile(publicFile), bytes, "撤下失败应恢复上一版公开简历");
    assert.deepEqual(await readFile(linkedPublicFile(original.pdf)), bytes, "撤下失败应恢复上一版公开支撑材料");
    assert.equal((await assertCandidateState(scenario)).head, candidate.head);
    await rm(rogue);

    const withdrawn = await publishCandidate(saved.revision);
    assert.notEqual(withdrawn.head, candidate.head);
    assert.deepEqual((await readPublicContent()).cvDocuments, []);
    assert.equal(await exists(publicFile), false, "撤下后应移除公开的简历文件");
    assert.deepEqual(await readFile(localFile), bytes, "撤下后仍应保留本机原件");
    assert.equal((await manager.request("/api/content")).payload.content.cvDocuments[0].documentPdf, pdf);
    assert.deepEqual((await readPublicContent()).cvMaterials.map(({ id }) => id), [secondMaterialId]);
    assert.equal(await exists(linkedPublicFile(original.pdf)), false);
    assert.deepEqual(await readFile(linkedDraftFile(original.pdf)), bytes, "撤下后保留支撑材料本机原件");
    assert.equal(await exists(linkedPublicFile(images.pages[0])), true, "没有撤下的图片材料继续保留");
    assert.equal(await remoteMaster(scenario), scenario.baseCommit, "隔离试运行不更新远端");
  } finally {
    await manager.stop();
  }
}

async function testPendingCandidateAfterCodeUpdate(root) {
  for (const recoveryMode of ["api", "cli", "conflict"]) {
    const remoteContentChanged = recoveryMode === "conflict";
    const scenarioRoot = join(root, `pending-code-update-${recoveryMode}`);
    await mkdir(scenarioRoot, { recursive: true });
    const scenario = await createScenario(scenarioRoot);
    const manager = await startManager(scenario, scenarioRoot);
    try {
      const initial = await manager.request("/api/content");
      const content = structuredClone(initial.payload.content);
      content.profile.motto = "保留这次已经确认的待发布资料";
      const saved = await manager.request("/api/content", {method:"PUT",body:{content,baseRevision:initial.payload.revision,baseCommit:initial.payload.baseCommit}});
      assert.equal(saved.status,200,JSON.stringify(saved.payload));
      const first = await manager.request("/api/publish", {method:"POST",body:{revision:saved.payload.revision}});
      assert.equal(first.status,503,JSON.stringify(first.payload));
      const candidate = await assertCandidateState(scenario);
      const receiptPath = join(scenario.repository,".site-manager","pending-publish.json");
      const receiptBefore = await readFile(receiptPath);
      const updater = join(scenarioRoot,"code-updater");
      await run("git",["clone",scenario.origin,updater],{cwd:scenarioRoot});
      await git(updater,["config","user.name","Code Update Test"]);
      await git(updater,["config","user.email","code-update@example.invalid"]);
      if (remoteContentChanged) {
        const target = join(updater,"_data","site_content.json");
        const remoteContent = JSON.parse(await readFile(target,"utf8"));
        remoteContent.profile.motto = "另一处更新的资料，不允许覆盖";
        await writeFile(target,JSON.stringify(remoteContent,null,2)+"\n");
        await git(updater,["add","_data/site_content.json"]);
      } else {
        await writeFile(join(updater,"scripts","test-content.mjs"),"\n// Isolated code-only update\n",{flag:"a"});
        await git(updater,["add","scripts/test-content.mjs"]);
      }
      await git(updater,["commit","-m","Remote update after failed candidate"]);
      await git(updater,["push","origin","master"]);
      const newBase = await remoteMaster(scenario);
      if (recoveryMode === "cli") {
        const result = await run(process.execPath,[join(sourceRepository,"tools/site-manager/server.mjs"),"--recover-pending-code-update",scenario.repository],{cwd:scenarioRoot});
        const recovered = JSON.parse(result.stdout);
        assert.equal(recovered.recovered,true);
        assert.equal(recovered.baseCommit,newBase);
        assert.equal(recovered.published,false,"安装恢复命令不得自动公开内容");
      }
      const retry = await manager.request("/api/publish", {method:"POST",body:{revision:saved.payload.revision}});
      if (remoteContentChanged) {
        assert.equal(retry.status,409,JSON.stringify(retry.payload));
        assert.equal((await git(scenario.repository,["rev-parse","HEAD"])).stdout,candidate.head);
        assert.deepEqual(await readFile(receiptPath),receiptBefore,"远端资料冲突时保留原候选收据");
      } else {
        assert.equal(retry.status,503,JSON.stringify(retry.payload));
        assert.match(retry.payload.message,/origin|GitHub/i,"代码更新后应恢复至正常候选云端门禁");
        scenario.baseCommit = newBase;
        const recovered = await assertCandidateState(scenario);
        assert.notEqual(recovered.head,candidate.head);
        assert.equal(recovered.receipt.publishedRevision,candidate.receipt.publishedRevision,"恢复不得改动已经确认的内容");
        const current = await manager.request("/api/content");
        assert.deepEqual(current.payload.content,content,"草稿所有字段保持一致");
        assert.equal(current.payload.baseCommit,newBase);
      }
      assert.equal(await remoteMaster(scenario),newBase,"恢复测试不能自动推进公开分支");
      assert.deepEqual(await validationBranches(scenario),[]);
    } finally { await manager.stop(); }
  }
}

async function testAwardsGlobalDisplay(root) {
  const scenarioRoot = join(root, "awards-global-display");
  await mkdir(scenarioRoot, { recursive: true });
  const scenario = await createScenario(scenarioRoot);
  const manager = await startManager(scenario, scenarioRoot);
  try {
    const initial = await manager.request("/api/content");
    assert.equal(initial.status, 200, JSON.stringify(initial.payload));
    const content = structuredClone(initial.payload.content);
    content.awards = ["honor", "competition", "scholarship"].map((category) => ({
      id: `global-${category}`, title: `测试-${category}`, category, published: true, featured: true, highlights: [], tags: [], links: []
    }));
    content.awards.push({ ...content.awards[0], id: "global-private", published: false, featured: false });
    content.website ||= {};
    content.website.home = { sections: [{ key: "awards", title: "荣誉与奖项", description: "", visible: true, source: "featured", limit: 3 }] };
    content.website.cv = { sections: { awards: false } };
    const originalAwards = structuredClone(content.awards);
    let current = initial;
    for (const visible of [false, true]) {
      content.website.awards = { visible };
      const saved = await manager.request("/api/content", { method: "PUT", body: { content, baseRevision: current.payload.revision, baseCommit: current.payload.baseCommit } });
      assert.equal(saved.status, 200, JSON.stringify(saved.payload));
      current = await manager.request("/api/content");
      assert.deepEqual(current.payload.content.awards, originalAwards, "总开关保存及重载不能改变三类资料或逐项状态");
      assert.equal(current.payload.content.website.awards.visible, visible);
      assert.equal(current.payload.content.website.home.sections[0].visible, true);
      assert.equal(current.payload.content.website.cv.sections.awards, false);
      const candidate = await manager.request("/api/publish", { method: "POST", body: { revision: saved.payload.revision } });
      assert.equal(candidate.status, 503, JSON.stringify(candidate.payload));
      await assertCandidateState(scenario);
      const published = JSON.parse((await git(scenario.repository, ["show", "HEAD:_data/site_content.json"])).stdout);
      assert.equal(published.website.awards.visible, visible, "展示总开关必须进入受管公开候选");
      assert.deepEqual(published.awards, originalAwards.filter(item => item.published), "关闭或恢复都保留三类公开资料，不额外公开草稿");
      current = await manager.request("/api/content");
    }
  } finally { await manager.stop(); }
}

async function testHomeTimeline(root) {
  const scenarioRoot = join(root, "home-timeline");
  await mkdir(scenarioRoot, { recursive: true });
  const baseline = contentTestFixture();
  const item = (id, fields = {}) => ({ id, title: id, published: true, featured: false, highlights: [], tags: [], links: [], ...fields });
  baseline.education = [item("timeline-education-range", { period: "2020.09 - 2024.06" })];
  baseline.projects = [
    item("timeline-project-override", { period: "2021 年春季", timeline: { kind: "interval", start: "2024-02", end: "2024-08" }, body: "## 测试项目正文", readingMode: "page", pageSlug: "timeline-custom-project" }),
    item("timeline-private-project", { published: false, period: "2024.01 - 2024.10" }),
    item("timeline-excluded-project", { period: "2024.03 - 2024.05", timeline: { included: false } })
  ];
  baseline.experiences = [item("timeline-practice-range", { period: "2025年6月 - 2025年9月" })];
  baseline.awards = [item("timeline-award-day", { category: "scholarship", date: "2025-11-30" })];
  baseline.talks = [item("timeline-disabled-source", { date: "2025-08-04" })];
  baseline.notes = [
    item("timeline-note-day", { date: "2026-01-14" }),
    item("timeline-note-month", { date: "2026-02" }),
    item("timeline-archived-note", { date: "2025-08-06", archived: true })
  ];
  const scenario = await createScenario(scenarioRoot, { initialContent: baseline });
  const manager = await startManager(scenario, scenarioRoot);
  try {
    const working = async () => {
      const response = await manager.request("/api/content");
      assert.equal(response.status, 200, JSON.stringify(response.payload));
      return response.payload;
    };
    const requestSave = (content, current) => manager.request("/api/content", {
      method: "PUT", body: { content, baseRevision: current.revision, baseCommit: current.baseCommit }
    });
    const save = async (content) => {
      const current = await working();
      const saved = await requestSave(content, current);
      assert.equal(saved.status, 200, JSON.stringify(saved.payload));
      const reloaded = await working();
      assert.equal(reloaded.revision, saved.payload.revision, "保存后重新读取必须得到同一份草稿");
      return reloaded;
    };
    const publishCandidate = async ({ revision }) => {
      const response = await manager.request("/api/publish", { method: "POST", body: { revision, commitMessage: "Isolated homepage timeline candidate" } });
      assert.equal(response.status, 503, JSON.stringify(response.payload));
      // POSIX paths fail GitHub URL parsing; Windows drive paths may instead be parsed as a non-GitHub host.
      assert.ok([
        "无法从 origin 地址识别 GitHub 仓库，云端发布校验无法启动。",
        "当前 origin 不是 github.com 仓库，管理器无法通过 GitHub Actions 执行发布门禁。"
      ].includes(response.payload.message), `本地 bare origin 必须触发真正的发布门禁：${response.payload.message}`);
      const { head } = await assertCandidateState(scenario);
      return JSON.parse((await git(scenario.repository, ["show", `${head}:_data/site_content.json`])).stdout);
    };
    const initial = await working();
    assert.notEqual(initial.content.website?.timeline?.visible, true, "旧资料默认不显示时间轴");
    const content = structuredClone(initial.content);
    content.website ||= {};
    content.website.home = { sections: [{ key: "education", title: "教育经历", description: "", visible: false, source: "published", limit: 3 }] };
    const settings = {
      visible: false, view: "combined", title: "隔离测试时间轴", selection: "published",
      sources: ["education", "projects", "experiences", "awards", "notes"],
      rangeStart: "2019", rangeEnd: "2027",
      manual: [
        { id: "timeline-manual-public", title: "timeline-manual-public", kind: "milestone", start: "2025-05-02", published: true },
        { id: "timeline-manual-private", title: "timeline-manual-private", kind: "milestone", start: "2025-05-03", published: false }
      ],
      appearance: {
        fontFamily: "serif", titleSize: 26, bodySize: 17, metaSize: 13, rowHeight: 48, nodeSize: 12, lineWidth: 3,
        light: { text: "#203548" }, dark: { text: "#e4eef6" }
      }
    };
    content.website.timeline = settings;
    for (const mode of ["gantt", "timeline", "combined", "calendar"]) {
      settings.view = mode;
      const saved = await save(content);
      const reloaded = saved.content.website.timeline;
      assert.equal(reloaded.view, mode);
      assert.equal(reloaded.visible, false, "切换表现形式不能自动公开时间轴");
      for (const key of ["rangeStart", "rangeEnd", "manual", "appearance", "sources"]) {
        assert.deepEqual(reloaded[key], settings[key], `保存与重载必须保留 ${key}`);
      }
      assert.equal(saved.content.projects[0].period, "2021 年春季", "时间轴改期不能回写原栏目日期");
      assert.deepEqual(saved.content.projects[0].timeline, baseline.projects[0].timeline);
    }
    const hidden = await publishCandidate(await working());
    assert.equal(hidden.website.timeline.visible, false);
    assert.doesNotMatch(JSON.stringify(hidden.website.timeline), /timeline-manual-private/);
    assert.deepEqual((await working()).content.website.timeline.manual, settings.manual, "总开关关闭不能删除手工草稿");

    settings.visible = true;
    settings.view = "combined";
    content.website.awards = { visible: false };
    const spoofed = structuredClone(content);
    spoofed.website.timeline.rendered = { version: 1, entries: [{ title: "timeline-forged-public-entry" }] };
    const spoofResponse = await requestSave(spoofed, await working());
    let enabled;
    if (spoofResponse.status === 200) {
      enabled = await working();
      assert.equal(enabled.revision, spoofResponse.payload.revision);
    } else {
      assert.ok([400, 422].includes(spoofResponse.status), JSON.stringify(spoofResponse.payload));
      enabled = await save(content);
    }
    const awardsOff = await publishCandidate(enabled);
    const rendered = awardsOff.website.timeline.rendered;
    assert.ok(rendered, "可见时间轴的公开候选必须从本次资料生成渲染模型");
    const byTitle = (list) => list.map(({ title }) => title).sort();
    assert.deepEqual(byTitle(rendered.entries), [
      "timeline-education-range", "timeline-manual-public", "timeline-note-day", "timeline-note-month", "timeline-practice-range", "timeline-project-override"
    ].sort());
    const interval = rendered.intervals.find(({ title }) => title === "timeline-project-override");
    assert.ok(interval, "项目的单独时间覆盖必须生成时段");
    assert.equal(interval.start, "2024-02");
    assert.equal(interval.end, "2024-08");
    assert.match(interval.periodLabel, /2024/);
    assert.doesNotMatch(interval.periodLabel, /2021/);
    assert.equal(interval.url, "/reading/projects/timeline-custom-project/");
    assert.equal(rendered.range.start, "2019-01-01");
    assert.equal(rendered.range.end, "2027-12-31");
    assert.ok(interval.left > 0 && interval.width > 0 && interval.left + interval.width < 100);
    assert.ok(rendered.range.ticks.length > 1);
    assert.equal(awardsOff.website.home.sections[0].visible, false, "时间轴来源独立于首页教育经历模块");
    assert.equal(awardsOff.projects[0].period, "2021 年春季");
    assert.equal(awardsOff.awards[0].date, "2025-11-30", "关闭奖项只影响显示，不删除原栏目的公开资料");
    assert.deepEqual(byTitle(rendered.calendarEvents), ["timeline-manual-public", "timeline-note-day"].sort(), "日历不应把只有月份的条目排到某一天");
    assert.doesNotMatch(JSON.stringify(awardsOff.website.timeline), /timeline-(?:forged-public-entry|manual-private|private-project|archived-note|excluded-project|disabled-source|award-day)/);

    // Reopening awards must derive the milestone afresh from the retained item.
    content.website.awards.visible = true;
    settings.view = "calendar";
    const restored = await publishCandidate(await save(content));
    assert.equal(restored.website.timeline.view, "calendar");
    assert.deepEqual(byTitle(restored.website.timeline.rendered.calendarEvents), ["timeline-award-day", "timeline-manual-public", "timeline-note-day"].sort());
    assert.ok(restored.website.timeline.rendered.milestones.some(({ title }) => title === "timeline-award-day"));
    const finalDraft = (await working()).content;
    assert.deepEqual(finalDraft.website.timeline.manual, settings.manual);
    assert.equal(finalDraft.projects.find(({ id }) => id === "timeline-private-project").published, false);
    assert.equal(finalDraft.notes.find(({ id }) => id === "timeline-archived-note").archived, true);
  } finally { await manager.stop(); }
}

async function testBlogBodyImages(root) {
  const scenarioRoot = join(root, "blog-body-images");
  await mkdir(scenarioRoot, { recursive: true });
  const scenario = await createScenario(scenarioRoot, { initialContent: contentTestFixture() });
  const manager = await startManager(scenario, scenarioRoot);
  const contentPath = join(scenario.repository, "_data", "site_content.json");
  const item = (id, fields = {}) => ({
    id, title: id, published: true, featured: false, highlights: [], tags: [], links: [], ...fields
  });
  const readWorking = async () => {
    const result = await manager.request("/api/content");
    assert.equal(result.status, 200, JSON.stringify(result.payload));
    return result.payload;
  };
  const save = async (content) => {
    const working = await readWorking();
    return manager.request("/api/content", {
      method: "PUT", body: { content, baseRevision: working.revision, baseCommit: working.baseCommit }
    });
  };
  const publish = (revision) => manager.request("/api/publish", { method: "POST", body: { revision } });
  const candidate = async (revision) => {
    const response = await publish(revision);
    assert.equal(response.status, 503, JSON.stringify(response.payload));
    assert.match(response.payload.message, /origin|GitHub/i);
    return assertCandidateState(scenario);
  };
  const upload = (sectionKey, itemId, baseRevision, fields = {}) => manager.request("/api/body-image", {
    method: "POST", body: { sectionKey, itemId, baseRevision, mimeType: "image/png", data: onePixelPng.toString("base64"), ...fields }
  });
  const draftImage = (url) => join(scenario.repository, ".site-manager", "body-images", ...url.split("/").slice(3));
  const previewPath = (url) => `${manager.baseUrl}${url.replace("/images/", "/preview/")}`;
  const readingFile = join(scenario.repository, "reading", "notes", "series-first", "index.html");
  const series = "隔离连载测试";
  try {
    const initial = await readWorking();
    const { revision } = initial;
    const publicUpload = await upload("notes", "series-first", revision);
    const privateUpload = await upload("talks", "series-private", revision);
    const unusedUpload = await upload("outsideResearch", "series-last", revision);
    for (const result of [publicUpload, privateUpload, unusedUpload]) {
      assert.equal(result.status, 200, JSON.stringify(result.payload));
      assert.equal(await exists(publicPagePath(scenario.repository, result.payload.url)), false);
      assert.deepEqual(await readFile(draftImage(result.payload.url)), onePixelPng);
    }
    const publicUrl = publicUpload.payload.url;
    const privateUrl = privateUpload.payload.url;
    const unusedUrl = unusedUpload.payload.url;
    assert.equal(new Set([publicUrl, privateUrl, unusedUrl]).size, 3, "同一图像由各条目分别管理");
    assert.equal((await upload("projects", "project-photo", revision)).status, 422);
    assert.equal((await upload("notes", "series-first", "stale")).status, 409);
    assert.equal((await upload("notes", "series-first", revision, { data: Buffer.from("wrong format").toString("base64") })).status, 422);
    assert.equal((await fetch(previewPath(privateUrl))).status, 401);
    const preview = await fetch(`${previewPath(privateUrl)}?token=${manager.token}`);
    assert.equal(preview.status, 200);
    assert.match(preview.headers.get("content-type"), /^image\/png\b/);
    assert.deepEqual(Buffer.from(await preview.arrayBuffer()), onePixelPng);

    const content = structuredClone(initial.content);
    content.notes.push(item("series-first", {
      series, seriesOrder: 1, body: `## 图示\n\n![演示图](${publicUrl})`, bodyFormat: "markdown", bodyImages: [publicUrl]
    }));
    content.talks.push(
      item("series-middle", { series, seriesOrder: 2, archived: true, body: "## 归档篇仍可阅读" }),
      item("series-private", { series, seriesOrder: 3, published: false, body: `![本机图](${privateUrl})`, bodyImages: [privateUrl] })
    );
    content.outsideResearch.push(item("series-last", {
      series, seriesOrder: 4, body: `## 图像语法示例\n\n\`![示例](${unusedUrl})\``, bodyImages: [unusedUrl]
    }));
    const saved = await save(content);
    assert.equal(saved.status, 200, JSON.stringify(saved.payload));
    const forged = structuredClone(content);
    forged.outsideResearch[0].bodyImages.push(publicUrl);
    assert.equal((await save(forged)).status, 422, "另一条目的上传记录不可转给本条目");
    const firstCandidate = await candidate(saved.payload.revision);
    const publicContent = JSON.parse(await readFile(contentPath, "utf8"));
    const firstPage = await readFile(readingFile, "utf8");
    assert.ok(firstPage.includes(`src="${publicUrl}"`));
    assert.match(firstPage, /系列目录 · 隔离连载测试/);
    assert.match(firstPage, /下一篇[\s\S]*?\/reading\/talks\/series-middle\//);
    assert.ok(firstPage.includes("/reading/outsideresearch/series-last/"));
    assert.doesNotMatch(firstPage, /series-private/);
    assert.deepEqual(publicContent.notes[0].bodyImages, [publicUrl]);
    assert.equal(publicContent.outsideResearch[0].bodyImages, undefined, "仅在 Markdown 示例中出现的地址不公开图片");
    const firstTree = (await git(scenario.repository, ["ls-tree", "-r", "--name-only", firstCandidate.head, "images/body-images"])).stdout;
    assert.deepEqual(firstTree.split(/\r?\n/), [publicUrl.slice(1)]);
    assert.ok(await exists(draftImage(privateUrl)));
    assert.ok(await exists(draftImage(unusedUrl)));

    content.notes[0].published = false;
    const withdrawn = await save(content);
    assert.equal(withdrawn.status, 200, JSON.stringify(withdrawn.payload));
    const rogue = join(scenario.repository, "images", "unmanaged-blog-test.pdf");
    await writeFile(rogue, minimalPdf());
    try {
      const blocked = await publish(withdrawn.payload.revision);
      assert.match(blocked.payload.message, /未选择公开的 PDF/);
      assert.equal((await git(scenario.repository, ["rev-parse", "HEAD"])).stdout, firstCandidate.head);
      assert.equal(await readFile(readingFile, "utf8"), firstPage);
      assert.deepEqual(await readFile(publicPagePath(scenario.repository, publicUrl)), onePixelPng);
    } finally { await rm(rogue); }
    const after = await candidate(withdrawn.payload.revision);
    assert.equal((await git(scenario.repository, ["ls-tree", "-r", "--name-only", after.head, "images/body-images"])).stdout, "");
    assert.equal(await exists(readingFile), false);
    assert.equal(await exists(publicPagePath(scenario.repository, publicUrl)), false);
    assert.deepEqual(await readFile(draftImage(publicUrl)), onePixelPng);
    const nextReading = await readFile(join(scenario.repository, "reading", "talks", "series-middle", "index.html"), "utf8");
    assert.doesNotMatch(nextReading, /series-first|series-private/);
    assert.match(nextReading, /\/reading\/outsideresearch\/series-last\//);
  } finally { await manager.stop(); }
}

const temporaryRoot = await mkdtemp(join(tmpdir(), "site-manager-integration-"));
try {
  await testPendingCandidateAfterCodeUpdate(temporaryRoot);
  console.log("代码更新后的待发布候选恢复及远端内容冲突保护测试通过。");
  await testBlogBodyImages(temporaryRoot);
  console.log("博客 Markdown 正文图片、公开过滤、系列导航与事务恢复测试通过。");
  await testReadingAndPracticeDocuments(temporaryRoot);
  console.log("课程 / 博客独立页、实践 PDF、外部 PDF、LaTeX 预览、公开过滤与回滚测试通过。");
  await testLegacyItemIds(temporaryRoot);
  console.log("旧页面编号兼容、三项保留与并发保存保护测试通过。");
  await testHomeTimeline(temporaryRoot);
  console.log("首页时间轴设置往返、条目覆盖与筛选、原子公开候选和日历日期测试通过。");
  await testAwardsGlobalDisplay(temporaryRoot);
  console.log("荣誉与奖项全站开关保存、恢复、公开过滤与候选发布测试通过。");
  await testMediaAndCandidateTransactions(temporaryRoot);
  console.log("媒体事务与候选收据测试通过。");
  await testPdfDisplayChoices(temporaryRoot);
  console.log("原 PDF / 图片选择、公开过滤、切换与恢复测试通过。");
  await testCvDocumentPublication(temporaryRoot);
  console.log("PDF 简历和多份支撑材料的预览、候选公开过滤、撤下与失败恢复测试通过。");
  await testConcurrentHeadStopsPublish(temporaryRoot);
  console.log("并发 HEAD 发布阻断测试通过。");
  console.log("主页管理器隔离集成测试通过。");
} finally {
  await rm(temporaryRoot, { recursive: true, force: true });
}
