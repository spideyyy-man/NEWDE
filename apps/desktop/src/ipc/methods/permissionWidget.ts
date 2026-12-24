import type {
  DesktopPermissionWidgetAction,
  DesktopPermissionWidgetState,
} from "@t3tools/contracts";
import * as Electron from "electron";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import * as DesktopEnvironment from "../../app/DesktopEnvironment.ts";
import * as DesktopIpc from "../DesktopIpc.ts";
import {
  PERMISSION_WIDGET_ACTION_CHANNEL,
  PERMISSION_WIDGET_INPUT_CHANNEL,
  PERMISSION_WIDGET_RENDER_CHANNEL,
  SET_PERMISSION_WIDGET_STATE_CHANNEL,
} from "../channels.ts";
import { resolvePermissionWidgetAction } from "./permissionWidget.logic.ts";

const Text = Schema.String.check(Schema.isMaxLength(4_000));

const PermissionWidgetState = Schema.Struct({
  enabled: Schema.Boolean,
  heading: Text,
  openLabel: Text,
  dismissLabel: Text,
  items: Schema.Array(
    Schema.Struct({
      key: Text,
      title: Text,
      detail: Text,
      actions: Schema.Array(Schema.Struct({ id: Text, label: Text })).check(Schema.isMaxLength(8)),
      busy: Schema.Boolean,
      error: Schema.NullOr(Text),
    }),
  ).check(Schema.isMaxLength(50)),
});

const WIDTH = 340;
const HEIGHT = 380;
const MARGIN = 16;

