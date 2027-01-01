/**
 * The picture and colour of each player, shared with the room only. By the
 * name of the player, as results and hiders are known by name: two of the same
 * name share one. Everybody may change those of everybody, the newest counts.
 */
import { persistentAtom } from "@nanostores/persistent";
import { computed } from "nanostores";

import { gameClock, gameNow, results } from "@/lib/game/ledger";
import { players } from "@/lib/share/gameRoom";
import { roomName } from "@/lib/share/incoming";
import type { TrackedRecord } from "@/lib/share/room";
import { publishRecords, room } from "@/lib/share/roomSession";

export interface Look {
    /** A small square picture as a data URL. */
    picture?: string;
    /** One of `PLAYER_COLORS`. */
    color: string;
}

export const PLAYER_COLORS: Record<string, [string, string]> = {
    yellow: ["#FFC048", "#F0A01A"],
    blue: ["#4B8FC9", "#24598A"],
    red: ["#EC4A4A", "#A51214"],
    teal: ["#3AA899", "#17695F"],
    purple: ["#8A68A8", "#5B3F78"],
    orange: ["#F77940", "#C24E17"],
};
const COLORS = Object.keys(PLAYER_COLORS);

/** The flat tile behind letters and their colour: white is unreadable on yellow. */
export const tileOf = (color: string) =>
    color === "yellow"
        ? { fill: PLAYER_COLORS.yellow[0], text: "#1b2838" }
        : {
              fill: (PLAYER_COLORS[color] ?? PLAYER_COLORS.blue)[1],
              text: "#fff",
          };

/** What somebody chose. Without a picture it was removed. */
export interface Chosen {
    name: string;
    picture?: string;
    /** Absent while nobody picked one: then the app finds a free one. */
    color?: string;
    /** When it was chosen; also keeps an old one from replacing a newer one. */
    at: number;
}

/* Records */

/** The server can read keys, so there is no name in them. */
const PREFIX = "q:look-";
const newKey = () => `${PREFIX}${crypto.randomUUID().slice(0, 13)}`;

/** Longer than `MAX_PICTURE`, for what later versions may send. */
const MAX_RECEIVED = 60_000;
export const PICTURE = /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/;

export const parseLook = (value: unknown): Chosen | null => {
    const { name, picture, color, at } = (value ?? {}) as Partial<Chosen>;
    if (typeof name !== "string" || !name || !Number.isFinite(at)) return null;
    const isPicture =
        typeof picture === "string" &&
        picture.length <= MAX_RECEIVED &&
        PICTURE.test(picture);
    return {
        name,
        at: at!,
        ...(isPicture && { picture }),
        ...(COLORS.includes(color!) && { color }),
    };
};

type Kept = Chosen & { key: string };

/** The newest of each player; two phones may have made one at the same time. */
const looksIn = (records: Record<string, TrackedRecord>) => {
    const found: Record<string, Kept> = {};
    for (const key of Object.keys(records).sort()) {
        if (!key.startsWith(PREFIX)) continue;
        const look = parseLook(records[key].value);
        if (!look) continue;
        if (!found[look.name] || look.at >= found[look.name].at) {
            found[look.name] = { ...look, key };
        }
    }
    return found;
};

/**
 * The same on this phone: for playing without a room, for the next room, and
 * in case an older version of the app clears the room's with a new round.
 */
const kept = persistentAtom<{
    /** The last room; the looks of its players stay there. */
    room: string | null;
    /** My name there. */
    me: string;
    list: Record<string, Kept>;
}>(
    "playerLooks",
    { room: null, me: "", list: {} },
    { encode: JSON.stringify, decode: JSON.parse },
);

/** Pictures are long; whoever chose one also gave it a new time. */
const print = (list: Record<string, Kept>) =>
    Object.keys(list)
        .sort()
        .map((name) => `${name}\n${list[name].key}\n${list[name].at}`)
        .join("\n");

/** Tells the room what it does not know, and keeps what it does. */
const compare = () => {
    const session = room.get();
    // Before the first answer nobody knows what the room has
    if (!session || session.state.clockOffset === null) return;
    const list = looksIn(session.state.records);
    const old = kept.get();
    const sameRoom = old.room === session.id;
    const wanted = sameRoom ? Object.values(old.list) : [];
    const mine = old.list[old.me];
    if (mine && !(sameRoom && old.me === session.name)) {
        wanted.push({ ...mine, name: session.name, key: newKey() });
    }
    const news: Record<string, Chosen> = {};
    for (const { key: own, ...look } of wanted) {
        const there = list[look.name];
        if (!look.name || (there && there.at >= look.at)) continue;
        const key = there?.key ?? own;
        news[key] = look;
        list[look.name] = { ...look, key };
    }
    if (
        !sameRoom ||
        old.me !== session.name ||
        print(old.list) !== print(list)
    ) {
        kept.set({ room: session.id, me: session.name, list });
    }
    if (Object.keys(news).length) publishRecords(news, { soon: true });
};

/** Returns the function which stops it again. */
export const startLooks = () => {
    let planned = false;
    return room.subscribe(() => {
        if (planned) return;
        planned = true;
        // Not within a sync, which is not done with the map yet
        queueMicrotask(() => {
            planned = false;
            compare();
        });
    });
};

