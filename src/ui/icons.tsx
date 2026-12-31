import type { ReactElement, ReactNode, SVGProps } from "react";

export type IconProps = Omit<SVGProps<SVGSVGElement>, "children">;

function SvgIcon({ children, ...props }: IconProps & { children: ReactNode }): ReactElement {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

export function OpenIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="open" {...props}>
      <path d="M1.5 4.25V3.25A.75.75 0 0 1 2.25 2.5h3.1l1.4 1.5h5A.75.75 0 0 1 12.5 4.75V6" />
      <path d="M2 7.25h11.6a.5.5 0 0 1 .47.67l-1.3 4.25a1 1 0 0 1-.95.7H3.1a1 1 0 0 1-.95-.7L.85 7.92a.5.5 0 0 1 .47-.67H2Z" />
    </SvgIcon>
  );
}

export function NewIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="new" {...props}>
      <path d="M3 2.5h6l3 3V13a.5.5 0 0 1-.5.5h-8A.5.5 0 0 1 3 13V2.5Z" />
      <path d="M9 2.5v3h3" />
      <path d="M6.25 8.25v3M4.75 9.75h3" />
    </SvgIcon>
  );
}

export function SaveJsonIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="save-json" {...props}>
      <path d="M4 2.5h5.5L12.5 5.5V13a.5.5 0 0 1-.5.5H4a.5.5 0 0 1-.5-.5V3a.5.5 0 0 1 .5-.5Z" />
      <path d="M9.5 2.5v3h3" />
      <path d="M6.6 8c-.55 0-.8.3-.8.8v.45c0 .4-.2.7-.6.75.4.05.6.35.6.75v.45c0 .5.25.8.8.8" />
      <path d="M9.4 8c.55 0 .8.3.8.8v.45c0 .4.2.7.6.75-.4.05-.6.35-.6.75v.45c0 .5-.25.8-.8.8" />
    </SvgIcon>
  );
}

export function SaveTextIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="save-text" {...props}>
      <path d="M8 2.5v7" />
      <path d="m5.25 6.75 2.75 2.75 2.75-2.75" />
      <path d="M3 11.5v1a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-1" />
    </SvgIcon>
  );
}

export function CopyIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="copy" {...props}>
      <rect x="4" y="3" width="8" height="10.5" rx="1" />
      <path d="M6 3V2.25A.75.75 0 0 1 6.75 1.5h2.5a.75.75 0 0 1 .75.75V3" />
      <path d="M6 6.5h4M6 8.75h4M6 11h2.5" />
    </SvgIcon>
  );
}

export function DuplicateIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="duplicate" {...props}>
      <rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1" />
      <path d="M10.5 3.5V3a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v5.5a1 1 0 0 0 1 1h.5" />
    </SvgIcon>
  );
}

export function GridIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="grid" {...props}>
      <rect x="2.5" y="2.5" width="11" height="11" rx="1" />
      <path d="M2.5 6.17h11M2.5 9.83h11M6.17 2.5v11M9.83 2.5v11" />
    </SvgIcon>
  );
}

export function ArrowUpIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="arrow-up" {...props}>
      <path d="M8 13V3" />
      <path d="m4.5 6.5 3.5-3.5 3.5 3.5" />
    </SvgIcon>
  );
}

export function ArrowDownIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="arrow-down" {...props}>
      <path d="M8 3v10" />
      <path d="m4.5 9.5 3.5 3.5 3.5-3.5" />
    </SvgIcon>
  );
}

export function ArrowLeftIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="arrow-left" {...props}>
      <path d="M13 8H3" />
      <path d="m6.5 4.5-3.5 3.5 3.5 3.5" />
    </SvgIcon>
  );
}

export function ArrowRightIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="arrow-right" {...props}>
      <path d="M3 8h10" />
      <path d="m9.5 4.5 3.5 3.5-3.5 3.5" />
    </SvgIcon>
  );
}

export function DeleteIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="delete" {...props}>
      <path d="M3 4.5h10" />
      <path d="M6 4.5V3a.5.5 0 0 1 .5-.5h3a.5.5 0 0 1 .5.5v1.5" />
      <path d="m4.5 4.5.6 8a1 1 0 0 0 1 .9h3.8a1 1 0 0 0 1-.9l.6-8" />
      <path d="M6.75 7v3.75M9.25 7v3.75" />
    </SvgIcon>
  );
}

export function EditIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="edit" {...props}>
      <path d="M10.8 2.7a1.4 1.4 0 0 1 2 2L5.2 12.3l-3 .8.8-3 7.8-7.4Z" />
      <path d="m9.8 3.7 2 2" />
    </SvgIcon>
  );
}

export function BringForwardIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="bring-forward" {...props}>
      <path d="M8 12.5V5" />
      <path d="m5 8 3-3 3 3" />
      <path d="M3.5 2.5h9" />
    </SvgIcon>
  );
}

