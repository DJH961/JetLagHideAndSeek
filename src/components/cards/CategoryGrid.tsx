import { useStore } from "@nanostores/react";
import _ from "lodash";
import { useState } from "react";

import { PlaceIcon } from "@/components/PlaceIcon";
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
import { defaultZoneLevel } from "@/lib/areas";
import { defaultCustomQuestions } from "@/lib/context";
import { type Distance, formatDistance } from "@/lib/edition";
import {
    bestOf,
    catalog,
    openFirst,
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
    tentacleKinds,
    tentaclesByReach,
} from "@/lib/game/rules";
import { cn } from "@/lib/utils";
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

/** A tile: a category, for tentacles with how far it reaches. */
interface Item extends Category {
    key: string;
    reach?: Distance;
}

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
    const game = useAsked();
    const size = useStore(sizeNow);
    const rules = useStore(houseRules);
    const chosen = useEdition();
    const entries = catalog(chosen, size, at, undefined, rules).filter(
        (x) => x.type === kind,
    );
    const [again, setAgain] = useState<{
        item: Item;
        level?: number;
        state: QuestionState;
    } | null>(null);
    const recent = useStore(recentCategories)[kind] ?? [];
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
    const reaches =
        kind === "tentacles" ? tentaclesByReach(chosen, size, rules) : [];
    const items = all.flatMap((category): Item[] => {
        const own = reaches.filter((x) =>
            x.kinds.includes(category.value as TentacleKind),
        );
        return own.length === 0
            ? [{ ...category, key: category.value }]
            : own.map((x) => ({
                  ...category,
                  key: `${category.value} ${measure(x.distance)}`,
                  reach: x.distance,
              }));
    });
    const isSelected = (item: Item) =>
        item.value === value &&
        (!item.reach ||
            !distance ||
            measure(item.reach) === measure(distance) ||
            items.filter((x) => x.value === value).length === 1);
    /** "Within 2 km", while small and large ones can be asked. */
    const reachOf = ({ reach }: Item) =>
        reach && reaches.length > 1
            ? `Within ${formatDistance(reach)}`
            : undefined;
    const groups = custom
        ? (["Custom", ...GROUPS.slice(0, -1)] as CategoryGroup[])
        : GROUPS;

    /** A tile's state, and the level it stands for. */
    const tile = (item: Item) => {
        const own = entries
            .filter(
                (x) =>
                    x.value === item.value &&
                    (!item.reach ||
                        measure(x.distance!) === measure(item.reach)),
            )
            .map((x) => ({
                level: x.level,
                state: stateOf(x.subject, game),
            }));
        if (own.length === 0) {
            return {
                level: undefined,
                state: stateOf(subjectOfPlace(kind, item.value), game),
            };
        }
        const state = bestOf(own.map((x) => x.state));
        const usual = at && defaultZoneLevel(at.lat, at.lng, 4);
        const best =
            own.find(
                (x) => x.level === usual && x.state.status === state.status,
            ) ?? own.find((x) => x.state === state)!;
        return { level: best.level, state };
    };
    const tiles = new Map(items.map((item) => [item.key, tile(item)]));
    const stateFor = (item: Item) => tiles.get(item.key)!.state;

    const sections: [string, Item[]][] = [
        [
            "Recently used",
            recent
                .flatMap((x) => items.filter((c) => c.value === x))
                .filter((c) => stateFor(c).status === "open")
                .slice(0, 4),
        ],
        // Tentacles by distance in place of the groups, if there are several
        ...(reaches.length > 1
            ? _.uniq([
                  ...(custom ? ["Custom"] : []),
                  ...reaches.map((x) => `Within ${formatDistance(x.distance)}`),
                  // Drafted before the rules changed
                  ...groups,
              ])
            : groups
        ).map(
            (group) =>
                [
                    group,
                    openFirst(
                        items.filter((c) => (reachOf(c) ?? c.group) === group),
                        stateFor,
                    ),
                ] as [string, Item[]],
        ),
    ];

    return (
        <div className="flex flex-col gap-3 text-foreground">
            {sections.map(([title, items]) => {
                if (items.length === 0) return null;
                return (
                    <div key={title} role="group" aria-label={title}>
                        <h3 className="mb-1 text-[13px] font-semibold">
                            {title}
                        </h3>
                        <div className="grid grid-cols-3 gap-1">
                            {items.map((item) => {
                                const { level, state } = tiles.get(item.key)!;
                                const selected = isSelected(item);
                                const note = stateText(state);
                                return (
                                    <button
                                        key={item.key}
                                        type="button"
                                        aria-pressed={selected}
                                        disabled={state.blocked}
                                        onClick={() =>
                                            note && !selected
                                                ? setAgain({
                                                      item,
                                                      level,
                                                      state,
                                                  })
                                                : onPick(
                                                      item.value,
                                                      level,
                                                      item.reach,
                                                  )
                                        }
                                        className={cn(
                                            "flex min-h-14 flex-col items-center justify-center gap-1 rounded-md border border-input p-1 text-center text-xs leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed",
                                            selected
                                                ? "border-primary bg-primary text-primary-foreground"
                                                : note
                                                  ? "border-dashed bg-muted text-muted-foreground"
                                                  : "bg-card hover:bg-accent",
                                        )}
                                    >
                                        <PlaceIcon value={item.value} />
                                        <span className="max-w-full break-words">
                                            {item.name}
                                        </span>
                                        {title === "Recently used" &&
                                            reachOf(item) && (
                                                <span>{reachOf(item)}</span>
                                            )}
                                        {note && (
                                            <span className="max-w-full break-words text-[13px] font-semibold">
                                                {note}
                                            </span>
                                        )}
                                    </button>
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
                    onPick(again!.item.value, again!.level, again!.item.reach)
                }
            />
        </div>
    );
};
