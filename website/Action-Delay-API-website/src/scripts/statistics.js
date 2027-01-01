// Page statistics (Umami, see the tag in BaseLayout.astro): links to other sites, and the campaign tags (utm_…) somebody
// arrived with. The tags go with the first view only. The rest of the query stays out, because the pages change it all the
// time and each change would count as a view.
const opened = new URL(performance.getEntriesByType("navigation")[0]?.name || location.href); // the page may have changed its address since
const tags = new URLSearchParams([...opened.searchParams].filter(([name]) => name.startsWith("utm_"))).toString();
let arrived = false;
window.siteStatistics = (type, payload) => {
  if (type !== "event" || payload.name || arrived) return payload;
  arrived = true;
  return tags ? { ...payload, url: `${payload.url}?${tags}` } : payload;
};

const outside = (event) => {
  const link = event.target.closest?.("a[href^='http']");
  if (!link || (event.type === "auxclick" && event.button !== 1)) return;
  const to = new URL(link.getAttribute("href"));
  if (to.host !== location.host) window.umami?.track("Outside link", { to: to.host + to.pathname });
};
addEventListener("click", outside, true);
addEventListener("auxclick", outside, true);
