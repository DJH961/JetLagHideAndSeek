import { useStore } from "@nanostores/react";
import { MapPin } from "lucide-react";
import { computed } from "nanostores";

import { QueueNotice } from "@/components/game/QueueNotice";
import { formatCoordinates } from "@/components/LatLngPicker";
import { PhotoCard } from "@/components/photo/PhotoCard";
import { panel } from "@/lib/appearance";
import {
    autoSave,
    leafletMapContext,
    questions,
    save,
    triggerLocalRefresh,
} from "@/lib/context";
import { formatDistance } from "@/lib/edition";
import { asks, gameNow, replies, second, travels } from "@/lib/game/ledger";
import type { Travel } from "@/lib/game/model";
import { hider } from "@/lib/hider";
import { numbers } from "@/lib/numbering";
import { type Stage, stageOf, visibleTo } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import type { Question } from "@/maps/schema";

import { adding, AddQuestion, AddQuestionButton } from "./AddQuestionDialog";
import { BUTTON } from "./cards/shared";
import {
    MatchingQuestionComponent,
    MeasuringQuestionComponent,
    RadiusQuestionComponent,
    TentacleQuestionComponent,
    ThermometerQuestionComponent,
} from "./QuestionCards";
import { TypeIcon } from "./TypeIcon";

const card = (question: Question) => {
    switch (question.id) {
        case "radius":
            return (
                <RadiusQuestionComponent
                    key={question.key}
                    questionKey={question.key}
                    data={question.data}
                />
            );
        case "thermometer":
            return (
                <ThermometerQuestionComponent
                    key={question.key}
                    questionKey={question.key}
                    data={question.data}
                />
            );
        case "tentacles":
            return (
                <TentacleQuestionComponent
                    key={question.key}
                    questionKey={question.key}
                    data={question.data}
                />
            );
        case "matching":
            return (
                <MatchingQuestionComponent
                    key={question.key}
                    questionKey={question.key}
                    data={question.data}
                />
            );
        case "measuring":
            return (
                <MeasuringQuestionComponent
                    key={question.key}
                    questionKey={question.key}
                    data={question.data}
                />
            );
    }
};

/** For hiders: a thermometer under way, which has no answer yet. */
const Running = ({ travel }: { travel: Travel }) => {
    const { from, distance, at } = travel;
    return (
        <section className="mx-2 my-1 flex items-center gap-2 rounded-md border border-dashed border-foreground/50 bg-card p-2">
            <TypeIcon type="thermometer" className="size-6 shrink-0" />
            <div className="min-w-0 flex-1">
                <h3 className="text-[15px] font-semibold leading-tight">
                    Thermometer running: at least {formatDistance(distance)}
                </h3>
                <p className="text-xs tabular-nums text-muted-foreground">
                    From {formatCoordinates(from.lat, from.lng)} at{" "}
                    {new Date(at).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                    })}
                    . No answer yet.
                </p>
            </div>
            <button
                type="button"
                aria-label="Show the start on the map"
                className={`${BUTTON} min-w-11 shrink-0`}
                onClick={() => {
                    panel.set("map");
                    leafletMapContext.get()?.setView([from.lat, from.lng], 15);
                }}
            >
                <MapPin aria-hidden className="size-5" />
            </button>
        </section>
    );
};

const submittedAt = (question: Question) =>
    (question.data as { submittedAt?: number }).submittedAt ?? 0;

/** Keys of the replies the seekers may see, as text to compare. */
const revealed = computed([replies, second], (all, now) =>
    all
        .filter((r) => r.revealAt <= (now || gameNow()))
        .map((r) => r.key)
        .join(" "),
);

interface Item {
    key: number;
    /** When it was asked. */
    at: number;
    stage: Stage;
    node: React.ReactNode;
}

/** The highest number first; 1 is the oldest. */
const newestFirst = (numbering: Map<number, number>) => (a: Item, b: Item) =>
    (numbering.get(b.key) ?? 0) - (numbering.get(a.key) ?? 0) || b.at - a.at;

