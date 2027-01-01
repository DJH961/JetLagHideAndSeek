/** On top of the Game tab: what waits for this player. */
import { useStore } from "@nanostores/react";

import { actionClass, primaryClass } from "@/components/hider/styles";
import {
    Check,
    ClipboardCheck,
    GitCompare,
    MapPinOff,
    MessageCircleQuestion,
    Scale,
} from "@/components/icons";
import { NeedsYou, Pair } from "@/components/tabs/parts";
import { mySide } from "@/lib/game/clock";
import { asks, gameNow } from "@/lib/game/ledger";
import type { Penalty, Request } from "@/lib/game/model";
import { needsYou } from "@/lib/game/needsYou";
import { agreeRequest, declineRequest } from "@/lib/game/requests";
import { hider } from "@/lib/hider";
import { openPage } from "@/lib/panelPages";

import { AnswerButtons } from "./ProposePenalty";
import { useQuestion } from "./Requests";

const TimeRequest = ({ penalty }: { penalty: Penalty }) => {
    const label = useStore(asks).find((a) => a.key === penalty.askKey)?.label;
    const others =
        mySide(useStore(hider).enabled) === "hiders" ? "seekers" : "hiders";
    return (
        <NeedsYou
            icon={Scale}
            title={
                penalty.minutes < 0
                    ? `Give the hiders ${-penalty.minutes} min?`
                    : `Take ${penalty.minutes} min off?`
            }
            text={`The ${others} ask: ${penalty.reason}${label ? `, ${label}` : ""}`}
        >
            <Pair>
                <AnswerButtons penalty={penalty} />
            </Pair>
        </NeedsYou>
    );
};

const Asked = ({ request }: { request: Request }) => {
    const question = useQuestion(request, gameNow());
    return (
        <NeedsYou
            icon={MessageCircleQuestion}
            title={question!.title}
            text={question!.detail}
        >
            <Pair>
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => declineRequest(request.id)}
                >
                    Decline
                </button>
                <button
                    type="button"
                    className={primaryClass}
                    onClick={() => agreeRequest(request.id)}
                >
                    <Check aria-hidden className="size-4 shrink-0" />
                    Agree
                </button>
            </Pair>
        </NeedsYou>
    );
};

const Go = ({ text, page }: { text: string; page: string }) => (
    <button
        type="button"
        className={primaryClass}
        onClick={() => openPage("share", page)}
    >
        {text}
    </button>
);

export const NeedsYouList = () => {
    const { penalties, requests, check, corrected, blocked } =
        useStore(needsYou);
    return (
        <>
            {requests.map((r) => (
                <Asked key={r.id} request={r} />
            ))}
            {penalties.map((p) => (
                <TimeRequest key={p.id} penalty={p} />
            ))}
            {check && (
                <NeedsYou
                    icon={ClipboardCheck}
                    title="Check all your answers"
                    text="The seekers ask you to"
                    action={<Go text="Check" page="check" />}
                />
            )}
            {corrected > 0 && (
                <NeedsYou
                    icon={GitCompare}
                    title={
                        corrected === 1
                            ? "1 answer was corrected"
                            : `${corrected} answers were corrected`
                    }
                    text="By the hiders"
                    action={<Go text="Show" page="check" />}
                />
            )}
            {blocked && (
                <NeedsYou
                    icon={MapPinOff}
                    title="Your location is blocked"
                    text="The browser blocks it for this site"
                    action={<Go text="How to fix" page="players" />}
                />
            )}
        </>
    );
};
