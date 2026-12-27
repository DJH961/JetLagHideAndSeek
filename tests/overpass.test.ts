import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const stores = vi.hoisted(() => {
    const stores = new Map<string, Map<string, Response>>();
    (globalThis as any).caches = {
        open: async (name: string) => {
            if (!stores.has(name)) stores.set(name, new Map());
            const store = stores.get(name)!;
            return {
                match: async (url: string) => store.get(url)?.clone(),
                put: async (url: string, r: Response) => void store.set(url, r),
                delete: async (url: string) => store.delete(url),
                keys: async () => [...store.keys()],
            };
        },
    };
    return stores;
});

import {
    cacheFetch,
    CacheType,
    findTentacleLocations,
    getOverpassData,
    nearestToQuestion,
    OVERPASS_HOSTS,
    OverpassError,
    preparePlaces,
    storeOverpass,
} from "@/maps/api";
import { forgetTrouble } from "@/maps/api/request";

const hosts = Object.values(OVERPASS_HOSTS) as string[];
const json = (elements: unknown[] = [], extra = {}) =>
    new Response(JSON.stringify({ elements, ...extra }));
const fetchMock =
    vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const hang = (_url: string, init?: RequestInit) =>
    new Promise<Response>((_, reject) =>
        init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
        ),
    );
const hostOf = (call: number) => fetchMock.mock.calls[call][0].split("?")[0];
const museum = (id: number, lat: number, lon: number, name = "M") => ({
    type: "node",
    id,
    lat,
    lon,
    tags: { name, tourism: "museum" },
});
const query = (lat: number, lng: number) => ({
    lat,
    lng,
    radius: 1,
    unit: "miles" as const,
    locationType: "museum" as const,
});

beforeEach(() => {
    stores.forEach((store) => store.clear());
    fetchMock.mockReset();
    forgetTrouble();
    vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
    vi.useRealTimers();
});

