import { useStore } from "@nanostores/react";
import { atom } from "nanostores";
import { useEffect, useRef, useState } from "react";

import { useEdition } from "@/components/cards/shared";
import { PlayingCards } from "@/components/game/CardCount";
import { actionClass, inputClass } from "@/components/hider/styles";
import {
    Ban,
    BookOpen,
    Camera,
    ChevronDown,
    ChevronUp,
    ExternalLink,
    Flag,
    Layers,
    ListChecks,
    type LucideIcon,
    MapPin,
    MessageCircleQuestion,
    Route,
    Skull,
    Timer,
    Trophy,
    X,
} from "@/components/icons";
import { TYPE_ICONS } from "@/components/TypeIcon";
import { houseRules, sizeNow } from "@/lib/game/ledger";
import { type AskType, CARDS, cardsOf } from "@/lib/game/rules";
import { cn } from "@/lib/utils";

import { Picture } from "./Picture";
import { type RuleSection, ruleSections, searchSections } from "./sections";

/** Id of the section to show, "" for the start, null while closed. */
export const rulebookAt = atom<string | null>(null);

/** Opens the rules over everything else. */
export const openRulebook = (section = "") => rulebookAt.set(section);

export const RulebookButton = ({
    section,
    className,
}: {
    section?: string;
    className?: string;
}) => (
    <button
        type="button"
        className={cn(actionClass, className)}
        onClick={() => openRulebook(section)}
    >
        <BookOpen aria-hidden className="size-4 shrink-0" />
        Full rules
    </button>
);

const ICONS: Record<string, LucideIcon> = {
    ...TYPE_ICONS,
    round: Route,
    hiding: MapPin,
    house: ListChecks,
    asking: MessageCircleQuestion,
    photo: Camera,
    cards: Layers,
    veto: Ban,
    curses: Skull,
    endgame: Flag,
    deductions: Timer,
    results: Trophy,
};

const LINKS = [
    ["Full rules", "https://jetlag.denull.ru/en/rules/"],
    ["Question list", "https://jet-lag.pages.dev/docs/seeking"],
];

const Entry = ({
    section,
    open,
    onToggle,
}: {
    section: RuleSection;
    open: boolean;
    onToggle: () => void;
}) => {
    const Icon = ICONS[section.id] ?? BookOpen;
    const { xNo } = useStore(houseRules);
    const type = section.id as AskType;
    const cards = type in CARDS ? cardsOf(type, xNo) : undefined;
    return (
        <section data-rule={section.id} className="border-b border-border">
            <h2>
                <button
                    type="button"
                    aria-expanded={open}
                    onClick={onToggle}
                    className="flex min-h-12 w-full items-center gap-2 text-left text-[17px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                    <Icon
                        aria-hidden
                        className="mr-1 size-5 shrink-0 text-muted-foreground"
                    />
                    <span className="min-w-0 flex-1 font-show text-[15px] leading-tight">
                        {section.title}
                    </span>
                    {cards && !open && (
                        <PlayingCards cards={{ ...cards, times: 1 }} />
                    )}
                    {open ? (
                        <ChevronUp aria-hidden className="size-5 shrink-0" />
                    ) : (
                        <ChevronDown aria-hidden className="size-5 shrink-0" />
                    )}
                </button>
            </h2>
            {open && (
                <div className="flex flex-col gap-3 pb-4 text-base">
                    {section.parts.map((part, i) => (
                        <div key={i} className="flex flex-col gap-1">
                            {part.heading && (
                                <h3
                                    className={
                                        part.heading.length <= 24
                                            ? "font-show text-sm"
                                            : "font-semibold"
                                    }
                                >
                                    {part.heading}
                                </h3>
                            )}
                            {part.picture ? (
                                <Picture type={part.picture} />
                            ) : (
                                part.text?.map((line) => (
                                    <p key={line}>{line}</p>
                                ))
                            )}
                            {part.list && (
                                <ul className="list-disc pl-5">
                                    {part.list.map((line) => (
                                        <li key={line}>{line}</li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </section>
    );
};

const Book = ({ at }: { at: string }) => {
    const dialog = useRef<HTMLDialogElement>(null);
    const sections = ruleSections(
        useEdition(),
        useStore(houseRules),
        useStore(sizeNow),
    );
    const [open, setOpen] = useState<string[]>([]);
    const [query, setQuery] = useState("");
    const found = searchSections(sections, query);

    useEffect(() => {
        const element = dialog.current!;
        element.showModal();
        return () => element.close();
    }, []);

    useEffect(() => {
        setQuery("");
        setOpen(at ? [at] : []);
        requestAnimationFrame(() =>
            dialog.current
                ?.querySelector(`[data-rule="${at}"]`)
                ?.scrollIntoView({ block: "start" }),
        );
    }, [at]);

    const close = () => rulebookAt.set(null);

    return (
        <dialog
            ref={dialog}
            aria-label="Rules"
            onCancel={(event) => {
                event.preventDefault();
                close();
            }}
            className="pointer-events-auto m-auto h-dvh max-h-none w-full max-w-md overflow-hidden bg-card p-0 text-foreground backdrop:bg-black/60"
        >
            <div className="flex h-full flex-col">
                <div className="flex gap-2 border-b border-border p-2">
                    <input
                        type="search"
                        aria-label="Search the rules"
                        placeholder="Search the rules"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        className={inputClass}
                    />
                    <button
                        type="button"
                        aria-label="Close the rules"
                        className={cn(actionClass, "shrink-0")}
                        onClick={close}
                    >
                        <X aria-hidden className="size-5" />
                    </button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-6">
                    <div className="flex flex-wrap gap-2 py-3">
                        {LINKS.map(([label, href]) => (
                            <a
                                key={href}
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={cn(actionClass, "flex-1")}
                            >
                                <ExternalLink aria-hidden className="size-4" />
                                {label}
                            </a>
                        ))}
                        <p className="text-[13px] text-muted-foreground">
                            Both links are unofficial copies made by fans. The
                            printed rulebook decides. The text below is our own
                            short version and works without network.
                        </p>
                    </div>
                    {found.map((section) => (
                        <Entry
                            key={section.id}
                            section={section}
                            open={!!query.trim() || open.includes(section.id)}
                            onToggle={() =>
                                setOpen((old) =>
                                    old.includes(section.id)
                                        ? old.filter((id) => id !== section.id)
                                        : [...old, section.id],
                                )
                            }
                        />
                    ))}
                    {found.length === 0 && (
                        <p className="py-3 text-base">
                            Nothing found for this.
                        </p>
                    )}
                </div>
            </div>
        </dialog>
    );
};

/** The rules, mounted once in AppShell. */
export const Rulebook = () => {
    const at = useStore(rulebookAt);
    return at === null ? null : <Book at={at} />;
};
