import type { RequestOptions } from "@/maps/api/types";
import type { Question } from "@/maps/schema";

/** What a question compares the hider with, e.g. the seekers' nearest library. */
export interface Reference {
    /** "Cité Bibliothèque", "Canton Luxembourg", "Coastline". */
    name: string;
    /** Metres from the question's pin; null when it lies inside an area. */
    distance: number | null;
    /** Where it is, when it is a single place. */
    point: { lat: number; lng: number } | null;
}

/**
 * The reference of matching and measuring questions, null for the other types
 * or where there is none. Uses the same places as the answer itself.
 */
export const findReference = async (
    _question: Question,
    _options?: RequestOptions,
): Promise<Reference | null> => {
    throw new Error("Not implemented");
};
