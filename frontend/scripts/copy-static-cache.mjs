// Copy prerendered Next.js cache entries into Workers Static Assets so the
// static-assets incremental cache can serve them. This mirrors OpenNext's
// `populateCache` step for `staticAssetsIncrementalCache`. We run it during
// build so direct `wrangler deploy` and Cloudflare Workers Builds both include
// the cache assets.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cacheDir = path.join(root, ".open-next", "cache");
const targetDir = path.join(
    root,
    ".open-next",
    "assets",
    "cdn-cgi",
    "_next_cache",
);

if (!fs.existsSync(cacheDir)) {
    throw new Error(
        `[copy-static-cache] Missing OpenNext cache directory: ${cacheDir}`,
    );
}

fs.rmSync(targetDir, { recursive: true, force: true });
fs.mkdirSync(path.dirname(targetDir), { recursive: true });
fs.cpSync(cacheDir, targetDir, { recursive: true });

let files = 0;
function countFiles(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const entryPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            countFiles(entryPath);
        } else if (entry.isFile()) {
            files += 1;
        }
    }
}
countFiles(targetDir);

if (files === 0) {
    throw new Error(
        `[copy-static-cache] No cache files found in ${cacheDir}; expected prerendered routes`,
    );
}

console.log(
    `[copy-static-cache] copied ${files} cache file(s) to .open-next/assets/cdn-cgi/_next_cache`,
);
