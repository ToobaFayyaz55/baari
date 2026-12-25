export type Seat = { label: string; done?: boolean; me?: boolean };

type Props = {
  seats: Seat[];
  /** Index of the seat that receives this round's pot. */
  turn?: number;
  title: string;
  caption: string;
  size?: "large" | "small";
};

const CENTER = 160;
const RADIUS = 122;

function point(index: number, count: number, radius = RADIUS) {
  const angle = (index / count) * 2 * Math.PI - Math.PI / 2;
  return [CENTER + radius * Math.cos(angle), CENTER + radius * Math.sin(angle)] as const;
}

/** The circle of members with the pot in the middle. The same facts are in the text and the register. */
export function Wheel({ seats, turn, title, caption, size = "large" }: Props) {
  const count = seats.length;
  const circumference = 2 * Math.PI * RADIUS;
  const progress = turn === undefined ? 0 : Math.min(turn / count, 1);
  const seatRadius = size === "small" ? 24 : count > 9 ? 21 : 25;

  return (
    <svg className={`wheel ${size}`} viewBox="0 0 320 320" aria-hidden="true">
      <circle className="wheel-track" cx={CENTER} cy={CENTER} r={RADIUS} />
      <circle
        className="wheel-progress"
        cx={CENTER}
        cy={CENTER}
        r={RADIUS}
        strokeDasharray={`${progress * circumference} ${circumference}`}
        transform={`rotate(-90 ${CENTER} ${CENTER})`}
      />
      {size === "large" && <circle className="wheel-pot" cx={CENTER} cy={CENTER} r={80} />}
      {seats.map((seat, i) => {
        const [x, y] = point(i, count);
        const current = i === turn;
        return (
          <g
            key={i}
            className={`seat ${current ? "current" : ""} ${seat.done ? "done" : ""}`}
            transform={`translate(${x} ${y})`}
          >
            <circle className="seat-halo" r={seatRadius + 9} />
            <circle className="seat-disc" r={seatRadius} />
            {size === "large" && <text dy="0.36em">{seat.label}</text>}
            {size === "large" && seat.done && (
              <g className="seat-check" transform={`translate(${seatRadius * 0.75} ${-seatRadius * 0.75})`}>
                <circle r="10" />
                <path d="M-4.5 0.5 L-1.2 3.8 L4.8 -3.4" />
              </g>
            )}
          </g>
        );
      })}
      {size === "large" && (
        <>
          <text
            className="wheel-title"
            x={CENTER}
            y={CENTER + 4}
            textLength={title.length > 10 ? 136 : undefined}
            lengthAdjust="spacingAndGlyphs"
          >
            {title}
          </text>
          <text className="wheel-caption" x={CENTER} y={CENTER + 30}>
            {caption}
          </text>
        </>
      )}
    </svg>
  );
}
