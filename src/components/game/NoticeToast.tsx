/**
 * The look of the toasts in the app: a picture at the left, one or two bold
 * words and at most one short line. The full sentence is what is read out.
 */
import type { ReactNode } from "react";
import {
    type IconProps,
    toast,
    type ToastOptions,
    type TypeOptions,
} from "react-toastify";

import {
    Check,
    Info,
    type LucideIcon,
    RefreshCw,
    Skull,
    TriangleAlert,
} from "@/components/icons";
import { whenSeen } from "@/lib/toasts";
import type { TopTone } from "@/lib/topItems";

import { IconTile } from "./Line";

export interface NoticeLook {
    lead: ReactNode;
    title: ReactNode;
    detail?: ReactNode;
    /** The whole sentence, for screen readers. */
    sentence: string;
    /** Makes the toast a button. */
    onOpen?: () => void;
    /** The plate of the show it is written on. */
    plate?: "ask" | "answer" | "veto" | "random" | "curse";
}

/** The sign of a plain message, by what it is. */
const SIGNS: Partial<Record<TypeOptions, LucideIcon>> = {
    success: Check,
    error: TriangleAlert,
    warning: TriangleAlert,
};

export const toastSign = ({ type, isLoading }: IconProps) => (
    <IconTile
        Icon={isLoading ? RefreshCw : (SIGNS[type] ?? Info)}
        tone={type === "error" ? "warn" : undefined}
        className={
            isLoading
                ? "[&>svg]:animate-spin motion-reduce:[&>svg]:animate-none"
                : undefined
        }
    />
);

export const NoticeBody = ({
    lead,
    title,
    detail,
    sentence,
    onOpen,
}: NoticeLook) => {
    const content = (
        <span aria-hidden className="flex w-full items-center gap-3">
            <span data-lead className="flex shrink-0 items-center gap-1.5">
                {lead}
            </span>
            <span className="min-w-0 flex-1">
                <span
                    data-title
                    className="line-clamp-2 break-words font-show text-[15px] leading-tight tabular-nums"
                >
                    {title}
                </span>
                {detail && (
                    <span
                        data-detail
                        className="mt-0.5 line-clamp-2 break-words text-[13px] leading-tight text-muted-foreground"
                    >
                        {detail}
                    </span>
                )}
            </span>
        </span>
    );
    const box = "flex w-full items-center rounded-lg text-left";
    return onOpen ? (
        <button
            type="button"
            aria-label={sentence}
            className={`${box} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
            onClick={onOpen}
        >
            {content}
        </button>
    ) : (
        <div className={box}>
            <span className="sr-only">{sentence}</span>
            {content}
        </div>
    );
};

/**
 * A toast in this look, once somebody can see it. `toastId` and `autoClose` are
 * those of react-toastify.
 */
export const showNotice = (look: NoticeLook, options?: ToastOptions) =>
    whenSeen(options?.toastId, () => {
        toast(<NoticeBody {...look} />, {
            ...options,
            icon: false,
            ...(look.plate && {
                className: `jl-plate jl-plate-${look.plate}`,
            }),
        });
    });

/** The short form: an icon and a few words. */
export const noticeToast = (
    Icon: LucideIcon,
    title: string,
    {
        detail,
        sentence,
        onOpen,
        // Purple only for curses
        tone = Icon === Skull ? "curse" : undefined,
        ...options
    }: ToastOptions & {
        tone?: TopTone;
        detail?: string;
        sentence?: string;
        onOpen?: () => void;
    } = {},
) =>
    showNotice(
        {
            lead: (
                <IconTile
                    Icon={Icon}
                    tone={tone}
                    // Dark on its plate, as the signs of a veto
                    className={
                        tone === "curse" ? "bg-[#14202b] text-white" : undefined
                    }
                />
            ),
            ...(tone === "curse" && { plate: "curse" as const }),
            title,
            detail,
            sentence: sentence ?? (detail ? `${title}. ${detail}` : title),
            onOpen,
        },
        options,
    );
