import { type ReactNode, useEffect, useRef } from "react";

import { pairedClass } from "@/components/hider/styles";
import { encodeQr } from "@/lib/qr";

export const inputClass =
    "h-11 w-full min-w-0 rounded-md border border-muted-foreground bg-background px-3 text-[15px] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export const Note = ({ children }: { children: ReactNode }) => (
    <p className="text-[13px] text-muted-foreground">{children}</p>
);

export const Problem = ({ children }: { children: ReactNode }) => (
    <p role="alert" className="text-[15px] font-semibold text-foreground">
        {children}
    </p>
);

export const Section = ({
    title,
    children,
}: {
    title: ReactNode;
    children: ReactNode;
}) => (
    <section
        className={`${pairedClass} border-t border-border pt-4 first:border-t-0 first:pt-0`}
    >
        <h2 className="flex items-center gap-2 font-show text-[15px] leading-tight">
            {title}
        </h2>
        {children}
    </section>
);

/** A list with a thin line between its entries. */
export const Rows = ({ children }: { children: ReactNode }) => (
    <ul className="flex flex-col divide-y divide-border">{children}</ul>
);

/** Black on white in both themes, so that cameras can read it. */
export const QrCode = ({ text }: { text: string }) => {
    const grid = encodeQr(text);
    // Beyond this the modules are too small to scan from a phone.
    if (!grid || grid.length > 121) {
        return <Note>This link is too long for a QR code. Send it.</Note>;
    }
    const path = grid
        .flatMap((row, y) =>
            row.map((dark, x) => (dark ? `M${x + 4} ${y + 4}h1v1h-1z` : "")),
        )
        .join("");
    const size = grid.length + 8;
    return (
        <svg
            role="img"
            aria-label="QR code for the link"
            viewBox={`0 0 ${size} ${size}`}
            shapeRendering="crispEdges"
            className="mx-auto w-full max-w-64 rounded-md"
        >
            <rect width={size} height={size} fill="#fff" />
            <path d={path} fill="#000" />
        </svg>
    );
};

/** A modal sheet; Escape and the backdrop dismiss it. */
export const Sheet = ({
    label,
    onDismiss,
    away = false,
    stays = false,
    children,
}: {
    label: string;
    onDismiss: () => void;
    /** Put aside for a tap on the map; what was entered stays. */
    away?: boolean;
    /** Only its buttons close it. A phone's back gesture closes it anyhow the
     *  second time, so it opens again. */
    stays?: boolean;
    children: ReactNode;
}) => {
    const open = stays && !away;
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const dialog = ref.current!;
        if (away) return;
        dialog.showModal();
        // Else the first button gets the focus, and a ring nobody asked for
        dialog.focus();
        return () => dialog.close();
    }, [away]);
    return (
        <dialog
            ref={ref}
            tabIndex={-1}
            aria-label={label}
            onCancel={(event) => {
                // Not from a sheet above this one, nor from a file picker
                if (event.target !== ref.current) return;
                event.preventDefault();
                onDismiss();
            }}
            onClose={(event) => {
                const dialog = ref.current;
                if (open && dialog && event.target === dialog && !dialog.open) {
                    dialog.showModal();
                }
            }}
            onClick={(event) => {
                if (event.target === ref.current) onDismiss();
            }}
            className="jl-sheet m-auto mb-0 max-h-[85dvh] w-full max-w-full overflow-y-auto overscroll-contain rounded-t-2xl border-t border-border bg-card p-0 pb-[env(safe-area-inset-bottom)] text-foreground shadow-2xl outline-none backdrop:bg-black/60 sm:mb-auto sm:max-w-md sm:rounded-2xl sm:border"
        >
            <div className={`${pairedClass} p-4`}>{children}</div>
        </dialog>
    );
};
