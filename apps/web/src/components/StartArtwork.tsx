/** Lines run from a prompt to the agents around it, drawn once when the screen opens. Short windows need the room. */
export function StartArtwork() {
  const line = "motion-safe:animate-line-draw";
  return (
    <svg
      aria-hidden
      viewBox="0 0 200 72"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      className="mx-auto mb-5 hidden h-18 w-50 [@media(min-height:50rem)]:block"
    >
      <g className="stroke-primary/45">
        <path pathLength="1" className={line} d="M78 36H64C52 36 52 14 40 14H30" />
        <path pathLength="1" className={line} d="M122 36H136C148 36 148 14 160 14H170" />
        <path pathLength="1" className={line} d="M122 36H136C148 36 148 58 160 58H170" />
        <path pathLength="1" className={line} d="M78 36H64C52 36 52 58 40 58H30" />
      </g>
      <rect
        x="78"
        y="18"
        width="44"
        height="36"
        rx="10"
        className="fill-primary/10 stroke-primary"
      />
      <path pathLength="1" className={`stroke-primary ${line}`} d="M89 30L96 36L89 42M101 42H111" />
      <g className="fill-background stroke-primary motion-safe:animate-node-in">
        <circle cx="24" cy="14" r="6" />
        <circle cx="176" cy="14" r="6" />
        <circle cx="24" cy="58" r="6" />
        <circle cx="176" cy="58" r="6" />
      </g>
    </svg>
  );
}
