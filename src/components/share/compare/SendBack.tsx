import { Send } from "lucide-react";
import { useState } from "react";

import { Note } from "@/components/share/parts";
import { ShareMyMap } from "@/components/share/ShareMyMap";
import { Button } from "@/components/ui/button";
import { createMapLink } from "@/lib/share/links";
import { readMapState } from "@/lib/share/mapState";
import { sendLink } from "@/lib/share/send";

/** One quiet button; the full sharing block only if that doesn't work. */
export const SendBack = () => {
    const [state, setState] = useState<"idle" | "busy" | "full" | string>(
        "idle",
    );

    const send = async () => {
        setState("busy");
        try {
            const url = await createMapLink(readMapState());
            const outcome = await sendLink({ url });
            setState(
                outcome === "copied"
                    ? "Link copied. Paste it into your chat."
                    : outcome === "failed"
                      ? "full"
                      : "idle",
            );
        } catch {
            setState("full");
        }
    };

    if (state === "full") return <ShareMyMap label="Send them my map" />;

    return (
        <>
            <Button
                type="button"
                variant="ghost"
                className="h-11"
                disabled={state === "busy"}
                onClick={send}
            >
                <Send aria-hidden />
                Send them my map
            </Button>
            {state !== "idle" && state !== "busy" && <Note>{state}</Note>}
        </>
    );
};
