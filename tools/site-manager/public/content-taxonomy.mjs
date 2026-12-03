// The manager stores the template's category in `course` and its labels in `tags`.
// Keep these existing fields so old drafts and published reading URLs remain valid.
export function parseTags(value) {
  return [...new Set(String(value || "").split(/[,，;；\r\n]+/).map(tag => tag.trim()).filter(Boolean))];
}

export function taxonomyTerms(items) {
  const unique = values => [...new Set(values.filter(value => typeof value === "string").map(value => value.trim()).filter(Boolean))];
  return {
    courses: unique(items.map(item => item.course)),
    tags: unique(items.flatMap(item => Array.isArray(item.tags) ? item.tags : []))
  };
}

export function matchesTaxonomy(item, filter = {}) {
  const course = typeof item.course === "string" ? item.course.trim() : "";
  const tags = taxonomyTerms([item]).tags;
  return (filter.course == null || filter.course === course) && (filter.tag == null || tags.includes(filter.tag));
}
