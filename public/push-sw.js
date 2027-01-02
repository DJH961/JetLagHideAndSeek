/*
 * Added to the service worker of the app: push and taps on notifications.
 *
 * A push has no content. With what the app left in the "jetlag-push" cache the
 * room is read here, and the same words are built as in
 * `src/lib/share/notify.ts`: keep the two in step (tests/pushNews.test.ts).
 */

const cached = async (name) => {
    try {
        const cache = await caches.open("jetlag-push");
        return await cache.match(new URL(name, self.registration.scope));
    } catch {
        return undefined;
    }
};

/* What the app last said this phone is: "hider" or "seeker". */
const pushRole = async () => (await cached("push-role"))?.text() ?? null;

/* For a server which says what happened. The present one sends nothing. */
const KINDS = {
    curse: "New curse",
    lifted: "Curse lifted",
    freed: "Curse no longer blocks questions",
    done: "Curse done: lift it?",
    travel: "Thermometer started",
};

const kindOf = (data) => {
    try {
        return KINDS[data?.json().kind] ?? null;
    } catch {
        return null;
    }
};

/* The words */

const NEWS_MS = 15 * 60000;
const SLOW_MS = 30 * 60000;

const distance = ({ value, unit }) => {
    if (unit !== "miles") {
        const meters = unit === "meters" ? value : value * 1000;
        if (Math.round(meters) < 1000) return `${Math.round(meters)} m`;
        value = meters / 1000;
        unit = "kilometers";
    }
    const short = unit === "miles" ? "mi" : "km";
    return `${Number(value.toFixed(value < 10 ? 2 : 1))} ${short}`;
};

const LABELS = {
    radius: "Radar",
    thermometer: "Thermometer",
    tentacles: "Tentacles",
    matching: "Matching",
    measuring: "Measuring",
    weather: "Weather",
};

const questionText = ({ id, data }, names = {}) => {
    const name = LABELS[id] ?? "Question";
    if (id === "radius") {
        return `${name} ${distance({ value: data.radius, unit: data.unit })}`;
    }
    if (id === "thermometer") return name;
    const kind =
        id === "tentacles"
            ? data.locationType
            : id === "weather"
              ? data.metric
              : data.type;
    const said =
        names[`${id}:${kind === "local" ? `local:${data.local}` : kind}`] ??
        String(kind ?? "")
            .replace(/-full$/, "")
            .replace(/[_-]/g, " ");
    if (id === "tentacles") {
        const reach = distance({ value: data.radius, unit: data.unit });
        return `${said} within ${reach}`;
    }
    return `${name}: ${said}`;
};

const answerOf = ({ id, data }) => {
    if (id === "radius") return data.within ? "Inside" : "Outside";
    if (id === "thermometer") return data.warmer ? "Warmer" : "Colder";
    if (id === "tentacles") {
        return data.location
            ? String(data.location.properties?.name || "Unnamed place")
            : "Not within reach";
    }
    if (id === "measuring") return data.hiderCloser ? "Closer" : "Further";
    if (id === "weather") return data.higher ? "Higher" : "Lower";
    const length = data.type === "same-length-station" && data.lengthComparison;
    if (length) return length[0].toUpperCase() + length.slice(1);
    return data.same ? "Same" : "Different";
};

const OUTCOMES = {
    veto: "vetoed",
    cannot: "cannot be answered",
    randomize: "randomized",
};

const requestText = (request) => {
    // Never a word about which zone, or where the hiders are
    if (request.type === "zone") return "The hiders ask to change hiding place";
    if (request.type === "delete") {
        return `${request.back ? "Take back" : "Delete"} ${request.label}?`;
    }
    if (request.type === "block") return "Lost time to make good";
    return request.label;
};

const timeText = (at) =>
    new Date(at).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
    });

/* As `after` of `model.ts`: when `ms` have passed, not counting pauses. */
const endOf = (from, ms, pauses = []) => {
    let end = from + ms;
    let done = from;
    for (const pause of [...pauses].sort((a, b) => a.from - b.from)) {
        if (pause.from >= end) break;
        if (pause.to === null) return Infinity;
        end += Math.max(0, pause.to - Math.max(pause.from, done));
        done = Math.max(done, pause.to);
    }
    return end;
};

