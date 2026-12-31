/** The toast for something that happened in the room, about one question. */
import { useStore } from "@nanostores/react";

import { Disc } from "@/components/cards/Disc";
import {
    Ban,
    Camera,
    CircleSlash,
    Send,
    Shuffle,
    Timer,
} from "@/components/icons";
import { usePhoto } from "@/components/photo/Pictures";
import { TypeIcon } from "@/components/TypeIcon";
import { gameClock, gameNow, second } from "@/lib/game/ledger";
import {
    type Ask,
    deadlineOf,
    formatClock,
    isRevealed,
    type PhotoRef,
    type Reply,
    timeLeft,
} from "@/lib/game/model";
import type { PinColor } from "@/lib/questionStyle";
import type { GameEvent } from "@/lib/share/gameEvents";
import { stageOf } from "@/lib/share/gameRoom";
import { answerText, questionTitle } from "@/lib/share/send";
import type { Question } from "@/maps/schema";

import { IconTile } from "./Line";
import { showNotice } from "./NoticeToast";

/** For news which needs nothing done. */
export const BRIEF_MS = 4000;

const OUTCOMES = {
    veto: { Icon: Ban, title: "Vetoed" },
    randomize: { Icon: Shuffle, title: "Randomized" },
    cannot: { Icon: CircleSlash, title: "No answer" },
};

const Thumb = ({ photo }: { photo: PhotoRef | undefined }) => {
    const url = usePhoto(photo);
    return url ? (
        <img src={url} alt="" className="size-10 rounded-lg object-cover" />
    ) : (
        <Camera className="size-6 shrink-0" />
    );
};

const TimeLeft = ({ ask }: { ask: Ask }) => {
    useStore(second);
    const clock = useStore(gameClock);
    const left = timeLeft(deadlineOf(ask, clock), gameNow(), clock);
    if (!Number.isFinite(left)) return <>Paused</>;
    return <>{formatClock(Math.max(0, left))} left</>;
};

export const showGameToast = (
    type: GameEvent["type"],
    {
        question,
        label: named,
        ask,
        reply,
        number,
        sentence,
        onOpen,
        toastId,
    }: {
        /** None for photo questions. */
        question: Question | null | undefined;
        /** The question with its place. */
        label?: string;
        ask: Ask | undefined;
        reply: Reply | undefined;
        number: number;
        sentence: string;
        onOpen: () => void;
        toastId: string;
    },
) => {
    const label =
        named ?? (question ? questionTitle(question) : (ask?.label ?? ""));
    const color = (question?.data as { color?: PinColor } | undefined)?.color;
    const disc = <Disc number={number} color={color} />;
    const kind = question ? (
        <TypeIcon type={question.id} className="size-5" />
    ) : (
        <Camera className="size-5 shrink-0" />
    );
    const look = () => {
        if (type === "minute") {
            return {
                lead: <IconTile Icon={Timer} tone="ask" />,
                title: ask ? <TimeLeft ask={ask} /> : "1 minute left",
                detail: number ? `To answer question ${number}` : label,
            };
        }
        if (type === "queued") {
            return {
                lead: <IconTile Icon={Send} />,
                title: "Sent",
                detail: label,
            };
        }
        if (type === "submitted") {
            return {
                lead: (
                    <>
                        {disc}
                        {kind}
                    </>
                ),
                title: "New question",
                detail: label,
            };
        }
        if (reply && reply.outcome !== "answered") {
            const { Icon, title } = OUTCOMES[reply.outcome];
            return {
                lead: (
                    <>
                        {disc}
                        <Icon className="size-5 shrink-0" />
                    </>
                ),
                title,
                detail: label,
            };
        }
        const answer =
            question && stageOf(question) === "answered"
                ? answerText(question)
                : null;
        // Nothing of a held back reply before its time
        const photos = isRevealed(reply, gameNow()) ? reply?.photos : undefined;
        return {
            lead: (
                <>
                    {disc}
                    {question ? kind : <Thumb photo={photos?.[0]} />}
                </>
            ),
            title: answer ?? reply?.label ?? (question ? "Answered" : "Photo"),
            detail: label,
        };
    };
    const brief = type === "answered" && reply?.outcome === "randomize";
    showNotice(
        { ...look(), sentence, onOpen },
        { toastId, autoClose: brief ? BRIEF_MS : 8000 },
    );
};
