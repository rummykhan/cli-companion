const os = require("os");
const pty = require("node-pty");
const { WebSocketServer } = require("ws");

const PORT = Number(process.env.CLI_COMPANION_PORT || process.env.CHROME_CLI_PORT) || 7681;
const HOST = "127.0.0.1";
const SHELL = process.env.SHELL || (os.platform() === "win32" ? "powershell.exe" : "zsh");

const wss = new WebSocketServer({ host: HOST, port: PORT });

console.log(`[cli-companion] listening on ws://${HOST}:${PORT} (shell: ${SHELL})`);

wss.on("connection", (ws, req) => {
  const origin = req.headers.origin || "(no origin)";
  console.log(`[cli-companion] client connected from ${origin}`);

  const term = pty.spawn(SHELL, [], {
    name: "xterm-256color",
    cols: 80,
    rows: 24,
    cwd: process.env.HOME,
    env: { ...process.env, TERM: "xterm-256color", COLORTERM: "truecolor" },
  });

  term.onData((data) => {
    if (ws.readyState === ws.OPEN) ws.send(data);
  });

  term.onExit(({ exitCode }) => {
    console.log(`[cli-companion] pty exited (code ${exitCode})`);
    if (ws.readyState === ws.OPEN) ws.close(1000, "pty exited");
  });

  ws.on("message", (raw, isBinary) => {
    // ws gives us a Buffer. Text frames carry utf-8 bytes; control frames start
    // with byte 0x01 followed by JSON. Everything else is stdin for the pty.
    if (!isBinary && raw.length > 0 && raw[0] === 0x01) {
      try {
        const msg = JSON.parse(raw.slice(1).toString("utf8"));
        if (msg.type === "resize" && msg.cols && msg.rows) {
          term.resize(msg.cols, msg.rows);
        }
        return;
      } catch (err) {
        console.warn("[cli-companion] bad control frame:", err.message);
        return;
      }
    }
    term.write(isBinary ? raw : raw.toString("utf8"));
  });

  ws.on("close", () => {
    console.log("[cli-companion] client disconnected");
    try { term.kill(); } catch {}
  });

  ws.on("error", (err) => console.warn("[cli-companion] ws error:", err.message));
});

process.on("SIGINT", () => {
  console.log("\n[cli-companion] shutting down");
  wss.close(() => process.exit(0));
});