/*
 * What is news in the records of the room, the newest last. `records` holds
 * `{ value, clientId }` by key; `ctx` is what the app left.
 */
const newsFrom = (records, ctx, now) => {
    const out = [];
    const hiding = ctx.role === "hider";
    const told = new Set(ctx.told);
    const titles = ctx.titles ?? {};
    const numbers = ctx.numbers ?? {};
    let next = Math.max(0, ...Object.values(numbers));
    const say = (at, id, title, body, key = null, important = true) => {
        const tag = `jetlag-${id}`;
        if (!told.has(tag)) out.push({ at, tag, title, body, key, important });
    };
    const value = (key) => records[key]?.value;
    // As the app left them, with what was changed since; see `rests.ts`
    const rests = (ctx.rests ?? [])
        .map((rest) => {
            const cut = value(`q:cut-${rest.id}`);
            const to = !cut ? rest.to : (cut.to ?? Math.min(cut.at, rest.to));
            return { ...rest, to };
        })
        .filter((rest) => rest.to > rest.from);
    const game = value("q:game");
    const pauses = [...(game?.pauses ?? []), ...rests];
    const theirs = Object.entries(records)
        .filter(([, r]) => r.value && r.clientId !== ctx.clientId)
        .sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }));

    const asked = (key, at, label, limit) => {
        const minutes = ctx.noTimer ? undefined : limit;
        if (value(`q:reply-${key}`)) return;
        const left = minutes
            ? endOf(
                  at,
                  // Less where lost time was made good
                  (minutes - (value(`q:short-${key}`)?.minutes ?? 0)) * 60000,
                  pauses,
              ) - now
            : 0;
        if (left > 0 && left <= 90000) {
            const name = numbers[key] ? `Question ${numbers[key]}` : "Question";
            const title = `1 minute left: ${name}`;
            say(now, `minute-${key}-${at}`, title, label, Number(key));
        }
        if (now - at > SLOW_MS) return;
        const tag = `submitted-${key}-${at}`;
        const number =
            numbers[key] ?? (told.has(`jetlag-${tag}`) ? null : ++next);
        say(
            at,
            tag,
            number ? `New question ${number}` : "New question",
            minutes ? `${label}. ${minutes} min to answer` : label,
            Number(key),
        );
    };
    const named = (key) =>
        numbers[key] ? `Question ${numbers[key]}` : "Question";
    const labelOf = (key) => {
        const question = value(`q:${key}`);
        return (
            titles[key] ??
            value(`q:ask-${key}`)?.label ??
            (question ? questionText(question, ctx.names) : "")
        );
    };

    // A "1 minute left" push for what is answered must still show something
    for (const [key, { value: reply }] of Object.entries(records)) {
        const id = /^q:(?:reply|entered)-(.+)$/.exec(key)?.[1];
        if (!hiding || !id || !reply) continue;
        const question = value(`q:${id}`);
        const ask = value(`q:ask-${id}`);
        const at = question?.data?.submittedAt ?? ask?.at;
        const minutes = ask?.minutes ?? ctx.minutes?.[question?.id];
        if (!at || !minutes || ctx.noTimer) continue;
        const end = endOf(at, minutes * 60000, pauses);
        if (Math.abs(end - 60000 - now) > 30000) continue;
        const name = numbers[id] ? `Question ${numbers[id]}` : "Question";
        const title = `${name} is answered`;
        const tag = `minute-${id}-${at}`;
        say(now, tag, title, labelOf(id), Number(id), false);
    }

    if (game && game.foundAt === null) {
        for (const { from, to } of rests) {
            for (const [what, at, steps] of [
                ["start", from, [15, 5, 1]],
                ["end", to, [5, 1]],
            ]) {
                const m = steps.find(
                    (m) => Math.abs(at - m * 60000 - now) <= 45000,
                );
                if (!m) continue;
                const start = what === "start";
                say(
                    now,
                    `rest-${what}-${at}-${m}`,
                    start ? `Rest in ${m} min` : `Rest ends in ${m} min`,
                    start
                        ? `Until ${timeText(to)}. Time stands still, no planning`
                        : "Then the game goes on",
                );
            }
        }
    }

    // As in `hideDeadline.ts`; what is said stays on this phone
    if (hiding && game && game.foundAt === null) {
        const move = (game.pauses ?? []).findLast(
            (p) => p.kind === "move" && p.from <= now,
        );
        const total = move ? move.to - move.from : game.hidingMinutes * 60000;
        const before = 5 * 60000 * Math.min(1, total / (30 * 60000));
        const due = move
            ? move.to - before
            : game.seekFrom
              ? Infinity
              : endOf(game.hidingFrom, total - before, pauses);
        if (Math.abs(due - now) <= 45000) {
            say(
                now,
                `hide-${Math.round(due)}`,
                ctx.station ? "Be in your zone" : "Pick your station",
                `Hiding time ends in ${Math.max(1, Math.round(before / 60000))} min`,
            );
        }
    }

    for (const [key, { value: it }] of theirs) {
        const question = /^q:(-?[\d.e+-]+)$/.exec(key);
        if (question) {
            const id = question[1];
            const data = it.data ?? {};
            const at = data.submittedAt;
            if (at === undefined) continue;
            if (hiding) {
                if (data.answered === false) {
                    const minutes = ctx.minutes?.[it.id];
                    asked(id, at, labelOf(id), minutes);
                }
            } else if (
                data.answered !== false &&
                !value(`q:reply-${id}`) &&
                !value(`q:entered-${id}`) &&
                now - at <= SLOW_MS
            ) {
                const title = `${named(id)} answered: ${answerOf(it)}`;
                say(at, `answered-${id}-`, title, labelOf(id), Number(id));
            }
        } else if (key.startsWith("q:ask-")) {
            if (hiding) asked(String(it.key), it.at, it.label, it.minutes);
        } else if (key.startsWith("q:reply-")) {
            // Nothing of a held back answer before its time
            if (hiding || now < it.revealAt) continue;
            const id = String(it.key);
            const entered = ctx.entered?.[id];
            if (entered !== undefined && it.outcome === "answered") {
                if (now - it.revealAt > SLOW_MS) continue;
                const same = entered === it.label;
                say(
                    it.revealAt,
                    `${same ? "confirmed" : "corrected"}-${id}-${it.at}${same ? "" : `-${it.label}`}`,
                    `${named(id)} ${same ? "confirmed" : "corrected"}: ${it.label}`,
                    same ? "" : labelOf(id),
                    it.key,
                    !same,
                );
                continue;
            }
            const known = ctx.answers?.[`${id}-${it.at}`];
            const corrected =
                known !== undefined && it.label && known !== it.label;
            if (corrected) {
                say(
                    it.revealAt,
                    `corrected-${id}-${it.at}-${it.label}`,
                    `${named(id)} corrected: ${it.label}`,
                    labelOf(id),
                    it.key,
                );
                continue;
            }
            if (known !== undefined || now - it.revealAt > NEWS_MS) continue;
            const question = value(`q:${id}`);
            const photo = !question && value(`q:ask-${id}`);
            const name = `${named(id)}${photo && numbers[id] ? " (photo)" : ""}`;
            const answer =
                question && question.data?.answered !== false
                    ? answerOf(question)
                    : it.label;
            const title =
                it.outcome !== "answered"
                    ? `${name} ${OUTCOMES[it.outcome]}`
                    : `${name} answered${answer ? `: ${answer}` : ""}`;
            const tag = `answered-${id}-${it.at}`;
            say(it.revealAt, tag, title, labelOf(id), it.key);
        } else if (key.startsWith("q:entered-")) {
            const id = String(it.key);
            if (value(`q:reply-${id}`) || now - it.revealAt > NEWS_MS) continue;
            if (hiding) {
                say(
                    it.revealAt,
                    `entered-${id}-${it.at}`,
                    `Seekers entered an answer: ${it.label}`,
                    `${labelOf(id) || "Question"}. Confirm or correct it`,
                    it.key,
                );
            } else {
                say(
                    it.revealAt,
                    `answered-${id}-${it.at}`,
                    `${named(id)} answered: ${it.label}`,
                    `${labelOf(id)}, entered by ${it.entered}`,
                    it.key,
                );
            }
        } else if (key.startsWith("q:travel-")) {
            if (!hiding || now - it.at > NEWS_MS) continue;
            say(
                it.at,
                `travel-${it.key}-${it.at}`,
                "Thermometer started",
                `At least ${distance(it.distance)}`,
            );
        } else if (key.startsWith("q:curse-")) {
            const curse = (what, at, title, body, important) => {
                if (now - at > NEWS_MS) return;
                const id = `curse-${it.id}-${what}`;
                say(at, id, title, body, null, important);
            };
            const { failed, passenger } = it;
            if (failed) {
                const gets = hiding ? "You get" : "The hiders get";
                const by = failed.by || `the ${failed.side}`;
                curse(
                    `failed${failed.at}`,
                    failed.at,
                    `Failed: ${it.name}`,
                    `${gets} ${failed.minutes} min. Said by ${by}`,
                    true,
                );
            }
            if (passenger?.leftAt) {
                curse(
                    "left",
                    passenger.leftAt,
                    `${passenger.name} uses the app again`,
                    `Emergency, ${it.name}`,
                    true,
                );
            }
            const { guess, verdict, guessMinutes } = it.shot ?? {};
            const left = it.at + guessMinutes * 60000 - now;
            if (it.shot && hiding && guess && !verdict) {
                curse(
                    "guess",
                    guess.at,
                    `The seekers guess: ${guess.name}`,
                    "Open the app, it judges the guess",
                    true,
                );
            } else if (it.shot && !hiding && verdict === "wrong") {
                curse(
                    "wrong",
                    guess.at,
                    `Wrong guess: ${guess.name}`,
                    "You are frozen. Stay where you are",
                    true,
                );
            } else if (it.shot && !hiding && !guess && !it.liftedAt) {
                if (left > 0 && left <= 60000) {
                    const title = "1 minute left to guess";
                    curse("minute", now, title, it.name, true);
                }
            }
            if (hiding) {
                if (it.doneAt && !it.liftedAt) {
                    const title = `Seekers are done: ${it.name}`;
                    curse(
                        "done",
                        it.doneAt,
                        title,
                        "Check it and lift it",
                        true,
                    );
                }
            } else if (it.liftedAt && failed?.at === it.liftedAt) {
                // Said above
            } else if (it.liftedAt) {
                const title = `Curse lifted: ${it.name}`;
                curse("lifted", it.liftedAt, title, "", false);
            } else if (it.freedAt) {
                const title = `No longer blocks questions: ${it.name}`;
                curse("freed", it.freedAt, title, "", false);
            } else if (!it.doneAt && !verdict && (it.until ?? Infinity) > now) {
                const title = `Curse: ${it.name}`;
                curse("played", it.at, title, it.task, true);
            }
        } else if (key.startsWith("q:request-")) {
            const mine = (it.by === "hiders") === hiding;
            const skip =
                it.short || it.card ? mine : mine === (it.state === "open");
            if (skip || now - it.at > SLOW_MS) continue;
            const id = `request-${it.id}-${it.state}`;
            const text = requestText(it);
            if (it.type === "delete" && it.short) {
                const missing = distance({ value: it.short, unit: "meters" });
                say(
                    it.at,
                    `${id}-${it.at}`,
                    "Thermometer rejected: too short",
                    `${missing} missing. Travel on from the same start`,
                );
            } else if (it.type === "zone" && it.card) {
                say(
                    it.at,
                    id,
                    "The hiders played Move",
                    "They may change their hiding place",
                );
            } else if (it.state !== "open") {
                const title = it.state === "agreed" ? "Agreed" : "Declined";
                say(it.at, id, title, text);
            } else if (it.type === "zone") {
                say(it.at, id, text, "Agree or decline");
            } else {
                const side = it.by === "hiders" ? "hiders" : "seekers";
                say(it.at, id, `The ${side} ask`, text);
            }
        } else if (key.startsWith("q:trap-")) {
            const station = it.station?.name;
            if (it.sprungAt !== undefined) {
                if (now - it.sprungAt > NEWS_MS) continue;
                say(
                    it.sprungAt,
                    `trap-${it.id}-sprung`,
                    `Time trap gone off: ${station}`,
                    `${it.gained ?? it.minutes} min for the hiders`,
                );
            } else if (!hiding && now - it.at <= NEWS_MS) {
                say(
                    it.at,
                    `trap-${it.id}-placed`,
                    `Time trap at ${station}`,
                    "Passing through gives the hiders time",
                );
            }
        } else if (key.startsWith("q:cut-")) {
            if (now - it.at > NEWS_MS) continue;
            say(
                it.at,
                `cut-${it.id}-${it.at}`,
                it.to
                    ? `Rest until ${timeText(it.to)}`
                    : it.at < it.id
                      ? `No rest at ${timeText(it.id)}`
                      : "Rest is over",
                it.by ? `Changed by ${it.by}` : "",
            );
        } else if (key.startsWith("q:flag-")) {
            const mine = (it.side === "hiders") === hiding;
            if ((mine && !it.all) || it.at > now || now - it.at > NEWS_MS) {
                continue;
            }
            say(
                it.at,
                `flag-${it.id}-${it.at}`,
                it.title,
                [
                    it.key === undefined ? "" : labelOf(String(it.key)),
                    it.detail,
                    it.by &&
                        `${it.id.startsWith("place-") ? "said by" : "by"} ${it.by}`,
                ]
                    .filter(Boolean)
                    .join(", "),
            );
        } else if (key === "q:game") {
            const pause = it.pauses?.[it.pauses.length - 1];
            if (pause && it.foundAt === null) {
                const { from, to, by, kind } = pause;
                const rest = kind === "rest";
                if (now - (to ?? from) > NEWS_MS) {
                    // Long known
                } else if (kind === "move" && to > now) {
                    say(
                        from,
                        `pause-${from}`,
                        "The hiders move to another zone",
                        `Stay where you are until ${timeText(to)}, no questions`,
                    );
                } else if (to !== null) {
                    say(
                        to,
                        `pause-${from}-over`,
                        "The game goes on",
                        "Questions and answers are possible again",
                    );
                } else {
                    say(
                        from,
                        `pause-${from}`,
                        `${rest ? "Rest" : "Game paused"}${by ? `, by ${by}` : ""}`,
                        rest
                            ? "No questions, answers or planning"
                            : "No questions or answers",
                    );
                }
            }
            const at = it.foundAt ?? it.hidingFrom;
            if (now - at > NEWS_MS) continue;
            if (it.foundAt === null) {
                const body = `Hiding time: ${it.hidingMinutes} min`;
                say(at, `round-${at}`, "Round started", body);
            } else {
                say(
                    at,
                    `found-${at}`,
                    it.stoppedBy === undefined ? "Hiders found" : "Round ended",
                    "The round is over",
                );
            }
        }
    }
    return out.sort((a, b) => a.at - b.at);
};

