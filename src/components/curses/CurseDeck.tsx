/** Set-up: what the numbers on the own curse cards mean, and own curses. */
import { useStore } from "@nanostores/react";
import { useState } from "react";

import { TEXT_BUTTON } from "@/components/cards/shared";
import {
    actionClass,
    boxClass,
    checkClass,
    inputClass,
    primaryClass,
} from "@/components/hider/styles";
import { Pencil, Plus, Trash2, Upload } from "@/components/icons";
import { Note } from "@/components/share/parts";
import {
    cleanNumber,
    type CurseDraft,
    curseNamed,
    DECK_TEMPLATE,
    type DeckCard,
    deckCsv,
    deckDraft,
    decodeDeckFile,
    ownCurses,
    parseDeck,
    removeOwnCurse,
    saveDeck,
    saveOwnCurse,
} from "@/lib/game/curses";
import { curseDeck, isLocked, sizeNow } from "@/lib/game/ledger";
import { curseChoice } from "@/lib/game/localCurses";
import { dropProposal, proposals, propose } from "@/lib/game/proposals";
import { applyDeckDelta, deckDelta, deckText } from "@/lib/game/setupChange";
import { room } from "@/lib/share/roomSession";
import { cn } from "@/lib/utils";

const link = cn(TEXT_BUTTON, "min-h-11");

