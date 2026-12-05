/** Warnings raised on one message, shown beside its original text. */
export function Warnings({ reasons }: { reasons: string[] }) {
  if (!reasons.length) return null;
  return (
    <ul className="warnings" aria-label="Warnings on this message">
      {reasons.map((reason) => (
        <li key={reason}>{reason}</li>
      ))}
    </ul>
  );
}
