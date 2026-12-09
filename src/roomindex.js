// Conversation list index: a copy of the last rendering (rooms, badges, previews, avatars),
// shown right at start-up while accounts reconnect, then replaced at once by the up-to-date list.
// The content (room names, message previews) is stored encrypted by the caller (AES-GCM, system key).

export const INDEX_KEY = "pticha.roomIndex";
export const INDEX_VERSION = 1;
const MAX_SIZE = 3 * 1024 * 1024;   // above this, the index is not saved (limited local storage)

const DROP_TAGS = "script,iframe,object,embed,link,meta,style,base,form,input,textarea,select,foreignObject,img,video,audio,source,a";
const SAFE_BG = /^url\("data:image\/(?:png|webp|jpeg|gif);base64,[A-Za-z0-9+/=]+"\)$/;

/**
 * Cleans a fragment coming from the index: no action or external resource possible
 * (defence in depth: the index is already authenticated by its encryption).
 */
export function cleanIndexFragment(root) {
  root.querySelectorAll(DROP_TAGS).forEach((n) => n.remove());
  for (const n of root.querySelectorAll("*")) {
    for (const { name } of [...n.attributes]) {
      if (/^on/i.test(name) || /(^|:)href$|^src$|^srcset$|^action$|^formaction$/i.test(name)) n.removeAttribute(name);
    }
    const bg = n.style?.backgroundImage;
    if (bg && bg !== "none" && !SAFE_BG.test(bg)) n.style.backgroundImage = "";
    if (n.getAttribute("style")?.includes("url(") && !(bg && SAFE_BG.test(bg))) n.removeAttribute("style");
  }
  return root;
}

/** Avatars: blob: addresses do not survive a restart → small data: images (or initials). */
export async function inlineAvatars(root, toDataUrl) {
  for (const a of root.querySelectorAll(".avatar.has-img")) {
    const m = /url\("?(blob:[^")]+)"?\)/.exec(a.style.backgroundImage || "");
    if (!m) continue;
    const d = await toDataUrl(m[1]).catch(() => null);
    if (d) a.style.backgroundImage = `url("${d}")`;
    else {
      a.style.backgroundImage = "";
      a.classList.remove("has-img");
      a.style.backgroundColor = a.dataset.bg || "";
      a.textContent = a.dataset.ini || "";
    }
  }
}

/** Copy of the displayed list (and account filters); null when too large. */
export async function snapshotIndex(listEl, filterEl, toDataUrl) {
  const list = listEl.cloneNode(true), filter = filterEl?.cloneNode(true);
  list.querySelectorAll(".active").forEach((n) => n.classList.remove("active"));
  await inlineAvatars(list, toDataUrl);
  cleanIndexFragment(list);
  if (filter) cleanIndexFragment(filter);
  const snap = { v: INDEX_VERSION, list: list.innerHTML, filter: filter && !filterEl.classList.contains("hidden") ? filter.innerHTML : "" };
  return snap.list.length + snap.filter.length > MAX_SIZE ? null : snap;
}

/** Shows the index; returns false when it is missing or from another version. */
export function restoreIndex(listEl, filterEl, snap) {
  if (!snap || snap.v !== INDEX_VERSION || typeof snap.list !== "string" || !snap.list) return false;
  const tpl = listEl.ownerDocument.createElement("template");
  tpl.innerHTML = snap.list;
  listEl.replaceChildren(cleanIndexFragment(tpl.content));
  listEl.classList.add("from-index");
  if (filterEl && snap.filter) {
    const t2 = listEl.ownerDocument.createElement("template");
    t2.innerHTML = snap.filter;
    filterEl.replaceChildren(cleanIndexFragment(t2.content));
    filterEl.classList.remove("hidden");
  }
  return true;
}
