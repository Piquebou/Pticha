// pticha — quick-reply window: one card per notification (3 at most), reply, open, mark as read.
// Texts are inserted as text (never HTML). A card closes by itself after 15 s, unless in use.
(() => {
  const cards = document.getElementById("cards");
  const MAX = 3, LIFE = 15000;
  const make = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  // measured at once (a hidden window gets no animation frame), and again whenever the content changes size
  let lastHeight = -1;
  const resize = () => {
    const h = cards.children.length ? Math.ceil(cards.getBoundingClientRect().height) : 0;
    if (h !== lastHeight) { lastHeight = h; window.notify.size(h); }
  };
  new ResizeObserver(resize).observe(cards);
  const remove = (card) => { clearTimeout(card.timer); card.remove(); resize(); };
  const arm = (card) => { clearTimeout(card.timer); card.timer = setTimeout(() => { if (!card.matches(":hover") && !card.contains(document.activeElement)) remove(card); else arm(card); }, LIFE); };

  window.notify.onAdd((d) => {
    const L = d.labels || {};
    const card = make("div", "card");
    card.dataset.id = d.id;
    const head = make("div", "head");
    head.title = L.open || "";
    const av = make("div", "av", d.initial || "•");
    if (d.color) av.style.background = d.color;
    const txt = make("div", "txt");
    txt.append(make("div", "title", d.title), make("div", "body", d.body));
    const close = make("button", "x", "×");
    close.title = close.ariaLabel = L.close || "Close";
    close.addEventListener("click", (e) => { e.stopPropagation(); remove(card); });
    head.append(av, txt, close);
    head.addEventListener("click", () => { window.notify.open(d.id); remove(card); });
    card.append(head);
    if (d.canReply) {
      const row = make("div", "row");
      const input = make("input");
      input.placeholder = input.ariaLabel = L.reply || "Reply";
      input.maxLength = 4000;
      const send = make("button", "b p", L.send || "Send");
      const read = make("button", "b", L.markRead || "Mark as read");
      const go = () => {
        const text = input.value.trim();
        if (!text) return;
        window.notify.reply(d.id, text);
        row.replaceWith(make("div", "sent", "✓ " + text));
        resize();
        card.timer = setTimeout(() => remove(card), 2000);
      };
      send.addEventListener("click", go);
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); go(); }
        if (e.key === "Escape") remove(card);
      });
      read.addEventListener("click", () => { window.notify.read(d.id); remove(card); });
      row.append(input, send, read);
      card.append(row);
    }
    cards.prepend(card);
    while (cards.children.length > MAX) remove(cards.lastElementChild);
    card.addEventListener("mouseenter", () => clearTimeout(card.timer));
    card.addEventListener("mouseleave", () => arm(card));
    arm(card);
    resize();
  });
})();