/* The room */

const bytesOf = (text) =>
    Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
        c.charCodeAt(0),
    );

/* As `decryptJson` of `crypto.ts`: IV, then the deflated JSON. */
const decrypt = async (key, blob) => {
    const bytes = bytesOf(blob);
    const plain = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: bytes.subarray(0, 12) },
        key,
        bytes.subarray(12),
    );
    const inflated = new Response(plain).body.pipeThrough(
        new DecompressionStream("deflate"),
    );
    return JSON.parse(await new Response(inflated).text());
};

/* Records which never are news and can be large. */
const SKIP = /^(area$|q:(prepared|disregarded|result-|deck|agree-|place-))/;

const fetchNews = async () => {
    const saved = await cached("push-room");
    if (!saved) return { news: [] };
    const ctx = await saved.json();
    // The app's own encrypted presence, so that nothing about it changes
    const response = await fetch(
        `${ctx.server.replace(/\/+$/, "")}/r/${encodeURIComponent(ctx.room)}/sync`,
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                clientId: ctx.clientId,
                name: ctx.name,
                since: 0,
                changes: [],
            }),
            signal: AbortSignal.timeout(4000),
        },
    );
    if (!response.ok) return { news: [] };
    const { now, changes } = await response.json();
    const key = await crypto.subtle.importKey(
        "raw",
        bytesOf(ctx.key),
        "AES-GCM",
        false,
        ["decrypt"],
    );
    const records = {};
    await Promise.all(
        changes
            .filter((e) => e.blob !== null && !SKIP.test(e.key))
            .map(async (e) => {
                try {
                    const value = await decrypt(key, e.blob);
                    records[e.key] = { value, clientId: e.clientId };
                } catch {
                    // Unreadable: no news
                }
            }),
    );
    const before = await (await cached("push-told"))?.json();
    ctx.told = [...(ctx.told ?? []), ...(before ?? [])];
    const all = newsFrom(records, { ...ctx, told: [] }, now);
    return {
        ctx,
        news: newsFrom(records, ctx, now),
        known: all[all.length - 1],
    };
};