describe("getOverpassData", () => {
    it("asks the next host beside a slow one, and first from then on", async () => {
        vi.useFakeTimers();
        fetchMock
            .mockImplementationOnce(hang)
            .mockImplementation(async () => json([1]));
        const result = getOverpassData("slow");
        await vi.advanceTimersByTimeAsync(4_999);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        expect((await result).elements).toEqual([1]);
        expect(hostOf(1)).toBe(hosts[1]);
        expect(fetchMock.mock.calls[0][1]!.signal!.aborted).toBe(true);
        expect(vi.getTimerCount()).toBe(0);

        await getOverpassData("next");
        expect(hostOf(2)).not.toBe(hosts[0]);
        await vi.advanceTimersByTimeAsync(3 * 60_000);
        await getOverpassData("later");
        expect(hostOf(3)).toBe(hosts[0]);
    });

    it("still takes the slow host's answer when it comes first", async () => {
        vi.useFakeTimers();
        let resolve!: (r: Response) => void;
        fetchMock
            .mockImplementationOnce(
                () => new Promise<Response>((r) => (resolve = r)),
            )
            .mockImplementation(hang);
        const result = getOverpassData("patient");
        await vi.advanceTimersByTimeAsync(12_000);
        expect(fetchMock).toHaveBeenCalledTimes(3);
        resolve(json([1]));
        expect((await result).elements).toEqual([1]);
        fetchMock.mockImplementation(async () => json([2]));
        await getOverpassData("again");
        expect(hostOf(3)).toBe(hosts[0]);
    });

    it("leaves a host alone which is sending already", async () => {
        vi.useFakeTimers();
        let finish!: (text: string) => void;
        fetchMock
            .mockImplementationOnce(
                async () =>
                    ({
                        ok: true,
                        text: () => new Promise<string>((r) => (finish = r)),
                    }) as Response,
            )
            .mockImplementation(async () => json([2]));
        const result = getOverpassData("long");
        await vi.advanceTimersByTimeAsync(19_000);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        finish(JSON.stringify({ elements: [1] }));
        expect((await result).elements).toEqual([1]);
        expect(vi.getTimerCount()).toBe(0);

        // One which stops halfway is given up
        fetchMock.mockReset();
        fetchMock
            .mockImplementationOnce(
                async () =>
                    ({ ok: true, text: () => new Promise(() => {}) }) as any,
            )
            .mockImplementation(async () => json([3]));
        const stuck = getOverpassData("stuck");
        await vi.advanceTimersByTimeAsync(20_000);
        expect((await stuck).elements).toEqual([3]);
    });

    it("lets the game area go before all that waits or runs", async () => {
        fetchMock.mockImplementation(hang);
        const stop = new AbortController();
        const load = (name: string, priority?: "core" | "low") =>
            void getOverpassData(name, undefined, undefined, {
                signal: stop.signal,
                priority,
            }).catch(() => {});
        const asked = () =>
            fetchMock.mock.calls.map(([url]) => url.split("data=")[1]);
        load("lines", "low");
        await vi.waitFor(() => expect(asked()).toEqual(["lines"]));
        load("order", "low");
        load("museum");
        await vi.waitFor(() => expect(asked()).toEqual(["lines", "museum"]));
        load("zoo");
        load("area", "core");
        await vi.waitFor(() =>
            expect(asked()).toEqual(["lines", "museum", "area"]),
        );
        stop.abort();
        await new Promise((r) => setTimeout(r));
        expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it("finds what was loaded with another host chosen", async () => {
        const url = `${hosts[1]}?data=kept`;
        const { overpassHost } = await import("@/lib/context");
        const before = overpassHost.get();
        overpassHost.set(hosts[1]);
        fetchMock.mockImplementation(async () => json([5]));
        await getOverpassData("kept");
        expect(fetchMock.mock.calls[0][0]).toBe(url);
        overpassHost.set(before);
        expect((await getOverpassData("kept")).elements).toEqual([5]);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("switches host after a network error, 5xx or runtime error", async () => {
        fetchMock
            .mockRejectedValueOnce(new TypeError("offline"))
            .mockResolvedValueOnce(new Response("", { status: 504 }))
            .mockResolvedValue(json([1]));
        expect((await getOverpassData("errors")).elements).toEqual([1]);
        expect(hostOf(2)).toBe(hosts[2]);

        fetchMock.mockReset();
        fetchMock
            .mockResolvedValueOnce(
                json([], { remark: "runtime error: Query timed out" }),
            )
            .mockResolvedValue(json([2]));
        expect((await getOverpassData("remark")).elements).toEqual([2]);
    });

    it("throws when every host fails, without caching", async () => {
        fetchMock.mockImplementation(async () =>
            json([], { remark: "runtime error: out of memory" }),
        );
        await expect(getOverpassData("fail")).rejects.toThrow(OverpassError);
        fetchMock.mockImplementation(async () => json([1]));
        expect((await getOverpassData("fail")).elements).toEqual([1]);
    });

    it("waits as told on 429, retries once, then moves on", async () => {
        vi.useFakeTimers();
        fetchMock
            .mockResolvedValueOnce(
                new Response("", {
                    status: 429,
                    headers: { "Retry-After": "2" },
                }),
            )
            .mockResolvedValueOnce(new Response("", { status: 429 }))
            .mockResolvedValue(json([1]));
        const result = getOverpassData("busy");
        await vi.advanceTimersByTimeAsync(1_999);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        expect((await result).elements).toEqual([1]);
        expect([hostOf(0), hostOf(1), hostOf(2)]).toEqual([
            hosts[0],
            hosts[0],
            hosts[1],
        ]);
    });

    it("ends a request with data that arrives another way", async () => {
        fetchMock.mockImplementation(hang);
        const result = getOverpassData("shared");
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        const text = JSON.stringify({ elements: [7] });
        await storeOverpass("shared", CacheType.CACHE, text);
        expect((await result).elements).toEqual([7]);
        expect((await getOverpassData("shared")).elements).toEqual([7]);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("limits concurrency and aborts queued and running requests", async () => {
        fetchMock.mockImplementation(hang);
        const controllers = [0, 1, 2].map(() => new AbortController());
        const results = controllers.map((c, i) =>
            getOverpassData(`q${i}`, undefined, undefined, {
                signal: c.signal,
            }).catch((e) => e.name),
        );
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
        controllers[2].abort();
        expect(await results[2]).toBe("AbortError");
        controllers[0].abort();
        controllers[1].abort();
        expect(await results[0]).toBe("AbortError");
        expect(await results[1]).toBe("AbortError");
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(fetchMock.mock.calls[0][1]!.signal!.aborted).toBe(true);

        fetchMock.mockImplementation(async () => json([1]));
        expect((await getOverpassData("after")).elements).toEqual([1]);
    });

    it("shares a request and only aborts it when nobody waits", async () => {
        let resolve!: (r: Response) => void;
        fetchMock.mockImplementation(
            () => new Promise<Response>((r) => (resolve = r)),
        );
        const controller = new AbortController();
        const url = "https://example.test/a";
        const first = cacheFetch(url, undefined, undefined, controller.signal);
        const second = cacheFetch(url);
        await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        controller.abort();
        await expect(first).rejects.toThrow("aborted");
        expect(fetchMock.mock.calls[0][1]!.signal!.aborted).toBe(false);
        resolve(new Response("ok"));
        expect(await (await second).text()).toBe("ok");
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("does not refetch after a network error", async () => {
        fetchMock.mockRejectedValue(new TypeError("offline"));
        await expect(cacheFetch("https://example.test/b")).rejects.toThrow(
            "offline",
        );
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});

describe("places", () => {
    it("keeps namesakes, merges node and way, skips unnamed", async () => {
        fetchMock.mockImplementation(async () =>
            json([
                museum(1, 49.611, 6.131),
                museum(2, 49.615, 6.131),
                {
                    type: "way",
                    id: 3,
                    center: { lat: 49.6111, lon: 6.131 },
                    tags: { name: "M" },
                },
                { type: "node", id: 4, lat: 49.61, lon: 6.13, tags: {} },
                museum(5, 49.7, 6.13, "Far"),
            ]),
        );
        const places = await findTentacleLocations(query(49.612, 6.132));
        expect(places.features.map((x) => x.properties.id)).toEqual([
            "way/3",
            "node/2",
        ]);
    });

    it("makes no new request for a small pin move", async () => {
        fetchMock.mockImplementation(async () =>
            json([museum(1, 49.611, 6.131)]),
        );
        await findTentacleLocations(query(49.612, 6.132));
        await findTentacleLocations(query(49.6125, 6.1325));
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("needs no request inside a prepared area", async () => {
        fetchMock.mockImplementation(async (url) =>
            decodeURIComponent(url).includes("cinema")
                ? new Response("", { status: 500 })
                : json([museum(1, 49.611, 6.131)]),
        );
        const onProgress = vi.fn();
        expect(
            await preparePlaces(["cinema", "museum"], [6, 49.5, 6.3, 49.7], {
                onProgress,
            }),
        ).toEqual({ failed: ["cinema"] });
        expect(onProgress).toHaveBeenCalledTimes(2);

        fetchMock.mockClear();
        const found = await findTentacleLocations(query(49.61, 6.13));
        expect(found.features).toHaveLength(1);
        const nearest = await nearestToQuestion({
            ...query(49.6, 6.15),
            type: "museum",
        } as any);
        expect(nearest.properties.id).toBe("node/1");
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("prepares all types with one request", async () => {
        const cinema = {
            ...museum(2, 49.62, 6.14),
            tags: { amenity: "cinema", name: "Utopia" },
        };
        fetchMock.mockImplementation(async () =>
            json([museum(1, 49.611, 6.131), cinema]),
        );
        const box: [number, number, number, number] = [6, 49.5, 6.3, 49.7];
        expect(await preparePlaces(["cinema", "museum", "zoo"], box)).toEqual({
            failed: [],
        });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const found = await findTentacleLocations(query(49.61, 6.13));
        expect(found.features.map((x) => x.properties.id)).toEqual(["node/1"]);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("stops searching after 240 miles and propagates failures", async () => {
        fetchMock.mockImplementation(async () => json([]));
        const question = { lat: 49.6, lng: 6.1, type: "zoo" } as any;
        await expect(nearestToQuestion(question)).rejects.toThrow(
            "No zoo found within 240 miles",
        );
        expect(fetchMock).toHaveBeenCalledTimes(4);

        fetchMock.mockRejectedValue(new TypeError("offline"));
        await expect(
            nearestToQuestion({ ...question, type: "park" }),
        ).rejects.toThrow(OverpassError);
    });
});
