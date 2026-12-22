// Shared filter for the grouped job listing pages (/delay, /perf, /ai).
// Hides non-matching job cards or [data-search] rows and collapses/hides empty category sections.
// Remembers each section's default open state so clearing the filter restores it.

(function () {
  const input = document.getElementById("job-filter");
  if (!input) return;

  const sections = Array.from(document.querySelectorAll("[data-category]"));
  // Capture the server-rendered default open state per section.
  const defaultOpen = new WeakMap();
  for (const section of sections) defaultOpen.set(section, section.open);

  function applyFilter(raw) {
    const q = (raw || "").trim().toLowerCase();
    const words = q.split(/\s+/);
    let found = false;

    for (const section of sections) {
      let anyVisible = false;
      section.querySelectorAll('[id$="grid"]').forEach((card) => {
        const li = card.parentElement;
        const match = card.id.toLowerCase().includes(q);
        if (li) li.style.display = match ? "" : "none";
        if (match) anyVisible = true;
      });

      section.querySelectorAll("[data-search]").forEach((row) => {
        const match = words.every((word) => row.dataset.search.toLowerCase().includes(word));
        row.style.display = match ? "" : "none";
        if (match) anyVisible = true;
      });
      found ||= anyVisible;

      // Hide whole section when nothing matches.
      section.style.display = anyVisible ? "" : "none";

      if (q) {
        // While filtering, open any section that has matches.
        section.open = anyVisible;
      } else {
        // Filter cleared: restore the original open state.
        section.open = defaultOpen.get(section);
      }
    }
    const empty = document.getElementById("job-filter-empty");
    if (empty) empty.hidden = found;
  }

  // Kept in the address (?q=), so a filtered list can be linked to. The overview table reads the input itself.
  input.addEventListener("input", (e) => {
    applyFilter(e.target.value);
    const url = new URL(location.href);
    const q = e.target.value.trim();
    if (q) url.searchParams.set("q", q);
    else url.searchParams.delete("q");
    history.replaceState(history.state, "", url);
  });
  const asked = new URLSearchParams(location.search).get("q");
  if (asked) {
    input.value = asked;
    input.dispatchEvent(new Event("input"));
  }
})();
