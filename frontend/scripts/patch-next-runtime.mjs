// Next.js ships a prebundled production server runtime under
// dist/compiled/next-server. The source patch in patches/next+16.2.6.patch
// fixes ResponseCache, but Next aliases the prebundled runtime during the
// OpenNext build, so the same fix must be applied to those minified files.
//
// Cloudflare Workers rejects settling a promise that was created in an ended
// request. ResponseCache's batchers retain pending promises across requests,
// which intermittently caused 500s. Run cache/get and cache/revalidate work
// directly in the current request context instead of sharing promises.
//
// This script is idempotent and runs from postinstall and cf:build.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runtimeDir = path.join(
    root,
    "node_modules/next/dist/compiled/next-server",
);

const GET_BATCHER =
    /this\.getBatcher\.batch\(\{key:([^,]+),isOnDemandRevalidate:([^}]+)\},\(\{resolve:([^}]+)\}\)=>\{let ([A-Za-z_$][\w$]*)=this\.handleGet\(([^,]+),([^,]+),(\{[^}]*\}),\3\);return ([A-Za-z_$][\w$]*)&&\8\(\4\),\4\}\)/g;

const REVALIDATE_BATCHER =
    /return this\.revalidateBatcher\.batch\(([^,]+),\(\)=>\{let ([A-Za-z_$][\w$]*)=this\.handleRevalidate\(([^)]*)\);return ([A-Za-z_$][\w$]*)&&\4\(\2\),\2\}\)/g;

if (!fs.existsSync(runtimeDir)) {
    console.error(
        `[patch-next-runtime] Missing Next.js runtime directory: ${runtimeDir}`,
    );
    process.exit(1);
}

const runtimeFiles = fs
    .readdirSync(runtimeDir)
    .filter((file) => file.endsWith(".runtime.prod.js"));

let updatedFiles = 0;
let updatedGetCalls = 0;
let updatedRevalidateCalls = 0;
let alreadyPatched = 0;

for (const file of runtimeFiles) {
    const filePath = path.join(runtimeDir, file);
    const original = fs.readFileSync(filePath, "utf8");

    if (original.includes("cf-response-cache-patch")) {
        alreadyPatched += 1;
        continue;
    }

    let getCount = 0;
    let revalidateCount = 0;

    let updated = original.replace(GET_BATCHER, (...match) => {
        getCount += 1;
        const [, , , , , key, responseGenerator, context, waitUntil] = match;
        return `(()=>{/*cf-response-cache-patch*/let __cfp=this.handleGet(${key},${responseGenerator},${context},()=>{});return ${waitUntil}&&${waitUntil}(__cfp),__cfp})()`;
    });

    updated = updated.replace(REVALIDATE_BATCHER, (...match) => {
        revalidateCount += 1;
        const [, , promiseVar, args, waitUntil] = match;
        return `/*cf-response-cache-patch*/let ${promiseVar}=this.handleRevalidate(${args});return ${waitUntil}&&${waitUntil}(${promiseVar}),${promiseVar}`;
    });

    if (getCount !== revalidateCount) {
        throw new Error(
            `[patch-next-runtime] Partial match in ${file}: ${getCount} get / ${revalidateCount} revalidate`,
        );
    }

    if (getCount === 0) {
        continue;
    }

    if (
        updated.includes("getBatcher.batch") ||
        updated.includes("revalidateBatcher.batch")
    ) {
        throw new Error(
            `[patch-next-runtime] Unpatched batcher usage remains in ${file}`,
        );
    }

    fs.writeFileSync(filePath, updated);
    updatedFiles += 1;
    updatedGetCalls += getCount;
    updatedRevalidateCalls += revalidateCount;
}

if (updatedFiles === 0 && alreadyPatched === 0) {
    throw new Error(
        "[patch-next-runtime] No ResponseCache runtime files contained the expected batcher calls",
    );
}

console.log(
    `[patch-next-runtime] patched ${updatedFiles} runtime file(s) ` +
        `(${updatedGetCalls} get, ${updatedRevalidateCalls} revalidate); ` +
        `${alreadyPatched} already patched`,
);
