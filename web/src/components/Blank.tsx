/** A number to fill in, inside a sentence. It is as wide as the number. */
export function Blank({ label, value, ...rest }: { label: string; value: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value'>) {
  return (
    <input type="number" aria-label={label} value={value} style={{ width: `calc(${Math.max(1, value.length)}ch + 0.44em)` }} required {...rest} />
  );
}
