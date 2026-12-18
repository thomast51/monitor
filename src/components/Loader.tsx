// Loading indicator in the house style: a hairline with a moving vermilion
// mark (or a filling one when progress is known) and an italic caption.
export function Loader({
  label = "Loading…",
  progress,
  overlay = false,
  compact = false,
}: {
  label?: string;
  /** 0..1 when known; indeterminate otherwise. */
  progress?: number;
  /** Centered over the parent (which must be position: relative). */
  overlay?: boolean;
  /** Inline, single line. */
  compact?: boolean;
}) {
  const cls = "loader" + (overlay ? " overlay" : "") + (compact ? " compact" : "");
  return (
    <div className={cls} role="status" aria-live="polite">
      <div className="loader-track">
        {progress == null ? (
          <i className="loader-run" />
        ) : (
          <i className="loader-fill" style={{ width: `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%` }} />
        )}
      </div>
      <div className="loader-label">{label}</div>
    </div>
  );
}
