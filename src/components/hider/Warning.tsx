import { TriangleAlert } from "lucide-react";

export function Warning({ children }: { children: React.ReactNode }) {
    return (
        <p className="flex gap-2 rounded-md border border-destructive p-2 text-[15px]">
            <TriangleAlert
                className="mt-0.5 size-4 shrink-0 text-destructive"
                aria-hidden
            />
            <span>{children}</span>
        </p>
    );
}
