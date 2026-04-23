// Dropbox (and some other sync tools) strip the execute bit off files in
// node_modules. node-pty ships a `spawn-helper` binary that must be +x or
// pty.fork() fails with "posix_spawnp failed". Restore it after install.
const fs = require("fs");
const path = require("path");

if (process.platform === "win32") process.exit(0);

const root = path.resolve(__dirname, "..", "node_modules", "node-pty", "prebuilds");
if (!fs.existsSync(root)) process.exit(0);

for (const dir of fs.readdirSync(root)) {
  const helper = path.join(root, dir, "spawn-helper");
  if (fs.existsSync(helper)) {
    try {
      fs.chmodSync(helper, 0o755);
      console.log(`[cli-companion] chmod +x ${path.relative(process.cwd(), helper)}`);
    } catch (err) {
      console.warn(`[cli-companion] could not chmod ${helper}: ${err.message}`);
    }
  }
}
