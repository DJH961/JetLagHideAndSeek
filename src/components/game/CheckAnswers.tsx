import { useStore } from "@nanostores/react";
import { useEffect, useRef, useState } from "react";

import {
    actionClass,
    boxClass,
    checkClass,
    inputClass,
    pairedClass,
    primaryClass,
} from "@/components/hider/styles";
import { CircleCheck, CircleHelp, TriangleAlert } from "@/components/icons";
import { Note, Rows } from "@/components/share/parts";
import { panel, showQuestion } from "@/lib/appearance";
import { questions } from "@/lib/context";
import {
    checkable,
    type CheckItem,
    checkRequest,
    checkResult,
    checkSummary,
    isPending,
    preselected,
    requestCheck,
    reviewAnswer,
    seenAnswers,
    sendCheck,
} from "@/lib/game/check";
import { replies } from "@/lib/game/ledger";
import { needsYou, seeCheck } from "@/lib/game/needsYou";
import { hider, hidesLocation } from "@/lib/hider";
import { numbers } from "@/lib/numbering";
import { panelPages } from "@/lib/panelPages";
import { players } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { answerText, questionTitle } from "@/lib/share/send";
import { cn } from "@/lib/utils";

import { ProposePenalty } from "./ProposePenalty";

const ICONS = { right: CircleCheck, wrong: TriangleAlert, unknown: CircleHelp };

/** The outcome at a glance. */
const Result = ({ wrong, unsure }: { wrong: number; unsure: number }) => {
    const Icon = wrong ? TriangleAlert : unsure ? CircleHelp : CircleCheck;
    return (
        <div role="status" className="flex items-center gap-3">
            <Icon
                aria-hidden
                strokeWidth={2.25}
                className={cn(
                    "size-16 shrink-0",
                    wrong ? "text-destructive" : !unsure && "text-green-600",
                )}
            />
            <p className="min-w-0 text-2xl font-bold leading-tight">
                {wrong
                    ? `${wrong} wrong`
                    : unsure
                      ? `${unsure} cannot be checked`
                      : "All answers fit"}
            </p>
        </div>
    );
};

const ReviewRow = ({
    item,
    pick,
    onPick,
}: {
    item: CheckItem;
    pick: string | undefined;
    onPick: (answerId: string | undefined) => void;
}) => {
    const [byHand, setByHand] = useState(false);
    const Icon = ICONS[item.verdict];
    const others = item.choices.filter((c) => c.id !== item.standingId);

    return (
        <li className="flex flex-col gap-1 py-3">
            <p className="text-[15px] font-semibold">
                {item.number}. {item.title}
            </p>
            <p className="flex items-start gap-2 text-[15px]">
                <Icon className="mt-0.5 size-5 shrink-0" aria-hidden />
                <span>
                    {item.standing}
                    {item.verdict === "right" && ". Right"}
                    {item.truth && `. Wrong, it is ${item.truth.label}`}
                </span>
            </p>
            {item.note && <Note>{item.note}</Note>}
            {item.changed && (
                <Note>The question was changed after it was answered.</Note>
            )}
            {item.truth && !byHand && (
                <label className={checkClass}>
                    <input
                        type="checkbox"
                        className={boxClass}
                        checked={pick !== undefined}
                        onChange={(e) =>
                            onPick(
                                e.target.checked
                                    ? item.truth!.answerId
                                    : undefined,
                            )
                        }
                    />
                    Correct it to {item.truth.label}
                </label>
            )}
            {byHand ? (
                <select
                    aria-label={`Answer to question ${item.number}`}
                    className={inputClass}
                    value={pick ?? ""}
                    onChange={(e) => onPick(e.target.value || undefined)}
                >
                    <option value="">Keep {item.standing}</option>
                    {others.map((c) => (
                        <option key={c.id} value={c.id}>
                            Change to {c.label}
                        </option>
                    ))}
                </select>
            ) : (
                others.length > 0 && (
                    <button
                        type="button"
                        className="min-h-11 self-start text-[13px] underline"
                        onClick={() => setByHand(true)}
                    >
                        Change by hand
                    </button>
                )
            )}
        </li>
    );
};

