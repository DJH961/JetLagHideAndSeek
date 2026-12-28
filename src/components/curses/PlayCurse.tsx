/** For hiders: find a curse, adjust it, add the photo and send it. */
import { useStore } from "@nanostores/react";
import { Ban, Plus, Trash2, X } from "lucide-react";
import { useState } from "react";

import { CardPick } from "@/components/deck/CardTile";
import {
    actionClass,
    boxClass,
    checkClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import { Note, Sheet } from "@/components/share/parts";
import { hidingRadiusUnits } from "@/lib/context";
import { setSecret } from "@/lib/game/curseEffects";
import {
    cleanNumber,
    curseCard,
    type CurseDraft,
    deckDraft,
    draftOf,
    openQuestion,
    outsideZone,
    ownCurses,
    play,
    playAfter,
    removeOwnCurse,
    saveOwnCurse,
} from "@/lib/game/curses";
import { canPay, isPaid, type Price } from "@/lib/game/hiderDeck";
import {
    asks,
    curseDeck,
    curseNext,
    replies,
    sizeNow,
} from "@/lib/game/ledger";
import { curseChoice } from "@/lib/game/localCurses";
import type { PhotoRef } from "@/lib/game/model";
import { hider, hidesLocation, runningEndgame } from "@/lib/hider";
import { cn } from "@/lib/utils";
import { zoneRadius } from "@/lib/zoneRadius";

import { ProofPicker } from "./ProofPicker";
import { QuestionSelect, SECRET } from "./QuestionSelect";
import { RulesIcon } from "./RulesIcon";

const LENGTHS = [5, 10, 15, 30, 60];

const BLOCK: CurseDraft = {
    name: "Curse",
    task: "",
    minutes: null,
    blocks: true,
};
const NEW: CurseDraft = { ...BLOCK, name: "" };

const iconClass =
    "-my-2 flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const Row = ({
    name,
    number,
    blocks,
    onPick,
}: {
    name: string;
    number?: string;
    blocks: boolean;
    onPick: () => void;
}) => (
    <button
        type="button"
        className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left text-[15px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        onClick={onPick}
    >
        {number && <b className="shrink-0 tabular-nums">No. {number}</b>}
        <span className="min-w-0 flex-1 truncate">{name}</span>
        {blocks && (
            <>
                <Ban aria-hidden className="size-4 shrink-0" />
                <span className="sr-only">Blocks questions</span>
            </>
        )}
    </button>
);

/** Three questions of three categories. */
const BannedPicker = ({
    value,
    onChange,
}: {
    value: string[];
    onChange: (value: string[]) => void;
}) => (
    <fieldset className="flex flex-col gap-1">
        <legend className="text-[15px]">Ban three questions</legend>
        {value.map((chosen, i) => (
            <QuestionSelect
                key={i}
                label={`Banned question ${i + 1}`}
                value={chosen}
                without={value.filter((_, j) => j !== i)}
                onChange={(subject) =>
                    onChange(value.map((old, j) => (j === i ? subject : old)))
                }
            />
        ))}
    </fieldset>
);

export const Compose = ({
    draft,
    onBack,
    onSent,
    pay,
}: {
    draft: CurseDraft;
    onBack: () => void;
    /** `paid`: the cards of the deck in the app which were discarded. */
    onSent: (paid: string[], id: string) => void;
    /** With the deck in the app: the price, and the rest of the hand. */
    pay?: { price: Price | null; others: string[] };
}) => {
    const size = useStore(sizeNow);
    const [chosen, setChosen] = useState<string[]>([]);
    const paid = pay?.price?.count === "hand" ? pay.others : chosen;
    const owing = !!pay && !isPaid(pay.price, paid, pay.others, size);
    const found = curseCard(draft.card);
    const [name, setName] = useState(draft.name);
    const [task, setTask] = useState(draft.task);
    const [minutes, setMinutes] = useState(String(draft.minutes ?? ""));
    const [blocks, setBlocks] = useState(draft.blocks);
    const [failing, setFailing] = useState(String(draft.failMinutes ?? ""));
    const [keep, setKeep] = useState(false);
    const [photo, setPhoto] = useState<PhotoRef>();
    const [busy, setBusy] = useState(false);
    const [banned, setBanned] = useState(["", "", ""]);
    const drained = draft.card === "drained-brain";
    const ahead = SECRET[draft.card ?? ""];
    const [hidden, setHidden] = useState("");
    const me = useStore(hider);
    const noPlace = useStore(hidesLocation);
    const radius = useStore(zoneRadius);
    const unit = useStore(hidingRadiusUnits);
    const tooLate = !!found?.notInEndgame && !!runningEndgame(me);
    const outside =
        !noPlace &&
        !!found?.zoneFactor &&
        found.zoneFactor < 1 &&
        !!me.station &&
        !!me.spot &&
        outsideZone(me.station, me.spot, radius * found.zoneFactor, unit);

    // Most curses cannot be played while a question is on its way
    useStore(asks);
    useStore(replies);
    const waits = useStore(curseNext);
    const openAsk = openQuestion();

    const send = (after?: number) => {
        const made: CurseDraft = {
            card: draft.card,
            number: draft.number,
            name,
            task,
            minutes: Number(minutes) > 0 ? Number(minutes) : null,
            blocks,
            failMinutes: Number(failing) > 0 ? Number(failing) : undefined,
            ...(drained && { banned: banned.filter(Boolean) }),
        };
        if (keep) saveOwnCurse({ ...made, name: name.trim() || "Curse" });
        const id =
            after === undefined
                ? play({ ...made, photo })
                : playAfter({ ...made, photo }, after);
        if (ahead && hidden) setSecret(id, hidden);
        onSent(paid, id);
    };

    const off = busy || owing || tooLate || (drained && !banned.every(Boolean));

    return (
        <>
            <div className="flex items-center gap-1">
                {found ? (
                    <h2 className="min-w-0 flex-1 break-words text-[17px] font-semibold">
                        {draft.number && `No. ${draft.number} `}
                        {name}
                    </h2>
                ) : (
                    <input
                        className={cn(inputClass, "flex-1")}
                        aria-label="Name of the curse"
                        placeholder="Name of the curse"
                        maxLength={60}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                    />
                )}
                <RulesIcon section="curses" />
            </div>
            {found && <Note>You pay: {found.cost}</Note>}
            {pay?.price && pay.price.count !== "hand" && (
                <CardPick
                    cards={pay.others.filter((c) =>
                        canPay(c, pay.price!, size),
                    )}
                    empty="You have no cards to pay with."
                    chosen={chosen}
                    onChange={setChosen}
                />
            )}
            {tooLate && <Note>Not allowed in the endgame.</Note>}
            {outside && (
                <p role="alert" className="text-[15px] font-semibold">
                    Your spot is outside the halved zone.
                </p>
            )}
            <textarea
                className={cn(inputClass, "py-2")}
                aria-label="What the seekers must do"
                placeholder="What the seekers must do"
                rows={3}
                maxLength={300}
                value={task}
                onChange={(e) => setTask(e.target.value)}
            />
            <div className="flex items-center gap-3">
                <label className="flex min-w-0 flex-1 items-center gap-2 text-[15px]">
                    <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        className={cn(inputClass, "w-20")}
                        aria-label="Minutes, empty for until lifted"
                        placeholder="∞"
                        value={minutes}
                        onChange={(e) => setMinutes(e.target.value)}
                    />
                    min
                </label>
                <label className={checkClass}>
                    <input
                        type="checkbox"
                        className={boxClass}
                        checked={blocks}
                        onChange={(e) => setBlocks(e.target.checked)}
                    />
                    Blocks questions
                </label>
            </div>
            {!found && (
                <div className="grid grid-cols-6 gap-1">
                    {[...LENGTHS, null].map((length) => (
                        <button
                            key={length ?? "open"}
                            type="button"
                            aria-label={
                                length ? `${length} minutes` : "Until lifted"
                            }
                            aria-pressed={minutes === String(length ?? "")}
                            className={cn(
                                actionClass,
                                "px-0 aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground",
                            )}
                            onClick={() => setMinutes(String(length ?? ""))}
                        >
                            {length ?? "∞"}
                        </button>
                    ))}
                </div>
            )}
            {(!found || found.failMinutes) && (
                <label className="flex items-center gap-2 text-[15px]">
                    <span className="flex-1">Your bonus if they fail, min</span>
                    <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        className={cn(inputClass, "w-20")}
                        value={failing}
                        onChange={(e) => setFailing(e.target.value)}
                    />
                </label>
            )}
            {!found && (
                <label className={checkClass}>
                    <input
                        type="checkbox"
                        className={boxClass}
                        checked={keep}
                        onChange={(e) => setKeep(e.target.checked)}
                    />
                    Save on this phone
                </label>
            )}
            {drained && <BannedPicker value={banned} onChange={setBanned} />}
            {ahead && (
                <QuestionSelect
                    label={ahead}
                    value={hidden}
                    onChange={setHidden}
                />
            )}
            {/* A photo can be the price, but there is no card to show */}
            {!pay?.price && <ProofPicker onPhoto={setPhoto} onBusy={setBusy} />}
            {openAsk && waits && (
                <Note>It takes the place of {waits.curse.name}.</Note>
            )}
            <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1 [&>button]:px-2">
                <button type="button" className={actionClass} onClick={onBack}>
                    Back
                </button>
                <button
                    type="button"
                    className={openAsk ? actionClass : primaryClass}
                    disabled={off}
                    onClick={() => send()}
                >
                    {openAsk
                        ? "Play now"
                        : photo || pay
                          ? "Send"
                          : "Send without photo"}
                </button>
                {openAsk && (
                    <button
                        type="button"
                        className={primaryClass}
                        disabled={off}
                        onClick={() => send(openAsk.key)}
                    >
                        After the answer
                    </button>
                )}
            </div>
        </>
    );
};

const Group = ({ title }: { title: string }) => (
    <li className="pt-2 text-[13px] font-semibold text-muted-foreground">
        {title}
    </li>
);

export const PlayCurse = ({ onClose }: { onClose: () => void }) => {
    const [query, setQuery] = useState("");
    const [draft, setDraft] = useState<CurseDraft | null>(null);
    const own = useStore(ownCurses);
    const deck = useStore(curseDeck)?.cards ?? [];
    const size = useStore(sizeNow);
    const typed = query.trim();
    const wanted = typed.toLowerCase();
    const matches = (name: string) => name.toLowerCase().includes(wanted);
    const asNumber = cleanNumber(wanted);
    const numbered = deck.filter(
        (c) => c.number.toLowerCase() === asNumber || matches(c.name),
    );
    const mine = own.filter((c) => matches(c.name));
    const choice = useStore(curseChoice);
    const found = choice.filter(
        (c) => c.number === asNumber || matches(c.name),
    );
    const sets = [
        {
            title: "Luxembourg",
            list: found.filter((c) => c.set === "luxembourg" && !c.city),
        },
        { title: "Luxembourg City", list: found.filter((c) => c.city) },
        { title: "Base game", list: found.filter((c) => c.set === "base") },
        {
            title: "Expansion",
            list: found.filter((c) => c.set === "expansion"),
        },
    ];
    const exact =
        deck.some((c) => c.number.toLowerCase() === asNumber) ||
        choice.some((c) => c.number === asNumber) ||
        [...deck, ...own, ...choice].some(
            (c) => c.name.toLowerCase() === wanted,
        );

    return (
        <Sheet label="Play a curse" onDismiss={onClose}>
            {draft ? (
                <Compose
                    draft={draft}
                    onBack={() => setDraft(null)}
                    onSent={onClose}
                />
            ) : (
                <>
                    <div className="flex items-center gap-1">
                        <h2 className="flex-1 text-[17px] font-semibold">
                            Play a curse
                        </h2>
                        <RulesIcon section="curses" />
                        <button
                            type="button"
                            aria-label="Close"
                            className={iconClass}
                            onClick={onClose}
                        >
                            <X aria-hidden className="size-5" />
                        </button>
                    </div>
                    <input
                        type="search"
                        className={inputClass}
                        aria-label="Name or number of the curse"
                        placeholder="Name or number"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                    />
                    <p className="flex items-center justify-end gap-1.5 text-[13px] text-muted-foreground">
                        <Ban aria-hidden className="size-4" />= blocks questions
                    </p>
                    <ul className="flex h-[45dvh] flex-col divide-y divide-border overflow-y-auto">
                        {!typed && (
                            <li className="flex gap-2 pb-2">
                                <button
                                    type="button"
                                    className={cn(actionClass, "flex-1")}
                                    onClick={() => setDraft(BLOCK)}
                                >
                                    <Ban aria-hidden className="size-4" />
                                    Block questions
                                </button>
                                <button
                                    type="button"
                                    className={cn(actionClass, "flex-1")}
                                    onClick={() => setDraft(NEW)}
                                >
                                    <Plus aria-hidden className="size-4" />
                                    New curse
                                </button>
                            </li>
                        )}
                        {numbered.length > 0 && <Group title="Your cards" />}
                        {numbered.map((c) => (
                            <li key={c.number} className="flex">
                                <Row
                                    number={c.number}
                                    name={c.name}
                                    blocks={deckDraft(c, size).blocks}
                                    onPick={() => setDraft(deckDraft(c, size))}
                                />
                            </li>
                        ))}
                        {mine.length > 0 && <Group title="Own" />}
                        {mine.map((c) => (
                            <li key={c.name} className="flex gap-1">
                                <Row
                                    name={c.name}
                                    blocks={c.blocks}
                                    onPick={() => setDraft(c)}
                                />
                                <button
                                    type="button"
                                    aria-label={`Forget ${c.name}`}
                                    className="flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    onClick={() => removeOwnCurse(c.name)}
                                >
                                    <Trash2 aria-hidden className="size-4" />
                                </button>
                            </li>
                        ))}
                        {sets.flatMap(({ title, list }) =>
                            list.length === 0
                                ? []
                                : [
                                      <Group key={title} title={title} />,
                                      ...list.map((c) => (
                                          <li key={c.id} className="flex">
                                              <Row
                                                  number={c.number}
                                                  name={c.name}
                                                  blocks={c.blocks}
                                                  onPick={() =>
                                                      setDraft(draftOf(c, size))
                                                  }
                                              />
                                          </li>
                                      )),
                                  ],
                        )}
                        {typed && !exact && (
                            <li className="flex">
                                <button
                                    type="button"
                                    className={cn(actionClass, "my-2 w-full")}
                                    onClick={() =>
                                        setDraft({ ...NEW, name: typed })
                                    }
                                >
                                    <Plus aria-hidden className="size-4" />
                                    Own curse &quot;{typed}&quot;
                                </button>
                            </li>
                        )}
                    </ul>
                </>
            )}
        </Sheet>
    );
};
