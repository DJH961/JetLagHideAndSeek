/**
 * Curse of the Hidden Hangman. The word stays on the phone of the hider who
 * chose it, which replies to each letter by itself.
 */
import { secrets, setSecret } from "./curseEffects";
import { changeCurse, lift } from "./curses";
import { curses, gameClock, gameNow, sizeNow } from "./ledger";
import { after, type Curse, overlap } from "./model";
import { MINUTE } from "./rules";

export const WORD_LENGTH = 5;
export const MAX_WRONG = 7;
export const WAIT_MS = 10 * MINUTE;
const LOSSES = { small: 1, medium: 2, large: 3 };

/** Capitals without accents, so that "é" is found with "e". */
export const plainWord = (text: string) =>
    text
        .normalize("NFD")
        .replace(/[^\p{L}]/gu, "")
        .toUpperCase();

export const lookUp = (word: string, letters: string) => ({
    mask: [...word].map((l) => (letters.includes(l) ? l : "_")).join(""),
    wrong: [...new Set(letters)].filter((l) => !word.includes(l)).length,
});

export const setWord = (id: string, text: string) => {
    const word = plainWord(text);
    if (word.length !== WORD_LENGTH) return false;
    const curse = curses.get().find((c) => c.id === id);
    if (!curse) return false;
    setSecret(id, word);
    changeCurse(id, {
        tools: {
            ...curse.tools,
            letters: "",
            seen: "",
            guess: "",
            ...lookUp(word, ""),
        },
    });
    return true;
};

/** Until when the seekers wait after a loss; 0 when they can play. */
export const hangmanWait = (curse: Curse) => {
    const from = Number(curse.tools?.lostAt ?? 0);
    return from ? after(from, WAIT_MS, gameClock.get()?.pauses ?? []) : 0;
};

/** For the phone with the word: replies to what the seekers tried. */
export const replyHangman = () => {
    for (const curse of curses.get()) {
        const { id, card, tools, liftedAt } = curse;
        const word = secrets.get()[id];
        if (card !== "hidden-hangman" || liftedAt || !word || !tools?.mask) {
            continue;
        }
        const letters = String(tools.letters ?? "");
        const guess = String(tools.guess ?? "");
        if (letters === tools.seen && !guess) continue;
        const { mask, wrong: letter } = lookUp(word, letters);
        // A wrong word is a wrong try, like a letter
        const words =
            Number(tools.words ?? 0) + (guess && guess !== word ? 1 : 0);
        const wrong = letter + words;
        if (guess === word || mask === word) {
            changeCurse(id, { tools: { ...tools, mask: word, guess: "" } });
            lift(id);
            continue;
        }
        if (wrong < MAX_WRONG) {
            changeCurse(id, {
                tools: {
                    ...tools,
                    mask,
                    wrong,
                    words,
                    seen: letters,
                    guess: "",
                },
            });
            continue;
        }
        const now = Math.round(gameNow());
        const losses = Number(tools.losses ?? 0) + 1;
        const ran =
            now -
            curse.at -
            overlap(gameClock.get()?.pauses ?? [], curse.at, now);
        setSecret(id, "");
        changeCurse(id, {
            tools: {
                losses,
                lostAt: now,
                last: word,
                mask: "",
                letters: "",
                seen: "",
                guess: "",
                words: 0,
                wrong: 0,
            },
            // After the last one they only wait, then it is over
            ...(losses >= LOSSES[sizeNow.get()] && {
                until: curse.at + ran + WAIT_MS,
            }),
        });
    }
};