// Self-contained page: no app bundle, so the widget costs a few MB and never runs app startup.
const WIDGET_HTML = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>
:root{color-scheme:light dark;--bg:#fff;--fg:#18181b;--muted:#71717a;--border:#e4e4e7;--card:#fafafa;--accent:#f59e0b;--primary:#18181b;--primary-fg:#fff;--danger:#b91c1c}
@media (prefers-color-scheme:dark){:root{--bg:#18181b;--fg:#fafafa;--muted:#a1a1aa;--border:#3f3f46;--card:#27272a;--primary:#fafafa;--primary-fg:#18181b;--danger:#f87171}}
*{box-sizing:border-box}body{margin:0;font:13px/1.4 system-ui,sans-serif;background:var(--bg);color:var(--fg);height:100vh;display:flex;flex-direction:column;border:1px solid var(--accent);border-radius:8px;overflow:hidden}
header{display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid var(--border);-webkit-app-region:drag;font-weight:600}
header span{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
header button{-webkit-app-region:no-drag}
main{flex:1;overflow-y:auto;padding:8px;display:flex;flex-direction:column;gap:8px}
section{border:1px solid var(--border);border-left:3px solid var(--accent);border-radius:6px;background:var(--card);padding:8px}
.title{display:block;width:100%;text-align:left;font-weight:600;background:none;border:0;padding:0;color:inherit;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.title:hover{text-decoration:underline}
pre{margin:6px 0;max-height:5.6em;overflow:hidden;white-space:pre-wrap;word-break:break-word;font:12px/1.4 ui-monospace,monospace;color:var(--muted)}
.actions{display:flex;flex-wrap:wrap;gap:6px}
button.act{border:1px solid var(--border);background:var(--bg);color:var(--fg);border-radius:5px;padding:3px 10px;font:inherit;cursor:pointer}
button.act.primary{background:var(--primary);color:var(--primary-fg);border-color:var(--primary)}
button.act:disabled{opacity:.5;cursor:default}
.error{margin:6px 0 0;color:var(--danger)}
button.icon{border:0;background:none;color:var(--muted);font-size:16px;cursor:pointer;padding:0 4px}
</style></head><body><header><span id="heading" aria-live="polite"></span><button class="icon" id="dismiss">×</button></header><main id="list"></main>
<script>
const list=document.getElementById("list"),heading=document.getElementById("heading"),dismiss=document.getElementById("dismiss");
const el=(tag,cls,text)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node};
dismiss.onclick=()=>window.permissionWidget.send({type:"dismiss"});
window.permissionWidget.onState((state)=>{
  heading.textContent=state.heading;dismiss.title=state.dismissLabel;dismiss.setAttribute("aria-label",state.dismissLabel);
  list.replaceChildren(...state.items.map((item)=>{
    const section=el("section");
    const title=el("button","title",item.title);title.title=state.openLabel;
    title.onclick=()=>window.permissionWidget.send({type:"open",key:item.key});
    const actions=el("div","actions");
    if(item.busy)section.setAttribute("aria-busy","true");
    item.actions.forEach((action)=>{
      const button=el("button","act"+(action.id==="accept"?" primary":""),action.label);
      button.disabled=item.busy;
      button.onclick=()=>{actions.querySelectorAll("button").forEach((other)=>{other.disabled=true});window.permissionWidget.send({type:"respond",key:item.key,actionId:action.id})};
      actions.append(button);
    });
    section.append(title,el("pre","",item.detail),actions);
    if(item.error){const error=el("p","error",item.error);error.setAttribute("role","alert");section.append(error)}
    return section;
  }));
});
</script></body></html>`;

/** The always-on-top window listing pending permissions; actions go back to the app windows. */
class PermissionWidget {
  private window: Electron.BrowserWindow | null = null;
  private loaded = false;
  private state: DesktopPermissionWidgetState | null = null;
  // The app window whose state is shown: actions go back to it alone.
  private owner: Electron.WebContents | null = null;
  private readonly dismissed = new Set<string>();
  private readonly preload: string;

  constructor(preload: string) {
    this.preload = preload;
    Electron.ipcMain.on(PERMISSION_WIDGET_INPUT_CHANNEL, this.onInput);
  }

  update(state: DesktopPermissionWidgetState, ownerId: number | undefined) {
    const owner = ownerId === undefined ? undefined : Electron.webContents.fromId(ownerId);
    if (owner && owner !== this.owner) {
      this.owner = owner;
      // A widget outliving its app window would offer answers nobody can send.
      owner.once("destroyed", () => {
        if (this.owner !== owner) return;
        this.owner = null;
        this.state = null;
        this.close();
      });
    }
    this.state = state;
    const keys = new Set(state.items.map((item) => item.key));
    for (const key of this.dismissed) if (!keys.has(key)) this.dismissed.delete(key);
    if (!state.enabled || state.items.every((item) => this.dismissed.has(item.key))) {
      this.close();
      return;
    }
    const window = this.ensureWindow();
    window.setTitle(state.heading);
    this.render();
    if (!window.isVisible()) window.showInactive();
  }

  destroy() {
    Electron.ipcMain.removeListener(PERMISSION_WIDGET_INPUT_CHANNEL, this.onInput);
    this.close();
  }

  private close() {
    const window = this.window;
    this.window = null;
    this.loaded = false;
    if (window && !window.isDestroyed()) window.destroy();
  }

  private render() {
    if (this.window && this.loaded && this.state)
      this.window.webContents.send(PERMISSION_WIDGET_RENDER_CHANNEL, this.state);
  }

  private ensureWindow() {
    if (this.window && !this.window.isDestroyed()) return this.window;
    const { workArea } = Electron.screen.getPrimaryDisplay();
    const window = new Electron.BrowserWindow({
      width: WIDTH,
      height: HEIGHT,
      x: workArea.x + workArea.width - WIDTH - MARGIN,
      y: workArea.y + MARGIN,
      show: false,
      frame: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      backgroundColor: Electron.nativeTheme.shouldUseDarkColors ? "#18181b" : "#ffffff",
      webPreferences: {
        preload: this.preload,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    window.setAlwaysOnTop(true, "floating");
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-navigate", (event) => event.preventDefault());
    window.webContents.on("did-finish-load", () => {
      if (this.window !== window) return;
      this.loaded = true;
      this.render();
    });
    window.on("closed", () => {
      if (this.window === window) {
        this.window = null;
        this.loaded = false;
      }
    });
    this.window = window;
    void window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(WIDGET_HTML)}`);
    return window;
  }

  private readonly onInput = (event: Electron.IpcMainEvent, input: unknown) => {
    const window = this.window;
    if (!window || event.sender !== window.webContents) return;
    if (
      typeof input === "object" &&
      input !== null &&
      "type" in input &&
      input.type === "dismiss"
    ) {
      for (const item of this.state?.items ?? []) this.dismissed.add(item.key);
      this.close();
      return;
    }
    const action: DesktopPermissionWidgetAction | null = resolvePermissionWidgetAction(
      this.state,
      input,
    );
    const owner = this.owner;
    if (!action || !owner || owner.isDestroyed()) {
      // The page disabled its buttons on click; redraw so a refused click does not leave them so.
      this.render();
      return;
    }
    owner.send(PERMISSION_WIDGET_ACTION_CHANNEL, action);
    if (action.type === "open") {
      const main = Electron.BrowserWindow.fromWebContents(owner);
      if (main) {
        if (main.isMinimized()) main.restore();
        main.show();
        main.focus();
      }
    }
  };
}

export const installPermissionWidget = Effect.fn("desktop.ipc.installPermissionWidget")(
  function* () {
    const ipc = yield* DesktopIpc.DesktopIpc;
    const environment = yield* DesktopEnvironment.DesktopEnvironment;
    const widget = new PermissionWidget(
      environment.path.join(environment.dirname, "permission-widget-preload.cjs"),
    );
    yield* ipc.handle(
      DesktopIpc.makeIpcMethod({
        channel: SET_PERMISSION_WIDGET_STATE_CHANNEL,
        payload: PermissionWidgetState,
        result: Schema.Void,
        handler: (state, event) => Effect.sync(() => widget.update(state, event?.sender.id)),
      }),
    );
    yield* Effect.addFinalizer(() => Effect.sync(() => widget.destroy()));
  },
);
