/** Rules kept under a name: save, use, pass on as a file or as text. */
import { useStore } from "@nanostores/react";
import { type FormEvent, useRef, useState } from "react";
import { toast } from "react-toastify";

import {
    actionClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import {
    Check,
    ClipboardCopy,
    ClipboardPaste,
    Download,
    Save,
    Share2,
    Trash2,
    Upload,
} from "@/components/icons";
import { Sheet } from "@/components/share/parts";
import { isLocked, roundPlan } from "@/lib/game/ledger";
import {
    applyRuleSet,
    deleteRuleSet,
    importRuleSet,
    type RuleSet,
    ruleSetChanges,
    ruleSets,
    ruleSetText,
    rulesNow,
    saveRuleSet,
} from "@/lib/game/ruleSets";
import { hider } from "@/lib/hider";
import { cn } from "@/lib/utils";

const iconClass =
    "flex size-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const pair = "flex gap-2 [&>button]:min-w-0 [&>button]:flex-1";

const fileName = (name: string) =>
    `jetlag-rules-${
        name
            .normalize("NFD")
            .replace(/\p{Diacritic}/gu, "")
            .replace(/[^a-z0-9]+/gi, "-")
            .replace(/^-|-$/g, "")
            .toLowerCase() || "set"
    }.json`;

const toFile = (set: RuleSet) => {
    const url = URL.createObjectURL(
        new Blob([ruleSetText(set)], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName(set.name);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const UseSheet = ({ set, onClose }: { set: RuleSet; onClose: () => void }) => {
    const now = useStore(rulesNow);
    const locked = useStore(isLocked);
    const others = useStore(hider).enabled ? "seekers" : "hiders";
    const changes = ruleSetChanges(set, now);
    return (
        <Sheet label="Use saved rules" onDismiss={onClose}>
            <h2 className="break-words text-[17px] font-semibold">
                Use “{set.name}”?
            </h2>
            {changes.length ? (
                <ul className="flex list-disc flex-col gap-1 pl-5 text-[15px]">
                    {changes.map((text) => (
                        <li key={text}>{text}</li>
                    ))}
                </ul>
            ) : (
                <p className="text-[15px]">These rules are in use already.</p>
            )}
            <div className={pair}>
                <button type="button" className={actionClass} onClick={onClose}>
                    {changes.length ? "Cancel" : "Close"}
                </button>
                {changes.length > 0 && (
                    <button
                        type="button"
                        className={primaryClass}
                        onClick={() => {
                            if (applyRuleSet(set) === "changed") {
                                toast.success(`Now playing by “${set.name}”`);
                            }
                            onClose();
                        }}
                    >
                        {locked ? `Ask the ${others}` : "Use"}
                    </button>
                )}
            </div>
        </Sheet>
    );
};

const ExportSheet = ({
    set,
    onClose,
}: {
    set: RuleSet;
    onClose: () => void;
}) => (
    <Sheet label="Export rules" onDismiss={onClose}>
        <h2 className="break-words text-[17px] font-semibold">
            Export “{set.name}”
        </h2>
        <p className="text-[13px] text-muted-foreground">
            The others import it in their own settings.
        </p>
        <div className={pair}>
            <button
                type="button"
                className={actionClass}
                onClick={() => {
                    toFile(set);
                    onClose();
                }}
            >
                <Download aria-hidden className="size-4 shrink-0" />
                File
            </button>
            <button
                type="button"
                className={actionClass}
                onClick={async () => {
                    try {
                        await navigator.clipboard.writeText(ruleSetText(set));
                        toast.success("Copied. Paste it into a message.");
                        onClose();
                    } catch {
                        toast.error("Could not copy. Use the file instead.");
                    }
                }}
            >
                <ClipboardCopy aria-hidden className="size-4 shrink-0" />
                Copy text
            </button>
        </div>
    </Sheet>
);

const Line = ({
    set,
    inUse,
    onUse,
    onExport,
}: {
    set: RuleSet;
    inUse: boolean;
    onUse: () => void;
    onExport: () => void;
}) => {
    const [sure, setSure] = useState(false);
    if (sure) {
        return (
            <li className="flex min-h-14 items-center gap-2 py-1.5">
                <span className="min-w-0 flex-1 break-words text-[15px]">
                    Delete “{set.name}”?
                </span>
                <button
                    type="button"
                    className={cn(actionClass, "shrink-0")}
                    onClick={() => setSure(false)}
                >
                    Keep
                </button>
                <button
                    type="button"
                    className={cn(primaryClass, "shrink-0")}
                    onClick={() => deleteRuleSet(set.name)}
                >
                    Delete
                </button>
            </li>
        );
    }
    return (
        <li className="flex min-h-14 items-center gap-1 py-1.5">
            <span className="min-w-0 flex-1 break-words text-[15px]">
                {set.name}
            </span>
            {inUse ? (
                <span className="flex shrink-0 items-center gap-1 px-2 text-[13px] text-muted-foreground">
                    <Check aria-hidden className="size-4" />
                    In use
                </span>
            ) : (
                <button
                    type="button"
                    aria-label={`Use ${set.name}`}
                    className={cn(actionClass, "shrink-0")}
                    onClick={onUse}
                >
                    Use
                </button>
            )}
            <button
                type="button"
                aria-label={`Export ${set.name}`}
                className={iconClass}
                onClick={onExport}
            >
                <Share2 aria-hidden className="size-4" />
            </button>
            <button
                type="button"
                aria-label={`Delete ${set.name}`}
                className={iconClass}
                onClick={() => setSure(true)}
            >
                <Trash2 aria-hidden className="size-4" />
            </button>
        </li>
    );
};

/** Which of the saved ones is in use, for the row which opens this. */
export const useRulesInUse = () => {
    const now = useStore(rulesNow);
    // Both change what counts as different
    useStore(isLocked);
    useStore(roundPlan);
    return useStore(ruleSets).filter((x) => !ruleSetChanges(x, now).length);
};

export const SavedRules = () => {
    const all = useStore(ruleSets);
    const inUse = useRulesInUse();
    const [name, setName] = useState("");
    const [using, setUsing] = useState<RuleSet | null>(null);
    const [exporting, setExporting] = useState<RuleSet | null>(null);
    const file = useRef<HTMLInputElement>(null);
    const replaces = all.some(
        (x) => x.name.toLowerCase() === name.trim().toLowerCase(),
    );

    const save = (event: FormEvent) => {
        event.preventDefault();
        if (!name.trim()) return;
        if (!saveRuleSet(name)) {
            toast.error("Too long to save. Shorten your curse cards first.");
            return;
        }
        toast.success(`Saved “${name.trim()}”`);
        setName("");
    };
    /** Kept first; whether to use it is asked next. */
    const load = (text: string) => {
        try {
            setUsing(importRuleSet(text));
        } catch (error) {
            toast.error((error as Error).message);
        }
    };

    return (
        <div className="flex flex-col gap-3">
            {all.length > 0 && (
                <ul className="flex flex-col divide-y">
                    {all.map((set) => (
                        <Line
                            key={set.name}
                            set={set}
                            inUse={inUse.includes(set)}
                            onUse={() => setUsing(set)}
                            onExport={() => setExporting(set)}
                        />
                    ))}
                </ul>
            )}
            <form className="flex gap-2" onSubmit={save}>
                <input
                    className={inputClass}
                    aria-label="Name for the rules of now"
                    placeholder="Save current rules as"
                    maxLength={40}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                />
                <button
                    type="submit"
                    className={cn(primaryClass, "shrink-0")}
                    disabled={!name.trim()}
                >
                    <Save aria-hidden className="size-4" />
                    {replaces ? "Replace" : "Save"}
                </button>
            </form>
            <input
                ref={file}
                type="file"
                accept="application/json,.json,text/plain,.txt"
                className="hidden"
                onChange={(e) => {
                    const chosen = e.target.files?.[0];
                    e.target.value = "";
                    chosen
                        ?.text()
                        .then(load)
                        .catch(() => toast.error("Could not read the file"));
                }}
            />
            <div className={pair}>
                <button
                    type="button"
                    className={actionClass}
                    onClick={() => file.current?.click()}
                >
                    <Upload aria-hidden className="size-4 shrink-0" />
                    Import file
                </button>
                <button
                    type="button"
                    className={actionClass}
                    onClick={async () => {
                        try {
                            load(await navigator.clipboard.readText());
                        } catch {
                            toast.error(
                                "Could not read the clipboard. Allow pasting and retry.",
                            );
                        }
                    }}
                >
                    <ClipboardPaste aria-hidden className="size-4 shrink-0" />
                    Paste text
                </button>
            </div>
            <p className="text-[13px] text-muted-foreground">
                With game size, zone radius, hiding time, photo questions and
                numbered curse cards. Without area and stations.
            </p>
            {using && <UseSheet set={using} onClose={() => setUsing(null)} />}
            {exporting && (
                <ExportSheet
                    set={exporting}
                    onClose={() => setExporting(null)}
                />
            )}
        </div>
    );
};
