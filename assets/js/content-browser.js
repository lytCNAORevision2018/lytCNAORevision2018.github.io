(() => {
  "use strict";

  const normalize = (value) => value.trim().normalize("NFKC").toLowerCase();
  const collator = new Intl.Collator("zh-CN", { numeric: true });

  function addOptions(select, choices) {
    const sorted = [...choices].sort((a, b) => collator.compare(a[1], b[1]));
    for (const [value, label] of sorted) select.add(new Option(label, value));
  }

  for (const feed of document.querySelectorAll("[data-blog-feed]")) {
    if (feed.dataset.blogReady === "true") continue;
    const controls = feed.querySelector("[data-blog-controls]");
    if (!controls) continue;
    feed.dataset.blogReady = "true";

    const search = controls.querySelector("[data-blog-search]");
    const categoryFilter = controls.querySelector("[data-blog-category-filter]");
    const tagFilter = controls.querySelector("[data-blog-tag-filter]");
    const status = controls.querySelector("[data-blog-status]");
    const reset = controls.querySelector("[data-blog-reset]");
    const categories = new Map();
    const tags = new Map();

    function applyFilters() {
      const terms = normalize(search.value).split(/\s+/).filter(Boolean);
      const category = categoryFilter.value;
      const tag = tagFilter.value;
      let count = 0;
      for (const entry of entries) {
        const matches = (!category || entry.category === category)
          && (!tag || entry.tags.has(tag))
          && terms.every((term) => entry.searchText.includes(term));
        entry.element.hidden = !matches;
        if (matches) count++;
        for (const [button, value] of entry.buttons) {
          if (value === tag) button.setAttribute("aria-current", "true");
          else button.removeAttribute("aria-current");
        }
      }
      status.textContent = count ? `共 ${count} 条` : "没有符合条件的内容。";
      reset.hidden = !category && !tag && !terms.length;
    }

    const entries = [...feed.querySelectorAll("[data-blog-entry]")].map((element) => {
      const label = element.dataset.blogCategory.trim();
      // Prefix explicit categories so an author can use “未分类” as a label.
      const category = label ? `category:${label}` : "uncategorized";
      if (!categories.has(category)) categories.set(category, label || "未分类");

      const entryTags = new Set((JSON.parse(element.dataset.blogTags || "null") || []).map(value => value.trim()).filter(Boolean));
      for (const tag of entryTags) if (!tags.has(tag)) tags.set(tag, tag);
      const buttons = [];
      const searchText = normalize([
        element.querySelector(".content-entry__title").textContent,
        (element.querySelector(".content-entry__summary") || {}).textContent || "",
        label || "未分类",
        ...entryTags
      ].join(" "));
      for (const chip of element.querySelectorAll("[data-blog-tag]")) {
        const tag = chip.dataset.blogTag;
        const button = chip.querySelector("a");
        button.addEventListener("click", (event) => {
          if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
          event.preventDefault();
          tagFilter.value = tagFilter.value === tag ? "" : tag;
          applyFilters();
        });
        buttons.push([button, tag]);
      }
      return { element, category, tags: entryTags, buttons, searchText };
    });

    addOptions(categoryFilter, categories);
    addOptions(tagFilter, tags);
    controls.querySelector("[data-blog-tag-field]").hidden = !tags.size;
    search.addEventListener("input", applyFilters);
    categoryFilter.addEventListener("change", applyFilters);
    tagFilter.addEventListener("change", applyFilters);
    reset.addEventListener("click", () => {
      search.value = "";
      categoryFilter.value = "";
      tagFilter.value = "";
      search.focus();
      applyFilters();
    });
    applyFilters();
    controls.hidden = false;
  }
})();
