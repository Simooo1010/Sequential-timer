// Shows the Windows download only when a public GitHub Release exists.
// Flip "published" to true in release.json (and fill version and sha256) at the same time as the release is published.
(async () => {
  const soon = document.getElementById('soon');
  const ready = document.getElementById('ready');
  if (!soon || !ready) return;
  try {
    const res = await fetch('/download/release.json', { cache: 'no-store' });
    const info = await res.json();
    if (!info.published) return;
    const set = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };
    set('ver', info.version);
    set('sha', info.sha256);
    soon.hidden = true;
    ready.hidden = false;
  } catch {
    // Keep the "coming soon" state: it has no download link, so it can never be a dead link.
  }
})();
