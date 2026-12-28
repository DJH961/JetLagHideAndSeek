/**
 * The switches of the timetable filter follow the stations: during a game they
 * only move once the other side has agreed.
 */
import { persistentAtom } from "@nanostores/persistent";
import _ from "lodash";

import {
    byHand,
    type FilterState,
    NO_FILTER,
    serviceFilter,
} from "@/maps/service";

import { requests } from "./ledger";
import { requestStations } from "./requests";

type Wanted = { on?: string[]; off?: string[] };

export type FilterChange =
    /** Stations switched one by one. */
    | { kind: "hand" }
    /** All of them at once. */
    | { kind: "reset" }
    | {
          kind: "filter";
          /** Only the switches which were moved. */
          on?: Partial<FilterState["on"]>;
          more?: Partial<Pick<FilterState, "day" | "from" | "to">>;
      };

const after = (
    state: FilterState,
    change: FilterChange,
    { on = [], off = [] }: Wanted,
): FilterState => {
    if (change.kind === "reset") return NO_FILTER;
    if (change.kind === "hand") return byHand(state, { on, off });
    return {
        ...state,
        ...change.more,
        on: { ...state.on, ...change.on },
        mine: _.union(_.without(state.mine, ...on), off),
    };
};

/** What waits for the other side; kept, as the app may be closed meanwhile. */
export const askedFilters = persistentAtom<
    { id: string; change: FilterChange; wanted: Wanted }[]
>("serviceFilterAsked", [], { encode: JSON.stringify, decode: JSON.parse });

const settle = () => {
    const waiting = askedFilters.get();
    const left = waiting.filter(({ id, change, wanted }) => {
        const request = requests.get().find((r) => r.id === id);
        if (!request || request.state === "open") return true;
        if (request.state === "agreed") {
            serviceFilter.set(after(serviceFilter.get(), change, wanted));
        }
        return false;
    });
    if (left.length !== waiting.length) askedFilters.set(left);
};
requests.listen(settle);

/** `requestStations`, and the filter along with it. */
export const askStationsAndFilter = (
    wanted: Wanted,
    label: string,
    change: FilterChange,
) => {
    const before = new Set(requests.get().map((r) => r.id));
    const result = requestStations(wanted, label);
    if (result === "changed") {
        serviceFilter.set(after(serviceFilter.get(), change, wanted));
        return result;
    }
    const made = requests
        .get()
        .find((r) => r.type === "stations" && !before.has(r.id));
    if (made) {
        askedFilters.set([
            ...askedFilters.get(),
            { id: made.id, change, wanted },
        ]);
        // Nobody else to ask: agreed already
        settle();
    }
    return result;
};
