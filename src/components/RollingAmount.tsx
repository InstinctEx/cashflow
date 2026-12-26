import { formatCents } from '../domain/format';

interface RollingAmountProps {
  cents: number;
  signed?: boolean;
  className?: string;
  tone?: 'positive' | 'negative' | 'neutral';
  quietCents?: boolean;
}

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

function RollingChar({ ch, isMinor }: { ch: string; isMinor: boolean }) {
  const digit = Number(ch);
  const isDigit = ch >= '0' && ch <= '9' && !Number.isNaN(digit);

  if (!isDigit) {
    return (
      <span className={isMinor ? 'rolling-static metric-cents' : 'rolling-static'}>
        {ch}
      </span>
    );
  }

  return (
    <span className={isMinor ? 'rolling-slot metric-cents' : 'rolling-slot'}>
      <span
        className="rolling-track"
        style={{ transform: `translateY(${-digit * 10}%)` }}
      >
        {DIGITS.map((d) => (
          <span key={d} className="rolling-digit">
            {d}
          </span>
        ))}
      </span>
    </span>
  );
}

/**
 * GPU-composited odometer numerals (transform: translateY only).
 * Screen readers receive one clean formatted string via aria-label.
 */
export function RollingAmount({
  cents,
  signed = false,
  className = '',
  tone,
  quietCents = true,
}: RollingAmountProps) {
  const formatted = formatCents(cents, { signed });
  const dotIdx = quietCents ? formatted.lastIndexOf('.') : -1;
  const chars = Array.from(formatted);

  return (
    <span
      className={`rolling-amount tabular sensitive-amount ${className}`.trim()}
      data-tone={tone}
      aria-label={formatted}
    >
      <span className="rolling-visual" aria-hidden="true">
        {chars.map((ch, idx) => {
          // Key from right side so digit places stay stable when euro count grows/shrinks
          const posFromRight = chars.length - idx;
          const isMinor = dotIdx !== -1 && idx >= dotIdx;
          return <RollingChar key={`${posFromRight}-${isMinor ? 'm' : 'M'}`} ch={ch} isMinor={isMinor} />;
        })}
      </span>
    </span>
  );
}