const download = (name: string, cards: DeckCard[]) => {
    const url = URL.createObjectURL(
        new Blob([deckCsv(cards)], { type: "text/csv" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
};

interface Entry {
    number: string;
    name: string;
    task: string;
    minutes: string;
    blocks: boolean;
}

const EMPTY: Entry = {
    number: "",
    name: "",
    task: "",
    minutes: "",
    blocks: false,
};

/** For a numbered card, or without `numbered` for an own curse. */
const EntryForm = ({
    start,
    numbered,
    taken,
    onSave,
    onCancel,
}: {
    start: Entry;
    numbered: boolean;
    taken: string[];
    onSave: (entry: Entry) => void;
    onCancel: () => void;
}) => {
    const [entry, setEntry] = useState(start);
    const choice = useStore(curseChoice);
    const set = (changes: Partial<Entry>) =>
        setEntry((old) => ({ ...old, ...changes }));
    const number = cleanNumber(entry.number);
    const used = numbered && taken.includes(number);
    const rename = (name: string) => {
        const known = curseNamed(name);
        set({ name, ...(known && { blocks: known.blocks }) });
    };
    return (
        <form
            className="flex flex-col gap-2 rounded-md border border-input p-2"
            onSubmit={(event) => {
                event.preventDefault();
                onSave({ ...entry, number, name: entry.name.trim() });
            }}
        >
            <div className="flex gap-2">
                {numbered && (
                    <input
                        className={cn(inputClass, "w-20 shrink-0")}
                        aria-label="Number"
                        placeholder="No."
                        maxLength={8}
                        value={entry.number}
                        onChange={(e) => set({ number: e.target.value })}
                    />
                )}
                <input
                    className={inputClass}
                    aria-label="Name"
                    placeholder="Name"
                    list="curse-names"
                    maxLength={60}
                    value={entry.name}
                    onChange={(e) => rename(e.target.value)}
                />
                <datalist id="curse-names">
                    {choice.map((c) => (
                        <option key={c.id} value={c.name} />
                    ))}
                </datalist>
            </div>
            <textarea
                className={cn(inputClass, "py-2")}
                aria-label="What to do"
                placeholder={
                    curseNamed(entry.name)
                        ? "What to do (empty: as usual)"
                        : "What to do"
                }
                rows={2}
                maxLength={300}
                value={entry.task}
                onChange={(e) => set({ task: e.target.value })}
            />
            <div className="flex items-center gap-3">
                <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    className={cn(inputClass, "w-24")}
                    aria-label="Minutes"
                    placeholder="Minutes"
                    value={entry.minutes}
                    onChange={(e) => set({ minutes: e.target.value })}
                />
                <label className={checkClass}>
                    <input
                        type="checkbox"
                        className={boxClass}
                        checked={entry.blocks}
                        onChange={(e) => set({ blocks: e.target.checked })}
                    />
                    Blocks questions
                </label>
            </div>
            {used && <Note>Number {number} is already used.</Note>}
            <div className="flex gap-2 [&>button]:flex-1">
                <button
                    type="button"
                    className={actionClass}
                    onClick={onCancel}
                >
                    Cancel
                </button>
                <button
                    type="submit"
                    className={primaryClass}
                    disabled={
                        !entry.name.trim() || (numbered && (!number || used))
                    }
                >
                    Save
                </button>
            </div>
        </form>
    );
};

const Line = ({
    number,
    name,
    edit,
    remove,
}: {
    number?: string;
    name: string;
    edit?: () => void;
    remove?: () => void;
}) => (
    <li className="flex min-h-11 items-center gap-2 text-[15px]">
        {number && <b className="w-10 shrink-0 tabular-nums">{number}</b>}
        <span className="min-w-0 flex-1 break-words">{name}</span>
        {edit && (
            <button
                type="button"
                aria-label={`Edit ${name}`}
                className={cn(actionClass, "shrink-0 px-0 min-w-11")}
                onClick={edit}
            >
                <Pencil aria-hidden className="size-4" />
            </button>
        )}
        {remove && (
            <button
                type="button"
                aria-label={`Delete ${name}`}
                className={cn(actionClass, "shrink-0 px-0 min-w-11")}
                onClick={remove}
            >
                <Trash2 aria-hidden className="size-4" />
            </button>
        )}
    </li>
);

const entryOf = (card: DeckCard | CurseDraft, blocks: boolean): Entry => ({
    number: card.number ?? "",
    name: card.name,
    task: card.task,
    minutes: String(card.minutes ?? ""),
    blocks,
});

const Numbered = () => {
    const real = useStore(curseDeck)?.cards ?? [];
    /** As it would be, with what was not asked for yet. */
    const cards = applyDeckDelta(
        real,
        useStore(proposals).deck?.change.records?.deck,
    );
    const locked = useStore(isLocked);
    const size = useStore(sizeNow);
    /** The number being edited, "" for a new one. */
    const [editing, setEditing] = useState<string | null>(null);
    const [preview, setPreview] = useState<ReturnType<typeof parseDeck>>();
    const [sure, setSure] = useState(false);

    const save = (list: DeckCard[]) => {
        const next = [...list].sort((a, b) =>
            a.number.localeCompare(b.number, undefined, { numeric: true }),
        );
        if (!locked) return saveDeck(next, room.get()?.name ?? "");
        const current = curseDeck.get()?.cards ?? [];
        const delta = deckDelta(current, next);
        if (!delta) return dropProposal("deck");
        propose("deck", deckText(current, delta), {
            records: { deck: delta },
        });
    };
    const upload = async (file: File) =>
        setPreview(parseDeck(decodeDeckFile(await file.arrayBuffer())));

    const edited = cards.find((c) => c.number === editing);

    return (
        <section className="flex flex-col gap-2">
            <h3 className="font-show text-[13px]">Numbered curse cards</h3>
            <Note>
                CSV with one card per line. Only number and name are needed, a
                known name fills the rest.
            </Note>
            <table className="w-full border-collapse text-left text-[13px] [&_td]:border [&_td]:border-border [&_td]:px-1 [&_th]:border [&_th]:border-border [&_th]:px-1 max-[359px]:[&_td]:px-0.5 max-[359px]:[&_th]:px-0.5">
                <thead>
                    <tr>
                        <th>number</th>
                        <th>name</th>
                        <th>what to do</th>
                        <th>minutes</th>
                        <th>blocks questions</th>
                    </tr>
                </thead>
                <tbody>
                    {DECK_TEMPLATE.slice(0, 2).map((c) => (
                        <tr key={c.number}>
                            <td>{c.number}</td>
                            <td>{c.name}</td>
                            <td>{c.task}</td>
                            <td>{c.minutes}</td>
                            <td>{c.blocks ? "yes" : ""}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
            {cards.length > 0 && (
                <ul className="flex flex-col divide-y divide-border">
                    {cards.map((c) => (
                        <Line
                            key={c.number}
                            number={c.number}
                            name={c.name}
                            edit={() => setEditing(c.number)}
                            remove={() => save(cards.filter((x) => x !== c))}
                        />
                    ))}
                </ul>
            )}
            {locked && (
                <Note>A game is running: the other side has to agree.</Note>
            )}
            {editing !== null && (
                <EntryForm
                    key={editing}
                    numbered
                    start={
                        edited
                            ? entryOf(edited, deckDraft(edited, size).blocks)
                            : EMPTY
                    }
                    taken={cards
                        .filter((c) => c !== edited)
                        .map((c) => c.number)}
                    onCancel={() => setEditing(null)}
                    onSave={({ number, name, task, minutes, blocks }) => {
                        const known = curseNamed(name);
                        save([
                            ...cards.filter((c) => c !== edited),
                            {
                                number,
                                name,
                                task: task.trim(),
                                ...(Number(minutes) > 0 && {
                                    minutes: Number(minutes),
                                }),
                                blocks,
                                ...(known && { card: known.id }),
                            },
                        ]);
                        setEditing(null);
                    }}
                />
            )}
            {preview && (
                <div
                    role="group"
                    aria-label="Uploaded list"
                    className="flex flex-col gap-2 rounded-md border-2 border-primary p-2"
                >
                    <p className="text-[15px] font-semibold">
                        {preview.cards.length} cards read
                    </p>
                    {preview.problems.length > 0 && (
                        <ul role="alert" className="text-[13px]">
                            {preview.problems.map((p) => (
                                <li key={p}>{p}</li>
                            ))}
                        </ul>
                    )}
                    <ul className="max-h-40 overflow-y-auto text-[13px]">
                        {preview.cards.map((c) => (
                            <li key={c.number}>
                                <b>{c.number}</b> {c.name}
                            </li>
                        ))}
                    </ul>
                    <div className="flex gap-2 [&>button]:flex-1">
                        <button
                            type="button"
                            className={actionClass}
                            onClick={() => setPreview(undefined)}
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            className={primaryClass}
                            disabled={preview.cards.length === 0}
                            onClick={() => {
                                save(preview.cards);
                                setPreview(undefined);
                            }}
                        >
                            Replace list
                        </button>
                    </div>
                </div>
            )}
            <div className="flex gap-2">
                <button
                    type="button"
                    className={cn(actionClass, "flex-1")}
                    onClick={() => setEditing("")}
                >
                    <Plus aria-hidden className="size-4" />
                    Add card
                </button>
                <label
                    className={cn(
                        primaryClass,
                        "flex-1 cursor-pointer focus-within:ring-2 focus-within:ring-ring",
                    )}
                >
                    <Upload
                        aria-hidden
                        className="size-4 shrink-0 max-[359px]:hidden"
                    />
                    Upload CSV
                    <input
                        type="file"
                        accept=".csv,.tsv,.txt,text/csv,text/plain"
                        className="sr-only"
                        onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void upload(file);
                            event.target.value = "";
                        }}
                    />
                </label>
            </div>
            <div className="flex gap-x-2 [&>button]:flex-1 [&>button]:justify-center">
                <button
                    type="button"
                    className={link}
                    aria-label="Download template"
                    onClick={() => download("curses.csv", DECK_TEMPLATE)}
                >
                    Template
                </button>
                {cards.length > 0 && (
                    <button
                        type="button"
                        className={link}
                        onClick={() => download("curse-cards.csv", cards)}
                    >
                        Save list
                    </button>
                )}
                {cards.length > 0 && (
                    <button
                        type="button"
                        className={link}
                        onClick={() => {
                            if (!sure) return setSure(true);
                            save([]);
                            setSure(false);
                        }}
                    >
                        {sure ? "Yes, clear" : "Clear"}
                    </button>
                )}
            </div>
        </section>
    );
};

const Own = () => {
    const own = useStore(ownCurses);
    const [editing, setEditing] = useState<string | null>(null);
    const edited = own.find((c) => c.name === editing);
    return (
        <section className="flex flex-col gap-2">
            <h3 className="font-show text-[13px] leading-tight">
                Own curses on this phone
            </h3>
            {own.length > 0 && (
                <ul className="flex flex-col divide-y divide-border">
                    {own.map((c) => (
                        <Line
                            key={c.name}
                            name={c.name}
                            edit={() => setEditing(c.name)}
                            remove={() => removeOwnCurse(c.name)}
                        />
                    ))}
                </ul>
            )}
            {editing !== null ? (
                <EntryForm
                    key={editing}
                    numbered={false}
                    taken={[]}
                    start={edited ? entryOf(edited, edited.blocks) : EMPTY}
                    onCancel={() => setEditing(null)}
                    onSave={({ name, task, minutes, blocks }) => {
                        if (edited) removeOwnCurse(edited.name);
                        saveOwnCurse({
                            name,
                            task: task.trim(),
                            minutes:
                                Number(minutes) > 0 ? Number(minutes) : null,
                            blocks,
                            failMinutes: edited?.failMinutes,
                        });
                        setEditing(null);
                    }}
                />
            ) : (
                <button
                    type="button"
                    className={cn(actionClass, "self-start")}
                    onClick={() => setEditing("")}
                >
                    <Plus aria-hidden className="size-4" />
                    Add own curse
                </button>
            )}
        </section>
    );
};

export const CurseDeckSetup = () => (
    <div className="flex flex-col gap-4">
        <Numbered />
        <Own />
    </div>
);
