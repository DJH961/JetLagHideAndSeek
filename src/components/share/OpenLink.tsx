import { useRef, useState } from "react";

import { FileUp, Link } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { openFileText, openText } from "@/lib/share/incoming";

import { inputClass } from "./parts";

export const OpenLink = () => {
    const [text, setText] = useState("");
    const file = useRef<HTMLInputElement>(null);
    return (
        <>
            <form
                className="flex gap-2"
                onSubmit={(event) => {
                    event.preventDefault();
                    openText(text);
                    setText("");
                }}
            >
                <input
                    aria-label="Open a link"
                    placeholder="Paste a link"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    className={inputClass}
                />
                <Button
                    type="submit"
                    variant="outline"
                    className="h-11"
                    disabled={!text.trim()}
                >
                    <Link aria-hidden />
                    Open
                </Button>
            </form>
            <input
                ref={file}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={async (event) => {
                    const chosen = event.target.files?.[0];
                    event.target.value = "";
                    if (chosen) openFileText(await chosen.text());
                }}
            />
            <Button
                type="button"
                variant="outline"
                className="h-11"
                onClick={() => file.current?.click()}
            >
                <FileUp aria-hidden />
                Open a file
            </Button>
        </>
    );
};