export function SendBackwardIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="send-backward" {...props}>
      <path d="M8 3.5V11" />
      <path d="m5 8 3 3 3-3" />
      <path d="M3.5 13.5h9" />
    </SvgIcon>
  );
}

export function BringToFrontIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="bring-to-front" {...props}>
      <path d="M3 2.5h10" />
      <path d="m4.5 7 3.5-3.5L11.5 7" />
      <path d="m4.5 10.5 3.5-3.5 3.5 3.5" />
    </SvgIcon>
  );
}

export function SendToBackIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="send-to-back" {...props}>
      <path d="M3 13.5h10" />
      <path d="m4.5 9 3.5 3.5L11.5 9" />
      <path d="m4.5 5.5 3.5 3.5 3.5-3.5" />
    </SvgIcon>
  );
}

export function UndoIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="undo" {...props}>
      <path d="M5 3.5 2.5 6 5 8.5" />
      <path d="M2.5 6h6.25a3.25 3.25 0 0 1 0 6.5H6" />
    </SvgIcon>
  );
}

export function RedoIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="redo" {...props}>
      <path d="M11 3.5 13.5 6 11 8.5" />
      <path d="M13.5 6H7.25a3.25 3.25 0 0 0 0 6.5H10" />
    </SvgIcon>
  );
}

export function CloseIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="close" {...props}>
      <path d="m3.5 3.5 9 9M12.5 3.5l-9 9" />
    </SvgIcon>
  );
}

export function SelectIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="select" {...props}>
      <path d="M3.5 2.5 12 8l-3.6.9L10.5 13l-1.6.8-2.1-4.1L3.5 12V2.5Z" />
    </SvgIcon>
  );
}

export function BoxIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="box" {...props}>
      <rect x="2.5" y="3.5" width="11" height="9" rx="1" />
    </SvgIcon>
  );
}

export function LineIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="line" {...props}>
      <path d="M8 3v10" />
    </SvgIcon>
  );
}

export function ConnectorIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="connector" {...props}>
      <path d="M2.5 8h9" />
      <path d="m9 4.5 3.5 3.5L9 11.5" />
      <circle cx="2.5" cy="8" r="1" />
    </SvgIcon>
  );
}

export function RotateIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="rotate" {...props}>
      <path d="M13 8a5 5 0 1 1-1.6-3.7" />
      <path d="M13 2.75V5h-2.25" />
    </SvgIcon>
  );
}

export function ZoomOutIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="zoom-out" {...props}>
      <circle cx="7" cy="7" r="4.5" />
      <path d="m10.5 10.5 3 3" />
      <path d="M5 7h4" />
    </SvgIcon>
  );
}

export function ZoomInIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="zoom-in" {...props}>
      <circle cx="7" cy="7" r="4.5" />
      <path d="m10.5 10.5 3 3" />
      <path d="M5 7h4M7 5v4" />
    </SvgIcon>
  );
}

export function CenterIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="center" {...props}>
      <circle cx="8" cy="8" r="3.25" />
      <path d="M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3" />
    </SvgIcon>
  );
}

export function ShareIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="share" {...props}>
      <circle cx="11.5" cy="3.5" r="1.75" />
      <circle cx="4" cy="8" r="1.75" />
      <circle cx="11.5" cy="12.5" r="1.75" />
      <path d="m5.5 7.1 4.5-2.7M5.5 8.9l4.5 2.7" />
    </SvgIcon>
  );
}

export function GitHubIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="github" {...props}>
      <path d="M6 13.5c-2.5.75-2.5-1.25-3.5-1.5" />
      <path d="M10 14.5v-2.2a1.9 1.9 0 0 0-.55-1.5c1.8-.2 3.55-.9 3.55-4a3.1 3.1 0 0 0-.85-2.15 2.9 2.9 0 0 0-.05-2.15s-.7-.2-2.25.85a7.7 7.7 0 0 0-4 0C4.3 2.3 3.6 2.5 3.6 2.5a2.9 2.9 0 0 0-.05 2.15A3.1 3.1 0 0 0 2.7 6.8c0 3.1 1.75 3.8 3.55 4A1.9 1.9 0 0 0 5.7 12.3v2.2" />
    </SvgIcon>
  );
}

export function SparklesIcon(props: IconProps): ReactElement {
  return (
    <SvgIcon data-icon="sparkles" {...props}>
      <path d="M8 2.25 9.15 5.6 12.5 6.75 9.15 7.9 8 11.25 6.85 7.9 3.5 6.75 6.85 5.6 8 2.25Z" />
      <path d="M12.5 10.25 13.05 11.7 14.5 12.25 13.05 12.8 12.5 14.25 11.95 12.8 10.5 12.25 11.95 11.7 12.5 10.25Z" />
    </SvgIcon>
  );
}
