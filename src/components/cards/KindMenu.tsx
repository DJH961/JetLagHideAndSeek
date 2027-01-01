/** All kinds of questions over the full width, each with what it can ask. */
import { useStore } from "@nanostores/react";
import type { CSSProperties } from "react";

import { ChevronRight } from "@/components/icons";
import { placeIcon } from "@/components/PlaceIcon";
import { DistanceText, entryIcon, SubjectTile } from "@/components/SubjectTile";
import { TYPE_ICONS } from "@/components/TypeIcon";
import { formatDistance } from "@/lib/edition";
import {
    catalog,
    entryProblem,
    type QuestionState,
    stateOf,
    stateText,
    useAsked,
    withAsked,
} from "@/lib/game/catalog";
import { houseRules, sizeNow } from "@/lib/game/ledger";
import { type AskType, cardLine, freeDistance } from "@/lib/game/rules";
import { KIND_COLORS } from "@/lib/kinds";
import { QUESTION_LABELS } from "@/lib/questionStyle";

import type { CategoryKind } from "./categories";
import { useCategories, useReach } from "./CategoryGrid";
import { useEdition } from "./shared";

/** As the menu of the show has them. */
const ORDER: AskType[] = [
    "matching",
    "measuring",
    "radius",
    "thermometer",
    "tentacles",
    "photo",
    "weather",
];

type At = { lat: number; lng: number };

const SMALL = "aspect-square w-full text-sm";
const ROW = "grid grid-cols-8 gap-1";

const looks = (state: QuestionState) => ({
    asked: !!stateText(state),
    off: state.blocked,
});

const Categories = ({
    kind,
    at,
    book,
}: {
    kind: CategoryKind;
    at?: At;
    book?: boolean;
}) => {
    const reach = useReach();
    const groups = useCategories(kind, at)
        .map(([title, items]): [string, typeof items] => [
            title,
            items.filter((x) => !book || x.group !== "Custom"),
        ])
        .filter(([, items]) => items.length > 0);
    const tiles = (items: (typeof groups)[number][1]) => (
        <span className={ROW}>
            {items.map((item) => (
                <SubjectTile
                    key={item.key}
                    kind={kind}
                    icon={placeIcon(item.value, kind, item.division)}
                    {...looks(item.state)}
                    className={SMALL}
                />
            ))}
        </span>
    );
    if (kind !== "tentacles" || !reach) {
        return tiles(groups.flatMap(([, items]) => items));
    }
    // Which place belongs to which distance
    return groups.map(([title, items]) => (
        <span key={title} className="flex flex-col gap-1">
            <span className="text-[13px] font-semibold leading-tight">
                {title}
            </span>
            {tiles(items)}
        </span>
    ));
};

/** Photos, weather and distances, which are written on their tiles. */
const Entries = ({ kind }: { kind: Exclude<AskType, CategoryKind> }) => {
    const game = useAsked();
    const chosen = useEdition();
    const size = useStore(sizeNow);
    const rules = useStore(houseRules);
    const entries = withAsked(
        catalog(chosen, size, undefined, rules.photos, rules),
        game.asks,
    ).filter((x) => x.type === kind);
    const own =
        (kind === "radius" || kind === "thermometer") &&
        freeDistance(kind, rules);
    return (
        <span className={ROW}>
            {entries.map((entry) => {
                const state = looks(stateOf(entry.subject, game));
                return (
                    <SubjectTile
                        key={entry.subject}
                        kind={kind}
                        icon={entryIcon(entry)}
                        text={
                            entry.distance && (
                                <DistanceText>
                                    {formatDistance(entry.distance)}
                                </DistanceText>
                            )
                        }
                        asked={state.asked}
                        off={state.off || !!entryProblem(entry, chosen)}
                        className={SMALL}
                    />
                );
            })}
            {own && <SubjectTile kind={kind} text="Own" className={SMALL} />}
        </span>
    );
};

export const KindMenu = ({
    types,
    at,
    double = false,
    book,
    disabled,
    onOpen,
}: {
    types: AskType[];
    /** Where the seekers are, which decides the admin divisions. */
    at?: At;
    /** By house rule a "no" gives more cards. */
    double?: boolean;
    /** Only what the book has: no zones or places of one's own. */
    book?: boolean;
    disabled?: boolean;
    onOpen: (type: AskType) => void;
}) => (
    <div className="flex flex-col gap-3.5">
        {ORDER.filter((x) => types.includes(x)).map((type) => (
            <button
                key={type}
                type="button"
                disabled={disabled}
                onClick={() => onOpen(type)}
                style={{ "--kind": KIND_COLORS[type].fill } as CSSProperties}
                className="flex w-full flex-col gap-1.5 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
            >
                <span className="flex items-center gap-2.5 border-b-[3px] border-[var(--kind)] pb-1.5">
                    <SubjectTile
                        kind={type}
                        icon={TYPE_ICONS[type]}
                        className="size-10"
                    />
                    <span className="min-w-0 flex-1">
                        <span className="font-show block text-[15px] leading-tight">
                            {type === "photo" ? "Photo" : QUESTION_LABELS[type]}
                        </span>{" "}
                        <span className="block text-[13px] leading-tight text-muted-foreground">
                            {cardLine(type, double)}
                        </span>
                    </span>
                    <ChevronRight
                        aria-hidden
                        className="size-5 shrink-0 text-muted-foreground"
                    />
                </span>
                {type === "matching" ||
                type === "measuring" ||
                type === "tentacles" ? (
                    <Categories kind={type} at={at} book={book} />
                ) : (
                    <Entries kind={type} />
                )}
            </button>
        ))}
    </div>
);
