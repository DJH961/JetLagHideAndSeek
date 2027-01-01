import { useStore } from "@nanostores/react";
import { useState } from "react";

import { divisionOf, placeIcon } from "@/components/PlaceIcon";
import { TileButton, TILES } from "@/components/SubjectTile";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { defaultZoneLevel, levelsAt, zoneNoun } from "@/lib/areas";
import { defaultCustomQuestions } from "@/lib/context";
import { type Distance, formatDistance } from "@/lib/edition";
import {
    bestOf,
    catalog,
    type QuestionState,
    stateOf,
    stateText,
    useAsked,
} from "@/lib/game/catalog";
import { houseRules, sizeNow } from "@/lib/game/ledger";
import {
    offeredTentacles,
    sortedDistances,
    tentacleDistance,
    tentacleKinds,
} from "@/lib/game/rules";
import type { TentacleKind } from "@/maps/schema";

import {
    CATEGORIES,
    categoriesOf,
    type Category,
    type CategoryGroup,
    type CategoryKind,
    recentCategories,
} from "./categories";
import { useEdition } from "./shared";

const GROUPS: CategoryGroup[] = [
    "Transit",
    "Administrative divisions",
    "Coordinates",
    "Natural",
    "Places of interest",
    "Public utilities",
    "Custom",
];

/** A short "are you sure" before a question which costs more. */
export const ConfirmAgain = ({
    state,
    onConfirm,
    onClose,
}: {
    /** Null while closed. */
    state: QuestionState | null;
    onConfirm: () => void;
    onClose: () => void;
}) => (
    <AlertDialog
        open={state !== null}
        onOpenChange={(open) => !open && onClose()}
    >
        <AlertDialogContent>
            <AlertDialogHeader>
                <AlertDialogTitle>Ask again?</AlertDialogTitle>
                <AlertDialogDescription>
                    This question was{" "}
                    {state?.status === "vetoed" ? "vetoed" : "asked"}. The
                    hiders draw {state?.cost} times for it.
                </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction className="mb-2 sm:mb-0" onClick={onConfirm}>
                    Ask again
                </AlertDialogAction>
            </AlertDialogFooter>
        </AlertDialogContent>
    </AlertDialog>
);

interface Item extends Category {
    key: string;
    /** For divisions: one which is still open. */
    level?: number;
    /** 1 for the largest kind of division, where they are known. */
    division?: number;
    state: QuestionState;
}

const within = (distance: Distance) => `Within ${formatDistance(distance)}`;

/**
 * With small and large tentacles: how far each kind of place reaches, by the
 * house rules. Null while all of them reach equally far.
 */
export const useReach = () => {
    const chosen = useEdition();
    const size = useStore(sizeNow);
    const rules = useStore(houseRules);
    const offered = sortedDistances(offeredTentacles(chosen, size, rules));
    if (offered.length < 2) return null;
    return {
        /** "Within 2 km" and so on, shortest first. */
        all: offered.map(within),
        of: (value: string) =>
            within(
                tentacleDistance(
                    chosen,
                    value as TentacleKind | "custom",
                    size,
                    rules,
                ),
            ),
    };
};

/**
 * The questions of a kind which can be asked here, in the book's groups, or
 * tentacles by how far they reach.
 */
