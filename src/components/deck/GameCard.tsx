/** One card of the deck in the app, modelled on the printed ones. */
import "./deck.css";

import { useStore } from "@nanostores/react";
import {
    Copy,
    Dices,
    Footprints,
    Layers,
    type LucideIcon,
    Skull,
    Trash2,
} from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

import type { GameSize } from "@/lib/edition";
import { curseCard, taskText } from "@/lib/game/curses";
import { type CardKind } from "@/lib/game/hiderDeck";
import { sizeNow } from "@/lib/game/ledger";
import { TRAP_GROWTH } from "@/lib/game/traps";
import { cn } from "@/lib/utils";

const SIZES: GameSize[] = ["small", "medium", "large"];
const CHIPS = ["#f7c04a", "#f59a4b", "#f27a6b"];

/** The wedge of a time bonus; the minutes on the card say the same. */
export const WEDGES: Record<string, string> = {
    "time-red": "#d93a32",
    "time-orange": "#ee7a2f",
    "time-yellow": "#f3bd3a",
    "time-green": "#3f9a5a",
    "time-blue": "#3577c2",
    "time-black": "#1f2f3f",
    "time-percent-5": "#d93a32",
    "time-percent-10": "#ee7a2f",
};

const POWERS: Record<string, LucideIcon> = {
    randomize: Dices,
    duplicate: Copy,
    move: Footprints,
    "discard-me": Trash2,
};

const HEXAGON = "M50 5 90 27V73L50 95 10 73V27Z";

