/** The end of a round: the hiders on their colour, big words and the time. */
import { useStrip } from "./Plate";
import { Portraits } from "./Portrait";

const WORDS =
    "font-show block text-center text-[min(46px,13vw)] font-black leading-[0.96]";

/** Two layers, as older browsers draw the edge over the letters. */
const Outlined = ({ lines }: { lines: string[] }) => {
    const text = lines.map((line) => (
        <span key={line} className="block whitespace-nowrap">
            {line}
        </span>
    ));
    return (
        <span className="relative block">
            <span
                aria-hidden
                className={WORDS}
                style={{ color: "#1f2e3e", WebkitTextStroke: "9px #1f2e3e" }}
            >
                {text}
            </span>
            <span className={`${WORDS} absolute inset-0 text-white`}>
                {text}
            </span>
        </span>
    );
};

export const FoundCard = ({
    people,
    words,
    time,
}: {
    people: string[];
    /** Two short lines. */
    words: string[];
    time: string;
}) => {
    const strip = useStrip(people);
    return (
        <div className="flex flex-col items-center">
            <div className="flow-pop flex flex-col items-center">
                <div className="relative size-[210px] overflow-hidden rounded-lg">
                    <Portraits names={people} className="size-full" />
                    <span
                        aria-hidden
                        className="absolute inset-2 rounded border-2 border-white"
                    />
                </div>
                <h2 className="relative -mt-7">
                    <Outlined lines={words} />
                </h2>
            </div>
            <p className="mt-4 flex h-[70px] w-full max-w-[290px] overflow-hidden rounded-[5px] bg-white dark:bg-[#e9eaeb] text-[#1f2e3e]">
                <span className="flex-1 text-center font-clock text-[42px] leading-[70px]">
                    {time}
                </span>
                <span
                    aria-hidden
                    className="w-3 shrink-0"
                    style={{ background: strip }}
                />
            </p>
        </div>
    );
};
