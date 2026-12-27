import { toast } from "react-toastify";

const shareable = (files: File[]) => !!navigator.canShare?.({ files });

/** False when nothing was shared, for example because it was closed. */
export const shareFiles = async (files: File[]) => {
    if (!shareable(files)) {
        toast.error(
            "This phone cannot share pictures from here. Send them from your photo gallery.",
            { toastId: "photo-share" },
        );
        return false;
    }
    try {
        await navigator.share({ files });
        return true;
    } catch {
        return false;
    }
};

/** Through the share sheet where there is one (iPhones save from there). */
export const savePicture = async (file: File) => {
    if (shareable([file]) && window.matchMedia("(pointer: coarse)").matches) {
        await shareFiles([file]);
        return;
    }
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
};
