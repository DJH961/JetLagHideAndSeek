import type { LucideIcon, LucideProps } from "lucide-react";
import { forwardRef, useId } from "react";

import { framed, SIGNS, SUBJECTS, withPin } from "./drawings";

/** The drawing in the colour of the text around it, as Lucide's icons. */
export const solidMarkup = (inner: string, id: string) =>
    `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100"><g class="jli" fill="#fff">${inner}</g></mask><rect width="100" height="100" fill="currentColor" mask="url(#${id})"/>`;

/** Takes what Lucide's icons take, so that either can stand anywhere. */
export const solid = (inner: string, name: string): LucideIcon => {
    const Icon = forwardRef<SVGSVGElement, LucideProps>(
        (
            {
                size = 24,
                color,
                style,
                ...rest
            },
            ref,
        ) => {
            const id = `jli${useId().replace(/:/g, "")}`;
            return (
                <svg
                    ref={ref}
                    viewBox="0 0 100 100"
                    width={size}
                    height={size}
                    style={color ? { color, ...style } : style}
                    {...rest}
                    strokeWidth={undefined}
                    dangerouslySetInnerHTML={{ __html: solidMarkup(inner, id) }}
                />
            );
        },
    );
    Icon.displayName = name;
    return Icon as LucideIcon;
};

export type SubjectId = keyof typeof SUBJECTS;

const made = new Map<string, LucideIcon>();
/**
 * The icon of what a question is about. A measuring question has a pin beside
 * it, a photo question a frame around it.
 */
export const subjectIcon = (
    id: SubjectId,
    kind?: "measuring" | "photo",
): LucideIcon => {
    const key = `${kind ?? ""}-${id}`;
    const known = made.get(key);
    if (known) return known;
    const inner = SUBJECTS[id];
    const icon = solid(
        kind === "measuring"
            ? withPin(inner)
            : kind === "photo"
              ? framed(inner)
              : inner,
        key,
    );
    made.set(key, icon);
    return icon;
};

const sign = (id: keyof typeof SIGNS) => solid(SIGNS[id], id);
const about = (id: SubjectId) => subjectIcon(id);
export { about, sign };
