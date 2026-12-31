import { useStore } from "@nanostores/react";
import { Camera, Images, Plus, RotateCw, Share2, X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { toast } from "react-toastify";

import { DeadlineLabel } from "@/components/game/AnswerTimer";
import { actionClass, primaryClass } from "@/components/hider/styles";
import { asks, gameClock, reply, second } from "@/lib/game/ledger";
import { deadlineOf } from "@/lib/game/model";
import {
    addPhoto,
    type Draft,
    drafts,
    MAX_PHOTOS,
    photoFile,
    preparing,
    removeDraft,
    restoreDrafts,
    retryUploads,
} from "@/lib/game/photos";
import { standstill } from "@/lib/game/resting";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";

import { useObjectUrl } from "./Pictures";
import { shareFiles } from "./send";
import { useOnline } from "./util";

const FileButton = ({
    label,
    icon: Icon,
    primary,
    capture,
    onFiles,
}: {
    label: string;
    icon: typeof Camera;
    primary?: boolean;
    capture?: "user" | "environment";
    onFiles: (files: File[]) => void;
}) => (
    <label
        className={cn(
            primary ? primaryClass : actionClass,
            "flex-1 cursor-pointer focus-within:ring-2 focus-within:ring-ring",
        )}
    >
        <Icon aria-hidden className="size-5 shrink-0" />
        {label}
        <input
            type="file"
            accept="image/*"
            capture={capture}
            multiple={!capture}
            className="sr-only"
            onChange={(event) => {
                onFiles([...(event.target.files ?? [])]);
                // So that the same picture can be chosen again
                event.target.value = "";
            }}
        />
    </label>
);

const STATUS: Record<Draft["status"], string> = {
    uploading: "Uploading…",
    failed: "Upload failed",
    ready: "Uploaded",
};
/** Without a room nothing goes up. */
const ALONE: Record<Draft["status"], string> = {
    uploading: "Saving…",
    failed: "Not saved",
    ready: "Saved on this phone",
};

const Chosen = ({
    askKey,
    draft,
    alone,
    children,
}: {
    askKey: number;
    draft: Draft;
    alone: boolean;
    /** Beside its cross. */
    children?: ReactNode;
}) => {
    const url = useObjectUrl(draft.blob);
    if (alone) {
        return (
            <li className="min-w-0 flex-1 overflow-hidden rounded-md border border-border bg-card">
                <div className="h-44 bg-muted">
                    {url && (
                        <img
                            src={url}
                            alt="Chosen photo"
                            className="size-full object-contain"
                        />
                    )}
                </div>
                <div className="flex min-h-11 items-center justify-between gap-1 border-t pl-3">
                    <span
                        role="status"
                        className={cn(
                            "min-w-0 text-[13px] text-muted-foreground",
                            draft.status === "failed" &&
                                "font-semibold text-foreground",
                        )}
                    >
                        {ALONE[draft.status]}
                    </span>
                    <span className="flex-1" />
                    {children}
                    <button
                        type="button"
                        aria-label="Remove this photo"
                        onClick={() => removeDraft(askKey, draft.id)}
                        className="flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                        <X aria-hidden className="size-5" />
                    </button>
                </div>
            </li>
        );
    }
    return (
        <li className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="relative overflow-hidden rounded-md border border-border">
                {url && (
                    <img
                        src={url}
                        alt="Chosen photo"
                        className="h-28 w-full object-contain"
                    />
                )}
                <button
                    type="button"
                    aria-label="Remove this photo"
                    onClick={() => removeDraft(askKey, draft.id)}
                    className="absolute right-0 top-0 flex size-11 items-center justify-center rounded-md border border-border bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                    <X aria-hidden className="size-5" />
                </button>
            </div>
            <span
                role="status"
                className={cn(
                    "text-[13px]",
                    draft.status === "failed" && "font-semibold",
                )}
            >
                {STATUS[draft.status]}
            </span>
        </li>
    );
};

const foldClass =
    "flex min-h-11 shrink-0 items-center gap-1 rounded-md px-2 text-[13px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** For hiders: take or choose pictures, then send them. */
export const Compose = ({
    askKey,
    selfie,
    onSent,
}: {
    askKey: number;
    selfie: boolean;
    onSent: () => void;
}) => {
    const list = useStore(drafts)[askKey] ?? [];
    const busy = useStore(preparing)[askKey] ?? 0;
    const clock = useStore(gameClock);
    const ask = useStore(asks).find((a) => a.key === askKey);
    const now = useStore(second);
    const online = useOnline();
    const alone = !useStore(room);
    const [sharing, setSharing] = useState(false);
    // One picture is enough as a rule
    const [more, setMore] = useState(false);

    useEffect(() => {
        void restoreDrafts(askKey);
    }, [askKey]);

    const deadline = ask ? deadlineOf(ask, clock) : Infinity;
    const later = !alone && Number.isFinite(deadline) && deadline > now;
    const stopped = !!useStore(standstill);
    const ready =
        !stopped && list.length > 0 && list.every((d) => d.ref) && !busy;
    const failed = list.some((d) => d.status === "failed");
    const stuck = !online || list.some((d) => !d.ref && d.failures >= 2);

    const add = async (files: File[]) => {
        setMore(false);
        for (const file of files.slice(0, MAX_PHOTOS - list.length)) {
            try {
                await addPhoto(askKey, file);
            } catch {
                toast.error(
                    "This phone cannot read that picture. Choose a JPEG, or take the photo in the app.",
                    { toastId: "photo-read" },
                );
            }
        }
    };
    const send = (atDeadline: boolean) => {
        reply(askKey, "answered", {
            photos: list.map((d) => d.ref!),
            atDeadline,
        });
        onSent();
    };
    const sendOutside = async () => {
        setSharing(true);
        const shared = await shareFiles(
            list.map((d, i) => photoFile(d.blob, i)),
        );
        setSharing(false);
        if (!shared) return;
        if (alone) return send(false);
        reply(askKey, "answered", { label: "Sent outside the app" });
        onSent();
    };

    return (
        <div className="flex flex-col gap-2">
            {list.length > 0 && (
                <ul className="flex gap-2">
                    {list.map((draft) => (
                        <Chosen
                            key={draft.id}
                            askKey={askKey}
                            draft={draft}
                            alone={alone}
                        >
                            {list.length === 1 && busy === 0 && (
                                <button
                                    type="button"
                                    aria-expanded={more}
                                    className={foldClass}
                                    onClick={() => setMore(!more)}
                                >
                                    <Plus aria-hidden className="size-4" />
                                    Another
                                </button>
                            )}
                        </Chosen>
                    ))}
                </ul>
            )}
            {busy > 0 && (
                <p role="status" className="text-[15px]">
                    Preparing the photo…
                </p>
            )}
            {list.length < MAX_PHOTOS && (!alone || !list.length || more) && (
                <div className="flex flex-wrap gap-2">
                    <FileButton
                        label="Take photo"
                        icon={Camera}
                        primary={list.length === 0}
                        capture={selfie ? "user" : "environment"}
                        onFiles={add}
                    />
                    <FileButton
                        label="Choose photo"
                        icon={Images}
                        onFiles={add}
                    />
                </div>
            )}
            {failed && (
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => retryUploads(askKey)}
                >
                    <RotateCw aria-hidden className="size-4" />
                    Retry upload
                </button>
            )}
            {list.length > 0 && (
                <div className="flex gap-2">
                    {alone && (
                        <button
                            type="button"
                            aria-label="Share it with another app"
                            className={cn(actionClass, "min-w-0 flex-1")}
                            disabled={sharing || stopped}
                            onClick={() => void sendOutside()}
                        >
                            <Share2 aria-hidden className="size-4 shrink-0" />
                            Share it
                        </button>
                    )}
                    <button
                        type="button"
                        className={cn(primaryClass, "min-w-0 flex-1")}
                        disabled={!ready}
                        onClick={() => send(false)}
                    >
                        {busy > 0
                            ? "Preparing photo"
                            : list.some((d) => !d.ref)
                              ? failed
                                  ? "Upload failed"
                                  : "Uploading"
                              : alone
                                ? "My answer"
                                : "Send now"}
                    </button>
                    {later && (
                        <button
                            type="button"
                            className={cn(actionClass, "flex-1")}
                            disabled={!ready}
                            onClick={() => send(true)}
                        >
                            <DeadlineLabel deadline={deadline} now={now} />
                        </button>
                    )}
                </div>
            )}
            {list.length > 0 && !alone && stuck && (
                <>
                    <p className="text-[13px]">
                        No good connection. You can send the photos through
                        another app instead.
                    </p>
                    <button
                        type="button"
                        className={actionClass}
                        disabled={sharing || stopped}
                        onClick={() => void sendOutside()}
                    >
                        <Share2 aria-hidden className="size-4" />
                        Send another way
                    </button>
                </>
            )}
        </div>
    );
};
