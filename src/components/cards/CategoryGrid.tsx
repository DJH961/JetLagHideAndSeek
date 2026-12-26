import { useStore } from "@nanostores/react";

import { PlaceIcon } from "@/components/PlaceIcon";
import { defaultCustomQuestions } from "@/lib/context";
import { cn } from "@/lib/utils";

import {
    CATEGORIES,
    type Category,
    type CategoryGroup,
    type CategoryKind,
    OLD_CATEGORIES,
    recentCategories,
} from "./categories";

const GROUPS: CategoryGroup[] = [
    "Transit",
    "Administrative divisions",
    "Natural",
    "Places of interest",
    "Public utilities",
    "Only narrows stations",
    "Custom",
];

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
    const all = CATEGORIES[kind].filter(
        (x) => !OLD_CATEGORIES.includes(x.value),
    );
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
                return (
                    <div key={title} role="group" aria-label={title}>
                        <h3 className="mb-1 text-[13px] font-semibold">
                            {title}
                        </h3>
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
                                    <PlaceIcon value={item.value} />
                                    <span className="max-w-full break-words">
                                        {item.name}
                                        {title === "Recently used" &&
                                            item.group ===
                                                "Only narrows stations" &&
                                            " (stations)"}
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
