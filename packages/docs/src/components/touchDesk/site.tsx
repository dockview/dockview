import React from 'react';

export interface Issue {
    id: number;
    room: string;
    title: string;
    trade: string;
    due: string;
    x: number;
    y: number;
    fixed: boolean;
}

const ISSUES: Issue[] = [
    {
        id: 1,
        room: 'Bathroom',
        title: 'Extractor not ducted to outside',
        trade: 'Electrician',
        due: 'Thu',
        x: 190,
        y: 42,
        fixed: false,
    },
    {
        id: 2,
        room: 'Landing',
        title: 'Handrail fixing is loose',
        trade: 'Joiner',
        due: 'Wed',
        x: 112,
        y: 141,
        fixed: false,
    },
    {
        id: 3,
        room: 'Bedroom 2',
        title: 'Crack above the window',
        trade: 'Plasterer',
        due: 'Fri',
        x: 300,
        y: 32,
        fixed: false,
    },
    {
        id: 4,
        room: 'Bedroom 3',
        title: 'Socket sits 20 mm too low',
        trade: 'Electrician',
        due: 'Done',
        x: 34,
        y: 212,
        fixed: true,
    },
    {
        id: 5,
        room: 'Store',
        title: 'Door catches on the frame',
        trade: 'Joiner',
        due: 'Wed',
        x: 292,
        y: 180,
        fixed: false,
    },
];

const CHECKS = [
    {
        group: 'Stairs and landing',
        items: [
            'Handrail between 900 and 1000 mm',
            'Smoke alarm tested',
            'No gap over 100 mm in the balustrade',
        ],
    },
    {
        group: 'Bathroom',
        items: [
            'Extractor runs on after the light',
            'Sealant complete round the bath',
            'Isolation valves within reach',
        ],
    },
    {
        group: 'Windows and doors',
        items: [
            'Escape windows open fully',
            'Trickle vents fitted',
            'Fire doors close on their own',
        ],
    },
];

interface Site {
    issues: Issue[];
    selected: number;
    select: (id: number) => void;
    toggleFixed: (id: number) => void;
    checked: string[];
    toggleCheck: (item: string) => void;
    note: string;
    setNote: (note: string) => void;
}

const SiteContext = React.createContext<Site | null>(null);
export const useSite = () => React.useContext(SiteContext);

export function SiteProvider({ children }: { children: React.ReactNode }) {
    const [issues, setIssues] = React.useState(ISSUES);
    const [selected, select] = React.useState(2);
    const [checked, setChecked] = React.useState([
        CHECKS[0].items[1],
        CHECKS[1].items[1],
        CHECKS[2].items[0],
        CHECKS[2].items[1],
    ]);
    const [note, setNote] = React.useState(
        'Scaffold comes down on Friday, so check the gable end before then.\n\nAsk about the tile delivery. Two boxes short.'
    );
    const site = React.useMemo<Site>(
        () => ({
            issues,
            selected,
            select,
            toggleFixed: (id) =>
                setIssues((from) =>
                    from.map((issue) =>
                        issue.id === id
                            ? { ...issue, fixed: !issue.fixed }
                            : issue
                    )
                ),
            checked,
            toggleCheck: (item) =>
                setChecked((from) =>
                    from.includes(item)
                        ? from.filter((other) => other !== item)
                        : [...from, item]
                ),
            note,
            setNote,
        }),
        [issues, selected, checked, note]
    );
    return <SiteContext.Provider value={site}>{children}</SiteContext.Provider>;
}

export function SiteBar() {
    const { issues, checked } = useSite();
    const total = CHECKS.flatMap(({ items }) => items).length;
    return (
        <div className="desk-bar">
            <strong>14 Mill Lane</strong>
            <span>First floor</span>
            <span className="desk-note">
                {issues.filter(({ fixed }) => !fixed).length} open,{' '}
                {checked.length} of {total} checked
            </span>
        </div>
    );
}

const WALLS = [
    'M10 10H350V250H10Z',
    // Between the rooms at the top and the landing, with gaps for doors
    'M10 118H92M118 118H152M176 118H236M262 118H350',
    'M140 10V118M220 10V118',
    // Below the landing
    'M10 162H56M82 162H186M210 162H262M286 162H350',
    'M168 162V250M250 162V250',
];
const DOORS = [
    'M92 118V92A26 26 0 0 1 118 118',
    'M152 118V94A24 24 0 0 1 176 118',
    'M262 118V92A26 26 0 0 0 236 118',
    'M82 162V188A26 26 0 0 1 56 162',
    'M186 162V186A24 24 0 0 0 210 162',
    'M262 162V186A24 24 0 0 0 286 162',
];
const WINDOWS = [
    'M40 10H100',
    'M165 10H195',
    'M262 10H322',
    'M40 250H110',
    'M192 250H228',
    'M350 45V85',
];
const ROOMS: [string, string, number, number][] = [
    ['Bedroom 1', '3.9 × 3.2', 66, 62],
    ['Bathroom', '2.4 × 3.2', 180, 82],
    ['Bedroom 2', '3.9 × 3.2', 288, 74],
    ['Landing', '', 196, 143],
    ['Bedroom 3', '4.7 × 2.6', 102, 214],
    ['Study', '2.4 × 2.6', 209, 214],
    ['Store', '3.0 × 2.6', 304, 214],
];

