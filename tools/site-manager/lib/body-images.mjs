import { createHash } from "node:crypto";
import { renderBody } from "./articles.mjs";
import { readingSections } from "../public/content-options.mjs";
import { bodyImageMimeTypes, bodyImageRoot, bodyImageSections, maxBodyImageBytes, maxBodyImages, parseBodyImagePath } from "../public/body-images.mjs";

export function bodyImageOwner(section, id) {
  return `entry-${createHash("sha256").update(`${section}\0${id}`).digest("hex").slice(0, 32)}`;
}

export function bodyImageReferences(content) {
  return new Set(bodyImageSections.flatMap(section => (content[section] || []).flatMap(item => item.bodyImages || [])));
}

export function validateItemBodyImages(section, item, label) {
  if (item.bodyImages === undefined) return [];
  if (!bodyImageSections.includes(section)) return [`${label} 不支持上传正文图片`];
  if (!Array.isArray(item.bodyImages) || item.bodyImages.length > maxBodyImages) return [`${label} 最多可保存 ${maxBodyImages} 张正文图片`];
  const owner = bodyImageOwner(section, item.id);
  const unique = new Set(item.bodyImages);
  if (unique.size !== item.bodyImages.length || [...unique].some(url => parseBodyImagePath(url)?.owner !== owner)) {
    return [`${label} 的正文图片地址无效，或图片属于另一条目`];
  }
  return [];
}

// Check rendered destinations so examples, fenced code and unused definitions do not publish files.
export async function collectPublishedBodyImages(content, { trim = false } = {}) {
  const approved = new Set();
  for (const section of readingSections) for (const item of content[section] || []) {
    if (!item.published) continue;
    const attached = new Set(item.bodyImages || []);
    const used = new Set();
    if (item.body && !["summary", "external"].includes(item.readingMode)) {
      const result = await renderBody(item.body, item.bodyFormat || "markdown");
      for (const link of result.links) {
        if (!pointsToBodyImages(link, content.meta?.siteUrl)) continue;
        if (!parseBodyImagePath(link) || !attached.has(link) || parseBodyImagePath(link).owner !== bodyImageOwner(section, item.id)) {
          throw new Error(`“${item.title}”引用了未上传到此条目的正文图片，请重新插入图片。`);
        }
        used.add(link);
        approved.add(link);
      }
    }
    if (trim) {
      if (used.size) item.bodyImages = [...used];
      else delete item.bodyImages;
    } else if (attached.size !== used.size) throw new Error(`“${item.title}”包含没有在公开正文中使用的图片。`);
  }
  return approved;
}

export function pointsToBodyImages(link, siteUrl) {
  try {
    const site = new URL(siteUrl || "https://lytcnaorevision2018.github.io/");
    const url = new URL(link, site);
    if (url.hostname.replace(/\.$/, "") !== site.hostname.replace(/\.$/, "")) return false;
    return decodeURIComponent(decodeURIComponent(url.pathname)).toLowerCase().startsWith(bodyImageRoot);
  } catch { return false; }
}

function pngDimensions(bytes) {
  if (bytes.length < 45 || bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" || bytes.readUInt32BE(8) !== 13 || bytes.toString("ascii", 12, 16) !== "IHDR") return null;
  let sawData = false;
  for (let cursor = 8; cursor + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(cursor);
    const end = cursor + length + 12;
    if (end > bytes.length) return null;
    const type = bytes.toString("ascii", cursor + 4, cursor + 8);
    if (type === "IDAT") sawData = true;
    if (type === "IEND") return length === 0 && end === bytes.length && sawData ? [bytes.readUInt32BE(16), bytes.readUInt32BE(20)] : null;
    cursor = end;
  }
  return null;
}

function jpegDimensions(bytes) {
  if (bytes.length < 25 || bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) return null;
  let dimensions;
  let cursor = 2;
  while (cursor + 4 < bytes.length && bytes[cursor++] === 0xff) {
    while (bytes[cursor] === 0xff) cursor++;
    const marker = bytes[cursor++];
    const length = bytes.readUInt16BE(cursor);
    if (length < 2 || cursor + length >= bytes.length - 1) return null;
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) && length >= 8) {
      dimensions = [bytes.readUInt16BE(cursor + 5), bytes.readUInt16BE(cursor + 3)];
    }
    if (marker === 0xda) return dimensions;
    cursor += length;
  }
  return null;
}

