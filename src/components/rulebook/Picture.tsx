/** What a question type means on the map, with its time and its cards. */
import { useStore } from "@nanostores/react";

import { CardCount } from "@/components/game/CardCount";
import { Timer } from "@/components/icons";
import { houseRules } from "@/lib/game/ledger";
import { answerMinutes, type AskType, cardsOf } from "@/lib/game/rules";

const WARM = "#D55E00";
const COLD = "#0072B2";

const Word = ({ x, children }: { x: number; children: string }) => (
    <text
        x={x}
        y="102"
        textAnchor="middle"
        fontSize="15"
        fontWeight="600"
        fill="currentColor"
    >
        {children}
    </text>
);

/** The way travelled, and the line square to it between warmer and colder. */
const Thermometer = () => (
    <svg
        role="img"
        aria-label="You travel from a start to an end. The half of the map around the end is warmer, the other half colder."
        viewBox="0 0 320 120"
        className="w-full rounded-md border border-border bg-background"
    >
        <path d="M0 0H160V120H0z" fill={COLD} fillOpacity="0.18" />
        <path d="M160 0H320V120H160z" fill={WARM} fillOpacity="0.18" />
        <path
            d="M160 0V120"
            stroke="currentColor"
            strokeWidth="2"
            strokeDasharray="5 5"
        />
        <path
            d="M80 52H226M216 43l10 9-10 9"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
        />
        <circle
            cx="80"
            cy="52"
            r="8"
            fill={COLD}
            stroke="#fff"
            strokeWidth="3"
        />
        <circle
            cx="240"
            cy="52"
            r="8"
            fill={WARM}
            stroke="#fff"
            strokeWidth="3"
        />
        <g fontSize="13" textAnchor="middle" fill="currentColor">
            <text x="80" y="30">
                Start
            </text>
            <text x="240" y="30">
                End
            </text>
        </g>
        <Word x={80}>Colder</Word>
        <Word x={240}>Warmer</Word>
    </svg>
);

const frame = {
    viewBox: "0 0 320 120",
    className: "w-full rounded-md border border-border bg-background",
};

const Dot = ({ x, y, fill }: { x: number; y: number; fill: string }) => (
    <circle cx={x} cy={y} r="8" fill={fill} stroke="#fff" strokeWidth="3" />
);

const Small = ({
    x,
    y,
    children,
}: {
    x: number;
    y: number;
    children: string;
}) => (
    <text x={x} y={y} textAnchor="middle" fontSize="13" fill="currentColor">
        {children}
    </text>
);

/** The circle around the seekers which the hider is in or not. */
const Radar = () => (
    <svg
        role="img"
        aria-label="A circle with the asked distance around the seekers. Within it the answer is inside, else outside."
        {...frame}
    >
        <path d="M0 0H320V120H0z" fill={COLD} fillOpacity="0.18" />
        <circle
            cx="110"
            cy="60"
            r="54"
            fill="hsl(var(--background))"
            stroke="currentColor"
            strokeWidth="2"
        />
        <circle cx="110" cy="60" r="54" fill={WARM} fillOpacity="0.18" />
        <path d="M110 60H164" stroke="currentColor" strokeWidth="2" />
        <Dot x={110} y={60} fill={COLD} />
        <Small x={110} y={40}>
            You
        </Small>
        <Word x={110}>Inside</Word>
        <Word x={240}>Outside</Word>
    </svg>
);

/** Two ways to the nearest place of a kind, one shorter. */
const Measuring = () => (
    <svg
        role="img"
        aria-label="You and the hiders each have a distance to the nearest place. Shorter than yours is closer, longer is further."
        {...frame}
    >
        <path
            d="M48 34H150M48 80H262"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
        />
        <path
            d="M150 14V106"
            stroke="currentColor"
            strokeWidth="2"
            strokeDasharray="5 5"
        />
        <path d="M34 0H150V120H34z" fill={WARM} fillOpacity="0.18" />
        <path d="M150 0H320V120H150z" fill={COLD} fillOpacity="0.18" />
        <path d="M34 0V120" stroke="currentColor" strokeWidth="6" />
        <Dot x={150} y={34} fill={COLD} />
        <Small x={178} y={38}>
            You
        </Small>
        <Dot x={262} y={80} fill={WARM} />
        <Word x={92}>Closer</Word>
        <Word x={235}>Further</Word>
    </svg>
);

const DRAWINGS: Partial<Record<AskType, () => React.JSX.Element>> = {
    radius: Radar,
    thermometer: Thermometer,
    measuring: Measuring,
};

export const Picture = ({ type }: { type: AskType }) => {
    const Drawing = DRAWINGS[type];
    const { xNo } = useStore(houseRules);
    return (
        <div className="flex flex-col gap-2">
            {Drawing && <Drawing />}
            <div className="flex items-center gap-2 text-[15px] font-semibold">
                <Timer aria-hidden className="size-5 shrink-0" />
                <span className="shrink-0">
                    {answerMinutes(type, "medium")} min to answer
                </span>
                <CardCount cards={{ ...cardsOf(type, xNo), times: 1 }} />
            </div>
        </div>
    );
};