/** Works the answers out again and sends only after the hider has looked. */
const HiderCheck = ({ pending }: { pending: boolean }) => {
    const $questions = useStore(questions);
    const $replies = useStore(replies);
    const [which, setWhich] = useState("all");
    const [items, setItems] = useState<CheckItem[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [picks, setPicks] = useState<Record<number, string>>({});
    const running = useRef<AbortController | null>(null);
    useEffect(() => () => running.current?.abort(), []);

    const list = checkable($questions, $replies);
    const $numbers = useStore(numbers);
    const number = (key: number) => $numbers.get(key) ?? 0;

    const cancel = () => {
        running.current?.abort();
        setBusy(false);
        setItems(null);
    };

    const start = async (all: boolean) => {
        const controller = new AbortController();
        running.current = controller;
        setBusy(true);
        const wanted =
            all || which === "all"
                ? list
                : list.filter((q) => String(q.key) === which);
        try {
            const found: CheckItem[] = [];
            // One after another, so that they share what the first one loads
            for (const question of wanted) {
                found.push(
                    await reviewAnswer(
                        question,
                        number(question.key),
                        hider.get(),
                        controller.signal,
                    ),
                );
            }
            setPicks(preselected(found));
            setItems(found);
        } catch (error) {
            if (!controller.signal.aborted) console.log(error);
        }
        if (!controller.signal.aborted) setBusy(false);
    };

    if (busy) {
        return (
            <>
                <p role="status" className="text-[15px]">
                    Working out your answers…
                </p>
                <button type="button" className={actionClass} onClick={cancel}>
                    Cancel
                </button>
            </>
        );
    }

    if (items) {
        const wrong = items.filter((x) => x.verdict === "wrong");
        return (
            <>
                <Result
                    wrong={wrong.length}
                    unsure={items.filter((x) => x.verdict === "unknown").length}
                />
                <Note>
                    Only you see this. The seekers learn only which answers you
                    correct.
                </Note>
                <Rows>
                    {[
                        ...wrong,
                        ...items.filter((x) => x.verdict !== "wrong"),
                    ].map((item) => (
                        <ReviewRow
                            key={item.key}
                            item={item}
                            pick={picks[item.key]}
                            onPick={(answerId) =>
                                setPicks((old) => {
                                    const next = { ...old };
                                    if (answerId === undefined) {
                                        delete next[item.key];
                                    } else next[item.key] = answerId;
                                    return next;
                                })
                            }
                        />
                    ))}
                </Rows>
                <button
                    type="button"
                    className={primaryClass}
                    onClick={() => {
                        sendCheck(items, picks);
                        setItems(null);
                    }}
                >
                    Send the check
                </button>
                <button type="button" className={actionClass} onClick={cancel}>
                    Cancel
                </button>
            </>
        );
    }

    if (list.length === 0) return null;

    return (
        <>
            {pending && (
                <p className="text-[15px] font-semibold">
                    The seekers ask you to check all answers.
                </p>
            )}
            {!pending && list.length > 1 && (
                <select
                    aria-label="Which answers to check"
                    className={inputClass}
                    value={which}
                    onChange={(e) => setWhich(e.target.value)}
                >
                    <option value="all">All {list.length} answers</option>
                    {list.map((q) => (
                        <option key={q.key} value={String(q.key)}>
                            Question {number(q.key)}: {questionTitle(q)}
                        </option>
                    ))}
                </select>
            )}
            <button
                type="button"
                className={pending ? primaryClass : actionClass}
                onClick={() => void start(pending)}
            >
                Check my answers
            </button>
        </>
    );
};

const Corrected = () => {
    const $questions = useStore(questions);
    const $numbers = useStore(numbers);
    const result = useStore(checkResult);
    const seen = useStore(seenAnswers);
    const corrected = (result?.answers ?? []).filter(
        (a) => a.status === "corrected",
    );

    return (
        <Rows>
            {corrected.map(({ key }) => {
                const question = $questions.find((q) => q.key === key);
                if (!question) return null;
                const was = seen[key]?.was;
                return (
                    <li key={key} className={`${pairedClass} py-3`}>
                        <p className="text-[17px] font-bold">
                            {$numbers.get(key)}. {answerText(question)}
                            {was ? `, was ${was}` : " (corrected)"}
                        </p>
                        <Note>{questionTitle(question)}</Note>
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => showQuestion(key, "map")}
                        >
                            Show on map
                        </button>
                        <ProposePenalty askKey={key} reason="Wrong answer" />
                    </li>
                );
            })}
        </Rows>
    );
};

/** Seekers and hiders check together that every answer is right. */
export const CheckAnswers = () => {
    const $hider = useStore(hider);
    const hidden = useStore(hidesLocation);
    const $room = useStore(room);
    const $players = useStore(players);
    const $questions = useStore(questions);
    const $replies = useStore(replies);
    const request = useStore(checkRequest);
    const result = useStore(checkResult);
    const total = checkable($questions, $replies).length;
    const pending = isPending(request, result);

    const news = useStore(needsYou).corrected > 0;
    const shown = useStore(panel) === "share";
    const page = useStore(panelPages).share?.at(-1);
    useEffect(() => {
        if (news && shown && page === "check") seeCheck();
    }, [news, shown, page]);

    // Without a room a seeker has nobody to ask
    if (total === 0 || (!$room && !$hider.enabled)) {
        return (
            <div className="px-4">
                <Note>
                    {total === 0
                        ? "Once questions are answered, both sides can check here that every answer is right."
                        : "In a room the hiders can check here that every answer is right."}
                </Note>
            </div>
        );
    }

    return (
        <div className={cn(pairedClass, "px-4 py-1")}>
            {result && !$hider.enabled && !pending && (
                <Result
                    wrong={
                        result.answers.filter((a) => a.status === "corrected")
                            .length
                    }
                    unsure={0}
                />
            )}
            {result && (
                <p role="status" className="text-[15px] tabular-nums">
                    {checkSummary(result, total)}
                </p>
            )}
            {hidden ? (
                <Note>
                    Your location is hidden. Show it in the Hideout tab to
                    check.
                </Note>
            ) : $hider.enabled ? (
                <HiderCheck pending={pending} />
            ) : (
                <>
                    <Corrected />
                    {!result && !pending && (
                        <Note>
                            The hiders&apos; phone works every answer out again.
                            You learn only what they correct.
                        </Note>
                    )}
                    {pending && (
                        <Note>Asked. Waiting for the hiders to check.</Note>
                    )}
                    <button
                        type="button"
                        className={actionClass}
                        onClick={() =>
                            requestCheck(
                                $players.find((p) => p.isMe)?.name ?? "",
                            )
                        }
                    >
                        {pending ? "Ask again" : "Check all answers"}
                    </button>
                </>
            )}
        </div>
    );
};
