// Adapted from the retained R15 pill controller; routes are limited to existing authorized V2 flows.
export function createClientPillMenu(c) {
  let nav,
    open = false,
    pending = null,
    abort,
    resize,
    closing = false;
  const items = [
    ["support", "Talk to your team", "help"],
    ["activity", "Your timeline", "history"],
    ["applications", "Payer enrollments", "docs"],
  ];
  function show() {
    if (
      !nav?.isConnected ||
      document.body.dataset.role !== "client" ||
      !c.isCurrent()
    )
      return;
    open = true;
    nav.dataset.menuOpen = "true";
    nav
      .querySelector("[data-action=quick-actions]")
      ?.setAttribute("aria-expanded", "true");
    nav.querySelector(".r11-pill-panel").inert = false;
    c.syncDock(nav);
  }
  function hide({ focus = false, target = "" } = {}) {
    if (!nav) return;
    open = false;
    nav.dataset.menuOpen = "false";
    if (target) nav.dataset.menuTarget = target;
    else delete nav.dataset.menuTarget;
    nav
      .querySelector("[data-action=quick-actions]")
      ?.setAttribute("aria-expanded", "false");
    nav.querySelector(".r11-pill-panel").inert = true;
    c.syncDock(nav);
    if (focus)
      nav
        .querySelector("[data-action=quick-actions]")
        ?.focus({ preventScroll: true });
  }
  function close({ focus = false, route = "" } = {}) {
    if (!open) return;
    if (route) pending = () => c.navigate(route);
    hide({ focus, target: route });
    if (history.state?.portalClientMenu) {
      closing = true;
      history.back();
    } else {
      const next = pending;
      pending = null;
      next?.();
    }
  }
  function settle(action, target = "") {
    if (open || closing || history.state?.portalClientMenu) {
      pending = action;
      hide({ target });
      if (history.state?.portalClientMenu && !closing) {
        closing = true;
        history.back();
      } else if (!closing) {
        const next = pending;
        pending = null;
        next?.();
      }
      return true;
    }
    return false;
  }
  function toggle() {
    if (!c.isCurrent()) return;
    if (open) return close({ focus: true });
    if (!nav?.isConnected) return;
    history.pushState({ ...history.state, portalClientMenu: true }, "");
    show();
  }
  function mount() {
    resize?.disconnect();
    const current = document.querySelector("body > .mobile-nav");
    if (!current) return;
    nav = current;
    const active =
      ["applications", "application", "provider"].includes(c.page())
        ? "providers"
        : ["home", "providers", "documents"].includes(c.page())
          ? c.page()
          : "menu";
    if (nav.dataset.menuTarget === active) delete nav.dataset.menuTarget;
    if (!nav.querySelector(".r11-pill-panel")) {
      const h = nav
        .querySelector(".dock-selection")
        ?.getBoundingClientRect().height;
      if (h) nav.style.setProperty("--r11-selection-height", h + "px");
      nav.insertAdjacentHTML(
        "beforeend",
        `<div class="r11-pill-panel" id="r11-pill-menu" aria-label="Practice menu" role="group" inert><span>${c.esc(c.practiceName())}</span><div>${items.map(([route, label, glyph]) => `<button type="button" data-r11-menu-route="${route}">${c.icon(glyph)}<span>${label}</span></button>`).join("")}</div></div>`,
      );
    }
    nav.querySelector(".r11-pill-panel > span").textContent = c.practiceName();
    const menu = nav.querySelector("[data-action=quick-actions]");
    menu?.removeAttribute("aria-haspopup");
    menu?.setAttribute("aria-controls", "r11-pill-menu");
    menu?.setAttribute("aria-expanded", String(open));
    abort?.abort();
    abort = new AbortController();
    const { signal } = abort;
    nav.addEventListener(
      "click",
      (event) => {
        const target = event.target.closest("[data-r11-menu-route]"),
          link = event.target.closest("a.nav-link");
        if (target) {
          event.preventDefault();
          event.stopPropagation();
          close({ route: target.dataset.r11MenuRoute });
        } else if (open && link) {
          event.preventDefault();
          event.stopPropagation();
          close({ route: link.getAttribute("href").split("/").pop() });
        }
      },
      { signal },
    );
    document.addEventListener(
      "click",
      (event) => {
        if (open && !nav.contains(event.target)) close();
      },
      { signal, capture: true },
    );
    document.addEventListener(
      "keydown",
      (event) => {
        if (open && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          close({ focus: true });
        }
      },
      { signal, capture: true },
    );
    window.addEventListener(
      "popstate",
      (event) => {
        closing = false;
        if (document.body.dataset.role !== "client") {
          hide();
          pending = null;
          return;
        }
        if (event.state?.portalClientMenu) {
          show();
        } else {
          const next = pending;
          pending = null;
          if (open) hide({ focus: !next });
          next?.();
        }
      },
      { signal },
    );
    if (history.state?.portalClientMenu) show();
    else if (open) hide();
    c.syncDock(nav);
    if (typeof ResizeObserver === "function") {
      resize = new ResizeObserver(() => c.syncDock(nav));
      resize.observe(nav);
    }
  }
  function dispose() {
    abort?.abort();
    resize?.disconnect();
    open = false;
    pending = null;
    closing = false;
    if (history.state?.portalClientMenu) {
      const { portalClientMenu, ...rest } = history.state;
      history.replaceState(rest, "");
    }
    nav = null;
  }
  return {
    mount,
    toggle,
    settle,
    dispose,
    handlesPopstate: (event) =>
      open || closing || event.state?.portalClientMenu === true,
  };
}
