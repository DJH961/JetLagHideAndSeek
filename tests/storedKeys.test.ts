import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { STORED_KEYS } from "@/lib/game/flow";

const SRC = join(__dirname, "../src");

const sources = readdirSync(SRC, { recursive: true, encoding: "utf-8" })
    .filter((file) => /\.tsx?$/.test(file))
    .map((file) => ({ file, text: readFileSync(join(SRC, file), "utf-8") }));

/** `persistentAtom<...>("name"`, whatever the type and line breaks. */
const NAMED =
    /persistent(?:Atom|Map|Boolean|JSON)(?:<[^()]*?(?:\([^()]*\)[^()]*?)*>)?\(\s*(?:\/\/[^\n]*\n\s*)*"([^"]+)"/g;
const CALL = /persistent(?:Atom|Map|Boolean|JSON)\s*[<(]/g;
/** Helpers which take the name, and how they are called. */
const HELPERS: Record<string, RegExp> = {
    "lib/share/alerts.ts": /\bflag\("([^"]+)"\)/g,
};

describe("reset everything", () => {
    it("forgets all that is stored", () => {
        const found = new Set<string>();
        for (const { file, text } of sources) {
            const path = file.replaceAll("\\", "/");
            const named = [...text.matchAll(NAMED)];
            named.forEach((m) => found.add(m[1]));
            const helper = HELPERS[path];
            if (helper) {
                for (const m of text.matchAll(helper)) found.add(m[1]);
                continue;
            }
            // A name the test cannot read needs an entry in HELPERS
            expect([path, named.length]).toEqual([
                path,
                [...text.matchAll(CALL)].length,
            ]);
        }
        expect(found.size).toBeGreaterThan(50);
        expect([...found].filter((key) => !STORED_KEYS.includes(key))).toEqual(
            [],
        );
    });
});
