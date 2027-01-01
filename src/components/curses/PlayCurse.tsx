/** For hiders: find a curse, adjust it, add the photo and send it. */
import { persistentAtom } from "@nanostores/persistent";
import { useStore } from "@nanostores/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { CardPick } from "@/components/deck/CardPick";
import { useCardName } from "@/components/deck/CardTile";
import {
    actionClass,
    boxClass,
    checkClass,
    curseClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import {
    Ban,
    Dices,
    Plus,
    Send,
    Trash2,
    TriangleAlert,
    X,
} from "@/components/icons";
import { Note, Sheet } from "@/components/share/parts";
import { type CastCost, castCost } from "@/lib/game/castCost";
import { setSecret } from "@/lib/game/curseEffects";
import { CURSE_TITLES } from "@/lib/game/curseGroups";
import {
    activeCurses,
    cleanNumber,
    curseCard,
    type CurseDraft,
    deckDraft,
    draftOf,
    openQuestion,
    ownCurses,
    play,
    playAfter,
    removeOwnCurse,
    saveOwnCurse,
} from "@/lib/game/curses";
import { forSize, specOf } from "@/lib/game/curseSpecs";
import {
    canPay,
    isPaid,
    type Price,
    shuffled,
    wholePrice,
} from "@/lib/game/hiderDeck";
import {
    asks,
    curseDeck,
    curseNext,
    hidesAlone,
    houseRules,
    replies,
    second,
    sizeNow,
} from "@/lib/game/ledger";
import { curseChoice, isElsewhere } from "@/lib/game/localCurses";
import { infoToSend } from "@/lib/game/mapInfo";
import {
    formatClock,
    type LongShot,
    type MapInfo,
    type PhotoRef,
    type Place,
} from "@/lib/game/model";
import { PASSENGER } from "@/lib/game/passenger";
import { MINUTE } from "@/lib/game/rules";
import { hider, runningEndgame } from "@/lib/hider";
import { mapPick } from "@/lib/mapOverlays";
import type { Player } from "@/lib/share/gameRoom";
import { cn } from "@/lib/utils";

import { CastConfirm, CostBox, useCastFacts, warnedClass } from "./CastConfirm";
import { CurseFacts } from "./CurseFacts";
import { CurseHead } from "./CurseHead";
import { Die, DieInput } from "./Die";
import { LongShotCast } from "./LongShot";
import { FarPreview, NextStation } from "./MapInfo";
import {
    type CustomShown,
    FinePrint,
    HandOverFields,
    SeekersFar,
} from "./parts";
import { PassengerCast } from "./Passenger";
import { ProofPicker } from "./ProofPicker";
import { QuestionSelect, SECRET } from "./QuestionSelect";
import { RulesIcon } from "./RulesIcon";
import { rollDie } from "./Tools";
import { VacationPicker } from "./Vacation";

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
    cost,
    onPick,
}: {
    name: string;
    number?: string;
    blocks: boolean;
    cost?: CastCost | null;
    onPick: () => void;
}) => (
    <button
        type="button"
        className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left text-[15px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        onClick={onPick}
    >
        {number && <b className="shrink-0 tabular-nums">No. {number}</b>}
        {cost?.status === "unmet" ? (
            <span className="min-w-0 flex-1 py-1.5 leading-tight text-muted-foreground">
                <span className="block truncate">{name}</span>
                <span className="block break-words text-[13px]">
                    {cost.reason}
                </span>
            </span>
        ) : (
            <span className="min-w-0 flex-1 truncate">{name}</span>
        )}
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
                // Not the one they have to answer now
                not={openQuestion()?.subject}
                onChange={(subject) =>
                    onChange(value.map((old, j) => (j === i ? subject : old)))
                }
            />
        ))}
    </fieldset>
);

