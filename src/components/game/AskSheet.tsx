/** Shown when a question cannot be asked yet: let it wait, or object. */
import { useStore } from "@nanostores/react";
import { atom } from "nanostores";
import { useState } from "react";

import { startsTravel, startTravel } from "@/components/cards/travel";
import { noticeToast } from "@/components/game/NoticeToast";
import {
    actionClass,
    boxClass,
    checkClass,
    primaryClass,
} from "@/components/hider/styles";
import { Send } from "@/components/icons";
import { Note, Sheet } from "@/components/share/parts";
import { questions } from "@/lib/context";
import { reasonText } from "@/lib/game/catalog";
import { closedAsk, inClosedCircle } from "@/lib/game/cursePlace";
import {
    ask,
    blockedNow,
    gameClock,
    gameNow,
    houseRules,
    queue,
    queueWaitsUntil,
    second,
    sizeNow,
    waiting as waitingList,
} from "@/lib/game/ledger";
import { type Blocked, formatClock, type Queue } from "@/lib/game/model";
import { checkPin, notThere } from "@/lib/game/pinCheck";
import { previewBlock, reportBlock } from "@/lib/game/requests";
import { stopForRest } from "@/lib/game/resting";
import { answerMinutes, MINUTE } from "@/lib/game/rules";
import { numbers } from "@/lib/numbering";
import { room } from "@/lib/share/roomSession";
import { questionTitle } from "@/lib/share/send";
import { cn } from "@/lib/utils";

import { Minutes } from "./ProposePenalty";

/** The question somebody tried to ask, and whether they object already. */
const wanted = atom<{ question: Queue; report: boolean } | null>(null);

/** Asks, or lets it wait; of a thermometer draft only the start goes out. */
export const put = (question: Queue) => {
    notThere(question.key);
    return !question.photo &&
        startsTravel(question.key) &&
        !blockedNow(undefined, question.key) &&
        queueWaitsUntil() === null
        ? startTravel(question.key)
        : ask(question);
};

/** Asks at once, or says why not and what can be done about it. */
export const askOrExplain = (question: Queue, anyway = false) => {
    if (stopForRest()) return;
    // A curse closes circles for asking; the seekers know if they are out
    if (!anyway && inClosedCircle(question)) return closedAsk.set(question);
    if (question.photo) return explainOrPut(question);
    // Of a thermometer on its way only the start goes out now
    void checkPin(question.key, () => explainOrPut(question), {
        start: startsTravel(question.key),
        later: true,
    });
};

const explainOrPut = (question: Queue) => {
    const blocked = blockedNow(undefined, question.key);
    const held = !blocked && queueWaitsUntil() !== null;
    if (held || (blocked && blocked.why !== "found")) {
        wanted.set({ question, report: false });
    } else put(question);
};

/** Opens the objection for a question that waits already. */
export const objectToBlock = (question: Queue) =>
    wanted.set({ question, report: true });

type Why = Exclude<Blocked["why"], "found">;

const CLAIM: Record<Why, string> = {
    hold: "The curse is already lifted",
    hiding: "The hiding time is already over",
    paused: "The game already goes on",
    waiting: "The hiders already gave the answer",
};

const EFFECT: Record<Why, string> = {
    hold: "The curse ends in the app and your question goes out.",
    hiding: "The hiding time ends in the app and your question goes out.",
    paused: "The game resumes in the app and your question goes out.",
    waiting: "Your question still waits until the answer is entered.",
};

const labelOf = ({ key, photo }: Queue) => {
    if (photo) return photo.label;
    const question = questions.get().find((q) => q.key === key);
    return question ? questionTitle(question) : "Your question";
};

