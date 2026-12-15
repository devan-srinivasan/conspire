/** Up and down vote with counts. Clicking your current vote takes it back. */
export function VoteButtons({ up, down, mine, canVote, onVote }: { up: number; down: number; mine: number; canVote: boolean; onVote: (value: 1 | -1 | 0) => void }) {
  const press = (value: 1 | -1) => (e: { stopPropagation: () => void }) => { e.stopPropagation(); onVote(mine === value ? 0 : value); };
  const title = canVote ? undefined : "Sign in to vote";
  return (
    <div className="votes nodrag" onClick={(e) => e.stopPropagation()}>
      <button className={mine === 1 ? "on" : ""} disabled={!canVote} title={title} onClick={press(1)} aria-pressed={mine === 1} aria-label={`Upvote, ${up} so far`}>▲ <span>{up}</span></button>
      <button className={mine === -1 ? "on down" : ""} disabled={!canVote} title={title} onClick={press(-1)} aria-pressed={mine === -1} aria-label={`Downvote, ${down} so far`}>▼ <span>{down}</span></button>
    </div>
  );
}
