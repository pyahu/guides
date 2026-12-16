(() => {
  const { hostname, pathname } = location;
  const source = {
    "pyahu.io": "home", "guides.pyahu.io": "initializer",
    "tools.pyahu.io": "toolchain", "k8s.pyahu.io": "ocf", "initializer.pyahu.io": "initializer", "cli.pyahu.io": "cli",
    "toolchain.pyahu.io": "toolchain", "ocf.pyahu.io": "ocf",
  }[hostname];
  if (!source || navigator.doNotTrack === "1" || navigator.globalPrivacyControl || window.pyahuSignals) return;
  window.pyahuSignals = true;

  if (pathname.startsWith("/feedback/") || pathname.startsWith("/fixtures/")) return;
  const feedback = document.querySelector("#feedback");
  const guide = source === "initializer" && feedback
    ? pathname.match(/^\/guides\/([a-z0-9-]+)\/?$/)?.[1] : null;
  const page = guide || (pathname === "/" ? "home" : "docs");
  const sent = new Set();
  function record(event) {
    if (sent.has(event)) return;
    sent.add(event);
    fetch(`https://guides.pyahu.io/events/v1/${source}/${page}/${event}`, {
      method: "POST", credentials: "omit",
      referrerPolicy: "no-referrer", keepalive: true,
    }).catch(() => {});
  }

  function link(event) {
    if (!event.isTrusted || event.button > 1 || event.defaultPrevented) return;
    const target = event.target.closest("a[href]");
    if (!target || target.hostname === hostname) return;
    if (target.hostname === "cli.pyahu.io") record("cli_clicked");
    if (target.hostname === "tools.pyahu.io" || target.hostname === "toolchain.pyahu.io") record("toolchain_clicked");
    if (target.hostname === "k8s.pyahu.io" || target.hostname === "ocf.pyahu.io") record("ocf_clicked");
    if (target.hostname === "guides.pyahu.io" || target.hostname === "initializer.pyahu.io") record("guides_clicked");
    if (target.hostname === "github.com" && /^\/pyahu(?:\/|$)/.test(target.pathname)) record("github_clicked");
    if (target.hostname === "start.pyahu.io" && target.pathname === "/") record("generator_clicked");
  }
  document.addEventListener("click", link);
  document.addEventListener("auxclick", link);

  function copied(element) {
    const install = ["cli.pyahu.io", "tools.pyahu.io", "toolchain.pyahu.io"].includes(hostname)
      && (element.closest("#install") || pathname === "/docs/installation/" || pathname === "/docs/getting-started/");
    record(install ? "install_command_copied" : "code_copied");
  }
  document.addEventListener("copy", event => {
    if (!event.isTrusted) return;
    const selection = getSelection();
    const node = selection?.anchorNode;
    const block = (node?.parentElement?.closest("pre") || node?.closest?.("pre"));
    if (block && !selection.isCollapsed && block.contains(selection.focusNode)) copied(block);
  });
  document.addEventListener("pyahu-install-copied", () => record("install_command_copied"));
  // Expressive Code adds the feedback element only after a successful copy.
  for (const widget of document.querySelectorAll(".expressive-code .copy")) {
    const observer = new MutationObserver(() => {
      if (widget.querySelector(".feedback")) {
        copied(widget);
        observer.disconnect();
      }
    });
    observer.observe(widget, { childList: true, subtree: true });
  }

  const article = guide && document.querySelector(".sl-markdown-content");
  feedback?.addEventListener("submit", event => {
    if (!event.isTrusted || !event.submitter || sent.has("guide_helpful") || sent.has("guide_unhelpful")) return;
    record(event.submitter.formAction.endsWith("/yes/") ? "guide_helpful" : "guide_unhelpful");
  });

  // Count distinct visible slices. Opening a deep link or jumping to the end skips the intervening slices.
  const seen = new Set();
  function measure() {
    if (document.visibilityState !== "visible") return;
    record("page_view");
    if (!article || sent.has("guide_completed")) return;
    const top = article.getBoundingClientRect().top;
    const end = feedback.getBoundingClientRect().top;
    if (end <= top) return;
    for (let i = 0; i < 100; i++) {
      const y = top + (end - top) * (i + 0.5) / 100;
      if (y >= 0 && y < innerHeight) seen.add(i);
    }
    if (seen.size >= 75) {
      record("guide_read_75");
      if (end >= 0 && end < innerHeight) record("guide_completed");
    }
  }
  document.addEventListener("visibilitychange", measure);
  if (article) {
    let pending = false;
    const schedule = () => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => { pending = false; measure(); });
    };
    addEventListener("scroll", schedule, { passive: true });
    addEventListener("resize", schedule);
  }
  measure();
})();
