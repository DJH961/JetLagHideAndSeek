/** The rules of holding a control, apart from the screen. */
import { persistentAtom } from "@nanostores/persistent";
import { atom, computed } from "nanostores";

import { focusedQuestion, panelSize, showQuestion } from "@/lib/appearance";
import { questions } from "@/lib/context";
import { travels } from "@/lib/game/ledger";
import { arrived, type Touch } from "@/lib/share/drafting";
import { players, stageOf } from "@/lib/share/gameRoom";
import { room } from "@/lib/share/roomSession";

/** Who made a draft, by question key; "" for those of this phone. */
export const makers = persistentAtom<Record<number, string>>(
    "draftMakers",
    {},
    { encode: JSON.stringify, decode: JSON.parse },
);
arrived.listen((added) => {
    if (added) makers.set({ ...makers.get(), [added.key]: added.by });
});
// One which was there before this phone joined: whoever sent it first or last
room.listen((session) => {
    if (!session) return;
    const known = makers.get();
    const fresh: Record<number, string> = {};
    for (const { key } of questions.get()) {
        if (key in known) continue;
        const by = session.state.records[`q:${key}`]?.clientId;
        if (!by) continue;
        if (by === session.clientId) fresh[key] = "";
        else {
            const name = players.get().find((p) => p.clientId === by)?.name;
            if (name) fresh[key] = name;
        }
    }
    if (Object.keys(fresh).length) makers.set({ ...known, ...fresh });
});

/** The one expanded card; undefined until chosen, which means the newest. */
export const openCard = atom<number | null | undefined>(undefined);

/** The draft of another seeker which is only looked at, not changed. */
export const looking = atom<number | null>(null);

const hiddenDrafts = persistentAtom<number[]>("hiddenDrafts", [], {
    encode: JSON.stringify,
    decode: JSON.parse,
});
/** Drafts off my own map. Once asked or under way they are there again. */
export const awayDrafts = computed(
    [hiddenDrafts, questions, travels],
    (hidden, all, started): ReadonlySet<number> =>
        new Set(
            all
                .filter(
                    (q) =>
                        hidden.includes(q.key) &&
                        stageOf(q) === "draft" &&
                        !started.some((t) => t.key === q.key),
                )
                .map((q) => q.key),
        ),
);
/** Only on this phone; the others go on seeing it. */
export const putAway = (key: number, away: boolean) => {
    // Forgets the ones which are gone or asked by now
    const others = [...awayDrafts.get()].filter((k) => k !== key);
    hiddenDrafts.set(away ? [...others, key] : others);
    if (away) lookAway(key);
};

/** Opens all of a draft: its card here and its preview on the map. */
export const lookAt = (key: number) => {
    putAway(key, false);
    panelSize.set("half");
    looking.set(key);
    showQuestion(key, "questions");
};
/** Back to the faint pin on the map, as if it had never been opened. */
export const lookAway = (key: number) => {
    if (looking.get() === key) looking.set(null);
    if (focusedQuestion.get() === key) focusedQuestion.set(null);
};
questions.listen((all) => {
    const key = looking.get();
    if (
        key !== null &&
        !all.some((q) => q.key === key && stageOf(q) === "draft")
    ) {
        looking.set(null);
    }
});

/** Who holds one control of a question; `drafting` drops old touches. */
export const holderOf = (
    all: Record<string, Touch>,
    questionKey: number,
    control: string,
) => all[`${questionKey}:${control}`] ?? null;

/** Who is at this draft right now, to ask before sending. */
export const busyWith = (all: Record<string, Touch>, questionKey: number) =>
    Object.entries(all).find(([id]) => id.startsWith(`${questionKey}:`))?.[1]
        .name ?? null;

const COLORS = ["#1F6FB2", "#A84300", "#6A3D9A", "#0B6E50", "#A01B62"];

/** The same colour for a name on every phone. */
export const playerColor = (name: string) =>
    COLORS[
        [...name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % COLORS.length
    ];

/** What another seeker did to what I had changed, for the card. */
export const clashText = (by: string, fields: string[]) =>
    fields.some((f) => /^(lat|lng)/.test(f))
        ? `${by} moved the pin too`
        : `${by} changed this too`;