const remember = async (tags) => {
    try {
        const before = (await (await cached("push-told"))?.json()) ?? [];
        const cache = await caches.open("jetlag-push");
        await cache.put(
            new URL("push-told", self.registration.scope),
            new Response(JSON.stringify([...before, ...tags].slice(-200))),
        );
    } catch {
        // Said twice at worst
    }
};

const windows = () =>
    self.clients.matchAll({ type: "window", includeUncontrolled: true });

/* The rhythm tells what it is; as in `notify.ts`. */
const VIBRATIONS = {
    question: [200, 80, 200, 80, 500],
    answer: [120, 60, 700],
    curse: [600, 120, 600],
    warning: [90, 60, 90, 60, 90, 240, 90, 60, 90, 60, 90],
    info: [80],
};

const kindFor = (tag) => {
    const [, what] = tag.split("-");
    const warns = ["minute", "endgame", "rest", "pause", "cut", "flag", "hide"];
    if (warns.includes(what)) {
        return "warning";
    }
    if (["submitted", "entered", "question", "test"].includes(what)) {
        return "question";
    }
    if (what === "request") {
        // A thermometer turned down as too short ends with its time
        if (/-agreed-\d+$/.test(tag)) return "answer";
        return tag.endsWith("-open") ? "question" : "info";
    }
    if (what === "trap") return "curse";
    if (what === "curse") {
        if (/-(wrong|minute|left)$/.test(tag)) return "warning";
        return /-(played|done|guess|failed\d+)$/.test(tag) ? "curse" : "info";
    }
    if (["answered", "corrected", "answer"].includes(what)) return "answer";
    return "info";
};

