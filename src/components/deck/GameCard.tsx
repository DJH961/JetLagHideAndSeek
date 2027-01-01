/** One card of the deck in the app, modelled on the printed ones. */
import "./deck.css";

import { useStore } from "@nanostores/react";
import type { CSSProperties, ReactNode } from "react";

import {
    Copy,
    Dices,
    Footprints,
    Layers,
    type LucideIcon,
    Skull,
    Trash2,
} from "@/components/icons";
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
        <Layers x={29} y={27} width={42} height={42} strokeWidth={2.4} />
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

const Emblem = ({ kind, size }: { kind: CardKind; size: GameSize }) => {
    if (kind.type === "bonus") {
        const share = kind.percent
            ? kind.percent / 100
            : kind.minutes![SIZES.indexOf(size)] / 60;
        return <Clock share={share} colour={WEDGES[kind.id]} />;
    }
    if (kind.type === "trap") return <TrapClock />;
    if (kind.id === "veto") return <Struck />;
    if (kind.swap) return <Swap swap={kind.swap} />;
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

/** Where a word may break which is too long for a small card. */
const BREAKS: Record<string, string> = {
    Gromperekichelchen: "Grompere\u00adkichelchen",
};

/** "Discard 1, draw 2": a number stays with its word. */
const tidy = (name: string) => name.replace(/ (?=\d)/g, "\u00a0");
const tidySmall = (name: string) =>
    tidy(name).replace(/\w+/g, (word) => BREAKS[word] ?? word);

/** So that the longest word fits the width, in shares of it. */
const nameSize = (name: string, most: number, width = 135, least = 6) =>
    Math.min(
        most,
        Math.max(
            least,
            width / Math.max(...name.split(/[ \-\u00ad]/).map((w) => w.length)),
        ),
    );

const at = (cqw: number): CSSProperties => ({ fontSize: `${cqw}cqw` });

const Small = ({
    kind,
    size,
    mini,
    foot,
}: {
    kind: CardKind;
    size: GameSize;
    mini?: boolean;
    foot?: ReactNode;
}) => {
    const minutes = kind.minutes?.[SIZES.indexOf(size)];
    // Four in a row leave no room for "Curse of the"; the skull says it
    const line = mini ? null : over(kind);
    const name = tidySmall(kind.name);
    const strip = foot !== undefined;
    return (
        <>
            <span
                className="jl-card-in items-center justify-between text-center"
                data-foot={strip || undefined}
            >
                <span className={strip ? "w-[60cqw]" : "w-[74%]"}>
                    <Emblem kind={kind} size={size} />
                </span>
                {kind.type === "bonus" ? (
                    <span
                        className="jl-card-name w-full tabular-nums"
                        style={at(12)}
                    >
                        <span className="block text-[2em]">
                            +{kind.percent ? `${kind.percent}%` : minutes}
                        </span>
                        {!kind.percent && <span className="block">min</span>}
                    </span>
                ) : (
                    <span
                        lang="en"
                        className="jl-card-name w-full"
                        style={at(
                            strip
                                ? nameSize(name, mini ? 14.5 : 11.5, 146)
                                : nameSize(name, mini ? 16 : 11),
                        )}
                    >
                        {line && (
                            <span className="jl-over block" style={at(7.8)}>
                                {line}
                            </span>
                        )}
                        {/* "Discard 1," above "draw 2" */}
                        {name.split(/(?<=,) /).map((part) => (
                            <span key={part} className="block">
                                {part}
                            </span>
                        ))}
                    </span>
                )}
            </span>
            {foot}
        </>
    );
};

/** What is printed below the name; its measures follow the size of the type. */
const Words = ({ kind, size }: { kind: CardKind; size: GameSize }) => {
    const trap = Object.values(TRAP_GROWTH);
    return (
        <>
            {kind.minutes && (
                <span className="text-[1.27em]">
                    <Chips values={kind.minutes} size={size} />
                </span>
            )}
            {kind.percent && (
                <b className="jl-card-name text-[2.2em]">+{kind.percent}%</b>
            )}
            <span className="text-pretty">{taskText(kind.text, size)}</span>
            {kind.type === "trap" && (
                <>
                    <span className="flex items-center gap-[0.4em] text-[0.78em]">
                        Every
                        <Chips
                            values={trap.map((t) => t.growEvery)}
                            size={size}
                        />
                        min
                    </span>
                    <span className="flex items-center gap-[0.4em] text-[0.78em]">
                        it gains
                        <Chips
                            values={trap.map((t) => t.growMinutes)}
                            size={size}
                        />
                        min
                    </span>
                </>
            )}
        </>
    );
};

const Full = ({ kind, size }: { kind: CardKind; size: GameSize }) => {
    const curse = curseCard(kind.id.replace(/^curse-/, ""));
    const line = over(kind);
    return (
        <span className="jl-card-in">
            {kind.type !== "curse" && (
                <span
                    className={cn("mx-auto", kind.swap ? "w-[38%]" : "w-[44%]")}
                >
                    <Emblem kind={kind} size={size} />
                </span>
            )}
            <span
                lang="en"
                className="jl-card-name mt-[3cqw]"
                style={at(nameSize(kind.name, 10.5))}
            >
                {line} {tidy(kind.name)}
            </span>
            <span
                className="mt-[4cqw] flex flex-col gap-[0.48em] leading-snug"
                style={at(kind.text.length > 170 ? 5.1 : 6.3)}
            >
                <Words kind={kind} size={size} />
            </span>
            {curse && (
                <span
                    className="mt-auto text-balance pt-[3cqw] font-extrabold leading-tight"
                    style={at(6)}
                >
                    Casting cost: {taskText(curse.cost, size)}
                </span>
            )}
        </span>
    );
};

/** The same print, lying: as high as its words need. */
const Wide = ({ kind, size }: { kind: CardKind; size: GameSize }) => {
    const curse = curseCard(kind.id.replace(/^curse-/, ""));
    const line = over(kind);
    return (
        <span className="jl-wide-in">
            {kind.type !== "curse" && (
                <span className="w-[4.25em] shrink-0">
                    <Emblem kind={kind} size={size} />
                </span>
            )}
            <span className="flex min-w-0 flex-1 flex-col gap-[0.35em]">
                <span
                    lang="en"
                    className="jl-card-name text-balance pr-7 text-[1.2em]"
                >
                    {line} {tidy(kind.name)}
                </span>
                <Words kind={kind} size={size} />
                {curse && (
                    <span className="text-pretty font-extrabold leading-tight">
                        Casting cost: {taskText(curse.cost, size)}
                    </span>
                )}
            </span>
        </span>
    );
};

export const GameCard = ({
    kind,
    full = false,
    wide = false,
    mini = false,
    foot,
    className,
}: {
    kind: CardKind;
    /** With all that is printed on it; else for a glance. */
    full?: boolean;
    /** All of it as well, but lying, in small. */
    wide?: boolean;
    /** Four or more in a row. */
    mini?: boolean;
    /** Keeps a strip free at the bottom, for what is said there; or null. */
    foot?: ReactNode;
    className?: string;
}) => {
    const size = useStore(sizeNow);
    let print = <Small kind={kind} size={size} mini={mini} foot={foot} />;
    if (full) print = <Full kind={kind} size={size} />;
    if (wide) print = <Wide kind={kind} size={size} />;
    return (
        <span
            className={cn("jl-card", wide && "jl-wide", className)}
            data-type={kind.type}
        >
            {print}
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
