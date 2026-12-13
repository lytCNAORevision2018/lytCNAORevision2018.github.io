export const cvSectionDefinitions = {
  summary: "个人简介",
  jobIntention: "求职意向",
  contact: "联系邮箱",
  education: "教育经历",
  projects: "项目与科研",
  experiences: "实习与实践",
  awards: "荣誉与奖项",
  skills: "技能",
  talks: "分享与讲座",
  notes: "精选笔记与习题",
  documents: "PDF 简历",
  materials: "简历支撑材料"
};

export const displayColorFields = {
  text: "正文",
  heading: "标题",
  muted: "说明与次要文字",
  link: "链接"
};

export const appearanceDefaults = {
  light: { background: "#ffffff", text: "#273740", heading: "#273740", muted: "#495861", link: "#1b6a80" },
  dark: { background: "#474747", text: "#ffffff", heading: "#ffffff", muted: "#c1cbd2", link: "#8ed8eb" }
};

export function isDisplayColor(value) {
  return typeof value === "string" && value.length === 7 && /^#[0-9a-f]{6}$/i.test(value);
}

export function isPageSlug(value) {
  return typeof value === "string" && /^[a-z0-9][a-z0-9-]{0,63}$/.test(value) && value.trim() === value
    && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(value);
}

function relativeLuminance(color) {
  const channels = [1, 3, 5].map((index) => {
    const value = Number.parseInt(color.slice(index, index + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

export function displayContrast(color, background) {
  const a = relativeLuminance(color);
  const b = relativeLuminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
