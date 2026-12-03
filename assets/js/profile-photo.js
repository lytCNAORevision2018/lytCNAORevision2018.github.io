(() => {
  for (const photo of document.querySelectorAll("[data-profile-photo]")) {
    const fallback = photo.nextElementSibling;
    const showFallback = () => {
      photo.hidden = true;
      fallback.hidden = false;
    };

    photo.addEventListener("error", showFallback, { once: true });
    if (photo.complete && photo.naturalWidth === 0) showFallback();
  }
})();
