/** Saving the whole map to a file or as text, and loading it again. */
import { toast } from "react-toastify";

import { Button } from "@/components/ui/button";
import { isLocked } from "@/lib/game/ledger";
import {
    parseMapState,
    readMapState,
    replaceMap,
    serializeMapState,
    undoReplace,
} from "@/lib/share/mapState";

export const clipboardText = async () => {
    try {
        return await navigator.clipboard.readText();
    } catch {
        toast.error("Could not read the clipboard. Allow pasting and retry.");
        return null;
    }
};

const errorText = (error: unknown) =>
    error instanceof Error ? error.message : String(error);

/** Swaps the whole map for the given data, with a way back. */
export const loadMap = (text: string) => {
    if (isLocked.get()) {
        toast.error(
            "A whole map would replace this game's questions. Load it after the round.",
        );
        return;
    }
    try {
        replaceMap(parseMapState(text));
    } catch (error) {
        toast.error(`Could not load the map: ${errorText(error)}`);
        return;
    }
    toast.success(<UndoMessage text="Map loaded" undo={undoReplace} />, {
        autoClose: 8000,
    });
};

export const UndoMessage = ({
    text,
    undo,
}: {
    text: string;
    undo: () => unknown;
}) => (
    <div className="flex items-center justify-between gap-2">
        <span>{text}</span>
        <Button variant="outline" size="sm" onClick={() => undo()}>
            Undo
        </Button>
    </div>
);

export const saveToFile = () => {
    try {
        const url = URL.createObjectURL(
            new Blob([serializeMapState(readMapState())], {
                type: "application/json",
            }),
        );
        const link = document.createElement("a");
        const time = new Date()
            .toISOString()
            .replace(/[:.]/g, "-")
            .slice(0, 19);
        link.href = url;
        link.download = `jetlag-hiding-zone-${time}.json`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        toast.success("Map saved to a file");
    } catch (error) {
        toast.error(`Could not save the file: ${errorText(error)}`);
    }
};

export const copyMap = async () => {
    try {
        await navigator.clipboard.writeText(serializeMapState(readMapState()));
        toast.success("Map copied");
    } catch (error) {
        toast.error(`Could not copy the map: ${errorText(error)}`);
    }
};
