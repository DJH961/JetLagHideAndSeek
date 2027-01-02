import { useStore } from "@nanostores/react";
import { computed } from "nanostores";
import { useEffect } from "react";

import { EraseQuestions } from "@/components/game/EraseQuestions";
import { noticeToast } from "@/components/game/NoticeToast";
import { QueueNotice } from "@/components/game/QueueNotice";
import {
    RunningThermometers,
    useRunningThermometers,
} from "@/components/game/RunningThermometers";
import { Plus } from "@/components/icons";
import { PhotoCard } from "@/components/photo/PhotoCard";
import {
    announceDrafts,
    PhotoDraftCard,
} from "@/components/photo/PhotoDraftCard";
import { autoSave, questions, save, triggerLocalRefresh } from "@/lib/context";
import {
    asks,
    gameNow,
    photoDrafts,
    replies,
    second,
    solo,
} from "@/lib/game/ledger";
import { followReplaced, replaced } from "@/lib/game/replaced";
import { hider } from "@/lib/hider";
import { numbers, orderOf } from "@/lib/numbering";
import { curseTitle } from "@/lib/questionStyle";
import { arrived } from "@/lib/share/drafting";
import { type Stage, stageOf, visibleTo } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";
import { questionTitle } from "@/lib/share/send";
import type { Question } from "@/maps/schema";

import { adding, AddQuestion, AddQuestionButton } from "./AddQuestionDialog";
import { lookAt } from "./cards/holding";
import { BUTTON } from "./cards/shared";
import { InfoCard } from "./curses/MapInfo";
import {
    MatchingQuestionComponent,
    MeasuringQuestionComponent,
    RadiusQuestionComponent,
    TentacleQuestionComponent,
    ThermometerQuestionComponent,
    WeatherQuestionComponent,
} from "./QuestionCards";

const card = (question: Question) => {
    if (curseTitle(question)) {
        return <InfoCard key={question.key} question={question} />;
    }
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
        case "weather":
            return (
                <WeatherQuestionComponent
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
const newestFirst = (order: Map<number, number>) => (a: Item, b: Item) =>
    (order.get(b.key) ?? 0) - (order.get(a.key) ?? 0) || b.at - a.at;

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
                className="px-3 pt-2 font-show text-[11px] text-muted-foreground"
            >
                {heading}
            </h3>
        ),
        ...[...list].sort(newestFirst(numbering)).map((x) => x.node),
    ]);
};

// A draft of another seeker is only announced; my screen stays as it is
arrived.listen((added) => {
    const question = added && questions.get().find((q) => q.key === added.key);
    if (!added || !question || hider.get().enabled) return;
    noticeToast(Plus, `${added.by} added`, {
        detail: questionTitle(question),
        toastId: `added-${added.key}`,
        onOpen: () => lookAt(added.key),
    });
});

photoDrafts.listen(announceDrafts);

export const QuestionList = () => {
    useStore(triggerLocalRefresh);
    const $questions = useStore(questions);
    const $numbers = useStore(numbers);
    const $autoSave = useStore(autoSave);
    const inRoom = !!useStore(room);
    const isHider = useStore(hider).enabled;
    const seekersGone = useStore(solo)?.absent === "seekers";
    // A hider adds questions for seekers who can't use the app
    const hiding = inRoom && isHider && !seekersGone;
    // Hidden, not removed: the cards keep their state
    const picking = useStore(adding) && !hiding;
    const list = hiding
        ? $questions.filter((q) => visibleTo("hider", q))
        : $questions;
    const photos = useStore(asks).filter((a) => a.type === "photo");
    const photoDraftList = useStore(photoDrafts);
    const shown = new Set(useStore(revealed).split(" ").map(Number));
    // A veto or a randomized question is closed although it has no answer
    const closed = new Set(
        useStore(replies)
            .filter((r) => r.outcome !== "answered" && shown.has(r.key))
            .map((r) => r.key),
    );
    const running = useRunningThermometers();
    const gone = useStore(replaced);
    useEffect(followReplaced, []);
    const everything: Item[] = [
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
        ...photoDraftList.map((d) => ({
            key: d.key,
            at: 0,
            stage: "draft" as const,
            node: <PhotoDraftCard key={`draft-${d.key}`} draft={d} />,
        })),
    ];
    const order = orderOf(everything, $numbers);
    const there = new Set(everything.map((x) => x.key));
    const items = everything.filter((x) => !there.has(gone.get(x.key)!));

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
                            ? "No questions yet. Questions appear here once the seekers send them."
                            : "No questions yet. Add the first one, or press and hold on the map."}
                    </p>
                )}
                <RunningThermometers className="mx-2 my-1" />
                {inRoom
                    ? grouped(items, hiding, order)
                    : [...items]
                          .sort(
                              (a, b) =>
                                  Number(b.stage === "draft") -
                                      Number(a.stage === "draft") ||
                                  newestFirst(order)(a, b),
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
                {!hiding && <EraseQuestions />}
            </div>
            <AddQuestion />
        </div>
    );
};
