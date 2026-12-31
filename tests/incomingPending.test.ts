import { describe, expect, it, vi } from "vitest";

describe("an invite", () => {
    it("survives a reload until it is dismissed", async () => {
        const session = new Map<string, string>();
        vi.stubGlobal("sessionStorage", {
            getItem: (k: string) => session.get(k) ?? null,
            setItem: (k: string, v: string) => void session.set(k, v),
            removeItem: (k: string) => void session.delete(k),
        });
        const at = (href: string) =>
            vi.stubGlobal("window", {
                addEventListener: () => {},
                location: { href },
                history: { state: null, replaceState: () => {} },
            });

        at("https://x.test/#r=1");
        (await import("@/lib/share/incoming")).openAddress();
        vi.resetModules();
        at("https://x.test/");
        const again = await import("@/lib/share/incoming");
        again.openAddress();
        // Taken up again, whatever opening it then says
        await vi.waitFor(() =>
            expect(again.incoming.get()?.status).toMatch(/ready|error/),
        );
        again.dismissIncoming();
        expect(session.size).toBe(0);
        vi.unstubAllGlobals();
    });
});
