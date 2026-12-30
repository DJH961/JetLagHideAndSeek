const base =
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-3 py-2 text-[15px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

export const actionClass = `${base} border border-input bg-background text-foreground hover:bg-accent`;
export const primaryClass = `${base} bg-primary text-primary-foreground hover:bg-primary/90`;
/** Purple, as the printed curse cards: only for what plays or shows a curse. */
export const curseClass = `${base} bg-curse text-curse-foreground hover:bg-curse/90`;
/** Red: what is tapped here is gone. */
export const discardClass = `${base} bg-[#a81f18] text-white hover:bg-[#a81f18]/90`;
export const inputClass =
    "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[15px]";
/**
 * For a column with buttons in it: neighbouring buttons share a row, all else
 * takes the full width. Buttons which fold something open keep their own row.
 */
export const pairedClass =
    "flex flex-wrap gap-3 [&>*]:min-w-0 [&>*]:basis-full [&>button:not([aria-expanded])]:flex-1 [&>button:not([aria-expanded])]:basis-[calc(50%-0.75rem)]";
/** A full-width row holding a checkbox or radio button and its label. */
export const checkClass =
    "flex min-h-11 cursor-pointer items-center gap-3 text-[15px]";
export const boxClass = "size-5 shrink-0 accent-primary";
