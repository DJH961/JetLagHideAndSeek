/**
 * What this phone has changed about a running game but not yet asked for.
 * Nothing of it is in effect anywhere.
 */
import { atom } from "nanostores";

import {
    customStations,
    displayHidingZonesOptions,
    includeDefaultStations,
    useCustomStations,
} from "@/lib/context";
import { hasSmallStops } from "@/maps/stationKinds";

import { stationKinds } from "./flow";
import { houseRules, isLocked } from "./ledger";
import type { PhotoSettings, SetupChange } from "./model";
import { requestSetup } from "./requests";
import { photoDelta, photoText, type StationDelta } from "./setupChange";

export interface Proposal {
    label: string;
    change: SetupChange;
}

/** By what it is about, so that changing it again replaces it. */
export const proposals = atom<Record<string, Proposal>>({});

export const dropProposal = (key: string) => {
    proposals.set(
        Object.fromEntries(
            Object.entries(proposals.get()).filter(([k]) => k !== key),
        ),
    );
};

export const dropProposals = () => proposals.set({});

/** Kept until asked for during a game, in effect at once otherwise. */
export const propose = (key: string, label: string, change: SetupChange) => {
    if (!isLocked.get()) requestSetup(change, label);
    else proposals.set({ ...proposals.get(), [key]: { label, change } });
};

/** All of it as one question to the other side. */
export const askProposals = () => {
    const all = Object.values(proposals.get());
    if (!all.length) return;
    const area = all.find((p) => p.change.area !== undefined)?.change.area;
    const records = Object.assign({}, ...all.map((p) => p.change.records));
    requestSetup(
        {
            ...(area !== undefined && { area }),
            ...(Object.keys(records).length && { records }),
        },
        all.map((p) => p.label).join("; "),
    );
    dropProposals();
};

/** What waits to be asked about station types and own stations. */
const pendingStations = () =>
    (proposals.get().stationSettings?.change.records?.stationSettings ??
        {}) as StationDelta;

/** Undefined when they stay as they are. */
const smallStopsChange = (filters: string[]) => {
    const on = hasSmallStops(filters);
    return on === hasSmallStops(displayHidingZonesOptions.get())
        ? undefined
        : on;
};

const stationText = (delta: StationDelta) => {
    const own = customStations.get();
    const some = (verb: string, names: string[]) =>
        names.length > 3
            ? `${verb} ${names.length} stations`
            : names.length
              ? `${verb} ${names.join(", ")}`
              : "";
    const onOff = (on: boolean | undefined, what: string) =>
        on === undefined ? "" : `${what} ${on ? "on" : "off"}`;
    return [
        delta.zoneOptions &&
            `Station types: ${stationKinds(delta.zoneOptions) || "none"}`,
        delta.zoneOptions &&
            onOff(smallStopsChange(delta.zoneOptions), "Small train stops"),
        onOff(delta.useCustomStations, "Custom station list"),
        onOff(delta.includeDefaultStations, "The map's stations"),
        some(
            "Add",
            (delta.add ?? []).map((s) => s.name ?? "a station"),
        ),
        some(
            "Remove",
            (delta.remove ?? []).map(
                (id) =>
                    own.find((s) => String(s.id) === id)?.name ?? "a station",
            ),
        ),
    ]
        .filter(Boolean)
        .join(", ");
};

/**
 * Station types and own stations, on top of what already waits. What leads back
 * to how things are is not asked for.
 */
export const proposeStations = (more: StationDelta) => {
    const before = isLocked.get() ? pendingStations() : {};
    const own = customStations.get();
    const added = (more.add ?? []).map((s) => ({
        ...s,
        id: String(s.id ?? `${s.lat},${s.lng}`),
    }));
    const isAdded = (id: unknown) => added.some((s) => s.id === String(id));
    const next: StationDelta = {
        ...before,
        ...more,
        add: [
            ...(before.add ?? []).filter(
                (s) => !isAdded(s.id) && !more.remove?.includes(String(s.id)),
            ),
            ...added,
        ].filter(
            (s) => !own.some((o) => JSON.stringify(o) === JSON.stringify(s)),
        ),
        remove: [...(before.remove ?? []), ...(more.remove ?? [])].filter(
            (id, i, all) =>
                all.indexOf(id) === i &&
                !isAdded(id) &&
                own.some((s) => String(s.id) === id),
        ),
    };
    if (!next.add?.length) delete next.add;
    if (!next.remove?.length) delete next.remove;
    const types = (list: string[]) => [...list].sort().join();
    if (
        next.zoneOptions &&
        types(next.zoneOptions) === types(displayHidingZonesOptions.get())
    ) {
        delete next.zoneOptions;
    }
    if (next.useCustomStations === useCustomStations.get()) {
        delete next.useCustomStations;
    }
    if (next.includeDefaultStations === includeDefaultStations.get()) {
        delete next.includeDefaultStations;
    }
    if (!Object.keys(next).length) return dropProposal("stationSettings");
    propose("stationSettings", stationText(next), {
        records: { stationSettings: next },
    });
};

// A draft of a round which is over would slip into the next change
isLocked.listen((locked) => !locked && dropProposals());

/** `next` is what the player wants the photo questions to be. */
export const proposePhotos = (next: PhotoSettings) => {
    const current = houseRules.get().photos;
    const delta = photoDelta(current, next);
    if (!delta) return dropProposal("photos");
    propose("photos", photoText(current, delta), {
        records: { photos: delta },
    });
};
