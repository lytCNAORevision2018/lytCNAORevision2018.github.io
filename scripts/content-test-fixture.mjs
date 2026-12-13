import { sectionKeys } from "../tools/site-manager/lib/content.mjs";

// Rule tests must not inherit the author's changing posts, settings or uploads.
// The real published JSON is validated separately by both suites and the audits.
export function contentTestFixture() {
  return {
    version: 1,
    meta: { siteTitle: "测试站点", description: "内容规则测试" },
    profile: {
      name: "测试作者",
      email: "author@example.invalid",
      bio: "测试简介",
      links: {},
      researchInterests: []
    },
    ...Object.fromEntries(sectionKeys.filter(key => !["cvDocuments", "cvMaterials"].includes(key)).map(key => [key, []])),
    education: [{
      id: "test-education",
      title: "测试教育经历",
      published: true,
      featured: false,
      highlights: [],
      tags: [],
      links: []
    }]
  };
}
