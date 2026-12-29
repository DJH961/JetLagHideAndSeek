/**
 * The top of every sheet about curses: solid purple with a white skull and
 * name, like the label of a running curse in the show.
 */
import { Skull } from "lucide-react";
import type { ReactNode } from "react";

/** The name of a curse as on the printed cards. */
export const CURSE_NAME = "font-black uppercase italic tracking-tight";

export const CurseHead = ({
    title,
    number,
    large = false,
    children,
}: {
    /** The name; a field for it while a new curse is made. */
    title: ReactNode;
    number?: string;
    /** For the curse itself, not a step on the way. */
    large?: boolean;
    /** Buttons on the right. */
    children?: ReactNode;
}) => (
    // Over the padding of the sheet, to its edges
    <div className="-mx-4 -mt-4 flex !basis-[calc(100%+2rem)] items-center gap-2 border-b-2 border-curse-rim bg-curse py-2 pl-4 pr-2 text-curse-foreground">
        <Skull
            aria-hidden
            className={large ? "size-9 shrink-0" : "size-6 shrink-0"}
        />
        <div className="min-w-0 flex-1">
            {(large || number) && (
                <p className="text-[13px] font-semibold tabular-nums">
                    Curse{number && ` No. ${number}`}
                </p>
            )}
            {typeof title === "string" ? (
                <h2
                    className={`break-words leading-tight ${large ? CURSE_NAME + " text-[22px]" : "text-[17px] font-bold"}`}
                >
                    {title}
                </h2>
            ) : (
                title
            )}
        </div>
        {children}
    </div>
);
