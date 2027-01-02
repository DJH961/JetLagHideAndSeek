/** Deletes a draft; what was asked in a room goes only if both sides agree. */
import { useStore } from "@nanostores/react";

import { Trash2 } from "@/components/icons";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { questions } from "@/lib/context";
import { mySide } from "@/lib/game/clock";
import {
    askOf,
    dropPhotoDraft,
    type PhotoDraft,
    putPhotoDraft,
    requests,
} from "@/lib/game/ledger";
import {
    askToTakeBack,
    canDeleteAlone,
    deleteQuestion,
    withdrawRequest,
} from "@/lib/game/requests";
import { hider } from "@/lib/hider";

import { noticeToast } from "./NoticeToast";
import { UndoAsk, useAskUndo } from "./Undo";

/** A draft goes at once; for a few seconds a tap brings it back. */
export const trashDraft = (key: number) => {
    const at = questions.get().findIndex((q) => q.key === key);
    const draft = questions.get()[at];
    if (!draft) return;
    deleteQuestion(key);
    noticeToast(Trash2, "Draft deleted", {
        detail: "Tap to undo",
        toastId: `trash-${key}`,
        autoClose: 6000,
        onOpen: () => {
            if (questions.get().some((q) => q.key === key)) return;
            const list = [...questions.get()];
            list.splice(at, 0, draft);
            questions.set(list);
        },
    });
};

/** The same for a photo question, which is only a record. */
export const trashPhotoDraft = (draft: PhotoDraft) => {
    dropPhotoDraft(draft.key);
    noticeToast(Trash2, "Draft deleted", {
        detail: "Tap to undo",
        toastId: `trash-${draft.key}`,
        autoClose: 6000,
        onOpen: () => {
            if (!askOf(draft.key)) putPhotoDraft(draft);
        },
    });
};

export const DeleteQuestion = ({
    questionKey,
    name,
    className,
    back,
}: {
    questionKey: number;
    /** "question 3", "this photo question". */
    name: string;
    className: string;
    /** Takes back what has no answer yet: it becomes a draft. */
    back?: boolean;
}) => {
    useStore(questions);
    const side = mySide(useStore(hider).enabled);
    const pending = useStore(requests).find(
        (r) =>
            r.type === "delete" && r.key === questionKey && r.state === "open",
    );
    const alone = canDeleteAlone(questionKey);
    const others = side === "seekers" ? "hiders" : "seekers";
    const undo = useAskUndo(questionKey);

    if (back && undo > 0) {
        return (
            <UndoAsk
                askKey={questionKey}
                seconds={undo}
                className={className}
            />
        );
    }

    if (pending) {
        // The other side answers at the top of the map
        if (pending.by !== side) return null;
        return (
            <button
                type="button"
                aria-label="Withdraw request"
                className={className}
                onClick={() => withdrawRequest(pending.id)}
            >
                <Trash2 aria-hidden className="size-4" />
                {back ? "Withdraw request" : "Withdraw"}
            </button>
        );
    }
    return (
        <AlertDialog>
            <AlertDialogTrigger asChild>
                <button type="button" className={className}>
                    {!back && <Trash2 aria-hidden className="size-4" />}
                    {back ? "Take back" : "Delete"}
                </button>
            </AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        {alone
                            ? `Delete ${name}?`
                            : `Ask the ${others} to ${back ? "take back" : "delete"} ${name}?`}
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                        {alone
                            ? "This cannot be undone."
                            : back
                              ? "Once they agree it is a draft again, which you can send later or delete."
                              : `Once they agree it is gone for everyone, with its answer.${name.includes("photo") ? "" : " To take it only off your own map, use Ignore."}`}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                        onClick={() =>
                            back
                                ? askToTakeBack(questionKey)
                                : deleteQuestion(questionKey)
                        }
                    >
                        {alone ? "Delete question" : `Ask the ${others}`}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
};
