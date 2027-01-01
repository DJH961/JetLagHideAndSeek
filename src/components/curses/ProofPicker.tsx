/** The photo of the card which goes along with a curse. */
import { useEffect, useState } from "react";

import { actionClass } from "@/components/hider/styles";
import { Camera, Images, RotateCw, X } from "@/components/icons";
import { useObjectUrl } from "@/components/photo/Pictures";
import type { PhotoRef } from "@/lib/game/model";
import { type Picture, preparePhoto, uploadPhoto } from "@/lib/game/photos";
import type { Upload } from "@/lib/game/proof";
import { cn } from "@/lib/utils";

export const FileButton = ({
    label,
    icon: Icon,
    camera,
    onFile,
}: {
    label: string;
    icon: typeof Camera;
    camera?: boolean;
    onFile: (file: File) => void;
}) => (
    <label
        className={cn(
            actionClass,
            "flex-1 cursor-pointer focus-within:ring-2 focus-within:ring-ring",
        )}
    >
        <Icon aria-hidden className="size-5 shrink-0" />
        {label}
        <input
            type="file"
            accept="image/*"
            capture={camera ? "environment" : undefined}
            className="sr-only"
            onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) onFile(file);
                event.target.value = "";
            }}
        />
    </label>
);

type State = "empty" | "busy" | "unreadable" | "failed" | "ready";

export const ProofPicker = ({
    onPhoto,
    onBusy,
    start,
    onUpload,
    label = "Photo of card",
}: {
    label?: string;
    /** Undefined when it is taken out again. */
    onPhoto: (photo: PhotoRef | undefined) => void;
    onBusy?: (busy: boolean) => void;
    /** One already going up, or failed. */
    start?: Upload;
    /** The upload under way, for those who do not wait for it. */
    onUpload?: (upload: Upload | undefined) => void;
}) => {
    const [state, setState] = useState<State>("empty");
    const [picture, setPicture] = useState<Picture>();
    const url = useObjectUrl(picture?.blob);

    const upload = async (made: Picture, ref = uploadPhoto(made)) => {
        setState("busy");
        onBusy?.(true);
        onUpload?.({ picture: made, ref });
        try {
            const photo = await ref;
            setState("ready");
            onPhoto(photo);
        } catch {
            setState("failed");
        }
        onBusy?.(false);
    };
    useEffect(() => {
        if (!start) return;
        setPicture(start.picture);
        void upload(start.picture, start.ref);
    }, []);
    const pick = async (file: File) => {
        setState("busy");
        onBusy?.(true);
        let made: Picture;
        try {
            made = await preparePhoto(file);
        } catch {
            setState("unreadable");
            onBusy?.(false);
            return;
        }
        setPicture(made);
        await upload(made);
    };

    return (
        <div className="flex flex-col gap-1">
            {picture && url ? (
                <div className="flex items-center gap-2">
                    <img
                        src={url}
                        alt={label}
                        className="h-20 min-w-0 flex-1 rounded-md border border-border object-contain"
                    />
                    {state === "failed" && (
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => void upload(picture)}
                        >
                            <RotateCw aria-hidden className="size-4" />
                            Retry
                        </button>
                    )}
                    <button
                        type="button"
                        aria-label="Remove the photo"
                        className={actionClass}
                        disabled={state === "busy"}
                        onClick={() => {
                            setPicture(undefined);
                            setState("empty");
                            onPhoto(undefined);
                            onUpload?.(undefined);
                        }}
                    >
                        <X aria-hidden className="size-5" />
                    </button>
                </div>
            ) : (
                <div className="flex gap-2">
                    <FileButton
                        label={label}
                        icon={Camera}
                        camera
                        onFile={pick}
                    />
                    <FileButton label="Gallery" icon={Images} onFile={pick} />
                </div>
            )}
            <p role="status" className="text-[13px] empty:hidden">
                {state === "busy" && "Uploading…"}
                {state === "failed" && "Upload failed"}
                {state === "unreadable" && "This picture cannot be read"}
            </p>
        </div>
    );
};
