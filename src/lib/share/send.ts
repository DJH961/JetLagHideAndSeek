/** Words for questions and answers, and handing a link to the phone. */
import { lineQuestionText } from "@/components/cards/answerLabels";
import { askedLine, findCategory } from "@/components/cards/categories";
import { formatDistance } from "@/lib/edition";
import { valueOf } from "@/lib/game/rules";
import { hider, type HiderState } from "@/lib/hider";
import { curseTitle, QUESTION_LABELS } from "@/lib/questionStyle";
import { questionHash } from "@/maps/hiderAnswer";
import { isLineQuestion } from "@/maps/lines";
import { isNone, NONE_LABEL } from "@/maps/none";
import type { Question } from "@/maps/schema";
import { METRICS } from "@/maps/weather";

import { createAnswerLink, createQuestionLink } from "./links";

const words = (type: string) =>
    type.replace(/-full$/, "").replace(/[_-]/g, " ");

/** As on the cards: "Radar 2 km", "Museums within 2 km". */
export function questionTitle(question: Question): string {
    const curse = curseTitle(question);
    if (curse) return curse;
    const name = QUESTION_LABELS[question.id];
    const data = question.data as any;
    switch (question.id) {
        case "radius":
            return `${name} ${formatDistance({ value: data.radius, unit: data.unit })}`;
        case "thermometer":
            return name;
        case "tentacles": {
            const reach = formatDistance({
                value: data.radius,
                unit: data.unit,
            });
            const places =
                findCategory("tentacles", valueOf(data))?.name ??
                words(data.locationType);
            return `${places} within ${reach}`;
        }
        case "weather":
            return `${name}: ${METRICS[question.data.metric].name}`;
        default:
            if (isLineQuestion(question)) return lineQuestionText(data);
            return `${name}: ${askedLine(question.id, data) ?? words(data.type)}`;
    }
}

export function answerText(question: Question): string {
    const data = question.data as any;
    if (data.answered === false) return "Not answered";
    if (isNone(question)) return NONE_LABEL;
    switch (question.id) {
        case "radius":
            return data.within ? "Inside" : "Outside";
        case "thermometer":
            if (data.curse) return "Nearer to the start";
            return data.warmer ? "Warmer" : "Colder";
        case "tentacles":
            return data.location
                ? String(data.location.properties?.name || "Unnamed place")
                : "Not within reach";
        case "matching": {
            const length =
                data.type === "same-length-station" && data.lengthComparison;
            if (length) {
                return length[0].toUpperCase() + length.slice(1);
            }
            if (isLineQuestion(question)) return data.same ? "Yes" : "No";
            return data.same ? "Same" : "Different";
        }
        case "measuring":
            return data.hiderCloser ? "Closer" : "Further";
        case "weather":
            return data.higher ? "Higher" : "Lower";
    }
}

/** The text and link for one question, or for the hider's answer to it. */
export async function questionMessage(
    question: Question,
    hiderState: HiderState = hider.get(),
): Promise<{ text: string; url: string }> {
    const sent = hiderState.enabled ? hiderState.sent[question.key] : undefined;
    // An answer to an earlier version of the question would be refused.
    if (sent && sent.questionHash === questionHash(question)) {
        return {
            text: `${questionTitle(question)}: ${sent.label}`,
            url: await createAnswerLink(
                question.key,
                sent.answerId,
                sent.label,
                sent.questionHash,
            ),
        };
    }
    return {
        text: questionTitle(question),
        url: await createQuestionLink(question),
    };
}

export async function copyText(text: string): Promise<boolean> {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        return false;
    }
}

/** The phone's share sheet, else the clipboard. */
export async function sendLink(message: {
    text?: string;
    url: string;
}): Promise<"shared" | "copied" | "cancelled" | "failed"> {
    if (typeof navigator !== "undefined" && navigator.share) {
        try {
            await navigator.share(message);
            return "shared";
        } catch (error) {
            if ((error as Error)?.name === "AbortError") return "cancelled";
        }
    }
    const all = message.text ? `${message.text}\n${message.url}` : message.url;
    return (await copyText(all)) ? "copied" : "failed";
}