const Report = ({
    question,
    blocked,
    onClose,
}: {
    question: Queue;
    blocked: Blocked & { why: Why };
    onClose: () => void;
}) => {
    const clock = useStore(gameClock);
    const inRoom = !!useStore(room);
    const size = useStore(sizeNow);
    const [ago, setAgo] = useState(5);
    const [lost, setLost] = useState<"time" | "answer">("answer");
    const rules = useStore(houseRules);
    const { why } = blocked;
    const type =
        question.photo === undefined
            ? questions.get().find((q) => q.key === question.key)?.id
            : "photo";
    if (!type) return null;
    const minutes = answerMinutes(type, size, rules);
    const report = (chosen: "time" | "answer") => ({
        why,
        since: Math.round(gameNow() - ago * MINUTE),
        lost: chosen,
        key: question.key,
        minutes,
        ...(blocked.why === "waiting" && { open: blocked.key }),
    });
    const { shorter, before, off } = previewBlock(report("answer"));
    const left = Math.max(1, minutes - before);

    return (
        <>
            <h2 className="text-[17px] font-semibold">{CLAIM[why]}</h2>
            <Minutes
                label="How many minutes ago?"
                value={ago}
                onChange={setAgo}
            />
            <fieldset>
                <legend className="text-[13px]">
                    What makes up for the lost time?
                </legend>
                <label className={checkClass}>
                    <input
                        type="radio"
                        name="lost-time"
                        className={boxClass}
                        checked={lost === "answer"}
                        onChange={() => setLost("answer")}
                    />
                    <span>
                        Less time to answer: {left - shorter} instead of {left}{" "}
                        min
                        {clock &&
                            off > 0 &&
                            `. 1 min always stays, so ${off} min come off their hiding time`}
                    </span>
                </label>
                {clock && (
                    <label className={checkClass}>
                        <input
                            type="radio"
                            name="lost-time"
                            className={boxClass}
                            checked={lost === "time"}
                            onChange={() => setLost("time")}
                        />
                        {previewBlock(report("time")).off} min off their hiding
                        time
                    </label>
                )}
            </fieldset>
            <Note>
                {inRoom && "The hiders have to agree. "}
                {EFFECT[why]}
                {inRoom && " Time until they agree counts too."}
            </Note>
            <button
                type="button"
                className={primaryClass}
                disabled={ago === 0}
                onClick={() => {
                    // Waits in line, so that it goes out once they agree
                    if (queue.get()?.key !== question.key) put(question);
                    reportBlock(report(lost));
                    if (inRoom) {
                        noticeToast(Send, "Sent", { detail: "to the hiders" });
                    }
                    onClose();
                }}
            >
                {inRoom ? "Ask the hiders" : "Put it right"}
            </button>
            <button type="button" className={actionClass} onClick={onClose}>
                Cancel
            </button>
        </>
    );
};

export const AskSheet = () => {
    const open = useStore(wanted);
    const waiting = useStore(waitingList);
    const now = useStore(second) || gameNow();
    const $numbers = useStore(numbers);
    if (!open) return null;
    const { question, report } = open;
    const close = () => wanted.set(null);
    const blocked = blockedNow(now);
    if (blocked?.why === "found") return null;
    const number =
        blocked?.why === "waiting" ? ($numbers.get(blocked.key) ?? 0) : 0;
    const label = labelOf(question);
    // The minute after a queued question: this one would wait in its place
    const held = blocked ? null : queueWaitsUntil(now);
    const later = !!blocked || held !== null;
    // The line above says until when it is not possible
    const when =
        held === null
            ? "asked automatically then"
            : `goes out in ${formatClock(held - now)}`;

    return (
        <Sheet label="Not possible yet" onDismiss={close}>
            {report && blocked ? (
                <Report
                    question={question}
                    blocked={blocked as Blocked & { why: Why }}
                    onClose={close}
                />
            ) : (
                <>
                    <h2 className="text-[17px] font-semibold">
                        {later ? "You cannot ask this yet" : "You can ask now"}
                    </h2>
                    {blocked && (
                        <p className="text-[15px] tabular-nums">
                            {reasonText(blocked, now, number)}.
                        </p>
                    )}
                    <p className="text-[15px]">
                        {later ? "Queue " : ""}
                        <b>{label}</b>
                        {later &&
                            `: ${when}. Keep the app open on one seeker's phone.`}
                    </p>
                    {later && waiting[0] && waiting[0].key !== question.key && (
                        <Note>
                            It joins the line behind {labelOf(waiting[0])}.
                        </Note>
                    )}
                    <div className="flex gap-2">
                        {blocked && (
                            <button
                                type="button"
                                className={cn(actionClass, "flex-1")}
                                onClick={() =>
                                    wanted.set({ question, report: true })
                                }
                            >
                                Problem?
                            </button>
                        )}
                        <button
                            type="button"
                            className={cn(primaryClass, "flex-1")}
                            onClick={() => {
                                put(question);
                                close();
                            }}
                        >
                            {!later && (
                                <Send aria-hidden className="size-4 shrink-0" />
                            )}
                            {later ? "Queue it" : "Send to hiders"}
                        </button>
                    </div>
                </>
            )}
        </Sheet>
    );
};