/** For any player, also one who is not here. A null picture removes it. */
export const setLook = (
    name: string,
    change: { picture?: string | null; color?: string },
) => {
    const session = room.get();
    const old = kept.get();
    const known = session ? looksIn(session.state.records) : old.list;
    const before = known[name];
    const picture =
        change.picture === undefined ? before?.picture : change.picture;
    const color = change.color ?? before?.color;
    const look: Chosen = {
        name,
        at: Math.max(Math.round(gameNow()), (before?.at ?? 0) + 1),
        ...(picture && { picture }),
        ...(color && { color }),
    };
    const key = before?.key ?? newKey();
    if (session) publishRecords({ [key]: look }, { soon: true });
    kept.set({
        room: session?.id ?? old.room,
        me: session?.name ?? (old.me || roomName.get()),
        list: { ...known, [name]: { ...look, key } },
    });
};

/* What is shown */

const hashOf = (name: string) => {
    let sum = 0;
    for (const c of name) sum += c.charCodeAt(0);
    return sum;
};

/** The colour of the name, or the next one the fewest have. */
const freeColor = (name: string, used: string[]) => {
    const count = (color: string) => used.filter((c) => c === color).length;
    const least = Math.min(...COLORS.map(count));
    const from = hashOf(name) % COLORS.length;
    return [...COLORS.slice(from), ...COLORS.slice(0, from)].find(
        (color) => count(color) === least,
    )!;
};

/** Chosen colours stay; the others get free ones, the same on every phone. */
export const looksOf = (names: string[], chosen: Record<string, Chosen>) => {
    const all: Record<string, Look> = {};
    const list = [...new Set(names)].filter(Boolean).sort();
    for (const name of list) {
        const { color, picture } = chosen[name] ?? {};
        if (color) all[name] = { color, ...(picture && { picture }) };
    }
    const used = Object.values(all).map((look) => look.color);
    for (const name of list) {
        if (all[name]) continue;
        const color = freeColor(name, used);
        used.push(color);
        const picture = chosen[name]?.picture;
        all[name] = { color, ...(picture && { picture }) };
    }
    return all;
};

let last: { text: string; value: Record<string, Look> } = {
    text: "",
    value: {},
};
/** Everybody this phone knows of: here, or in a round of this game. */
export const looks = computed(
    [room, kept, players, results, gameClock],
    (session, own, here, rounds, clock): Record<string, Look> => {
        const chosen = session ? looksIn(session.state.records) : own.list;
        const names = [
            ...Object.keys(chosen),
            ...here.map((p) => p.name),
            ...rounds.flatMap((r) => r.names),
            ...(clock?.hiders ?? []).map((h) => h.name),
        ];
        // The room changes with every sync, these rarely
        const text = `${print(chosen)}\n\n${[...new Set(names)].sort().join("\n")}`;
        if (text !== last.text) last = { text, value: looksOf(names, chosen) };
        return last.value;
    },
);

/** Always the same colour for a name without a choice. */
export const lookOf = (all: Record<string, Look>, name: string): Look =>
    all[name] ?? {
        color: freeColor(
            name,
            Object.values(all).map((look) => look.color),
        ),
    };

/* Letters, for those without a picture */

/** Longer ones are too small to read. */
const MOST_LETTERS = 3;

/**
 * As many letters as tell the names apart: "N", "AN" and "AM" for Nazan, Ansh
 * and Amin. If three are not enough, the first one and that of the surname.
 */
export const initialsOf = (names: string[]): Record<string, string> => {
    const lettersOf = (name: string) => [...name.replace(/\s+/g, "")];
    const write = (letters: string[]) => letters.join("").toUpperCase();
    const list = [...new Set(names)].sort(
        (a, b) => lettersOf(a).length - lettersOf(b).length || (a < b ? -1 : 1),
    );
    const starts = (name: string, count: number) =>
        write(lettersOf(name).slice(0, count));
    const found: Record<string, string> = {};
    const taken = new Set<string>();
    const give = (name: string, text: string) => {
        if (!text || taken.has(text)) return false;
        taken.add(text);
        found[name] = text;
        return true;
    };
    const left = list.filter((name) => {
        for (let count = 1; count <= MOST_LETTERS; count++) {
            const text = starts(name, count);
            const shared = list.some(
                (other) => other !== name && starts(other, count) === text,
            );
            if (!shared && give(name, text)) return false;
        }
        return true;
    });
    for (const name of left) {
        const letters = lettersOf(name);
        if (!letters.length) {
            found[name] = "?";
            continue;
        }
        const words = name.trim().split(/\s+/);
        const surname = words.length > 1 ? [...words.at(-1)!][0] : "";
        const first = letters[0].toUpperCase();
        // "MAT" and "MAC" for Marta and Marco
        const alike = left
            .filter((o) => o !== name && starts(o, 3) === starts(name, 3))
            .map(lettersOf);
        const other =
            letters.find(
                (c, i) => i > 2 && alike.every((o) => (o[i] ?? "") !== c),
            ) ?? letters.at(-1)!;
        if (
            (letters.length <= MOST_LETTERS && give(name, write(letters))) ||
            (surname && give(name, first + surname.toUpperCase())) ||
            give(name, write([...letters.slice(0, 2), other]))
        ) {
            continue;
        }
        for (let i = 2; !give(name, `${first}${i}`); i++);
    }
    return found;
};

/** About the width of a capital in Barlow Semi Condensed, in parts of its size. */
const widthOf = (letter: string) => {
    const plain = letter.normalize("NFD")[0];
    if (/[MW]/.test(plain)) return 0.8;
    if (/[IJ1]/.test(plain)) return 0.4;
    return /[A-Z0-9?]/.test(plain) ? 0.58 : 0.8;
};

/** As tall as the letters can be within this width, but not above `most`. */
export const letterSize = (text: string, width: number, most: number) =>
    Math.min(most, width / [...text].reduce((sum, c) => sum + widthOf(c), 0));

/** Of everybody in `looks`. */
export const initials = computed(looks, (all) => initialsOf(Object.keys(all)));
