/** What the tabs are built of, so that they all look the same. */
import type { ComponentProps, CSSProperties, ReactNode } from "react";

import {
    ChevronDown,
    ChevronRight,
    ChevronUp,
    type LucideIcon,
} from "@/components/icons";
import { SwitchMark } from "@/components/settingsParts";
import { cn } from "@/lib/utils";

const FOCUS =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** The white button within a band. */
export const SIGN_BUTTON =
    "inline-flex min-h-11 items-center justify-center gap-1 whitespace-nowrap rounded-md bg-white px-2.5 text-[13px] font-semibold text-[#14202b] hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-sign disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0";

/** The white disc in its ring, with an icon or a letter. */
export const SignDisc = ({ children }: { children: ReactNode }) => (
    <span className="flex size-11 shrink-0 items-center justify-center">
        <span className="inline-flex size-9 items-center justify-center rounded-full border border-white/50">
            <span className="inline-flex size-7 items-center justify-center rounded-full bg-white text-[15px] font-semibold text-black">
                {children}
            </span>
        </span>
    </span>
);

/** Who or where in this round. At most one blue one on a screen. */
export const Sign = ({
    icon: Icon,
    letter,
    disc,
    title,
    subIcon: SubIcon,
    sub,
    right,
    action,
    onOpen,
    openLabel,
    bandStyle,
    children,
    className,
}: {
    icon?: LucideIcon;
    /** In the disc, in place of the icon. */
    letter?: string;
    /** In place of the whole disc, such as the `Disc` of a question. */
    disc?: ReactNode;
    title: ReactNode;
    subIcon?: LucideIcon;
    sub?: ReactNode;
    /** Only to look at, such as badges or markers. */
    right?: ReactNode;
    /** A button of its own, with `SIGN_BUTTON`. */
    action?: ReactNode;
    /** Makes the band a button, with an arrow unless there is an `action`. */
    onOpen?: () => void;
    /** What a screen reader says for it; the texts without. */
    openLabel?: string;
    /** Another fill, such as the color of a question. */
    bandStyle?: CSSProperties;
    children?: ReactNode;
    className?: string;
}) => {
    const Band = onOpen ? "button" : "div";
    return (
        <section
            className={cn(
                "mx-2 shrink-0 overflow-hidden rounded-md border bg-card",
                className,
            )}
        >
            <div
                style={bandStyle}
                className="flex min-h-[52px] flex-wrap items-center bg-sign text-sign-foreground"
            >
                <Band
                    {...(onOpen && {
                        type: "button",
                        onClick: onOpen,
                        "aria-label": openLabel,
                    })}
                    className={cn(
                        "flex min-h-[52px] min-w-0 items-center gap-1 p-1 text-left",
                        // Large text puts the button below the name
                        action ? "flex-[1_1_9.5rem]" : "flex-1",
                        onOpen &&
                            "hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white",
                    )}
                >
                    {disc ?? (
                        <SignDisc>
                            {Icon ? (
                                <Icon className="size-4" aria-hidden />
                            ) : (
                                letter
                            )}
                        </SignDisc>
                    )}
                    <span className="min-w-0 flex-1 pl-1">
                        <span
                            role="heading"
                            aria-level={3}
                            className="line-clamp-2 break-words text-[15px] font-semibold leading-tight"
                        >
                            {title}
                        </span>
                        {sub && (
                            <span className="flex items-center gap-1 text-xs tabular-nums">
                                {SubIcon && (
                                    <SubIcon
                                        className="size-3.5 shrink-0"
                                        aria-hidden
                                    />
                                )}
                                <span className="min-w-0">{sub}</span>
                            </span>
                        )}
                    </span>
                    {(right || (onOpen && !action)) && (
                        <span className="flex shrink-0 items-center gap-1 pr-1.5">
                            {right}
                            {onOpen && !action && (
                                <ChevronRight className="size-4" aria-hidden />
                            )}
                        </span>
                    )}
                </Band>
                {action && (
                    <span className="ml-auto flex shrink-0 items-center py-1 pr-1">
                        {action}
                    </span>
                )}
            </div>
            {children && (
                <div className="flex flex-col gap-1 p-1.5">{children}</div>
            )}
        </section>
    );
};

