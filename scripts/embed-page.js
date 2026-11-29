// Embed index.html into worker.js so the Cloudflare Worker serves the same UI.
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const htmlPath = path.join(root, "index.html");
const workerPath = path.join(root, "worker.js");

const html = fs.readFileSync(htmlPath, "utf8");
let worker = fs.readFileSync(workerPath, "utf8");
const marker = "const PAGE = ";
const start = worker.lastIndexOf(marker);
if (start < 0) {
  throw new Error("Could not find the PAGE constant in worker.js");
}
worker = worker.slice(0, start) + marker + JSON.stringify(html) + ";\n";
fs.writeFileSync(workerPath, worker);
console.log("Embedded index.html into worker.js");
