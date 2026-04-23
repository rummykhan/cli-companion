const DEFAULT_URL = "ws://127.0.0.1:7681";

const statusEl = document.getElementById("status");
const reconnectBtn = document.getElementById("reconnect");
const reloadBtn = document.getElementById("reload");
const settingsBtn = document.getElementById("settings");
const dialog = document.getElementById("settings-dialog");
const urlInput = document.getElementById("url-input");
const tabListEl = document.getElementById("tab-list");
const newTabBtn = document.getElementById("new-tab");
const termsEl = document.getElementById("terms");

let bridgeUrl = DEFAULT_URL;

// One shell session = one xterm + one WebSocket + one tab chip + one pane.
// The bridge already spawns a fresh PTY per connection, so tabs are just
// multiple connections; no server-side changes needed.

let sessionSeq = 0;

class Session {
  constructor(manager) {
    this.manager = manager;
    this.id = ++sessionSeq;
    this.title = `zsh ${this.id}`;
    this.manualClose = false;
    this.reconnectTimer = null;
    this.ws = null;

    this.pane = document.createElement("div");
    this.pane.className = "term-pane";
    termsEl.appendChild(this.pane);

    this.tabEl = document.createElement("li");
    this.tabEl.className = "tab";
    this.tabEl.innerHTML = `<span class="tab-label"></span><button class="tab-close" title="Close (⌘W)">×</button>`;
    this.labelEl = this.tabEl.querySelector(".tab-label");
    this.closeBtn = this.tabEl.querySelector(".tab-close");
    this.labelEl.textContent = this.title;
    this.tabEl.addEventListener("click", (e) => {
      if (e.target === this.closeBtn) return;
      manager.activate(this);
    });
    this.closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      manager.close(this);
    });
    tabListEl.appendChild(this.tabEl);

    this.term = new Terminal({
      fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
      fontSize: 13,
      cursorBlink: true,
      allowProposedApi: true,
      theme: {
        background: "#0b0f14",
        foreground: "#d8dee9",
        cursor: "#d8dee9",
        selectionBackground: "#264f78",
      },
    });
    this.fit = new FitAddon.FitAddon();
    const links = new WebLinksAddon.WebLinksAddon((_e, uri) => chrome.tabs.create({ url: uri }));
    this.term.loadAddon(this.fit);
    this.term.loadAddon(links);
    this.term.open(this.pane);

    this.term.onData((data) => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(data);
    });
    this.term.onResize(() => this.sendResize());
    this.term.onTitleChange((t) => {
      if (t && t.trim()) {
        this.title = t.trim();
        this.labelEl.textContent = this.title;
        this.tabEl.title = this.title;
      }
    });

    this.connect();
  }

  setActive(active) {
    this.pane.classList.toggle("active", active);
    this.tabEl.classList.toggle("active", active);
    if (active) {
      try { this.fit.fit(); } catch {}
      this.term.focus();
      this.manager.reflectStatus(this);
    }
  }

  sendResize() {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const { cols, rows } = this.term;
    this.ws.send("\x01" + JSON.stringify({ type: "resize", cols, rows }));
  }

  connect() {
    clearTimeout(this.reconnectTimer);
    this.manualClose = false;
    this.status = "connecting";
    this.manager.reflectStatus(this);
    try {
      this.ws = new WebSocket(bridgeUrl);
    } catch (err) {
      this.term.writeln(`\r\n\x1b[31m[cli-companion] bad url: ${err.message}\x1b[0m`);
      this.status = "disconnected";
      this.manager.reflectStatus(this);
      return;
    }
    this.ws.binaryType = "arraybuffer";
    this.ws.addEventListener("open", () => {
      this.status = "connected";
      this.manager.reflectStatus(this);
      this.sendResize();
    });
    this.ws.addEventListener("message", (ev) => {
      if (typeof ev.data === "string") this.term.write(ev.data);
      else this.term.write(new Uint8Array(ev.data));
    });
    this.ws.addEventListener("close", () => {
      this.status = "disconnected";
      this.manager.reflectStatus(this);
      if (this.manualClose) return;
      this.term.writeln("\r\n\x1b[33m[cli-companion] disconnected, retrying in 2s…\x1b[0m");
      this.reconnectTimer = setTimeout(() => this.connect(), 2000);
    });
    this.ws.addEventListener("error", () => { /* close fires after */ });
  }

  reconnect() {
    if (this.ws) { this.manualClose = true; this.ws.close(); }
    this.connect();
  }

  dispose() {
    clearTimeout(this.reconnectTimer);
    this.manualClose = true;
    try { this.ws?.close(); } catch {}
    try { this.term.dispose(); } catch {}
    this.pane.remove();
    this.tabEl.remove();
  }
}

