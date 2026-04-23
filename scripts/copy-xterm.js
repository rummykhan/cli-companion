// Copies xterm.js runtime assets into each browser extension's vendor/ so
// the extension can load them without a CDN (MV3 forbids remote scripts).
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const TARGETS = ["chrome"]; // add "firefox" here when that extension lands

const files = [
  ["@xterm/xterm/lib/xterm.js", "xterm.js"],
  ["@xterm/xterm/css/xterm.css", "xterm.css"],
  ["@xterm/addon-fit/lib/addon-fit.js", "addon-fit.js"],
  ["@xterm/addon-web-links/lib/addon-web-links.js", "addon-web-links.js"],
];

for (const target of TARGETS) {
  const out = path.join(ROOT, "extensions", target, "vendor");
  fs.mkdirSync(out, { recursive: true });
  for (const [from, to] of files) {
    const src = path.join(ROOT, "node_modules", from);
    const dst = path.join(out, to);
    fs.copyFileSync(src, dst);
    console.log(`copied ${from} -> extensions/${target}/vendor/${to}`);
  }
}