/**
 * Two or three buttons beside each other. What does not fit goes below, which
 * is only so for three with large text, as the widths grow with it.
 */
export const Pair = ({
    children,
    className,
}: {
    children: ReactNode;
    className?: string;
}) => (
    <div
        className={cn(
            "flex shrink-0 flex-wrap gap-1 [&>:not(dialog)]:min-w-0 [&>:not(dialog)]:flex-1 [&>:not(dialog)]:basis-[5.25rem] [&>:not(dialog)]:px-2",
            className,
        )}
    >
        {children}
    </div>
);

const Count = ({ count, className }: { count: number; className?: string }) => (
    <span
        className={cn(
            "min-w-5 shrink-0 rounded-full bg-foreground px-1 text-center text-xs font-semibold leading-5 tabular-nums text-card",
            className,
        )}
    >
        {count}
    </span>
);

/** Two columns of ruled `Cell`s, edge to edge. Wide cells come last. */
export const CellTable = ({ children }: { children: ReactNode }) => (
    <div className="grid shrink-0 grid-cols-2 border-b bg-card [&>*:nth-child(even):not([data-wide])]:border-l">
        {children}
    </div>
);

export const Cell = ({
    icon: Icon,
    title,
    value,
    count,
    onClick,
    wide,
    disabled,
    expanded,
    children,
}: {
    icon: LucideIcon;
    title: string;
    value?: ReactNode;
    /** On the icon, from 1 on. */
    count?: number;
    /** Nothing can be tapped without it. */
    onClick?: () => void;
    /** Over both columns, with an arrow. */
    wide?: boolean;
    disabled?: boolean;
    /** For a cell which folds something open. */
    expanded?: boolean;
    /** Below the title of a wide one, such as `Facts`. */
    children?: ReactNode;
}) => {
    const Box = onClick ? "button" : "div";
    return (
        <Box
            data-wide={wide || undefined}
            {...(onClick && {
                type: "button",
                onClick,
                disabled,
                "aria-expanded": expanded,
            })}
            className={cn(
                "min-h-[52px] min-w-0 border-t px-4 py-1 text-left max-[359px]:px-3",
                wide && "col-span-2 py-2",
                onClick && "hover:bg-accent disabled:opacity-50",
                onClick && FOCUS,
            )}
        >
            <span className="flex items-center gap-3 max-[359px]:gap-2">
                <span className="relative shrink-0">
                    <Icon className="size-5" aria-hidden />
                    {!!count && (
                        <Count
                            count={count}
                            className="absolute -right-2 -top-2 min-w-4 border border-card leading-4"
                        />
                    )}
                </span>
                <span className="min-w-0 flex-1 leading-tight">
                    <span className="block break-words text-[15px] font-semibold">
                        {title}
                    </span>
                    {value !== undefined && (
                        <span className="line-clamp-2 break-words text-[13px] tabular-nums text-muted-foreground">
                            {value}
                        </span>
                    )}
                </span>
                {wide && onClick && (
                    <ChevronRight
                        className="size-4 shrink-0 text-muted-foreground"
                        aria-hidden
                    />
                )}
            </span>
            {children}
        </Box>
    );
};

/** Small signs with a value each, below the title of a wide `Cell`. */
export const Facts = ({
    items,
}: {
    items: { icon: LucideIcon; text: string }[];
}) => (
    <span className="mt-1 flex flex-wrap justify-between gap-x-3 pl-8 text-[13px] max-[359px]:pl-7 tabular-nums text-muted-foreground">
        {items.map(({ icon: Icon, text }) => (
            <span key={text} className="flex items-center gap-1">
                <Icon className="size-4 shrink-0" aria-hidden />
                {text}
            </span>
        ))}
    </span>
);

/** A ruled list, edge to edge. */
export const Rows = ({
    children,
    label,
}: {
    children: ReactNode;
    /** For screen readers. */
    label?: string;
}) => (
    <div
        role={label ? "group" : undefined}
        aria-label={label}
        className="shrink-0 divide-y border-y bg-card"
    >
        {children}
    </div>
);

