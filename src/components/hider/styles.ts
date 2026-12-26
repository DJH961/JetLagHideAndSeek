const base =
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-3 py-2 text-[15px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

export const actionClass = `${base} border border-input bg-background text-foreground hover:bg-accent`;
export const primaryClass = `${base} bg-primary text-primary-foreground hover:bg-primary/90`;
export const inputClass =
    "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-[15px]";
/** A full-width row holding a checkbox or radio button and its label. */
export const checkClass =
    "flex min-h-11 cursor-pointer items-center gap-3 text-[15px]";
export const boxClass = "size-5 shrink-0 accent-primary";
