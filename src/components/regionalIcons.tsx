/** The icons of regional questions, drawn as those of the show look. */
import type { LucideIcon, LucideProps } from "lucide-react";
import { forwardRef, useId } from "react";

// After the merge with the show look: import from "@/components/icons/solid"
const solid = (inner: string, name: string): LucideIcon => {
    const Icon = forwardRef<SVGSVGElement, LucideProps>(
        ({ size = 24, color, style, ...rest }, ref) => {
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
                    dangerouslySetInnerHTML={{
                        __html: `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100"><g class="jli" fill="#fff">${inner}</g></mask><rect width="100" height="100" fill="currentColor" mask="url(#${id})"/>`,
                    }}
                />
            );
        },
    );
    Icon.displayName = name;
    return Icon as LucideIcon;
};

/** A drawn line, and one that cuts through to what is behind. */
const line = (d: string, width = 7) =>
    `<path d="${d}" fill="none" stroke="#fff" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const cut = (d: string, width = 5) =>
    `<path d="${d}" fill="none" stroke="#000" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const wave = (y: number, x = 12, w = 76) =>
    line(
        `M${x} ${y}q${w / 8} -9 ${w / 4} 0t${w / 4} 0t${w / 4} 0t${w / 4} 0`,
        6.5,
    );

/** By the key of their places, on a view box of 100. */
const DRAWINGS = {
    // The spit, wide above and narrow below, with its cuts
    doner: `<path d="M46 8h8v12h-8zM46 76h8v10h-8z"/><path d="M24 18h52c5 0 8 4 7 9L69 72c-1 4-4 6-8 6H39c-4 0-7-2-8-6L17 27c-1-5 2-9 7-9z"/>${cut("M16 36q17 9 34 2t34-2M22 52q14 8 28 2t28-2M28 67q11 6 22 1t22-1")}<path d="M26 84h48v8H26z"/>`,
    // A pretzel
    bakery: line(
        "M71 75L46 43C35 21 11 22 11 46C11 70 30 82 50 82C70 82 89 70 89 46C89 22 65 21 54 43L29 75",
        11,
    ),
    icecream: `<path d="M28 50h44L50 94z"/><path d="M24 46a10 10 0 0 1 0-16a26 26 0 0 1 52 0a10 10 0 0 1 0 16z"/>${cut("M22 49h56")}`,
    // The trolley of the show look
    aldi: `${line("M12 22h12l10 40h40")}<path d="M28 30h58l-9 26H35z"/><circle cx="40" cy="76" r="7"/><circle cx="69" cy="76" r="7"/>`,
    castle: `<path d="M12 16h10v10h8V16h10v26h20V16h10v10h8V16h10v70H60V70a10 10 0 0 0-20 0v16H12z"/>`,
    brewery: `<path d="M20 42h46v42a5 5 0 0 1-5 5H25a5 5 0 0 1-5-5z"/>${line("M66 50h10a8 8 0 0 1 8 8v10a8 8 0 0 1-8 8H66")}<path d="M18 38a11 11 0 0 1 4-21a15 15 0 0 1 26-3a13 13 0 0 1 20 9a8 8 0 0 1 0 15z"/>${cut("M34 52v26M52 52v26", 6)}`,
    // A passenger ship from the side
    pier: `<path d="M10 54h80L78 76H22z"/><path d="M22 36h50l6 14H22z"/><path d="M42 14h14v18H42z"/><path d="M30 41h8v6h-8zM44 41h8v6h-8zM58 41h8v6h-8z" fill="#000"/>${wave(88)}`,
    // A swimmer: head, bent arm, body
    bathing: `<circle cx="78" cy="42" r="11"/><path d="M14 58L46 34 52 28 66 58z"/>${line("M26 26L47 20 63 50", 11)}${wave(71)}${wave(87)}`,
    // Land sloping into the water
    shore: `<path d="M8 24h22c14 0 16 15 21 28s9 24 17 32H8z"/>${line("M63 52q7-10 14 0t14 0M71 73q5-9 10 0t10 0", 7)}`,
    // A place-name sign with the end of a name, "-en"
    ending: `<rect x="6" y="16" width="88" height="50" rx="7"/><path d="M22 66h9v22h-9zM69 66h9v22h-9z"/>${cut("M15 42h10M36 42h19a9.5 10.5 0 1 0-4 8.5M67 52V32M67 40a8.5 8.5 0 0 1 17 0v12", 6.5)}`,
};

export const REGIONAL_ICONS: Record<string, LucideIcon> = Object.fromEntries(
    Object.entries(DRAWINGS).map(([key, inner]) => [key, solid(inner, key)]),
);