/** Rolls for a card which may have no effect; a real die is fine too. */
const CastDie = ({
    works,
    onDone,
}: {
    works: number[];
    onDone: (works: boolean) => void;
}) => {
    const [value, setValue] = useState(0);
    const [real, setReal] = useState(false);
    const rolled = (n: number) => {
        setValue(n);
        onDone(works.includes(n));
    };
    if (!value && real) {
        return <DieInput label="Your die showed" onPick={rolled} />;
    }
    if (!value) {
        return (
            <>
                <p className="text-[15px]">
                    Roll a die first: it works with {works.join(", ")}.
                </p>
                <div className="flex gap-2 [&>button]:flex-1">
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() => setReal(true)}
                    >
                        Enter a real roll
                    </button>
                    <button
                        type="button"
                        className={primaryClass}
                        onClick={() => rolled(rollDie())}
                    >
                        <Dices aria-hidden className="size-5" />
                        Roll
                    </button>
                </div>
            </>
        );
    }
    return (
        <div className="flex items-center gap-3">
            <Die value={value} />
            <p role="status" className="text-[17px] font-bold leading-tight">
                {works.includes(value)
                    ? "It works."
                    : "No effect. Discard the card."}
            </p>
        </div>
    );
};

/** When the hiders began to pay, by card; it runs on in the background. */
const casting = persistentAtom<Record<string, number>>(
    "curseCasting",
    {},
    { encode: JSON.stringify, decode: JSON.parse },
);

const CastWatch = ({
    card,
    minutes,
    label,
    onStop,
}: {
    card: string;
    minutes: number;
    label: string;
    onStop: (seconds: number) => void;
}) => {
    const since = useStore(casting)[card] ?? 0;
    useStore(second);
    const most = minutes * MINUTE;
    const ran = since ? Math.min(most, Date.now() - since) : 0;
    return (
        <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 text-[13px] text-muted-foreground">
                {label}
                <span
                    role="timer"
                    className="block text-2xl font-bold tabular-nums text-foreground"
                >
                    {formatClock(ran)}
                    <span className="ml-1 text-[15px] font-semibold">
                        {since && ran >= most
                            ? "Time is up"
                            : `of ${formatClock(most)}`}
                    </span>
                </span>
            </p>
            <button
                type="button"
                className={actionClass}
                onClick={() => {
                    if (since) onStop(Math.floor(ran / 1000));
                    casting.set({
                        ...casting.get(),
                        [card]: since ? 0 : Date.now(),
                    });
                }}
            >
                {since ? "Stop" : "Start"}
            </button>
        </div>
    );
};

/** With the deck in the app: what is paid from the hand. */
export interface Pay {
    price: Price | null;
    /** The hand without the curse itself. */
    others: string[];
    /** The die said that it has no effect: the card is spent all the same. */
    /** The die decided; without effect the card is lost, however they leave. */
    onRoll: (works: boolean) => void;
    onDud: () => void;
}