class SessionManager {
  constructor() {
    this.sessions = [];
    this.active = null;
    this.resizeObserver = new ResizeObserver(() => {
      if (this.active) { try { this.active.fit.fit(); } catch {} }
    });
    this.resizeObserver.observe(termsEl);
  }

  reflectStatus(session) {
    if (session !== this.active) return;
    const label = { connected: "online", connecting: "connecting", disconnected: "offline" }[session.status] || "offline";
    statusEl.className = `status ${session.status}`;
    statusEl.textContent = label;
  }

  add() {
    const s = new Session(this);
    this.sessions.push(s);
    this.activate(s);
    this.persist();
    return s;
  }

  activate(s) {
    if (this.active === s) return;
    this.active?.setActive(false);
    this.active = s;
    s.setActive(true);
  }

  close(s) {
    const idx = this.sessions.indexOf(s);
    if (idx < 0) return;
    s.dispose();
    this.sessions.splice(idx, 1);
    if (this.active === s) this.active = null;
    if (this.sessions.length === 0) this.add();
    else if (!this.active) this.activate(this.sessions[Math.min(idx, this.sessions.length - 1)]);
    this.persist();
  }

  closeActive() { if (this.active) this.close(this.active); }

  switchTo(index) {
    const s = this.sessions[index];
    if (s) this.activate(s);
  }

  reconnectAll() {
    for (const s of this.sessions) s.reconnect();
  }

  persist() {
    chrome.storage.local.set({ sessionCount: Math.max(1, this.sessions.length) });
  }
}

const manager = new SessionManager();

newTabBtn.addEventListener("click", () => manager.add());

reconnectBtn.addEventListener("click", () => manager.active?.reconnect());

reloadBtn.addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (tab?.id) chrome.tabs.reload(tab.id);
});

settingsBtn.addEventListener("click", () => {
  urlInput.value = bridgeUrl;
  dialog.showModal();
});

dialog.addEventListener("close", async () => {
  if (dialog.returnValue !== "save") return;
  const next = urlInput.value.trim() || DEFAULT_URL;
  if (next === bridgeUrl) return;
  bridgeUrl = next;
  await chrome.storage.local.set({ bridgeUrl });
  manager.reconnectAll();
});

// Keyboard: ⌘T new tab, ⌘W close, ⌘1..9 switch.
window.addEventListener("keydown", (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
  if (e.key === "t") { e.preventDefault(); manager.add(); return; }
  if (e.key === "w") { e.preventDefault(); manager.closeActive(); return; }
  if (/^[1-9]$/.test(e.key)) { e.preventDefault(); manager.switchTo(parseInt(e.key, 10) - 1); }
});

(async () => {
  const { bridgeUrl: savedUrl, sessionCount } = await chrome.storage.local.get(["bridgeUrl", "sessionCount"]);
  if (savedUrl) bridgeUrl = savedUrl;
  const initialCount = Math.max(1, Math.min(9, Number(sessionCount) || 1));
  for (let i = 0; i < initialCount; i++) manager.add();
})();
