import assert from "node:assert/strict";
import {
  collectPublishedBodyImages,
  decodeBodyImageUpload,
  validateItemBodyImages,
  verifyBodyImageFile,
} from "../tools/site-manager/lib/body-images.mjs";
import { maxBodyImageBytes } from "../tools/site-manager/public/body-images.mjs";

const fixtures = {
  png: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  jpeg: "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAADAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABAb/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCcAIhH/9k=",
  webp: "UklGRjYAAABXRUJQVlA4ICoAAABwAQCdASoCAAMAAUAmJaACdAFAAAD+5Qr4Nkim5H/0Yf/+NI//ppHw5gA=",
};

for (const [format, fixture] of Object.entries(fixtures)) {
  const mimeType = `image/${format}`;
  const { bytes, url, width, height } = decodeBodyImageUpload("notes", "first", mimeType, fixture);
  assert.deepEqual([width, height], format === "png" ? [1, 1] : [2, 3]);
  assert.deepEqual(verifyBodyImageFile(bytes, url), { width, height });
  assert.throws(() => decodeBodyImageUpload("notes", "first", mimeType, bytes.subarray(0, bytes.length - 3).toString("base64")), /格式不符/);
  assert.throws(() => verifyBodyImageFile(Buffer.concat([bytes, Buffer.from("more")]), url), /上传记录不符/);
}

const { url } = decodeBodyImageUpload("notes", "first", "image/png", fixtures.png);
const unused = decodeBodyImageUpload("notes", "first", "image/jpeg", fixtures.jpeg).url;
const privateUrl = decodeBodyImageUpload("talks", "private", "image/webp", fixtures.webp).url;
const article = { id: "first", title: "正文插图", published: true, body: `![示意图](figure)\n\n[figure]: ${url}\n\n\`![示例](${unused})\``, bodyImages: [unused, url] };
// A reference-style Markdown image must publish, while an example in a code span must not.
article.body = article.body.replace("![示意图](figure)", "![示意图][figure]");
const content = { notes: [article], talks: [{ id: "private", published: false, body: `![草稿](${privateUrl})`, bodyImages: [privateUrl] }] };
assert.deepEqual([...await collectPublishedBodyImages(content, { trim: true })], [url]);
assert.deepEqual(article.bodyImages, [url]);
assert.deepEqual(content.talks[0].bodyImages, [privateUrl]);
assert.deepEqual([...await collectPublishedBodyImages(content)], [url]);
assert.deepEqual(validateItemBodyImages("notes", article, "笔记"), []);
assert.match(validateItemBodyImages("notes", { ...article, bodyImages: [url, url] }, "笔记")[0], /图片地址无效/);
assert.match(validateItemBodyImages("outsideResearch", article, "随笔")[0], /另一条目/);
for (const readingMode of ["summary", "external"]) {
  const sample = { notes: [{ ...article, readingMode }] };
  assert.equal((await collectPublishedBodyImages(sample, { trim: true })).size, 0);
  assert.equal(sample.notes[0].bodyImages, undefined);
}
for (const address of [privateUrl, url.replace("/images/", "/%69mages/"), `${url}?other=true`]) {
  await assert.rejects(collectPublishedBodyImages({ notes: [{ ...article, body: `![图](${address})` }] }), /未上传到此条目/);
}
assert.throws(() => decodeBodyImageUpload("notes", "../wrong", "image/png", fixtures.png), /不支持/);
assert.throws(() => decodeBodyImageUpload("notes", "first", "image/jpeg", fixtures.png), /格式不符/);
assert.throws(() => decodeBodyImageUpload("notes", "first", "image/svg+xml", fixtures.png), /支持 JPG/);
assert.throws(() => decodeBodyImageUpload("notes", "first", "image/png", `#${fixtures.png}`), /数据不完整/);
assert.throws(() => decodeBodyImageUpload("notes", "first", "image/png", Buffer.alloc(maxBodyImageBytes + 1).toString("base64")), /5 MB/);
const hugeCanvas = Buffer.from(fixtures.png, "base64");
hugeCanvas.writeUInt32BE(10001, 16);
assert.throws(() => decodeBodyImageUpload("notes", "first", "image/png", hugeCanvas.toString("base64")), /像素/);
console.log("正文图片格式、大小、归属和实际公开引用测试通过。");
