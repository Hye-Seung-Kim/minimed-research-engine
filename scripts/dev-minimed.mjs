import { spawn } from "node:child_process";
const processes = [
  spawn(process.execPath, ["--watch", "--env-file-if-exists=.env", "server/index.js"], {
    stdio: "inherit",
  }),
  spawn(
    process.execPath,
    ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", process.env.VITE_PORT || "5173", "--strictPort"],
    { stdio: "inherit" },
  ),
];
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of processes) child.kill("SIGTERM");
  process.exitCode = code;
}
process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());
for (const child of processes) {
  child.on("error", () => stop(1));
  child.on("exit", (code) => stop(code || 0));
}