export function PlanPanel() {
    const { issues, selected, select } = useSite();
    return (
        <div className="site-plan">
            <svg viewBox="-14 -14 378 278" role="group" aria-label="Floor plan">
                <g className="site-grid">
                    {[10, 140, 220, 350].map((x, i) => (
                        <g key={x}>
                            <line x1={x} x2={x} y1={-2} y2={262} />
                            <circle cx={x} cy={-7} r={6} />
                            <text x={x} y={-4.5}>
                                {'ABCD'[i]}
                            </text>
                        </g>
                    ))}
                </g>
                {/* Stairs, and what is fixed in the bathroom */}
                <path
                    className="site-thin"
                    d="M18 126H88V154H18ZM28 126V154M38 126V154M48 126V154M58 126V154M68 126V154M78 126V154M18 140H84M80 137L84 140L80 143"
                />
                <path
                    className="site-thin"
                    d="M146 16H164V62H146ZM149 22H161V58H149ZM200 98H214V112H200ZM203 90H211V98H203ZM200 50H214V68H200Z"
                />
                {WALLS.map((d) => (
                    <path key={d} className="site-wall" d={d} />
                ))}
                {DOORS.map((d) => (
                    <path key={d} className="site-thin" d={d} />
                ))}
                {WINDOWS.map((d) => (
                    <path key={d} className="site-window" d={d} />
                ))}
                {ROOMS.map(([name, size, x, y]) => (
                    <g key={name}>
                        <text className="site-room" x={x} y={y}>
                            {name}
                        </text>
                        <text className="site-size" x={x} y={y + 9}>
                            {size}
                        </text>
                    </g>
                ))}
                {issues.map(({ id, x, y, fixed, title }) => (
                    <g
                        key={id}
                        role="button"
                        tabIndex={0}
                        aria-label={`Issue ${id}: ${title}`}
                        className={`site-pin ${fixed ? 'site-fixed' : ''} ${id === selected ? 'site-selected' : ''}`}
                        transform={`translate(${x} ${y})`}
                        onClick={() => select(id)}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault();
                                select(id);
                            }
                        }}
                    >
                        <circle r={18} fill="transparent" />
                        <circle className="site-dot" r={9} />
                        <text y={3.5}>{id}</text>
                    </g>
                ))}
            </svg>
        </div>
    );
}

export function IssuesPanel() {
    const { issues, selected, select, toggleFixed } = useSite();
    return (
        <ul className="site-list">
            {issues.map((issue) => (
                <li
                    key={issue.id}
                    className={
                        issue.id === selected ? 'site-selected' : undefined
                    }
                >
                    <button
                        type="button"
                        className="site-row"
                        onClick={() => select(issue.id)}
                    >
                        <i className={issue.fixed ? 'site-fixed' : undefined}>
                            {issue.id}
                        </i>
                        <span>
                            <b>{issue.title}</b>
                            {issue.room}, {issue.trade.toLowerCase()}
                        </span>
                    </button>
                    <button
                        type="button"
                        className="site-status"
                        aria-pressed={issue.fixed}
                        onClick={() => toggleFixed(issue.id)}
                    >
                        {issue.fixed ? 'Fixed' : 'Open'}
                    </button>
                </li>
            ))}
        </ul>
    );
}

export function ChecklistPanel() {
    const { checked, toggleCheck } = useSite();
    return (
        <div className="site-checks">
            {CHECKS.map(({ group, items }) => (
                <fieldset key={group}>
                    <legend>{group}</legend>
                    {items.map((item) => (
                        <label key={item}>
                            <input
                                type="checkbox"
                                checked={checked.includes(item)}
                                onChange={() => toggleCheck(item)}
                            />
                            {item}
                        </label>
                    ))}
                </fieldset>
            ))}
        </div>
    );
}

export function NotesPanel() {
    const { note, setNote } = useSite();
    return (
        <textarea
            className="site-notes"
            aria-label="Notes"
            value={note}
            onChange={(event) => setNote(event.target.value)}
        />
    );
}

/** How the handrail should be fixed. */
export function DetailPanel() {
    return (
        <div className="site-detail">
            <svg
                viewBox="0 0 220 130"
                role="img"
                aria-label="Handrail bracket detail"
            >
                <path className="site-hatch" d="M20 8H44V122H20Z" />
                <path
                    className="site-thin"
                    d="M20 22L34 8M20 40L44 16M20 58L44 34M20 76L44 52M20 94L44 70M20 112L44 88M26 122L44 106"
                />
                <path className="site-wall" d="M44 8V122" />
                <path
                    className="site-thin"
                    d="M44 62H50V92H44M50 82H78Q88 82 88 70V56M30 68H50M30 86H50"
                />
                <circle className="site-hatch" cx="88" cy="44" r="13" />
                <circle className="site-thin" cx="88" cy="44" r="13" />
                <path
                    className="site-thin"
                    d="M44 116H88M44 113V119M88 113V119M106 44H124"
                />
                <text x="66" y="112">
                    68
                </text>
                <text className="site-left" x="128" y="42">
                    Oak rail, 45 mm
                </text>
                <text className="site-left" x="128" y="51">
                    950 above the pitch line
                </text>
                <path className="site-thin" d="M92 78H124" />
                <text className="site-left" x="128" y="78">
                    Bracket at 900 centres,
                </text>
                <text className="site-left" x="128" y="87">
                    two 60 mm screws to stud
                </text>
            </svg>
        </div>
    );
}
