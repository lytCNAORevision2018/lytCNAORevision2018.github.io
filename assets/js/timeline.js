/* The initial tab and all of its dated entries work without JavaScript. */
(() => {
  "use strict";
  const week = ["一", "二", "三", "四", "五", "六", "日"];
  const dateKey = (year, month, day) => `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const dayLabel = (date) => {
    const [year, month, day] = date.split("-").map(Number);
    return `${year} 年 ${month} 月 ${day} 日`;
  };
  const utcDate = (year, month, day) => {
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    return date;
  };
  const make = (tag, cls, text) => {
    const element = document.createElement(tag);
    if (cls) element.className = cls;
    if (text !== undefined) element.textContent = text;
    return element;
  };

  for (const root of document.querySelectorAll("[data-home-timeline]")) {
    if (root.dataset.timelineReady === "true") continue;
    const controls = root.querySelector("[data-timeline-controls]");
    const views = Array.from(root.querySelectorAll("[data-timeline-view]"));
    const sourceInputs = Array.from(root.querySelectorAll("[data-timeline-source-input]"));
    const panels = Array.from(root.querySelectorAll("[data-timeline-panel]")).map((element) => ({
      element,
      view: element.dataset.timelinePanel,
      rows: Array.from(element.querySelectorAll("[data-timeline-row]"))
    }));
    if (!panels.length) continue;
    root.dataset.timelineReady = "true";

    const calendar = panels.find((panel) => panel.view === "calendar");
    const yearSelect = calendar?.element.querySelector("[data-timeline-year]");
    const calendarGrid = calendar?.element.querySelector("[data-timeline-calendar-grid]");
    const clearDay = calendar?.element.querySelector("[data-timeline-clear-day]");
    const calendarEnhancement = calendar?.element.querySelector("[data-timeline-calendar-enhancement]");
    const status = root.querySelector("[data-timeline-status]");
    const empty = root.querySelector("[data-timeline-empty]");
    let view = root.dataset.timelineInitialView;
    let selectedDay = "";
    let selectedSources = null;

    const allows = (row) => !selectedSources || selectedSources.has(row.dataset.timelineSection);
    const inYear = (row) => row.dataset.timelineDate?.slice(0, 4) === yearSelect?.value;
    const matchesView = (panel) => view === "combined" ? panel.view !== "calendar" : panel.view === view;

    function renderCalendar() {
      if (!calendarGrid || !yearSelect) return;
      const year = Number(yearSelect.value);
      if (!Number.isInteger(year) || !yearSelect.value) return;
      const dates = new Map();
      for (const row of calendar.rows) {
        if (!allows(row) || !inYear(row)) continue;
        const key = row.dataset.timelineDate;
        if (!dates.has(key)) dates.set(key, []);
        dates.get(key).push(row);
      }
      if (selectedDay && !dates.has(selectedDay)) selectedDay = "";
      const content = document.createDocumentFragment();
      for (let month = 1; month <= 12; month++) {
        const card = make("div", "home-timeline__month");
        const heading = make("h4", "", `${month} 月`);
        const grid = make("div", "home-timeline__month-grid");
        for (const day of week) {
          const name = make("span", "home-timeline__weekday", day);
          name.setAttribute("aria-hidden", "true");
          grid.append(name);
        }
        const offset = (utcDate(year, month, 1).getUTCDay() + 6) % 7;
        const days = utcDate(year, month + 1, 0).getUTCDate();
        for (let index = 0; index < offset; index++) grid.append(make("span", "home-timeline__day"));
        for (let day = 1; day <= days; day++) {
          const key = dateKey(year, month, day);
          const events = dates.get(key);
          const cell = make(events ? "button" : "span", "home-timeline__day", String(day));
          if (events) {
            cell.type = "button";
            cell.dataset.timelineCalendarDay = key;
            cell.setAttribute("aria-label", `${dayLabel(key)}，${events.length} 条活动`);
            cell.setAttribute("aria-controls", "home-timeline-calendar-events");
            cell.title = events.map((row) => row.querySelector(".home-timeline__label h4")?.textContent?.trim()).filter(Boolean).join("；");
          } else cell.setAttribute("aria-hidden", "true");
          grid.append(cell);
        }
        card.append(heading, grid);
        content.append(card);
      }
      calendarGrid.replaceChildren(content);
      calendarEnhancement.hidden = false;
    }

    function update({ rebuildCalendar = false } = {}) {
      selectedSources = sourceInputs.length ? new Set(sourceInputs.filter((input) => input.checked).map((input) => input.value)) : null;
      if (view === "calendar" && rebuildCalendar) renderCalendar();
      const visibleKeys = new Set();
      const shownPanels = [];
      for (const panel of panels) {
        let shown = 0;
        const active = matchesView(panel);
        for (const row of panel.rows) {
          const matches = allows(row) && (panel !== calendar || !yearSelect || (inYear(row) && (!selectedDay || row.dataset.timelineDate === selectedDay)));
          row.hidden = !matches;
          if (active && matches) {
            shown++;
            visibleKeys.add(panel === calendar ? `${row.dataset.timelineKey}:${row.dataset.timelineDate}` : row.dataset.timelineKey);
          }
        }
        // Keep the calendar controls reachable when its filters find no events.
        panel.element.hidden = !active || (view === "combined" && shown === 0);
        if (!panel.element.hidden) shownPanels.push(panel.element);
        panel.element.classList.remove("home-timeline__panel--following");
      }
      for (const panel of shownPanels.slice(1)) panel.classList.add("home-timeline__panel--following");
      for (const button of views) button.setAttribute("aria-pressed", String(button.dataset.timelineView === view));
      if (calendarGrid && view === "calendar") {
        for (const button of calendarGrid.querySelectorAll("[data-timeline-calendar-day]")) {
          button.setAttribute("aria-pressed", String(button.dataset.timelineCalendarDay === selectedDay));
        }
      }
      if (clearDay) clearDay.hidden = !selectedDay;
      if (status) {
        const label = view === "calendar" && yearSelect ? (selectedDay ? dayLabel(selectedDay) : `${yearSelect.value} 年`) : "";
        status.textContent = visibleKeys.size ? `${label ? `${label} · ` : ""}共 ${visibleKeys.size} 条` : `${label ? `${label} · ` : ""}没有符合当前筛选的内容。`;
      }
      if (empty) empty.hidden = visibleKeys.size !== 0 || Boolean(status && !status.hidden);
    }

    for (const button of views) button.addEventListener("click", () => {
      view = button.dataset.timelineView;
      update({ rebuildCalendar: true });
    });
    for (const input of sourceInputs) input.addEventListener("change", () => update({ rebuildCalendar: true }));
    yearSelect?.addEventListener("change", () => {
      selectedDay = "";
      update({ rebuildCalendar: true });
    });
    calendarGrid?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-timeline-calendar-day]");
      if (!button) return;
      const day = button.dataset.timelineCalendarDay;
      selectedDay = selectedDay === day ? "" : day;
      update();
    });
    clearDay?.addEventListener("click", () => {
      const button = [...calendarGrid.querySelectorAll("[data-timeline-calendar-day]")].find((entry) => entry.dataset.timelineCalendarDay === selectedDay);
      selectedDay = "";
      update();
      (button || yearSelect).focus();
    });
    if (controls && (views.length || sourceInputs.length)) {
      controls.hidden = false;
      if (status) status.hidden = false;
    } else if (status && view === "calendar") status.hidden = false;
    update({ rebuildCalendar: true });
  }
})();
