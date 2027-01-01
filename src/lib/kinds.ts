/** The colour of each kind of question, after the show's own menu. */
import type { Question } from "@/maps/schema";

export type Kind = Question["id"] | "photo";

/** `ink` is what can be read on it; icons on it are always white. */
export const KIND_COLORS: Record<Kind, { fill: string; ink: string }> = {
    matching: { fill: "#36506C", ink: "#FFFFFF" },
    measuring: { fill: "#4DA366", ink: "#14202B" },
    radius: { fill: "#F77940", ink: "#14202B" },
    thermometer: { fill: "#FFC048", ink: "#14202B" },
    tentacles: { fill: "#8A68A8", ink: "#FFFFFF" },
    photo: { fill: "#87B7CC", ink: "#14202B" },
    weather: { fill: "#2B8375", ink: "#FFFFFF" },
};