/** As on every printed card, with something in it. */
const Hexagon = ({
    filled = false,
    children,
}: {
    filled?: boolean;
    children?: ReactNode;
}) => (
    <svg viewBox="0 0 100 100" aria-hidden className="block w-full">
        <path
            d={HEXAGON}
            fill={filled ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth={filled ? 0 : 6}
            strokeLinejoin="round"
        />
        {children}
    </svg>
);

const TICKS = Array.from({ length: 12 }, (_, i) => (
    <path
        key={i}
        d="M50 17v6"
        stroke="currentColor"
        strokeWidth={3}
        strokeLinecap="round"
        transform={`rotate(${i * 30} 50 50)`}
    />
));

/** `share` of the clock, from 0 to 1, from twelve o'clock on. */
const Clock = ({ share, colour }: { share: number; colour: string }) => {
    const angle = Math.min(0.999, share) * 2 * Math.PI;
    const x = 50 + 25 * Math.sin(angle);
    const y = 50 - 25 * Math.cos(angle);
    return (
        <Hexagon>
            {TICKS}
            <path
                d={`M50 50V25A25 25 0 ${share > 0.5 ? 1 : 0} 1 ${x} ${y}Z`}
                fill={colour}
            />
        </Hexagon>
    );
};

const TrapClock = () => (
    <Hexagon>
        {TICKS.slice(9).concat(TICKS.slice(0, 4))}
        <path
            d="M12 56 24 66 34 56 44 66 54 56 64 66 74 56 88 66"
            fill="none"
            stroke="currentColor"
            strokeWidth={6}
            strokeLinejoin="round"
        />
        <path d="M50 50 38 32" stroke="currentColor" strokeWidth={5} />
    </Hexagon>
);

/** The question which is struck out. */
const Struck = () => (
    <Hexagon>
        <g
            fill="none"
            stroke="currentColor"
            strokeWidth={6}
            strokeLinejoin="round"
        >
            <rect x={36} y={29} width={28} height={42} rx={5} />
            <path d="M74 13 26 87" />
        </g>
    </Hexagon>
);

/** A stack, with how many cards go and how many come. */
const Swap = ({ swap }: { swap: NonNullable<CardKind["swap"]> }) => (
    <Hexagon>
        <Layers x={29} y={29} width={42} height={42} strokeWidth={2.4} />
        <Badge x={80} y={22} text={`−${swap.discard}`} hidden={!swap.discard} />
        <Badge x={22} y={78} text={`+${swap.draw}`} light />
    </Hexagon>
);

const Badge = ({
    x,
    y,
    text,
    light = false,
    hidden = false,
}: {
    x: number;
    y: number;
    text: string;
    light?: boolean;
    hidden?: boolean;
}) =>
    hidden ? null : (
        <g>
            <circle
                cx={x}
                cy={y}
                r={17}
                fill={light ? "#fff" : "currentColor"}
                stroke={light ? "currentColor" : "#fff"}
                strokeWidth={4}
            />
            <text
                x={x}
                y={y + 7}
                textAnchor="middle"
                fontSize={20}
                fontWeight={900}
                fill={light ? "currentColor" : "#fff"}
            >
                {text}
            </text>
        </g>
    );

const Emblem = ({
    kind,
    size,
    plain = false,
}: {
    kind: CardKind;
    size: GameSize;
    /** Without the numbers of a swap: the words below say them. */
    plain?: boolean;
}) => {
    if (kind.type === "bonus") {
        const share = kind.percent
            ? kind.percent / 100
            : kind.minutes![SIZES.indexOf(size)] / 60;
        return <Clock share={share} colour={WEDGES[kind.id]} />;
    }
    if (kind.type === "trap") return <TrapClock />;
    if (kind.id === "veto") return <Struck />;
    if (kind.swap && !plain) return <Swap swap={kind.swap} />;
    if (kind.type === "nothing") return <Hexagon />;
    const curse = kind.type === "curse";
    const Icon = curse ? Skull : (POWERS[kind.id] ?? Layers);
    return (
        <Hexagon filled={curse}>
            <Icon
                x={27}
                y={27}
                width={46}
                height={46}
                color={curse ? "#fff" : "currentColor"}
                strokeWidth={2.4}
            />
        </Hexagon>
    );
};

/** "S 2, M 3, L 5", with the size of the game in colour. */
const Chips = ({
    values,
    size,
}: {
    values: readonly (number | string)[];
    size: GameSize;
}) => (
    <span className="flex gap-[0.3em]">
        {values.map((value, i) => (
            <span
                key={SIZES[i]}
                className="jl-chip"
                data-off={SIZES[i] === size ? undefined : ""}
                style={{ background: CHIPS[i] }}
            >
                {"SML"[i]} {value}
            </span>
        ))}
    </span>
);

/** Cards printed without "of the". */
const BARE = ["featherless-flight"];

const over = (kind: CardKind) =>
    kind.type !== "curse"
        ? null
        : kind.set === "area"
          ? "Curse"
          : BARE.includes(kind.id.slice(6))
            ? "Curse of"
            : "Curse of the";

/** Where a word which is too long for a card in the row may break. */
const BREAKS: Record<string, string> = {
    Archaeologist: "Archaeo\u00adlogist",
    Gromperekichelchen: "Grompere\u00adkichelchen",
    Impenetrable: "Impene\u00adtrable",
    Impressionable: "Impression\u00adable",
    Planespotter: "Plane\u00adspotter",
};

/** So that the longest word fits the width, in shares of it. */
const nameSize = (name: string, most: number, width = 106, least = 8.5) =>
    Math.min(
        most,
        Math.max(
            least,
            width / Math.max(...name.split(/[\s-]/).map((w) => w.length)),
        ),
    );

const at = (cqw: number): CSSProperties => ({ fontSize: `${cqw}cqw` });

/** Picture above, words below, on every card at the same place. */
const Small = ({
    kind,
    size,
    mini,
}: {
    kind: CardKind;
    size: GameSize;
    mini?: boolean;
}) => {
    const minutes = kind.minutes?.[SIZES.indexOf(size)];
    let words: ReactNode;
    if (kind.type === "bonus") {
        words = (
            <>
                <span className="tabular-nums" style={at(mini ? 30 : 28)}>
                    +{kind.percent ? `${kind.percent}%` : minutes}
                </span>
                {!kind.percent && <span style={at(mini ? 17 : 13)}>min</span>}
            </>
        );
    } else {
        // "Discard 1, draw 2" in two lines, else as they fit
        const lines = kind.name.split(/(?<=,) /);
        const text = mini
            ? nameSize(kind.name, 17, 158, 14.2)
            : nameSize(kind.name, 13.5, 146, 10);
        words = lines.map((line) => (
            <span key={line} style={at(text)}>
                {line.replace(/\w+/g, (word) => BREAKS[word] ?? word)}
            </span>
        ));
    }
    return (
        <span className="jl-face" data-mini={mini || undefined}>
            <span className="jl-emblem">
                <Emblem kind={kind} size={size} plain />
            </span>
            <span className="jl-name jl-card-name">{words}</span>
        </span>
    );
};

const Full = ({ kind, size }: { kind: CardKind; size: GameSize }) => {
    const curse = curseCard(kind.id.replace(/^curse-/, ""));
    const line = over(kind);
    const trap = Object.values(TRAP_GROWTH);
    const words = taskText(kind.text, size);
    return (
        <span className="jl-card-in">
            {line ? (
                <span className="jl-band">
                    <Skull aria-hidden />
                    <span className="min-w-0">
                        <span className="block" style={at(5.6)}>
                            {line}
                        </span>
                        <span
                            className="jl-card-name block"
                            style={at(nameSize(kind.name, 9, 108, 6))}
                        >
                            {kind.name}
                        </span>
                    </span>
                </span>
            ) : (
                <span className="mx-auto mt-[7cqw] w-[46cqw]">
                    <Emblem kind={kind} size={size} />
                </span>
            )}
            <span className="jl-words" data-curse={line ? "" : undefined}>
                {!line && (
                    <span className="jl-card-name" style={at(10)}>
                        {kind.percent ? `+${kind.percent}%` : kind.name}
                    </span>
                )}
                {kind.minutes && (
                    <span className="flex justify-center" style={at(8)}>
                        <Chips values={kind.minutes} size={size} />
                    </span>
                )}
                <span
                    style={at(
                        words.length > 170
                            ? 5.6
                            : words.length > 100
                              ? 6.5
                              : 7.3,
                    )}
                >
                    {words}
                </span>
                {kind.type === "trap" && (
                    <span
                        className="flex flex-col items-center gap-[2cqw]"
                        style={at(5)}
                    >
                        <span className="flex items-center gap-[1.5cqw]">
                            Every
                            <Chips
                                values={trap.map((t) => t.growEvery)}
                                size={size}
                            />
                            min
                        </span>
                        <span className="flex items-center gap-[1.5cqw]">
                            it gains
                            <Chips
                                values={trap.map((t) => t.growMinutes)}
                                size={size}
                            />
                            min
                        </span>
                    </span>
                )}
            </span>
            {curse && (
                <span className="jl-cost" style={at(6)}>
                    <span style={at(5)}>Casting cost</span>
                    <b>{taskText(curse.cost, size)}</b>
                </span>
            )}
        </span>
    );
};

export const GameCard = ({
    kind,
    full = false,
    mini = false,
    className,
}: {
    kind: CardKind;
    /** With all that is printed on it; else for a glance. */
    full?: boolean;
    /** Six in a row. */
    mini?: boolean;
    className?: string;
}) => {
    const size = useStore(sizeNow);
    return (
        <span className={cn("jl-card", className)} data-type={kind.type}>
            {full ? (
                <Full kind={kind} size={size} />
            ) : (
                <Small kind={kind} size={size} mini={mini} />
            )}
        </span>
    );
};

/** Navy like the printed back, with the mark of this app. */
export const CardBack = ({
    className,
    style,
}: {
    className?: string;
    style?: CSSProperties;
}) => (
    <span
        aria-hidden
        className={cn("jl-card jl-card-back", className)}
        style={style}
    >
        <span className="jl-card-in items-center justify-center">
            <svg viewBox="0 0 100 100" className="w-[62%]">
                <path
                    d={HEXAGON}
                    fill="none"
                    stroke="#fff"
                    strokeWidth={5}
                    strokeLinejoin="round"
                />
                <path
                    d="M50 80C40 66 27 57 27 43a23 23 0 0 1 46 0c0 14-13 23-23 37Z"
                    fill="#fff"
                />
                <circle cx={42.5} cy={43} r={6} fill="#1f2f3f" />
                <circle cx={57.5} cy={43} r={6} fill="#1f2f3f" />
                <circle cx={44.3} cy={42} r={2.4} fill="#fff" />
                <circle cx={59.3} cy={42} r={2.4} fill="#fff" />
            </svg>
        </span>
    </span>
);
