import { useStore } from "@nanostores/react";
import { useState } from "react";
import { toast } from "react-toastify";

import { noticeToast } from "@/components/game/NoticeToast";
import { ClipboardCheck, Send } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { questions } from "@/lib/context";
import { questionMessage, sendLink } from "@/lib/share/send";

/** Sends one question, or the hider's sent answer to it. */
export const SendQuestionButton = ({
    questionKey,
}: {
    questionKey: number;
}) => {
    const $questions = useStore(questions);
    const [busy, setBusy] = useState(false);
    const question = $questions.find((q) => q.key === questionKey);

    const send = async () => {
        if (!question) return;
        setBusy(true);
        try {
            const message = await questionMessage(question);
            const outcome = await sendLink(message);
            if (outcome === "copied") {
                noticeToast(ClipboardCheck, "Link copied", {
                    detail: "Paste it into your chat",
                });
            } else if (outcome === "failed") {
                toast.error(`Could not share. Copy this link: ${message.url}`, {
                    autoClose: false,
                });
            }
        } catch {
            toast.error("Could not make the link. Try again.");
        } finally {
            setBusy(false);
        }
    };

    return (
        <Button
            type="button"
            variant="ghost"
            className="h-auto min-h-10 gap-1.5 px-2"
            disabled={busy || !question}
            onClick={send}
        >
            <Send aria-hidden />
            Send
        </Button>
    );
};

export default SendQuestionButton;
