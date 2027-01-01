/** Words in as large a size as their room allows, so that none is cut off. */
import { useLayoutEffect, useRef } from "react";

import { cn } from "@/lib/utils";

export const Fit = ({
    children,
    max = 14,
    min = 10,
    className,
}: {
    children: string;
    /** Sizes in px; at the smallest it goes over two lines. */
    max?: number;
    min?: number;
    className?: string;
}) => {
    const ref = useRef<HTMLSpanElement>(null);
    const fit = () => {
        const box = ref.current;
        if (!box) return;
        const { style } = box;
        const wide = () => box.scrollWidth > box.clientWidth;
        style.whiteSpace = "nowrap";
        let size = max;
        style.fontSize = `${size}px`;
        while (size > min && wide()) style.fontSize = `${--size}px`;
        if (!wide()) return;
        style.whiteSpace = "normal";
        // A single long word
        while (size > 7 && wide()) style.fontSize = `${--size}px`;
    };
    // Also when only its neighbours changed
    useLayoutEffect(fit);
    useLayoutEffect(() => {
        const box = ref.current;
        if (!box || typeof ResizeObserver === "undefined") return;
        let width = 0;
        const observer = new ResizeObserver(() => {
            if (box.clientWidth === width) return;
            fit();
            width = box.clientWidth;
        });
        observer.observe(box);
        void document.fonts?.ready.then(fit);
        return () => observer.disconnect();
    }, []);
    return (
        <span
            ref={ref}
            className={cn(
                "line-clamp-2 min-w-0 overflow-hidden leading-[1.1]",
                className,
            )}
        >
            {children}
        </span>
    );
};