export const useCategories = (
    kind: CategoryKind,
    at?: { lat: number; lng: number },
    /** Of the card they are chosen for, which has its own list of levels. */
    value?: string,
): [string, Item[]][] => {
    const reach = useReach();
    const game = useAsked();
    const size = useStore(sizeNow);
    const rules = useStore(houseRules);
    const entries = catalog(useEdition(), size, at, undefined, rules).filter(
        (x) => x.type === kind,
    );
    const custom = useStore(defaultCustomQuestions);
    const kinds = kind === "tentacles" ? tentacleKinds(size, rules) : null;
    const inBook = categoriesOf(kind, rules);
    const all = CATEGORIES[kind].filter(
        (x) =>
            x.group !== "Old" &&
            // Asked or drafted before the rule changed
            (x.value === value ||
                (inBook.includes(x) &&
                    (!kinds ||
                        x.group === "Custom" ||
                        kinds.includes(x.value as TentacleKind)))),
    );
    const groups = custom
        ? (["Custom", ...GROUPS.slice(0, -1)] as CategoryGroup[])
        : GROUPS;

    /** Its tile, or one for each kind of division where they are known. */
    const itemsOf = (item: Category): Item[] => {
        const own = entries
            .filter((x) => x.value === item.value)
            .map((x) => ({
                level: x.level,
                state: stateOf(x.subject, game),
            }));
        if (own.length === 0) {
            const type = item.value.replace(/-full$/, "");
            const state = stateOf(`${kind}:${type}`, game);
            return [{ ...item, key: item.value, state }];
        }
        if (
            value === undefined &&
            at &&
            levelsAt(at.lat, at.lng) &&
            (item.value === "zone" || item.value === "admin-measure")
        ) {
            return own.map(({ level, state }) => {
                const noun = zoneNoun(at.lat, at.lng, level!);
                const name = noun[0].toUpperCase() + noun.slice(1);
                return {
                    ...item,
                    key: `${item.value}:${level}`,
                    name: item.value === "zone" ? name : `${name} border`,
                    level,
                    division: divisionOf(at, level),
                    state,
                };
            });
        }
        const state = bestOf(own.map((x) => x.state));
        const usual = at && defaultZoneLevel(at.lat, at.lng, 4);
        const best =
            own.find(
                (x) => x.level === usual && x.state.status === state.status,
            ) ?? own.find((x) => x.state === state)!;
        return [{ ...item, key: item.value, level: best.level, state }];
    };
    if (kind === "tentacles" && reach) {
        const items = all.flatMap(itemsOf);
        const isOwn = (x: Item) => x.group === "Custom";
        const own: [string, Item[]] = [
            `Custom, ${reach.of("custom").toLowerCase()}`,
            items.filter(isOwn),
        ];
        const places = reach.all.map((title): [string, Item[]] => [
            title,
            items.filter((x) => !isOwn(x) && reach.of(x.value) === title),
        ]);
        return custom ? [own, ...places] : [...places, own];
    }
    return groups.map((group) => [
        group,
        all.filter((x) => x.group === group).flatMap(itemsOf),
    ]);
};

export const CategoryGrid = ({
    kind,
    value,
    at,
    onPick,
}: {
    kind: CategoryKind;
    value?: string;
    /** Where it is asked, which decides the admin divisions. */
    at?: { lat: number; lng: number };
    /** With a level for divisions: one which is still open. */
    onPick: (value: string, level?: number) => void;
}) => {
    const [again, setAgain] = useState<Item | null>(null);
    const recent = useStore(recentCategories)[kind] ?? [];
    const groups = useCategories(kind, at, value);
    const all = groups.flatMap(([, items]) => items);
    const sections: [string, Item[]][] = [
        [
            "Recently used",
            recent.flatMap((x) =>
                all
                    .filter((c) => c.value === x && c.state.status === "open")
                    .slice(0, 1),
            ),
        ],
        ...groups,
    ];

    return (
        <div className="flex flex-col gap-3 text-foreground">
            {sections.map(([title, items]) => {
                if (items.length === 0) return null;
                return (
                    <div key={title} role="group" aria-label={title}>
                        <h3 className="mb-1.5 font-show text-[12px] leading-tight">
                            {title}
                        </h3>
                        <div className={TILES}>
                            {items.map((item) => {
                                const { state, level } = item;
                                const selected = item.value === value;
                                const note = stateText(state);
                                return (
                                    <TileButton
                                        key={item.key}
                                        kind={kind}
                                        icon={placeIcon(
                                            item.value,
                                            kind,
                                            item.division,
                                        )}
                                        name={item.name}
                                        note={note}
                                        selected={selected}
                                        disabled={state.blocked}
                                        onClick={() =>
                                            note && !selected
                                                ? setAgain(item)
                                                : onPick(item.value, level)
                                        }
                                    />
                                );
                            })}
                        </div>
                    </div>
                );
            })}
            <ConfirmAgain
                state={again?.state ?? null}
                onClose={() => setAgain(null)}
                onConfirm={() => onPick(again!.value, again!.level)}
            />
        </div>
    );
};