interface RowText {
    icon?: LucideIcon;
    /** In place of the icon, such as a `PlayerMarker` or a `LineBadge`. */
    lead?: ReactNode;
    title: ReactNode;
    hint?: ReactNode;
    /** For a list of what opens; Settings and Players have plain titles. */
    strong?: boolean;
}

const RowTexts = ({ icon: Icon, lead, title, hint, strong }: RowText) => (
    <>
        {lead ?? (Icon && <Icon className="size-5 shrink-0" aria-hidden />)}
        <span className="min-w-0 flex-1 leading-tight">
            <span
                className={cn(
                    "block break-words text-[15px]",
                    strong && "font-semibold",
                )}
            >
                {title}
            </span>
            {hint && (
                <span className="mt-0.5 block break-words text-[13px] tabular-nums text-muted-foreground">
                    {hint}
                </span>
            )}
        </span>
    </>
);

const ROW =
    "flex min-h-[52px] w-full min-w-0 items-center gap-3 px-4 py-1.5 text-left";

const ARROWS = { right: ChevronRight, down: ChevronDown, up: ChevronUp };

export const Row = ({
    value,
    onClick,
    arrow,
    end,
    selected,
    disabled,
    label,
    ...text
}: RowText & {
    /** At the right, before the arrow. */
    value?: ReactNode;
    /** Makes the row a button. */
    onClick?: () => void;
    /** "right" with `onClick` and without `end`; "down" and "up" for a fold. */
    arrow?: "right" | "down" | "up" | null;
    /** A control of its own, beside what `onClick` covers. */
    end?: ReactNode;
    /** Chosen in the list, for rows which choose. */
    selected?: boolean;
    disabled?: boolean;
    /** For screen readers, in place of the texts. */
    label?: string;
}) => {
    const sign =
        arrow === undefined ? (onClick && !end ? "right" : null) : arrow;
    const Arrow = sign && ARROWS[sign];
    const Box = onClick ? "button" : "div";
    return (
        <div
            className={cn(
                "flex items-center",
                selected && "bg-accent",
                // To the edge, also under what stands beside the button
                end && "has-[>button:enabled:hover]:bg-accent",
            )}
        >
            <Box
                {...(onClick && {
                    type: "button",
                    onClick,
                    disabled,
                    "aria-label": label,
                    "aria-pressed": selected,
                    "aria-expanded":
                        sign === "down"
                            ? false
                            : sign === "up"
                              ? true
                              : undefined,
                })}
                className={cn(
                    ROW,
                    onClick && "hover:bg-accent disabled:opacity-50",
                    onClick && FOCUS,
                    // On the button, whose hover color would cover it
                    selected && "shadow-[inset_4px_0_0_0_hsl(var(--ring))]",
                )}
            >
                <RowTexts {...text} />
                {(value !== undefined || Arrow) && (
                    <span className="flex max-w-[50%] shrink-0 items-center gap-1 text-right text-[13px] tabular-nums text-muted-foreground">
                        {value}
                        {Arrow && (
                            <Arrow
                                className={cn(
                                    "shrink-0",
                                    sign === "right" ? "size-4" : "size-5",
                                )}
                                aria-hidden
                            />
                        )}
                    </span>
                )}
            </Box>
            {end && (
                <span className="flex shrink-0 items-center gap-1 py-1 pr-4">
                    {end}
                </span>
            )}
        </div>
    );
};

/** A row which is a switch as a whole. */
export const SwitchRow = ({
    checked,
    onChange,
    disabled,
    ...text
}: RowText & {
    checked: boolean;
    onChange: (checked: boolean) => void;
    disabled?: boolean;
}) => (
    <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(ROW, "hover:bg-accent disabled:opacity-50", FOCUS)}
    >
        <RowTexts {...text} />
        <SwitchMark checked={checked} />
    </button>
);

/**
 * Tiles as in the picker of questions, 3 or 4 in a row; fewer with large text
 * on a small phone, where words would break.
 */
export const Tiles = ({
    cols = 4,
    children,
    className,
}: {
    cols?: 3 | 4;
    children: ReactNode;
    className?: string;
}) => (
    <div
        className={cn(
            "mx-2 grid shrink-0 gap-1 text-xs",
            cols === 3
                ? "grid-cols-[repeat(auto-fit,minmax(max(5em,calc((100%-9px)/3)),1fr))]"
                : "grid-cols-[repeat(auto-fit,minmax(max(5em,calc((100%-13px)/4)),1fr))]",
            className,
        )}
    >
        {children}
    </div>
);

