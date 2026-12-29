import { render } from "preact";
import { App as Widget } from "../../widget/src/app.js";
import { css as widgetCss } from "../../widget/src/styles.js";
import { EXAMPLE } from "./data.js";
import { DEMO_API, install } from "./http.js";
import { Page } from "./page.js";

install();
render(<Page />, document.getElementById("app")!);

// The widget sits in a Shadow DOM, exactly as it does on a customer's site.
const host = document.createElement("div");
host.id = "crm-support-widget";
document.body.append(host);
const root = host.attachShadow({ mode: "open" });
const style = document.createElement("style");
style.textContent = widgetCss;
const mount = document.createElement("div");
root.append(style, mount);
render(<Widget org="demo" api={DEMO_API} startOpen={window.innerWidth >= 1000} example={EXAMPLE} />, mount);
