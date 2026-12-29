export const css = /* css */ `
:host { all: initial; }
.crm {
  --bg: #ffffff; --fg: #0f172a; --muted: #64748b; --line: #e2e8f0; --soft: #f1f5f9;
  --brand: #2563eb; --brand-fg: #ffffff; --danger: #dc2626;
  position: fixed; right: 20px; bottom: 20px; z-index: 2147483000;
  font: 14px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--fg);
}
@media (prefers-color-scheme: dark) {
  .crm { --bg: #0f172a; --fg: #f1f5f9; --muted: #94a3b8; --line: #1e293b; --soft: #1e293b; }
}
* { box-sizing: border-box; }
button, input, textarea, select { font: inherit; color: inherit; }
.launcher {
  position: relative; width: 56px; height: 56px; border-radius: 50%; border: 0; cursor: pointer;
  background: var(--brand); color: var(--brand-fg); font-size: 24px; box-shadow: 0 8px 24px rgba(15,23,42,.25);
  display: grid; place-items: center; margin-left: auto;
}
.launcher:focus-visible, button:focus-visible, input:focus-visible, textarea:focus-visible, select:focus-visible {
  outline: 2px solid var(--brand); outline-offset: 2px;
}
.badge {
  position: absolute; top: -2px; right: -2px; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 10px;
  background: var(--danger); color: #fff; font-size: 12px; line-height: 20px; font-weight: 600;
}
.panel {
  position: absolute; right: 0; bottom: 72px; width: min(380px, calc(100vw - 32px)); height: min(600px, calc(100vh - 110px));
  display: flex; flex-direction: column; background: var(--bg); border: 1px solid var(--line); border-radius: 16px;
  box-shadow: 0 16px 48px rgba(15,23,42,.25); overflow: hidden;
}
@media (max-width: 480px) {
  .crm { right: 12px; bottom: 12px; }
  .panel { position: fixed; inset: 0; width: auto; height: auto; border-radius: 0; bottom: 0; }
}
.head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 14px 16px; background: var(--brand); color: var(--brand-fg); }
.head strong { display: block; font-size: 15px; }
.head .sub { display: block; font-size: 12px; opacity: .85; }
.icon { background: transparent; border: 0; color: inherit; cursor: pointer; font-size: 16px; padding: 4px 8px; border-radius: 6px; }
.icon:hover { background: rgba(255,255,255,.15); }
.body { flex: 1; overflow-y: auto; padding: 16px; display: flex; flex-direction: column; gap: 12px; }
.lead { margin: 0; font-weight: 600; font-size: 15px; }
p { margin: 0; }
h3 { margin: 8px 0 0; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
label { display: flex; flex-direction: column; gap: 4px; font-weight: 500; font-size: 13px; }
input, textarea, select {
  width: 100%; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); font-weight: 400; font-size: 14px;
}
textarea { resize: vertical; }
.check { flex-direction: row; align-items: flex-start; gap: 8px; font-weight: 400; color: var(--muted); }
.check input { width: auto; margin-top: 3px; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.primary {
  border: 0; border-radius: 8px; background: var(--brand); color: var(--brand-fg); padding: 10px 14px; font-weight: 600; cursor: pointer;
}
.primary.small { padding: 6px 14px; }
.primary:disabled { opacity: .6; cursor: default; }
.link { background: none; border: 0; padding: 4px 0; color: var(--brand); cursor: pointer; text-align: left; }
.link.inline { padding: 0; }
.muted { color: var(--muted); }
.small { font-size: 12px; }
.error { margin: 10px 16px 0; padding: 8px 10px; border-radius: 8px; background: #fef2f2; color: var(--danger); font-size: 13px; }
.cases, .devices { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.cases li { border: 1px solid var(--line); border-radius: 10px; padding: 10px 12px; }
.devices li { display: flex; justify-content: space-between; gap: 8px; }
.row { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.subject { font-weight: 500; }
.pill { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: var(--soft); white-space: nowrap; }
.chat { flex: 1; display: flex; flex-direction: column; min-height: 0; padding-bottom: 8px; }
.chat > .link { padding: 0 16px; }
.messages { flex: 1; overflow-y: auto; list-style: none; margin: 0; padding: 16px; display: flex; flex-direction: column; gap: 8px; }
.messages li { display: flex; flex-direction: column; max-width: 85%; }
.messages .me { align-self: flex-end; align-items: flex-end; }
.messages .them { align-self: flex-start; }
.messages .system { align-self: center; max-width: 100%; text-align: center; font-size: 12px; color: var(--muted); }
.who { font-size: 11px; color: var(--muted); margin: 0 4px 2px; }
.bubble { padding: 8px 12px; border-radius: 16px; white-space: pre-wrap; word-wrap: break-word; }
.me .bubble { background: var(--brand); color: var(--brand-fg); border-bottom-right-radius: 4px; }
.them .bubble { background: var(--soft); border-bottom-left-radius: 4px; }
.composer { border-top: 1px solid var(--line); padding: 10px 12px 0; display: flex; flex-direction: column; gap: 6px; }
.composer textarea { resize: none; }
.actions { display: flex; justify-content: space-between; align-items: center; }
.ended { border-top: 1px solid var(--line); padding: 12px 16px; display: flex; flex-direction: column; gap: 10px; }
`;
