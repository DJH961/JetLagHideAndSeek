import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    prepareArea: vi.fn(),
    cancelPrepare: vi.fn(),
    importPrepared: vi.fn(),
    createSnapshot: vi.fn(),
    loadSnapshot: vi.fn(),
    publishPrepared: vi.fn(),
    untouched: { value: false },
    shared: { value: null as unknown },
}));

vi.mock("@/lib/prepareArea", async () => {
    const { atom } = await import("nanostores");
    return {
        ...mocks,
        currentAreaKey: atom("lux"),
        preparedArea: atom<{ key: string } | null>(null),
        preparedData: atom<unknown>(null),
        prepareRun: atom<unknown>(null),
        isUntouchedArea: () => mocks.untouched.value,
    };
});
vi.mock("@/lib/share/api", () => mocks);
vi.mock("@/lib/share/roomSession", async () => {
    const { atom } = await import("nanostores");
    return {
        room: atom<unknown>(null),
        roomStatus: atom<unknown>({ state: "off", lastSyncAt: null }),
        sharedPrepared: () => mocks.shared.value,
        publishPrepared: mocks.publishPrepared,
    };
});

import * as prepare from "@/lib/prepareArea";
import { startRoomPrepare } from "@/lib/share/roomPrepare";
import * as session from "@/lib/share/roomSession";

const area = prepare as any;
const { room, roomStatus } = session as any;
const items = [{ query: "a" }];
const wait = (ms = 2000) => vi.advanceTimersByTimeAsync(ms);
let stop: () => void;

const enter = () => {
    room.set({ id: "r" });
    roomStatus.set({ state: "live", lastSyncAt: 1 });
};

beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    mocks.shared.value = null;
    mocks.untouched.value = false;
    room.set(null);
    roomStatus.set({ state: "off", lastSyncAt: null });
    area.currentAreaKey.set("lux");
    area.preparedArea.set(null);
    area.preparedData.set(null);
    area.prepareRun.set(null);
    mocks.prepareArea.mockImplementation(async () => {
        const key = area.currentAreaKey.get();
        area.preparedData.set({ key, items });
        area.preparedArea.set({ key });
    });
    mocks.createSnapshot.mockResolvedValue({ id: "i", key: "k" });
    mocks.publishPrepared.mockImplementation((x) => (mocks.shared.value = x));
    stop = startRoomPrepare();
});
afterEach(() => {
    stop();
    vi.useRealTimers();
});

it("prepares in a room only, once, and hands it over", async () => {
    await wait();
    expect(mocks.prepareArea).not.toHaveBeenCalled();
    enter();
    await wait(5000);
    expect(mocks.prepareArea).toHaveBeenCalledTimes(1);
    expect(mocks.createSnapshot).toHaveBeenCalledWith(JSON.stringify(items));
    expect(mocks.publishPrepared).toHaveBeenCalledWith({
        key: "lux",
        parts: [{ id: "i", key: "k" }],
    });
    room.set({ id: "r" });
    await wait(5000);
    expect(mocks.publishPrepared).toHaveBeenCalledTimes(1);
});

it("uses what another phone prepared, also when it comes later", async () => {
    mocks.prepareArea.mockImplementationOnce(() => new Promise(() => {}));
    enter();
    await wait();
    mocks.loadSnapshot
        .mockResolvedValueOnce(JSON.stringify(items).slice(0, 5))
        .mockResolvedValueOnce(JSON.stringify(items).slice(5));
    mocks.shared.value = {
        key: "lux",
        parts: [
            { id: "1", key: "k" },
            { id: "2", key: "k" },
        ],
    };
    room.set({ id: "r" });
    await wait(5000);
    expect(mocks.cancelPrepare).toHaveBeenCalled();
    expect(mocks.importPrepared).toHaveBeenCalledWith(items);
    expect(mocks.prepareArea).toHaveBeenCalledTimes(2);
    expect(mocks.publishPrepared).not.toHaveBeenCalled();
});

it("prepares again for a new area, and not for the default one", async () => {
    enter();
    await wait(5000);
    area.currentAreaKey.set("trier");
    await wait(5000);
    expect(mocks.publishPrepared).toHaveBeenLastCalledWith(
        expect.objectContaining({ key: "trier" }),
    );
    mocks.untouched.value = true;
    mocks.prepareArea.mockClear();
    area.currentAreaKey.set("new york");
    await wait(5000);
    expect(mocks.prepareArea).not.toHaveBeenCalled();
});

it("retries what failed, a few times", async () => {
    const failures = { places: ["zoo"] };
    mocks.prepareArea.mockImplementation(async () => {
        area.prepareRun.set({ state: "done", failures });
    });
    enter();
    await wait(600_000);
    expect(mocks.prepareArea).toHaveBeenCalledTimes(4);
    expect(mocks.prepareArea).toHaveBeenLastCalledWith(failures);
});

it("tries the upload again after a while", async () => {
    mocks.createSnapshot.mockRejectedValueOnce(new Error("offline"));
    enter();
    await wait(5000);
    expect(mocks.publishPrepared).not.toHaveBeenCalled();
    await wait(70_000);
    expect(mocks.publishPrepared).toHaveBeenCalledTimes(1);
});
