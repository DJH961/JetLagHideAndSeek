/** The toast for something that happened in the room, about one question. */
import { useStore } from "@nanostores/react";

import { Disc } from "@/components/cards/Disc";
import {
    Ban,
    Camera,
    CircleSlash,
    Dices,
    type LucideIcon,
    Send,
    Timer,
} from "@/components/icons";
import { usePhoto } from "@/components/photo/Pictures";
import { askSign } from "@/lib/askSign";
import { type Draw, draws } from "@/lib/game/draw";
import { gameClock, gameNow, replyOf, second } from "@/lib/game/ledger";
import {
    type Ask,
    deadlineOf,
    formatClock,
    isRevealed,
    type PhotoRef,
    type Reply,
    timeLeft,
} from "@/lib/game/model";
import { hider } from "@/lib/hider";
import type { PinColor } from "@/lib/questionStyle";
import type { GameEvent } from "@/lib/share/gameEvents";
import { stageOf } from "@/lib/share/gameRoom";
import { answerText, questionTitle } from "@/lib/share/send";
import type { Question } from "@/maps/schema";

import { IconTile } from "./Line";
import { type NoticeLook, showNotice } from "./NoticeToast";
import { KindTile } from "./Plates";
import { drawSeen } from "./RandomDraw";

/** For news which needs nothing done. */
export const BRIEF_MS = 4000;

/** Time for the draw to come in; its reel is shown before the banner. */
const DRAW_WAIT_MS = 1200;

/** The sign of what was played, dark on its plate. */
const PlayedTile = ({ Icon }: { Icon: LucideIcon }) => (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-[5px] bg-[#14202b] text-white">
        <Icon className="size-6" />
    </span>
);

const AskTile = ({ ask }: { ask: Pick<Ask, "type" | "subject" | "label"> }) => {
    const { kind, Icon } = askSign(ask);
    return <KindTile kind={kind} Icon={Icon} />;
};

/** The question a randomize gave, once the reel has told it. */
const NewQuestion = ({ askKey, old }: { askKey: number; old: string }) => {
    const draw: Draw | undefined = useStore(draws).get(askKey);
    const seen = useStore(drawSeen);
    if (!draw || !seen(draw)) return <>Instead of: {old}</>;
    const option = draw.options[draw.index];
    const { kind, Icon } = askSign(option);
    return (
        <span className="flex items-center gap-1.5">
            <KindTile
                kind={kind}
                Icon={Icon}
                className="size-6 rounded-[3px] [&>svg]:size-4"
            />
            <span className="line-clamp-2 min-w-0">Now: {option.label}</span>
        </span>
    );
};

const Thumb = ({ photo }: { photo: PhotoRef | undefined }) => {
    const url = usePhoto(photo);
    return url ? (
        <img src={url} alt="" className="size-10 rounded-[5px] object-cover" />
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
    const tile = ask ? (
        <AskTile ask={ask} />
    ) : (
        <Camera className="size-6 shrink-0" />
    );
    const hiding = hider.get().enabled;
    const look = (): Omit<NoticeLook, "sentence"> => {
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
                plate: "ask",
                lead: (
                    <>
                        {disc}
                        {tile}
                    </>
                ),
                title: "New question",
                detail: label,
            };
        }
        if (reply?.outcome === "veto") {
            return {
                plate: "veto",
                lead: (
                    <>
                        {disc}
                        <PlayedTile Icon={Ban} />
                    </>
                ),
                title: "Veto",
                detail: (
                    <>
                        <s className="line-clamp-1">{label}</s>
                        <span className="block font-semibold">
                            {hiding
                                ? "You do not answer"
                                : "The hiders do not answer"}
                        </span>
                    </>
                ),
            };
        }
        if (reply?.outcome === "randomize") {
            return {
                plate: "random",
                lead: (
                    <>
                        {disc}
                        <PlayedTile Icon={Dices} />
                    </>
                ),
                title: "Randomized",
                detail: <NewQuestion askKey={reply.key} old={label} />,
            };
        }
        if (reply?.outcome === "cannot") {
            return {
                plate: "answer",
                lead: (
                    <>
                        {disc}
                        <PlayedTile Icon={CircleSlash} />
                    </>
                ),
                title: "No answer",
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
            plate: "answer",
            lead: (
                <>
                    {disc}
                    {question ? tile : <Thumb photo={photos?.[0]} />}
                </>
            ),
            title: answer ?? reply?.label ?? (question ? "Answered" : "Photo"),
            detail: label,
        };
    };
    const show = () =>
        showNotice(
            { ...look(), sentence, onOpen },
            { toastId, autoClose: 8000 },
        );
    if (type === "answered" && reply?.outcome === "randomize") {
        // Unless it was taken back by then
        setTimeout(() => {
            if (replyOf(reply.key)?.at === reply.at) show();
        }, DRAW_WAIT_MS);
    } else show();
};
