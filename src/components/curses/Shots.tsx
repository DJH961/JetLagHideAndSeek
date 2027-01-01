/** The photos the seekers take for a curse: as many as it asks for. */
import { useStore } from "@nanostores/react";
import { useState } from "react";

import { actionClass } from "@/components/hider/styles";
import { Camera, Images, RotateCw, X } from "@/components/icons";
import { Pictures, useObjectUrl } from "@/components/photo/Pictures";
import { useOnline } from "@/components/photo/util";
import { removeShot } from "@/lib/game/curses";
import { shotKey, takeShot } from "@/lib/game/curseShots";
import { shotsOf, shotsWanted } from "@/lib/game/curseSpecs";
import type { Curse } from "@/lib/game/model";
import {
    type Draft,
    drafts,
    preparing,
    removeDraft,
    retryUploads,
} from "@/lib/game/photos";

import { FileButton } from "./ProofPicker";

const cross =
    "absolute right-0 top-0 flex size-9 items-center justify-center rounded-bl-md bg-background/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** On its way up; kept on this phone until then. */
const Going = ({ draft, askKey }: { draft: Draft; askKey: number }) => {
    const url = useObjectUrl(draft.blob);
    const online = useOnline();
    const failed = draft.status === "failed";
    return (
        <li className="relative min-w-0">
            {url && (
                <img
                    src={url}
                    alt="Photo not sent yet"
                    className="h-24 w-full rounded-md border border-border object-cover opacity-70"
                />
            )}
            <button
                type="button"
                aria-label="Remove this photo"
                className={cross}
                onClick={() => removeDraft(askKey, draft.id)}
            >
                <X aria-hidden className="size-4" />
            </button>
            {failed ? (
                <button
                    type="button"
                    className="flex min-h-11 w-full items-center justify-center gap-1 text-[13px] underline"
                    onClick={() => retryUploads(askKey)}
                >
                    <RotateCw aria-hidden className="size-4" />
                    {online ? "Retry" : "Waits for signal"}
                </button>
            ) : (
                <p role="status" className="text-center text-[13px]">
                    Sending…
                </p>
            )}
        </li>
    );
};

export const Shots = ({ curse, hiding }: { curse: Curse; hiding: boolean }) => {
    const key = shotKey(curse.id);
    const going = useStore(drafts)[key] ?? [];
    const busy = (useStore(preparing)[key] ?? 0) > 0;
    const [problem, setProblem] = useState(false);
    const [asked, setAsked] = useState<string | null>(null);
    const sent = shotsOf(curse);
    const wanted = shotsWanted(curse);

    if (hiding) {
        if (!sent.length) return null;
        return (
            <section className="flex flex-col gap-1">
                <h3 className="text-[13px] text-muted-foreground">
                    From the seekers
                    {wanted > 1 && `: ${sent.length} of ${wanted}`}
                </h3>
                <Grid photos={sent} />
            </section>
        );
    }
    const pick = async (file: File) => {
        setProblem(false);
        try {
            await takeShot(curse.id, file);
        } catch {
            setProblem(true);
        }
    };
    const full = sent.length + going.length >= wanted;
    return (
        <section className="flex flex-col gap-2">
            <h3 className="text-[15px] font-semibold tabular-nums">
                {wanted === 1
                    ? "Photo"
                    : `Photos: ${Math.min(sent.length, wanted)} of ${wanted}`}
            </h3>
            {(sent.length > 0 || going.length > 0) && (
                <ul className="grid grid-cols-3 gap-2">
                    {sent.map((photo) => (
                        <li key={photo.id} className="relative min-w-0">
                            <Pictures photos={[photo]} tile />
                            <button
                                type="button"
                                aria-label={
                                    asked === photo.id
                                        ? "Tap again to remove"
                                        : "Remove this photo"
                                }
                                className={cross}
                                onClick={() => {
                                    if (asked !== photo.id) {
                                        return setAsked(photo.id);
                                    }
                                    removeShot(curse.id, photo.id);
                                }}
                                onBlur={() => setAsked(null)}
                            >
                                {asked === photo.id ? (
                                    <b className="text-[13px]">Delete</b>
                                ) : (
                                    <X aria-hidden className="size-4" />
                                )}
                            </button>
                        </li>
                    ))}
                    {going.map((draft) => (
                        <Going key={draft.id} draft={draft} askKey={key} />
                    ))}
                </ul>
            )}
            {!full && (
                <div className="flex gap-2">
                    <FileButton
                        label="Camera"
                        icon={Camera}
                        camera
                        onFile={pick}
                    />
                    <FileButton label="Gallery" icon={Images} onFile={pick} />
                </div>
            )}
            <p role="status" className="text-[13px] empty:hidden">
                {busy
                    ? "One moment…"
                    : problem && "This picture cannot be read"}
            </p>
        </section>
    );
};

const Grid = ({ photos }: { photos: ReturnType<typeof shotsOf> }) =>
    photos.length === 1 ? (
        <Pictures photos={photos} />
    ) : (
        <ul className="grid grid-cols-3 gap-2">
            {photos.map((photo) => (
                <li key={photo.id} className="min-w-0">
                    <Pictures photos={[photo]} tile />
                </li>
            ))}
        </ul>
    );

/** The hiders' picture of what the curse is about, or of the card. */
export const Captioned = ({
    photo,
    label,
}: {
    photo: NonNullable<Curse["photo"]>;
    label: string;
}) => (
    <figure className="min-w-0 flex-1">
        <Pictures photos={[photo]} />
        <figcaption className="text-[13px] text-muted-foreground">
            {label}
        </figcaption>
    </figure>
);

export const smallAction = `${actionClass} px-2 text-[13px]`;
