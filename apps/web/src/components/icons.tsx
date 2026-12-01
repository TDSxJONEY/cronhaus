/**
 * Icons.
 *
 * Inline SVG rather than an icon package: the product needs about a dozen marks,
 * and a seven-hundred-kilobyte dependency for that is the wrong trade. Every
 * icon is decorative and hidden from assistive tech, because the label next to
 * it is what carries the meaning.
 */

type IconProps = { className?: string | undefined; style?: React.CSSProperties | undefined };

const base = "h-4 w-4 shrink-0";

function Icon({ children, className, style }: { children: React.ReactNode; className?: string | undefined; style?: React.CSSProperties | undefined }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className === undefined ? base : className}
      style={style}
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

export function ArrowDownIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M8 3v10" />
      <path d="M4.5 9.5L8 13l3.5-3.5" />
    </Icon>
  );
}

export function MenuIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 4.5h10M3 8h10M3 11.5h10" />
    </Icon>
  );
}

export function BellIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6.2 8a1.8 1.8 0 1 1 3.6 0c0 2.8 1 3.8 1 3.8H5.2s1-1 1-3.8z" />
      <path d="M7.3 13.6a.9.9 0 0 0 1.4 0" />
    </Icon>
  );
}

export function ClockIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="8" cy="8" r="5.4" />
      <path d="M8 4.6V8l2.3 1.7" strokeLinecap="round" />
    </Icon>
  );
}

export function MoonIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M13 9.8A5.2 5.2 0 0 1 6.2 3 5.6 5.6 0 1 0 13 9.8z" />
    </Icon>
  );
}

export function SunIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="8" cy="8" r="3.2" />
      <path d="M8 1.6v1.8M8 12.6v1.8M1.6 8h1.8M12.6 8h1.8M3.5 3.5l1.3 1.3M11.2 11.2l1.3 1.3M12.5 3.5l-1.3 1.3M4.8 11.2l-1.3 1.3" />
    </Icon>
  );
}

export function GaugeIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 14a8 8 0 1 1 16 0" />
      <path d="M8 14l4.2-4.2" />
      <circle cx="8" cy="14" r="1.1" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function AlarmClockIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="8" cy="8" r="5.4" />
      <path d="M8 4.8V8l2.1 1.5" strokeLinecap="round" />
      <path d="M3.2 2.6l1.8 1.8M12.8 2.6l-1.8 1.8" />
    </Icon>
  );
}

export function ActivityIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M1.8 8h2.6l1.8-4.6L9.6 13l1.7-5h2.9" />
    </Icon>
  );
}

export function ShieldAlertIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M8 1.7l4.8 1.9v3.9c0 3.2-2.4 5.6-4.8 6.8-2.4-1.2-4.8-3.6-4.8-6.8V3.6z" />
      <path d="M8 6v2.4" />
      <path d="M8 10.4h.01" />
    </Icon>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6 4l4 4-4 4" />
    </Icon>
  );
}

export function ChevronLeftIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M10 4L6 8l4 4" />
    </Icon>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 6l4 4 4-4" />
    </Icon>
  );
}

export function EllipsisIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="3.6" cy="8" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="8" cy="8" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="12.4" cy="8" r="1.1" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function XIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 4l8 8M12 4l-8 8" />
    </Icon>
  );
}

export function Settings2Icon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M2.6 5h6.2M11.2 5h2.2M2.6 11h2.2M7.2 11h6.2" />
      <circle cx="9.8" cy="5" r="1.6" />
      <circle cx="5.4" cy="11" r="1.6" />
    </Icon>
  );
}

export function ZapIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9.4 1.8L4.2 8.6h3l-1.6 5.6 5.2-6.8h-3z" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function FilterIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M2.4 3.6h11.2l-4.2 4.8v4l-2.8 1.6V8.4z" />
    </Icon>
  );
}

export function ExternalLinkIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12.6 3.4v3.2h-3.2" />
      <path d="M9.8 6.6l3 3" />
      <path d="M11.4 9.8v2.6H3.4V4.2H6" />
    </Icon>
  );
}

export function DatabaseIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <ellipse cx="8" cy="3.8" rx="4.6" ry="1.9" />
      <path d="M3.4 3.8v8.4c0 1 2 1.9 4.6 1.9s4.6-.9 4.6-1.9V3.8" />
      <path d="M3.4 8c0 1 2 1.9 4.6 1.9s4.6-.9 4.6-1.9" />
    </Icon>
  );
}