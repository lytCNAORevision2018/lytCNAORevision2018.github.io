(() => {
  const button = document.querySelector("[data-print-cv]");
  if (!button) return;
  button.addEventListener("click", () => window.print());
  button.hidden = false;
})();