/** By stage, with headings when there is more than one. */
const grouped = (
    list: Item[],
    isHider: boolean,
    numbering: Map<number, number>,
) => {
    const headings: [Stage, string][] = isHider
        ? [
              ["submitted", "To answer"],
              ["answered", "Answered"],
          ]
        : [
              ["draft", "Drafts"],
              ["submitted", "Waiting for answer"],
              ["answered", "Answered"],
          ];
    const groups = headings
        .map(([stage, heading]) => ({
            stage,
            heading,
            list: list.filter((x) => x.stage === stage),
        }))
        .filter((group) => group.list.length > 0);

    // One flat list, so that a card keeps its state when it changes group
    return groups.flatMap(({ stage, heading, list }) => [
        groups.length > 1 && (
            <h3
                key={stage}
                className="px-3 pt-2 text-xs font-semibold text-muted-foreground"
            >
                {heading}
            </h3>
        ),
        ...[...list].sort(newestFirst(numbering)).map((x) => x.node),
    ]);
};

export const QuestionList = () => {
    useStore(triggerLocalRefresh);
    const $questions = useStore(questions);
    const $numbers = useStore(numbers);
    const $autoSave = useStore(autoSave);
    const inRoom = !!useStore(room);
    const isHider = useStore(hider).enabled;
    const hiding = inRoom && isHider;
    // Hidden, not removed: the cards keep their state
    const picking = useStore(adding) && !hiding;
    const list = hiding
        ? $questions.filter((q) => visibleTo("hider", q))
        : $questions;
    const photos = useStore(asks).filter((a) => a.type === "photo");
    const shown = new Set(useStore(revealed).split(" ").map(Number));
    // A veto or a randomized question is closed although it has no answer
    const closed = new Set(
        useStore(replies)
            .filter((r) => r.outcome !== "answered" && shown.has(r.key))
            .map((r) => r.key),
    );
    const $travels = useStore(travels);
    const running = hiding
        ? $travels.filter((t) =>
              $questions.some((q) => q.key === t.key && stageOf(q) === "draft"),
          )
        : [];
    const items: Item[] = [
        ...list.map((q) => ({
            key: q.key,
            at: submittedAt(q),
            stage: closed.has(q.key) ? ("answered" as const) : stageOf(q),
            node: card(q),
        })),
        ...photos.map((a) => ({
            key: a.key,
            at: a.at,
            stage: shown.has(a.key)
                ? ("answered" as const)
                : ("submitted" as const),
            node: <PhotoCard key={`photo-${a.key}`} askKey={a.key} />,
        })),
    ];

    return (
        <div className="flex min-h-full flex-col bg-background text-foreground">
            <div
                data-tutorial-id="question-list"
                hidden={picking}
                className="flex-1"
            >
                {!isHider && <QueueNotice />}
                <AddQuestionButton />
                {items.length === 0 && running.length === 0 && (
                    <p className="p-4 text-[15px]">
                        {hiding
                            ? "No questions yet. Questions appear here once the seekers submit them."
                            : "No questions yet. Add the first one, or press and hold on the map."}
                    </p>
                )}
                {running.map((travel) => (
                    <Running key={travel.key} travel={travel} />
                ))}
                {inRoom
                    ? grouped(items, isHider, $numbers)
                    : [...items]
                          .sort(
                              (a, b) =>
                                  Number(b.stage === "draft") -
                                      Number(a.stage === "draft") ||
                                  newestFirst($numbers)(a, b),
                          )
                          .map((x) => x.node)}
                {!$autoSave && (
                    <div className="px-2 py-1">
                        <button
                            type="button"
                            className={`${BUTTON} w-full font-semibold`}
                            onClick={save}
                        >
                            Save changes to the map
                        </button>
                    </div>
                )}
            </div>
            <AddQuestion />
        </div>
    );
};
