/** A photo question the seekers keep ready; its button sends it. */
import { useStore } from "@nanostores/react";
import { useEffect, useRef, useState } from "react";

import { DraftActions, Maker } from "@/components/cards/base";
import { Disc } from "@/components/cards/Disc";
import { openCard } from "@/components/cards/holding";
import { trashPhotoDraft } from "@/components/game/DeleteQuestion";
import { noticeToast } from "@/components/game/NoticeToast";
import { ChevronDown, ChevronUp, Plus, Trash2 } from "@/components/icons";
import { PatternFill } from "@/components/PatternFill";
import { entryIcon, SubjectTile } from "@/components/SubjectTile";
import {
    focusedQuestion,
    panel,
    panelSize,
    showQuestion,
} from "@/lib/appearance";
import {
    gameNow,
    houseRules,
    type PhotoDraft,
    sizeNow,
} from "@/lib/game/ledger";
import { nameOfAsk, photosInPlay, ruleOfSubject } from "@/lib/game/photoRules";
import { stopForRest } from "@/lib/game/resting";
import { numbers } from "@/lib/numbering";
import { patternInk } from "@/lib/questionStyle";
import { room } from "@/lib/share/roomSession";
import { useQuestionStyle } from "@/lib/useQuestionStyle";
import { cn } from "@/lib/utils";

import { Musts } from "./Conditions";

/** Older ones were there before this phone joined. */
const NEWS_MS = 60_000;

const isMine = ({ by }: PhotoDraft) => !by || by === room.get()?.name;

/** A draft of another seeker is only announced; my screen stays as it is. */
export const announceDrafts = (
    all: readonly PhotoDraft[],
    before: readonly PhotoDraft[] = [],
) => {
    for (const draft of all) {
        if (isMine(draft) || draft.place === undefined) continue;
        if (before.some((d) => d.key === draft.key)) continue;
        if (gameNow() - draft.at > NEWS_MS) continue;
        noticeToast(Plus, `${draft.by} added`, {
            detail: draft.photo.label,
            toastId: `added-${draft.key}`,
            onOpen: () => {
                panelSize.set("half");
                openCard.set(draft.key);
                showQuestion(draft.key, "questions");
            },
        });
    }
};

const HEAD_BUTTON =
    "flex size-11 max-[359px]:w-9 shrink-0 items-center justify-center self-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current";

export const PhotoDraftCard = ({ draft }: { draft: PhotoDraft }) => {
    const { key, photo } = draft;
    const number = useStore(numbers).get(key) ?? 0;
    const collapsed = useStore(openCard) !== key;
    const rules = useStore(houseRules);
    const size = useStore(sizeNow);
    const inRoom = !!useStore(room);
    const [highlighted, setHighlighted] = useState(false);
    const root = useRef<HTMLElement>(null);

    // Set by adding it, and by the notice of another seeker's
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout>;
        let later: ReturnType<typeof setTimeout>;
        const react = (focused: number | null) => {
            if (focused !== key) return;
            // `showQuestion` sets the panel right after the question
            later = setTimeout(() => {
                if (panel.get() === "map") return;
                openCard.set(key);
                setHighlighted(true);
                clearTimeout(timer);
                timer = setTimeout(() => setHighlighted(false), 1600);
                requestAnimationFrame(() =>
                    root.current?.scrollIntoView({ block: "start" }),
                );
            });
        };
        react(focusedQuestion.get());
        const unlisten = focusedQuestion.listen(react);
        return () => {
            unlisten();
            clearTimeout(timer);
            clearTimeout(later);
        };
    }, [key]);

    const style = useQuestionStyle("photo");
    const rule = ruleOfSubject(photo.subject, rules.photos);
    const inPlay = photosInPlay(size, rules.photos, rules.xPhotos).some(
        (r) => r.id === rule?.id,
    );

    return (
        <section
            ref={root}
            className={cn(
                "relative mx-2 scroll-mt-2 overflow-hidden rounded-md border border-border bg-card text-left text-foreground",
                collapsed ? "my-1" : "my-1.5",
                highlighted && "ring-2 ring-ring",
            )}
        >
            <div
                className="relative flex"
                style={
                    collapsed
                        ? undefined
                        : { backgroundColor: style.fill, color: style.ink }
                }
            >
                {!collapsed && (
                    <PatternFill
                        pattern={style.pattern}
                        ink={patternInk(style)}
                    />
                )}
                <button
                    type="button"
                    aria-expanded={!collapsed}
                    onClick={() => openCard.set(collapsed ? key : null)}
                    className="relative flex min-h-11 min-w-0 flex-1 items-center gap-2 px-2 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                    <Disc number={number} kind="photo" />
                    <SubjectTile
                        kind="photo"
                        icon={entryIcon({
                            type: "photo",
                            subject: photo.subject,
                        })}
                        onBand={!collapsed}
                        className="size-[34px]"
                    />
                    <span className="min-w-0 flex-1 break-words">
                        {collapsed ? (
                            <span className="block text-[13px] font-semibold leading-tight">
                                Photo: {nameOfAsk(photo)}
                            </span>
                        ) : (
                            <>
                                <span className="block font-show text-[14px] leading-tight max-[359px]:text-[13px]">
                                    Photo
                                </span>
                                <span className="block text-[15px] font-semibold leading-tight">
                                    {nameOfAsk(photo)}
                                </span>
                            </>
                        )}
                        <span
                            className={cn(
                                "block text-xs",
                                collapsed && "text-muted-foreground",
                            )}
                        >
                            {!isMine(draft) && (
                                <>
                                    <Maker name={draft.by} />{" "}
                                </>
                            )}
                            Draft
                        </span>
                    </span>
                    {collapsed ? (
                        <ChevronDown aria-hidden className="size-5 shrink-0" />
                    ) : (
                        <ChevronUp aria-hidden className="size-5 shrink-0" />
                    )}
                </button>
                <button
                    type="button"
                    aria-label={`Delete draft ${number || ""}`.trim()}
                    onClick={() => stopForRest() || trashPhotoDraft(draft)}
                    className={cn("relative", HEAD_BUTTON)}
                >
                    <Trash2 aria-hidden className="size-5" />
                </button>
            </div>
            {!collapsed && (
                <div className="flex flex-col gap-2 p-2">
                    {rule && (rule.must.length > 0 || rule.note) && (
                        <Musts rule={rule} />
                    )}
                    {inRoom ? (
                        <DraftActions
                            photo={{ key, photo }}
                            problem={
                                inPlay ? null : "Not in the photo list now"
                            }
                        />
                    ) : (
                        <p className="text-[13px]">
                            Send the copied request to the hiders. In a room,
                            the app sends it for you.
                        </p>
                    )}
                </div>
            )}
        </section>
    );
};
