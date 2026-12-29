/**
 * Casper Reverie Magician chat widget.
 *
 * Embed on any page:
 *   <script src="https://YOUR-API/widget.js" data-org="your-org-slug" async></script>
 *
 * Optional: data-api="https://YOUR-API" if the script is served from somewhere else.
 * Renders inside a Shadow DOM so the host page's CSS can't break it (and it can't break the page).
 */
import { render } from "preact";
import { App } from "./app";
import { css } from "./styles";

function boot() {
  const script =
    (document.currentScript as HTMLScriptElement | null) ??
    document.querySelector<HTMLScriptElement>("script[data-org][src*='widget.js']");
  const org = script?.dataset.org;
  if (!script || !org) {
    console.warn("[support widget] Add data-org=\"your-org\" to the widget script tag.");
    return;
  }
  if (document.getElementById("crm-support-widget")) return; // already loaded
  const api = (script.dataset.api ?? new URL(script.src, location.href).origin).replace(/\/$/, "");

  const host = document.createElement("div");
  host.id = "crm-support-widget";
  document.body.appendChild(host);
  const root = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = css;
  root.appendChild(style);
  const mount = document.createElement("div");
  root.appendChild(mount);
  render(<App org={org} api={api} />, mount);
}

// currentScript is only set while the script first runs, so read it now.
if (document.body) boot();
else document.addEventListener("DOMContentLoaded", boot, { once: true });
