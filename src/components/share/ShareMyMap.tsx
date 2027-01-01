import { useStore } from "@nanostores/react";
import { useState } from "react";

import { Copy, Download, Send, Share2 } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { hider } from "@/lib/hider";
import { mapForSharing } from "@/lib/share/compare";
import { SHARE_API_URL } from "@/lib/share/config";
import { createMapLink, LinkTooLongError } from "@/lib/share/links";
import { readMapState, serializeMapState } from "@/lib/share/mapState";
import { copyText, sendLink } from "@/lib/share/send";

import { Note, Problem, QrCode } from "./parts";

export const OUTCOMES = {
    shared: "Sent.",
    copied: "Link copied. Paste it into your chat.",
    cancelled: "Not sent.",
    failed: "Could not share it. Use Send link or Copy link below.",
};

/** A link with its QR code and the ways to pass it on. */
export const LinkResult = ({
    url,
    status,
}: {
    url: string;
    status?: string;
}) => {
    const [message, setMessage] = useState("");
    return (
        <div className="flex flex-col gap-2">
            <p role="status" className="text-[15px] empty:hidden">
                {message || status}
            </p>
            <div className="grid grid-cols-2 gap-1">
                <Button
                    type="button"
                    variant="outline"
                    className="h-11"
                    onClick={async () =>
                        setMessage(OUTCOMES[await sendLink({ url })])
                    }
                >
                    <Send aria-hidden />
                    Send link
                </Button>
                <Button
                    type="button"
                    variant="outline"
                    className="h-11"
                    onClick={async () =>
                        setMessage(
                            (await copyText(url))
                                ? "Link copied."
                                : "Could not copy. Select the link and copy it.",
                        )
                    }
                >
                    <Copy aria-hidden />
                    Copy link
                </Button>
            </div>
            <QrCode text={url} />
            <input
                readOnly
                aria-label="Link"
                value={url}
                onFocus={(e) => e.target.select()}
                className="h-11 w-full rounded-md border border-border bg-background px-3 text-[13px]"
            />
        </div>
    );
};

const download = (text: string) => {
    const url = URL.createObjectURL(
        new Blob([text], { type: "application/json" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "hide-and-seek-map.json";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
};

type Result =
    | null
    | { kind: "busy" }
    | { kind: "link"; url: string; status: string }
    | { kind: "file"; text: string }
    | { kind: "error" };

export const ShareMyMap = ({ label = "Share my map" }: { label?: string }) => {
    const $hider = useStore(hider);
    const [result, setResult] = useState<Result>(null);

    const share = async () => {
        setResult({ kind: "busy" });
        let text = "";
        try {
            const state = mapForSharing(readMapState(), hider.get());
            text = serializeMapState(state);
            const url = await createMapLink(state);
            const short = url.includes("#s=");
            const about = short
                ? "Short links stop working after 30 days."
                : SHARE_API_URL
                  ? "The sharing service did not answer, so this is a long link."
                  : "";
            const outcome = await sendLink({ url });
            setResult({
                kind: "link",
                url,
                status: `${OUTCOMES[outcome]} ${about}`.trim(),
            });
        } catch (error) {
            setResult(
                error instanceof LinkTooLongError
                    ? { kind: "file", text }
                    : { kind: "error" },
            );
        }
    };

    return (
        <div className="mx-2 flex flex-col gap-2">
            <Button
                type="button"
                variant="outline"
                className="h-11 text-[15px]"
                disabled={result?.kind === "busy"}
                onClick={share}
            >
                <Share2 aria-hidden />
                {result?.kind === "busy" ? "Making the link…" : label}
            </Button>
            {$hider.enabled && (
                <Note>
                    Your station and spot are not added, nor are questions
                    nobody has asked.
                </Note>
            )}
            {result?.kind === "link" && (
                <LinkResult url={result.url} status={result.status} />
            )}
            {result?.kind === "file" && (
                <>
                    <p role="status" className="text-[15px]">
                        This map is too large for a link. Save it as a file and
                        send that; they open it in Game, under Share or save
                        map.
                    </p>
                    <Button
                        type="button"
                        variant="outline"
                        className="h-11"
                        onClick={() => download(result.text)}
                    >
                        <Download aria-hidden />
                        Save map file
                    </Button>
                </>
            )}
            {result?.kind === "error" && (
                <Problem>
                    Could not make a link. Check that a game area is set, then
                    try again.
                </Problem>
            )}
        </div>
    );
};
