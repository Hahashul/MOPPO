// The last search, filters and page of each list, kept for this tab, so the way back from a record returns to them.
const LISTS = ["/contacts", "/items", "/stock", "/sales", "/notes", "/purchases", "/supplier-returns", "/payments", "/production/orders", "/production/recipes"];
const key = (path: string) => `moppo_list:${path}`;

export function rememberList(path: string, search: string) {
  if (LISTS.includes(path)) sessionStorage.setItem(key(path), search ? `${path}?${search}` : path);
}

/** Where `href` should lead: the list as it was last seen, or `href` itself. Browser only. */
export function listUrl(href: string) {
  return sessionStorage.getItem(key(href.split("?")[0])) ?? href;
}
