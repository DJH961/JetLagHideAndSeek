/**
 * Combines two edits of the same draft question, field by field, so that two
 * seekers can work on it at once. Pure, and without knowledge of the room.
 */
import { same } from "./room";

interface Shared {
    id: string;
    key: number;
    data: Record<string, unknown>;
}

export interface MergeOptions {
    /** Decides a field both changed: the later edit wins. */
    mineIsLater?: boolean;
    /** What was sent before without hearing back; see `markSent`. */
    sent?: unknown[];
}

export interface MergedQuestion {
    value: unknown;
    /** What the losing side had, to offer it again: `{ ...data, ...lost }`. */
    lost: Record<string, unknown>;
    /** Whose edit it was, by the same field names. */
    lostBy: Record<string, "mine" | "theirs">;
}

/** Fields that only make sense together count as one. */
const GROUPS = [
    ["lat", "lng"],
    ["latA", "lngA"],
    ["latB", "lngB"],
    ["radius", "unit"],
    // The type of question and what is only valid for that type
    [
        "type",
        "locationType",
        "local",
        "cat",
        "geo",
        "line",
        "lengthComparison",
        "places",
        "location",
    ],
];
/** What a change of type may set as well. */
const TYPE_BOUND = [...GROUPS[3], ...GROUPS[4]];
/** Not something a person typed in. */
const STATE_FIELDS = ["submittedAt", "answered"];

const isQuestion = (value: any): value is Shared =>
    !!value &&
    typeof value === "object" &&
    typeof value.id === "string" &&
    !!value.data &&
    typeof value.data === "object";

/** Like `stageOf`: old questions without `answered` count as answered. */
const isDraft = (value: Shared) =>
    value.data.submittedAt === undefined && value.data.answered === false;

/** The fields which count as one with `field`, itself included. */
export const groupOf = (field: string) =>
    GROUPS.find((group) => group.includes(field)) ?? [field];

/**
 * For `trackLocal`: whether an edit of `base` (null: a new record) may be
 * combined with those of others. Only drafts are; what was sent never is.
 */
export const isCombinable = (key: string, base: unknown, value: unknown) => {
    const from = base ?? value;
    return key.startsWith("q:") && isQuestion(from) && isDraft(from);
};

/**
 * `mine` and `theirs` were both made from the draft `base`. Undefined if they
 * can't be combined, so that the later one wins as a whole.
 *
 * A question somebody sent is taken as it is, so that the hiders see exactly
 * what was asked; if both sent it, the one that got there first counts.
 */