export const Compose = ({
    draft,
    onBack,
    onSent,
    hide,
    pay,
}: {
    draft: CurseDraft;
    onBack: () => void;
    /** `paid`: cards of the deck in the app; `id`: of the curse. */
    onSent: (paid: string[], id: string, waits: boolean) => void;
    hide: CustomShown;
    pay?: Pay;
}) => {
    const nameOf = useCardName();
    const [chosen, setChosen] = useState<string[]>([]);
    const found = curseCard(draft.card);
    // What a card says is not up to the hiders, only an own curse is
    const fixed = !!found || !!draft.number;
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
    const spec = specOf(draft.card);
    const size = useStore(sizeNow);
    const [values, setValues] = useState<Record<string, string>>({});
    const [subject, setSubject] = useState<PhotoRef>();
    const [sending, setSending] = useState(false);
    const travel = draft.card === "mediocre-travel-agent";
    const long = draft.card === "long-shot";
    const [passenger, setPassenger] = useState<Player>();
    const [place, setPlace] = useState<Place | null>(null);
    const [problem, setProblem] = useState<string | null>(null);
    const [shot, setShot] = useState<LongShot | null>(null);
    // What it gives away on the seekers' map
    const [info, setInfo] = useState<MapInfo | null>(null);
    const turn = draft.card === "u-turn";
    const [works, setWorks] = useState<boolean | null>(spec.cast ? null : true);
    useStore(second);
    // Questions or transit, either of them counts
    const blocking = activeCurses().find(
        (c) => c.blocks || specOf(c.card).noTransit,
    );
    const me = useStore(hider);
    const alone = useStore(hidesAlone);
    const tooLate = !!found?.notInEndgame && !!runningEndgame(me);
    // Nothing is refused: GPS can be off, and players may agree otherwise
    const warning = [
        tooLate && TOO_LATE,
        drained &&
            !banned.every(Boolean) &&
            "Fewer than 3 questions are chosen.",
        spec.needsGive &&
            !spec.give?.every((f) =>
                f.type === "number"
                    ? Number(values[f.id]) > 0
                    : !!values[f.id]?.trim(),
            ) &&
            `Not filled in: ${spec.give?.map((f) => f.label).join(", ")}.`,
        travel && !place && "No place is chosen.",
        (blocks || spec.noTransit) &&
            blocking &&
            `${blocking.name} blocks ${blocking.blocks ? "questions" : "transit"} already. The rulebook allows only one such curse at a time.`,
    ]
        .filter(Boolean)
        .join(" ");
    const [ran, setRan] = useState(0);
    const since = useStore(casting)[draft.card ?? ""] ?? 0;
    const facts = useCastFacts([draft.card]);
    const all = pay?.price?.count === "hand" && !chosen.length;
    // Drawn once, so that going back and forth is no second try
    const [chance] = useState(() =>
        pay?.price?.random
            ? shuffled(
                  pay.others.filter((c) => canPay(c, pay.price!, size)),
              ).slice(0, 1)
            : null,
    );
    const paid = all
        ? wholePrice(pay!.price!, pay!.others)
        : (chance ?? chosen);
    const owing = !!pay?.price && !isPaid(pay.price, paid, pay.others, size);
    const checked = castCost(draft.card, {
        ...facts,
        works,
        watch: {
            seconds: since ? (Date.now() - since) / 1000 : ran,
            running: !!since,
        },
        values,
        chosen: long ? shot?.lat !== undefined : !!place,
        problem,
    });
    // The app knows the hand, so nobody has to say that they paid
    const cost: CastCost | null =
        checked && pay?.price ? { text: checked.text, status: "met" } : checked;
    const dud = !!pay && works === false;
    const unmet = cost?.status === "unmet";
    const warned = unmet || !!warning;
    const [confirm, setConfirm] = useState<{ after?: number } | null>(null);
    const sent = useRef(false);

    // Most curses cannot be played while a question is on its way
    useStore(asks);
    useStore(replies);
    const waits = useStore(curseNext);
    const openAsk = openQuestion();

    const send = (after?: number) => {
        // A double tap plays it only once
        if (sent.current) return;
        sent.current = true;
        const made: CurseDraft = {
            card: draft.card,
            number: draft.number,
            name,
            task,
            minutes: Number(minutes) > 0 ? Number(minutes) : null,
            blocks,
            failMinutes: Number(failing) > 0 ? Number(failing) : undefined,
            ...(drained && { banned: banned.filter(Boolean) }),
            ...(Object.values(values).some((v) => v.trim()) && { values }),
            ...(subject && { subject }),
            ...(passenger && {
                passenger: {
                    clientId: passenger.clientId,
                    name: passenger.name || "Seeker",
                },
            }),
            ...(place && { place }),
            ...((unmet || warning) && { despite: true as const }),
            info: infoToSend(info, me.spot ?? me.station),
            ...(shot && {
                shot,
                minutes: shot.guessMinutes + shot.freezeMinutes,
            }),
        };
        if (keep) saveOwnCurse({ ...made, name: name.trim() || "Curse" });
        const id =
            after === undefined
                ? play({ ...made, photo })
                : playAfter({ ...made, photo }, after);
        if (ahead && hidden) {
            // The first question after it, for one which guesses each time
            const first = draft.card === "soothsayer" ? `${id}:0` : id;
            setSecret(first, hidden);
        }
        if (since) casting.set({ ...casting.get(), [draft.card!]: 0 });
        onSent(paid, id, after !== undefined);
    };
    /** What costs something or is not allowed asks first. */
    const trySend = (after?: number) =>
        cost || warning ? setConfirm({ after }) : send(after);

    const off = busy || sending || owing;
    // Where the seekers are matters at the moment it is played
    const atOnce = travel || long || turn || !!spec.far;

    return (
        <>
            <CurseHead
                number={found ? draft.number : undefined}
                large={!!found}
                title={
                    found ? (
                        name
                    ) : (
                        <input
                            className={inputClass}
                            aria-label="Name of the curse"
                            placeholder="Name of the curse"
                            maxLength={60}
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                        />
                    )
                }
            >
                <RulesIcon section="curses" />
            </CurseHead>
            {/* In the order of the printed card: the curse, then its cost */}
            {fixed && (
                <>
                    <p className="break-words text-[17px]">{task}</p>
                    {!long && (
                        <CurseFacts
                            blocks={blocks}
                            time={minutes ? `${minutes} min` : "Until done"}
                            bonus={
                                failing
                                    ? `You get ${failing} min if they fail`
                                    : undefined
                            }
                        />
                    )}
                </>
            )}
            {cost && <CostBox cost={cost} />}
            {chance?.length ? (
                <Note>
                    One of your other cards goes. You see which one once the
                    curse is played.
                </Note>
            ) : null}
            {pay?.price && !chance?.length && (
                <CardPick
                    cards={pay.others.filter((c) =>
                        canPay(c, pay.price!, size),
                    )}
                    chosen={chosen}
                    purpose="discard"
                    onChange={setChosen}
                    empty={
                        pay.price.count === "hand"
                            ? undefined
                            : "You have no cards to pay with."
                    }
                />
            )}
            {spec.far && <SeekersFar far={spec.far} />}
            {spec.far && (
                <FarPreview far={spec.far} onChange={setInfo} hide={hide} />
            )}
            {turn && <NextStation onChange={setInfo} hide={hide} />}
            {spec.cast && (
                <CastDie
                    works={spec.cast}
                    onDone={(done) => {
                        setWorks(done);
                        pay?.onRoll(done);
                    }}
                />
            )}
            {spec.castWatch && (
                <CastWatch
                    card={draft.card!}
                    minutes={forSize(spec.castWatch.minutes, size)}
                    label={spec.castWatch.label}
                    onStop={(seconds) => {
                        setRan(seconds);
                        const { value } = spec.castWatch!;
                        if (value) {
                            setValues({ ...values, [value]: String(seconds) });
                        }
                    }}
                />
            )}
            {travel && (
                <VacationPicker
                    onChange={(to, gives, against) => {
                        setPlace(to);
                        setInfo(gives);
                        setProblem(against);
                    }}
                    hide={hide}
                />
            )}
            {long && <LongShotCast onChange={setShot} hide={hide} />}
            {draft.card === PASSENGER && (
                <PassengerCast
                    value={passenger?.clientId ?? ""}
                    onChange={setPassenger}
                />
            )}
            {spec.give && (
                <HandOverFields
                    fields={spec.give}
                    values={values}
                    onChange={setValues}
                />
            )}
            {tooLate && <Note>{TOO_LATE}</Note>}
            {!fixed && (
                <>
                    <textarea
                        className={cn(inputClass, "py-2")}
                        aria-label="What the seekers must do"
                        placeholder="What the seekers must do"
                        rows={3}
                        maxLength={300}
                        value={task}
                        onChange={(e) => setTask(e.target.value)}
                    />
                    <div className={"flex items-center gap-3"}>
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
                </>
            )}
            {!fixed && (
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
            {!fixed && (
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
            {spec.subject && (
                <ProofPicker
                    label={spec.subject}
                    onPhoto={setSubject}
                    onBusy={setSending}
                />
            )}
            {!pay && <ProofPicker onPhoto={setPhoto} onBusy={setBusy} />}
            {spec.needsSubject && !subject && (
                <Note>
                    The seekers need the {spec.subject!.toLowerCase()}. You can
                    also add it after sending.
                </Note>
            )}
            <FinePrint card={draft.card} />
            {openAsk && atOnce && (
                <Note>
                    Better answer the question first: this one needs to know
                    where the seekers are when it is played.
                </Note>
            )}
            {openAsk && waits && (
                <Note>It takes the place of {waits.curse.name}.</Note>
            )}
            {!tooLate && warning && <Note>{warning}</Note>}
            <div className="flex gap-2 [&>button]:min-w-0 [&>button]:flex-1 [&>button]:px-2">
                {!dud && (
                    <button
                        type="button"
                        className={actionClass}
                        onClick={onBack}
                    >
                        Back
                    </button>
                )}
                {dud && (
                    <button
                        type="button"
                        className={primaryClass}
                        onClick={pay.onDud}
                    >
                        Discard it
                    </button>
                )}
                <button
                    type="button"
                    hidden={dud}
                    className={cn(
                        openAsk && !atOnce ? actionClass : curseClass,
                        warned && warnedClass,
                    )}
                    disabled={off}
                    onClick={() => trySend()}
                >
                    {warned && (
                        <TriangleAlert
                            aria-hidden
                            className="size-4 shrink-0"
                        />
                    )}
                    {!warned && !openAsk && !alone && (
                        <Send aria-hidden className="size-4 shrink-0" />
                    )}
                    {openAsk
                        ? warned
                            ? "Play now anyway…"
                            : "Play now"
                        : warned
                          ? alone
                              ? "Play anyway…"
                              : "Send anyway…"
                          : alone
                            ? "Play it"
                            : photo || subject || atOnce || pay
                              ? "Send"
                              : "Send without photo"}
                </button>
                {openAsk && !atOnce && !dud && (
                    <button
                        type="button"
                        className={cn(curseClass, warned && warnedClass)}
                        disabled={off}
                        onClick={() => trySend(openAsk.key)}
                    >
                        After the answer
                    </button>
                )}
            </div>
            {confirm && (cost || warning) && (
                <CastConfirm
                    cost={cost}
                    warning={warning}
                    paying={pay?.price ? paid.map(nameOf) : undefined}
                    disabled={off}
                    onBack={() => setConfirm(null)}
                    onSend={() => send(confirm.after)}
                />
            )}
        </>
    );
};

const TOO_LATE = "Not allowed in the endgame.";

const Group = ({ title }: { title: string }) => (
    <li className="pt-2 font-show text-[12px] text-muted-foreground">
        {title}
    </li>
);

export const PlayCurse = ({ onClose }: { onClose: () => void }) => {
    const [query, setQuery] = useState("");
    const [draft, setDraft] = useState<CurseDraft | null>(null);
    const [away, setAway] = useState(false);
    const picking = !!useStore(mapPick).pick;
    // Also when the tap on the map is cancelled there
    useEffect(() => {
        if (!picking) setAway(false);
    }, [picking]);
    const own = useStore(ownCurses);
    const { cardsOff = [] } = useStore(houseRules);
    const deck = (useStore(curseDeck)?.cards ?? []).filter(
        (c) => !c.card || !(cardsOff.includes(c.card) || isElsewhere(c.card)),
    );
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
    // Only of the cards which can be on the list, not again for each letter
    const ids = [...deck.map((c) => c.card), ...choice.map((c) => c.id)];
    const facts = useCastFacts(ids);
    const costs = useMemo(
        () => new Map(ids.map((id) => [id, castCost(id, facts)])),
        [facts, ids.join()],
    );
    const sets = [
        {
            title: CURSE_TITLES.area,
            list: found.filter((c) => c.set === "area"),
        },
        {
            title: CURSE_TITLES.expert,
            list: found.filter((c) => c.set === "expert"),
        },
        {
            title: CURSE_TITLES.base,
            list: found.filter((c) => c.set === "base"),
        },
        {
            title: CURSE_TITLES.expansion,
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
        <Sheet label="Play a curse" onDismiss={onClose} away={away}>
            {draft ? (
                <Compose
                    draft={draft}
                    onBack={() => setDraft(null)}
                    onSent={onClose}
                    hide={setAway}
                />
            ) : (
                <>
                    <CurseHead title="Play a curse">
                        <RulesIcon section="curses" />
                        <button
                            type="button"
                            aria-label="Close"
                            className={iconClass}
                            onClick={onClose}
                        >
                            <X aria-hidden className="size-5" />
                        </button>
                    </CurseHead>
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
                        {numbered.length > 0 && (
                            <Group title="Your numbered cards" />
                        )}
                        {numbered.map((c) => (
                            <li key={c.number} className="flex">
                                <Row
                                    number={c.number}
                                    name={c.name}
                                    blocks={deckDraft(c, size).blocks}
                                    cost={costs.get(c.card)}
                                    onPick={() => setDraft(deckDraft(c, size))}
                                />
                            </li>
                        ))}
                        {mine.length > 0 && <Group title="Your own" />}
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
                                                  cost={costs.get(c.id)}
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
