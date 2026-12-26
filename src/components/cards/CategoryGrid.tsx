import { useStore } from "@nanostores/react";

import { defaultCustomQuestions, displayHidingZones } from "@/lib/context";
import { cn } from "@/lib/utils";
import { affectsArea } from "@/maps/answers";
import type { Question } from "@/maps/schema";

import {
    CATEGORIES,
    type Category,
    type CategoryGroup,
    type CategoryKind,
    recentCategories,
} from "./categories";

const GROUPS: CategoryGroup[] = [
    "Places",
    "Areas and borders",
    "Transport",
    "Hiding zone questions",
    "Custom",
];

const zoneOnly = (kind: CategoryKind, value: string) =>
    kind !== "tentacles" &&
    !affectsArea({ id: kind, data: { type: value } } as Question);

export const CategoryGrid = ({
    kind,
    value,
    onPick,
}: {
    kind: CategoryKind;
    value?: string;
    onPick: (value: string) => void;
}) => {
    const recent = useStore(recentCategories)[kind] ?? [];
    const custom = useStore(defaultCustomQuestions);
    const zonesShown = useStore(displayHidingZones);
    const all = CATEGORIES[kind];
    const groups = custom
        ? (["Custom", ...GROUPS.slice(0, -1)] as CategoryGroup[])
        : GROUPS;

    const sections: [string, Category[]][] = [
        [
            "Recently used",
            recent.flatMap((x) => all.filter((c) => c.value === x)),
        ],
        ...groups.map(
            (group) =>
                [group, all.filter((c) => c.group === group)] as [
                    string,
                    Category[],
                ],
        ),
    ];

    return (
        <div className="flex flex-col gap-3 text-foreground">
            {sections.map(([title, items]) => {
                if (items.length === 0) return null;
                const stationsOnly =
                    title !== "Recently used" &&
                    items.some((c) => zoneOnly(kind, c.value));
                return (
                    <div key={title} role="group" aria-label={title}>
                        <h3 className="mb-1 text-[13px] font-semibold">
                            {title}
                        </h3>
                        {stationsOnly && !zonesShown && (
                            <p className="mb-1 text-xs text-muted-foreground">
                                {title === "Transport"
                                    ? "Station questions only narrow stations, not the map."
                                    : "These only narrow stations, not the map."}
                            </p>
                        )}
                        <div className="grid grid-cols-3 gap-1">
                            {items.map((item) => (
                                <button
                                    key={item.value}
                                    type="button"
                                    aria-pressed={item.value === value}
                                    onClick={() => onPick(item.value)}
                                    className={cn(
                                        "flex min-h-14 flex-col items-center justify-center gap-1 rounded-md border border-input p-1 text-center text-xs leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                        item.value === value
                                            ? "border-primary bg-primary text-primary-foreground"
                                            : "bg-card hover:bg-accent",
                                    )}
                                >
                                    <item.Icon aria-hidden className="size-5" />
                                    <span className="max-w-full break-words">
                                        {item.name}
                                    </span>
                                </button>
                            ))}
                        </div>
                    </div>
                );
            })}
        </div>
    );
};