function webpDimensions(bytes) {
  if (bytes.length < 26 || bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WEBP" || bytes.readUInt32LE(4) + 8 !== bytes.length) return null;
  let canvas;
  let image;
  for (let cursor = 12; cursor + 8 <= bytes.length;) {
    const type = bytes.toString("ascii", cursor, cursor + 4);
    const length = bytes.readUInt32LE(cursor + 4);
    const start = cursor + 8;
    const end = start + length + (length % 2);
    if (end > bytes.length || (end < bytes.length && end + 8 > bytes.length)) return null;
    if (type === "VP8X" && length === 10) {
      if (bytes[start] & 2) return null;
      canvas = [1 + bytes.readUIntLE(start + 4, 3), 1 + bytes.readUIntLE(start + 7, 3)];
    } else if (type === "VP8 " && length >= 10 && bytes.subarray(start + 3, start + 6).toString("hex") === "9d012a") {
      image = [bytes.readUInt16LE(start + 6) & 0x3fff, bytes.readUInt16LE(start + 8) & 0x3fff];
    } else if (type === "VP8L" && length >= 5 && bytes[start] === 0x2f) {
      const size = bytes.readUInt32LE(start + 1);
      image = [1 + (size & 0x3fff), 1 + ((size >>> 14) & 0x3fff)];
    }
    cursor = end;
  }
  if (canvas && image && canvas.some((dimension, index) => dimension !== image[index])) return null;
  return image;
}

export function validateBodyImageBytes(bytes, extension) {
  if (!bytes.length || bytes.length > maxBodyImageBytes) throw new Error("每张正文图片最多 5 MB。");
  const dimensions = ({ png: pngDimensions, jpg: jpegDimensions, webp: webpDimensions })[extension]?.(bytes);
  if (!dimensions) throw new Error("图片内容与所选格式不符或文件不完整。请选择有效的 JPG、PNG 或静态 WebP 图片。");
  const [width, height] = dimensions;
  if (!width || !height || width > 10000 || height > 10000 || width * height > 40000000) throw new Error("正文图片单边最多 10000 像素，总面积最多 4000 万像素。");
  return { width, height };
}

export function decodeBodyImageUpload(section, id, mimeType, data) {
  if (!bodyImageSections.includes(section) || typeof id !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) throw new Error("此条目不支持上传正文图片。");
  const extension = Object.keys(bodyImageMimeTypes).find(ext => bodyImageMimeTypes[ext] === mimeType);
  if (!extension || typeof data !== "string") throw new Error("正文图片支持 JPG、PNG 和静态 WebP。");
  if (data.length > Math.ceil(maxBodyImageBytes / 3) * 4) throw new Error("每张正文图片最多 5 MB。");
  const bytes = Buffer.from(data, "base64");
  if (bytes.toString("base64") !== data) throw new Error("图片上传数据不完整，请重试。");
  const dimensions = validateBodyImageBytes(bytes, extension);
  const digest = createHash("sha256").update(bytes).digest("hex");
  const url = `${bodyImageRoot}${bodyImageOwner(section, id)}/image-${digest}.${extension}`;
  return { bytes, url, ...dimensions };
}

export function verifyBodyImageFile(bytes, reference) {
  const parsed = parseBodyImagePath(reference);
  if (!parsed || parsed.fileName !== `image-${createHash("sha256").update(bytes).digest("hex")}.${parsed.extension}`) throw new Error(`正文图片文件与上传记录不符：${reference}`);
  return validateBodyImageBytes(bytes, parsed.extension);
}
