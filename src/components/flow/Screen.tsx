import { type ReactNode, useEffect, useRef } from "react";

/** CSS only; all of it stands still with reduced motion. */
const MOTION = `
.flow-spark { display: none; }
@media (prefers-reduced-motion: no-preference) {
    .flow-rise { animation: flow-rise 0.45s ease-out both; }
    .flow-pop { animation: flow-pop 0.55s cubic-bezier(0.2, 1.6, 0.4, 1) both; }
    .flow-drop { animation: flow-drop 0.6s 0.4s cubic-bezier(0.2, 0.9, 0.3, 1) both; }
    .flow-confetti { animation: flow-confetti 1.8s cubic-bezier(0.2, 0.6, 0.4, 1) both; }
    .flow-spark { display: block; position: absolute; top: -12px; width: 8px; height: 8px; animation: flow-fall 2.6s ease-in both; }
}
[data-skip] .flow-rise, [data-skip] .flow-pop, [data-skip] .flow-drop { animation: none; }
[data-skip] .flow-spark { display: none; }
@keyframes flow-rise { from { opacity: 0.3; transform: translateY(8px); } }
@keyframes flow-pop { from { opacity: 0; transform: scale(0.4); } }
@keyframes flow-drop { from { opacity: 0; transform: translateY(-140px) scale(1.08); } }
@keyframes flow-confetti { from { transform: translateY(-100dvh) rotate(1.5turn); } }
@keyframes flow-fall { to { transform: translateY(100dvh); opacity: 0; } }
`;

/** Falls once, at the start of an end screen, at both sides and behind the text. */
export const Sparks = () => (
    <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
    >
        {Array.from({ length: 24 }, (_, i) => (
            <span
                key={i}
                className="flow-spark"
                style={{
                    [i % 2 ? "left" : "right"]: `${(i * 5) % 11}%`,
                    background: `hsl(${(i * 67) % 360} 85% 55%)`,
                    animationDelay: `${(i % 8) * 0.14}s`,
                }}
            />
        ))}
    </div>
);

/**
 * A full screen over the game; `footer` stays in reach. A dialog, so that what
 * opens later, such as the rules, lies above it.
 */
export const Screen = ({
    label,
    onDismiss,
    onTap,
    skip,
    footer,
    children,
}: {
    label: string;
    onDismiss: () => void;
    onTap?: () => void;
    skip?: boolean;
    footer?: ReactNode;
    children: ReactNode;
}) => {
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const dialog = ref.current!;
        dialog.showModal();
        // Else the first button gets the focus, and a ring nobody asked for
        dialog.focus();
        return () => dialog.close();
    }, []);
    return (
        <dialog
            ref={ref}
            tabIndex={-1}
            aria-label={label}
            data-skip={skip || undefined}
            onCancel={(event) => {
                event.preventDefault();
                onDismiss();
            }}
            onClick={onTap}
            className="m-0 h-[100dvh] max-h-none w-screen max-w-none bg-background p-0 text-foreground outline-none"
        >
            <style>{MOTION}</style>
            <div className="mx-auto flex h-full w-full max-w-md flex-col pt-[env(safe-area-inset-top)]">
                <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 py-3">
                    {children}
                </div>
                {footer && (
                    <div className="border-t border-border px-4 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pt-3">
                        {footer}
                    </div>
                )}
            </div>
        </dialog>
    );
};

/** For what is seldom wanted, away from the buttons: a line to tap. */
export const quietClass =
    "mx-auto flex min-h-11 items-center gap-1.5 px-2 text-[13px] text-muted-foreground underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Buttons side by side, never stacked. */
export const sideBySide =
    "flex gap-2 [&>button]:min-w-0 [&>button]:flex-1 [&>button]:px-2";

/** The same below an end screen: each on one line, as wide as its words need. */
export const endButtons =
    "flex gap-2 [&>button]:min-w-0 [&>button]:flex-auto [&>button]:whitespace-nowrap [&>button]:px-2";
