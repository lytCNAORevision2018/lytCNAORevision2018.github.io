export const bodyImageSections = ["talks", "notes", "outsideResearch"];
export const maxBodyImageBytes = 5 * 1024 * 1024;
export const maxBodyImages = 30;
export const bodyImageMimeTypes = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };
export const bodyImageRoot = "/images/body-images/";

export function parseBodyImagePath(value) {
  const match = typeof value === "string" && value.match(/^\/images\/body-images\/(entry-[a-f0-9]{32})\/(image-[a-f0-9]{64}\.(png|jpg|webp))$/);
  if (!match) return null;
  const [, owner, fileName, extension] = match;
  return { owner, fileName, extension, relativePath: `${owner}/${fileName}` };
}