export function mergeQuestion(
    base: unknown,
    mine: unknown,
    theirs: unknown,
    { mineIsLater = false, sent = [] }: MergeOptions = {},
): MergedQuestion | undefined {
    // A new question which arrived although no answer said so
    const from = base ?? sent[0];
    if (!isQuestion(from) || !isQuestion(mine) || !isQuestion(theirs)) return;
    if (!isDraft(from)) return;

    const pick = (q: Shared, fields: string[]) => fields.map((f) => q.data[f]);
    const fields = new Set(
        [from, mine, theirs].flatMap((q) => Object.keys(q.data)),
    );
    for (const field of STATE_FIELDS) fields.delete(field);
    const groups = [
        ...GROUPS.map((group) => group.filter((f) => fields.has(f))),
        ...[...fields]
            .filter((f) => !GROUPS.some((group) => group.includes(f)))
            .map((f) => [f]),
    ].filter((group) => group.length);

    const lost: MergedQuestion["lost"] = {};
    const lostBy: MergedQuestion["lostBy"] = {};
    const lose = (side: "mine" | "theirs", group: string[]) => {
        const [loser, winner] =
            side === "mine" ? [mine, theirs] : [theirs, mine];
        for (const f of group) {
            if (same(loser.data[f], winner.data[f])) continue;
            lost[f] = loser.data[f];
            lostBy[f] = side;
        }
    };

    const known = [from, ...sent.filter(isQuestion)];
    // Also what I set, sent and then put back
    const changedByMe = (group: string[]) =>
        known.some((q) => !same(pick(mine, group), pick(q, group)));
    // What I sent earlier and they left alone is not their edit
    const changedByThem = (group: string[]) =>
        known.every((q) => !same(pick(theirs, group), pick(q, group)));

    const whole = (side: "mine" | "theirs"): MergedQuestion => {
        const changed = side === "mine" ? changedByThem : changedByMe;
        for (const group of groups.filter(changed)) {
            lose(side === "mine" ? "theirs" : "mine", group);
        }
        return { value: side === "mine" ? mine : theirs, lost, lostBy };
    };
    if (!isDraft(theirs)) return whole("theirs");
    if (!isDraft(mine)) return whole("mine");
    if (mine.id !== theirs.id) {
        if (mine.id === from.id) return whole("theirs");
        if (theirs.id === from.id) return whole("mine");
        return whole(mineIsLater ? "mine" : "theirs");
    }

    // Whoever alone changed the type wins what depends on it: the other's
    // edit was about a type which is gone.
    const type = ["type", "locationType", "local"];
    const [iSwitched, theySwitched] = [changedByMe(type), changedByThem(type)];
    // Sending the start of a thermometer parks the end pin there: somebody's
    // new aim must not become the real end.
    const started = (q: Shared) => !from.data.endAtStart && !!q.data.endAtStart;
    const iWin = (group: string[]) =>
        group[0] === "latB" && started(mine) !== started(theirs)
            ? started(mine)
            : TYPE_BOUND.includes(group[0]) && iSwitched !== theySwitched
              ? iSwitched
              : mineIsLater;

    const data = { ...theirs.data };
    for (const group of groups) {
        if (!changedByMe(group)) continue;
        if (changedByThem(group)) {
            if (same(pick(mine, group), pick(theirs, group))) continue;
            if (!iWin(group)) {
                lose("mine", group);
                continue;
            }
            lose("theirs", group);
        }
        for (const f of group) {
            if (mine.data[f] === undefined) delete data[f];
            else data[f] = mine.data[f];
        }
    }
    return { value: { ...theirs, data }, lost, lostBy };
}

/**
 * A curse, changed by both sides at once. What the hiders lifted or unblocked
 * stays so, also if a seeker without signal says later that they are done.
 */
export function mergeCurse(
    base: unknown,
    mine: Record<string, unknown>,
    theirs: Record<string, unknown>,
    options: MergeOptions = {},
): Record<string, unknown> {
    const result = mergeSettings(base, mine, theirs, options);
    // One photo or the other, never half of each
    for (const field of [
        "photo",
        "donePhoto",
        "subject",
        "passenger",
        "failed",
    ]) {
        const either = [mine[field], theirs[field]];
        if (
            either[0] &&
            either[1] &&
            !either.some((x) => same(x, result[field]))
        )
            result[field] = either[options.mineIsLater ? 0 : 1];
    }
    const freedAt = (x: unknown) => (isPlain(x) ? x.freedAt : undefined);
    if (result.freedAt !== undefined && freedAt(base) === undefined) {
        result.blocks = false;
        delete result.doneAt;
    }
    return result;
}

const isPlain = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === "object" && !Array.isArray(value);

/**
 * Settings, combined field by field, also within a field which holds further
 * ones. A list counts as one value.
 */
export function mergeSettings(
    base: unknown,
    mine: Record<string, unknown>,
    theirs: Record<string, unknown>,
    { mineIsLater = false, sent = [] }: MergeOptions = {},
): Record<string, unknown> {
    const known = [base, ...sent].map((x) => (isPlain(x) ? x : {}));
    const result = { ...theirs };
    for (const field of new Set(
        [...known, mine, theirs].flatMap((x) => Object.keys(x)),
    )) {
        const [ours, others] = [mine[field], theirs[field]];
        const before = known.map((x) => x[field]);
        if (before.every((x) => same(ours, x))) continue;
        if (isPlain(ours) && isPlain(others)) {
            result[field] = mergeSettings(before[0], ours, others, {
                mineIsLater,
                sent: before.slice(1),
            });
            continue;
        }
        const theyChanged = before.every((x) => !same(others, x));
        if (theyChanged && !mineIsLater) continue;
        if (ours === undefined) delete result[field];
        else result[field] = ours;
    }
    return result;
}