const show = (title, { quiet = false, vibrate = true, ...options }) =>
    self.registration.showNotification(title, {
        ...options,
        silent: quiet,
        ...(!quiet && vibrate && { vibrate: VIBRATIONS[kindFor(options.tag)] }),
        actions: [{ action: "open", title: "Open" }],
        icon: new URL("icon-192.png", self.registration.scope).href,
        badge: new URL("badge-96.png", self.registration.scope).href,
    });

/* The app on screen shows its own notice. */
const close = async (tag) => {
    for (const n of await self.registration.getNotifications({ tag })) {
        n.close();
    }
};

/* Whether a test push was asked for just now; only once. */
const testAsked = async () => {
    const at = Number(await (await cached("push-test"))?.text());
    if (!at || Date.now() - at > 60000) return false;
    const cache = await caches.open("jetlag-push");
    await cache.delete(new URL("push-test", self.registration.scope));
    return true;
};

/* Rings again for what was not opened in this time. */
const REPEAT_MS = 45000;

/* A push has to show something, also when the room can't be read. */
const showPush = async (data) => {
    let late;
    const { ctx, news, known } = await Promise.race([
        fetchNews().catch(() => ({ news: [] })),
        new Promise((done) => {
            late = setTimeout(() => done({ news: [] }), 4500);
        }),
    ]);
    clearTimeout(late);
    const visible = (await windows()).some(
        (c) => c.visibilityState === "visible",
    );
    const ring = async ({ tag, title, body, key, important }) => {
        const [old] = await self.registration.getNotifications({ tag });
        await show(title, {
            body,
            tag,
            vibrate: ctx?.vibrate,
            quiet: visible,
            renotify: !old && !visible,
            requireInteraction: important,
            data: { key, at: Date.now(), push: true },
        });
        if (visible) await close(tag);
    };

    if (news.length) {
        // A page which is still alive can play the app's own sound
        for (const client of await windows()) {
            for (const { tag } of news.slice(-3)) {
                client.postMessage?.({
                    type: "jetlag-sound",
                    kind: kindFor(tag),
                    tag,
                });
            }
        }
        for (const item of news.slice(-3)) await ring(item);
        await remember(news.map((n) => n.tag));
        return;
    }

    if (await testAsked()) {
        await show("Test", {
            body: "Notifications reach this phone",
            tag: `jetlag-test-${Date.now()}`,
            requireInteraction: true,
            data: { at: Date.now(), push: true },
        });
        return;
    }

    // Nothing new: what is still unopened, in its own words
    const [shown] = (await self.registration.getNotifications())
        .filter((n) => n.tag.startsWith("jetlag-"))
        .sort((a, b) => (b.data?.at ?? 0) - (a.data?.at ?? 0));
    if (shown) {
        const again =
            !visible && Date.now() - (shown.data?.at ?? 0) > REPEAT_MS;
        await show(shown.title, {
            body: shown.body,
            tag: shown.tag,
            quiet: !again,
            renotify: again,
            requireInteraction: shown.requireInteraction,
            data: again ? { ...shown.data, at: Date.now() } : shown.data,
        });
        if (visible) await close(shown.tag);
        return;
    }
    // Else the latest that is known, which was said before
    if (ctx && known) {
        await ring(known);
        return;
    }

    const role = await pushRole();
    const tag = `jetlag-${role === "hider" ? "question" : "answer"}`;
    await show("Hide and Seek", {
        body:
            kindOf(data) ??
            (role === "hider"
                ? "New question or news from the seekers"
                : role === "seeker"
                  ? "New answer or news from the hiders"
                  : "News from your game"),
        tag,
        quiet: visible,
        renotify: !visible,
        data: { at: Date.now(), push: true },
    });
    if (visible) await close(tag);
};

/* The push service may replace a subscription while the app is closed. */
const resubscribe = async (event) => {
    const saved = await cached("push-room");
    const options = event.oldSubscription?.options;
    if (!saved || !options) return;
    const ctx = await saved.json();
    const made =
        event.newSubscription ??
        (await self.registration.pushManager.subscribe(options));
    await fetch(
        `${ctx.server.replace(/\/+$/, "")}/r/${encodeURIComponent(ctx.room)}/subscribe`,
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                clientId: ctx.clientId,
                role: ctx.role,
                subscription: { endpoint: made.endpoint },
            }),
        },
    );
};

self.addEventListener("pushsubscriptionchange", (event) =>
    event.waitUntil(resubscribe(event)),
);

self.addEventListener("push", (event) => event.waitUntil(showPush(event.data)));

const open = async (key) => {
    const [client] = await windows();
    if (client) {
        client.postMessage({ type: "jetlag-notice", key });
        return client.focus();
    }
    const hash = typeof key === "number" ? `#notice=${key}` : "";
    return self.clients.openWindow(self.registration.scope + hash);
};

self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    event.waitUntil(open(event.notification.data?.key));
});