export const Tile = ({
    icon: Icon,
    label,
    onClick,
    pressed,
    expanded,
    count,
    disabled,
}: {
    icon: LucideIcon;
    label: string;
    onClick: () => void;
    /** On or off; leave out for a tile which only opens something. */
    pressed?: boolean;
    /** For a tile which folds something open. */
    expanded?: boolean;
    /** Shown from 1 on. */
    count?: number;
    disabled?: boolean;
}) => (
    <button
        type="button"
        aria-pressed={pressed}
        aria-expanded={expanded}
        disabled={disabled}
        onClick={onClick}
        className={cn(
            "relative flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-md border px-0.5 py-1 text-center text-xs leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
            pressed
                ? "border-primary bg-primary font-semibold text-primary-foreground"
                : "border-input bg-card text-foreground hover:bg-accent",
        )}
    >
        <Icon className="size-5 shrink-0" aria-hidden />
        <span className="max-w-full break-words">{label}</span>
        {!!count && (
            <Count
                count={count}
                className={cn(
                    "absolute right-1 top-1 min-w-4 leading-4",
                    pressed && "bg-primary-foreground text-primary",
                )}
            />
        )}
    </button>
);

/** Waits for the user. A question shows its own colored card instead. */
export const NeedsYou = ({
    icon: Icon,
    title,
    text,
    action,
    quiet,
    children,
}: {
    icon: LucideIcon;
    title: ReactNode;
    text?: ReactNode;
    /** Only news, with a thin frame. */
    quiet?: boolean;
    /** The one button, beside the title. */
    action?: ReactNode;
    /** Else the buttons below, such as a `Pair`. */
    children?: ReactNode;
}) => (
    <section
        className={cn(
            "mx-2 shrink-0 overflow-hidden rounded-md bg-card",
            quiet ? "border" : "border-2 border-primary",
        )}
    >
        <div className="flex min-h-[52px] items-center gap-3 px-3 py-2">
            <Icon className="size-6 shrink-0" aria-hidden />
            <div className="min-w-0 flex-1 leading-tight">
                <h3 className="break-words text-[15px] font-semibold">
                    {title}
                </h3>
                {text && (
                    <p className="break-words text-[13px] tabular-nums text-muted-foreground">
                        {text}
                    </p>
                )}
            </div>
            {action && <div className="shrink-0">{action}</div>}
        </div>
        {children && (
            <div className="flex flex-col gap-1 p-1.5 pt-0">{children}</div>
        )}
    </section>
);

/** Above a group: small, or `big` as in Settings. */
export const Heading = ({
    children,
    big,
    right,
    id,
    plain,
}: {
    children: ReactNode;
    big?: boolean;
    /** A sentence, a question or a name: no capitals. */
    plain?: boolean;
    /** At the end of the line. */
    right?: ReactNode;
    id?: string;
}) => (
    <div className="flex shrink-0 items-center gap-2 px-4 pt-1">
        <h3
            id={id}
            className={cn(
                "min-w-0 flex-1 tabular-nums",
                plain ? "font-semibold" : "font-show leading-tight",
                big
                    ? plain
                        ? "text-[17px]"
                        : "text-[15px]"
                    : plain
                      ? "text-[13px]"
                      : "text-[12px]",
            )}
        >
            {children}
        </h3>
        {right}
    </div>
);

/** Closed, but there: what is typed or loaded in it stays. */
export const Fold = ({
    open,
    onToggle,
    children,
    ...row
}: {
    open: boolean;
    onToggle: () => void;
    children: ReactNode;
} & Pick<ComponentProps<typeof Row>, "icon" | "title" | "hint">) => (
    <>
        <Rows>
            <Row
                {...row}
                strong
                arrow={open ? "up" : "down"}
                onClick={onToggle}
            />
        </Rows>
        <div className={cn("flex flex-col gap-2 pb-2", !open && "hidden")}>
            {children}
        </div>
    </>
);
