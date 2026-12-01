/**
 * Icons.
 *
 * Inline SVG rather than an icon package: the product needs about a dozen marks,
 * and a seven-hundred-kilobyte dependency for that is the wrong trade. Every
 * icon is decorative and hidden from assistive tech, because the label next to
 * it is what carries the meaning.
 */

type IconProps = { className?: string | undefined };

const base = "h-4 w-4 shrink-0";

function Icon({ children, className }: { children: React.ReactNode; className?: string | undefined }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className === undefined ? base : className}
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M8 3.5v9M3.5 8h9" />
    </Icon>
  );
}

export function PlayIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5 3.5l6 4.5-6 4.5z" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function PauseIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6 3.5v9M10 3.5v9" />
    </Icon>
  );
}

export function TrashIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3.5 5h9M6 5V3.5h4V5M4.5 5l.6 8h6l.6-8" />
    </Icon>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="7.2" cy="7.2" r="3.4" />
      <path d="M10 10l3 3" />
    </Icon>
  );
}

export function CopyIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3.5" y="3.5" width="8" height="9" rx="1.4" />
      <path d="M5.6 3.5V2.6h6v8.8" />
    </Icon>
  );
}

export function AlertIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M8 2.8l5.4 9.4H2.6z" />
      <path d="M8 6.6v2.2" />
      <path d="M8 10.6h.01" />
    </Icon>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3.4 8.4l2.8 2.8 6.4-6.8" />
    </Icon>
  );
}

export function ReplayIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 8a5 5 0 1 1 1.6 3.7" />
      <path d="M3 11.5V8.6h2.9" />
    </Icon>
  );
}

export function ArrowRightIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 8h9" />
      <path d="M8.5 4.5L12 8l-3.5 3.5" />
    </Icon>
  );
}

export function ArrowLeftIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M13 8H4" />
      <path d="M7.5 4.5L4 8l3.5 3.5" />
    </Icon>
  );
}