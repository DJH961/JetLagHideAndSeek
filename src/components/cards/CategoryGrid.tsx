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
    DIVISIONS,
    localOf,
    measure,
    subjectOfPlace,
    tentacleDistance,
    tentacleKinds,
    tentaclesByReach,
} from "@/lib/game/rules";
import type { TentacleKind } from "@/maps/schema";

import {
    CATEGORIES,
    categoriesOf,
    type Category,
    type CategoryGroup,
    type CategoryKind,
    findCategory,
    recentCategories,
    regionalCategories,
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
    /** How far a tentacle reaches; the same kind may have two. */
    reach?: Distance;
    state: QuestionState;
}

const within = (distance: Distance) => `Within ${formatDistance(distance)}`;

/**
 * The questions of a kind which can be asked here, in the book's groups, or
 * tentacles by how far they reach, where the house rules have two distances.
 */
export const useCategories = (
    kind: CategoryKind,
    at?: { lat: number; lng: number },
    /** Of the card they are chosen for, which has its own list of levels. */
    value?: string,
): [string, Item[]][] => {
    const game = useAsked();
    const size = useStore(sizeNow);
    const rules = useStore(houseRules);
    const chosen = useEdition();
    const entries = catalog(chosen, size, at, undefined, rules).filter(
        (x) => x.type === kind,
    );
    const custom = useStore(defaultCustomQuestions);
    const kinds = kind === "tentacles" ? tentacleKinds(size, rules) : null;
    const inBook = categoriesOf(kind, rules);
    const regional = regionalCategories(kind, rules);
    const drafted = localOf(value) !== undefined && findCategory(kind, value!);
    const all = [
        ...CATEGORIES[kind],
        ...regional,
        ...(drafted && !regional.includes(drafted) ? [drafted] : []),
    ].filter(
        (x) =>
            x.group !== "Old" &&
            // Asked or drafted before the rule changed
            (x.value === value ||
                (inBook.includes(x) &&
                    // At least one level in play
                    (!DIVISIONS.includes(x.value) ||
                        entries.some((y) => y.value === x.value)) &&
                    (!kinds ||
                        x.group === "Custom" ||
                        kinds.includes(x.value as TentacleKind)))),
    );
    const groups = custom
        ? (["Custom", ...GROUPS.slice(0, -1)] as CategoryGroup[])
        : GROUPS;

    /** Its tile, or one for each kind of division where they are known. */
    const itemsOf = (item: Category, reach?: Distance): Item[] => {
        const key = reach ? `${item.value} ${measure(reach)}` : item.value;
        const own = entries
            .filter(
                (x) =>
                    x.value === item.value &&
                    (!reach || measure(x.distance!) === measure(reach)),
            )
            .map((x) => ({
                level: x.level,
                state: stateOf(x.subject, game),
            }));
        if (own.length === 0) {
            const state = stateOf(subjectOfPlace(kind, item.value), game);
            return [{ ...item, key, reach, state }];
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
        return [{ ...item, key, reach, level: best.level, state }];
    };
    const reaches =
        kind === "tentacles" ? tentaclesByReach(chosen, size, rules) : [];
    const items = all.flatMap((item) => {
        const own = reaches.filter((x) =>
            x.kinds.includes(item.value as TentacleKind),
        );
        return own.length
            ? own.flatMap((x) => itemsOf(item, x.distance))
            : itemsOf(item);
    });
    const byGroup = (list: Item[]) =>
        groups.map((group): [string, Item[]] => [
            group,
            list.filter((x) => x.group === group),
        ]);
    if (reaches.length < 2) return byGroup(items);
    const isOwn = (x: Item) => x.group === "Custom";
    const reach = tentacleDistance(chosen, "custom", size, rules);
    const own: [string, Item[]] = [
        `Custom, ${within(reach).toLowerCase()}`,
        items.filter(isOwn),
    ];
    const places = [
        ...reaches.map(({ distance }): [string, Item[]] => [
            within(distance),
            items.filter(
                (x) => x.reach && measure(x.reach) === measure(distance),
            ),
        ]),
        // Drafted before the rules changed
        ...byGroup(items.filter((x) => !isOwn(x) && !x.reach)),
    ];
    return custom ? [own, ...places] : [...places, own];
};

export const CategoryGrid = ({
    kind,
    value,
    distance,
    at,
    onPick,
}: {
    kind: CategoryKind;
    value?: string;
    /** How far the tentacle now reaches. */
    distance?: Distance;
    /** Where it is asked, which decides the admin divisions. */
    at?: { lat: number; lng: number };
    /** With a level for divisions, one which is still open, or a reach. */
    onPick: (value: string, level?: number, reach?: Distance) => void;
}) => {
    const [again, setAgain] = useState<Item | null>(null);
    const recent = useStore(recentCategories)[kind] ?? [];
    const groups = useCategories(kind, at, value);
    const all = groups.flatMap(([, items]) => items);
    const split = new Set(all.flatMap((x) => (x.reach ? measure(x.reach) : [])))
        .size;
    const isSelected = (item: Item) =>
        item.value === value &&
        (!item.reach ||
            !distance ||
            measure(item.reach) === measure(distance) ||
            all.filter((x) => x.value === value).length === 1);
    const sections: [string, Item[]][] = [
        [
            "Recently used",
            recent
                .flatMap((x) =>
                    all
                        .filter(
                            (c) => c.value === x && c.state.status === "open",
                        )
                        // A tentacle at both its distances
                        .slice(0, kind === "tentacles" ? 2 : 1),
                )
                .slice(0, 4),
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
                                const selected = isSelected(item);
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
                                        name={
                                            title === "Recently used" &&
                                            item.reach &&
                                            split > 1
                                                ? `${item.name}, ${formatDistance(item.reach)}`
                                                : item.name
                                        }
                                        note={note}
                                        selected={selected}
                                        disabled={state.blocked}
                                        onClick={() =>
                                            note && !selected
                                                ? setAgain(item)
                                                : onPick(
                                                      item.value,
                                                      level,
                                                      item.reach,
                                                  )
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
                onConfirm={() =>
                    onPick(again!.value, again!.level, again!.reach)
                }
            />
        </div>
    );
};
