import type { SVGProps } from "react";

/**
 * The only icons in Chessus (DESIGN.md §10): board controls, disclosure, external link. 24px
 * viewBox, 1.5 stroke, currentColor, decorative (the control carries the accessible name).
 * Default 16px; never above 20px.
 */
type IconProps = Omit<SVGProps<SVGSVGElement>, "children"> & { size?: 14 | 16 | 20 };

function Icon({ size = 16, children, ...rest }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const IconFirst = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 5v14M18 6l-8 6 8 6" />
  </Icon>
);
export const IconPrev = (p: IconProps) => (
  <Icon {...p}>
    <path d="M15 6l-6 6 6 6" />
  </Icon>
);
export const IconNext = (p: IconProps) => (
  <Icon {...p}>
    <path d="M9 6l6 6-6 6" />
  </Icon>
);
export const IconLast = (p: IconProps) => (
  <Icon {...p}>
    <path d="M18 5v14M6 6l8 6-8 6" />
  </Icon>
);
export const IconFlip = (p: IconProps) => (
  <Icon {...p}>
    <path d="M7 4v16M4 7l3-3 3 3M17 20V4M14 17l3 3 3-3" />
  </Icon>
);
export const IconChevronDown = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 9l6 6 6-6" />
  </Icon>
);
export const IconExternal = (p: IconProps) => (
  <Icon {...p}>
    <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
  </Icon>
);
