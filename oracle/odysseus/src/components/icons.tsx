// SVG paths from IconMCP (https://iconmcp.com). MIT © 2026 UI8.
// The distribution includes public/iconmcp-LICENSE.txt.
import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement> & { size?: number }
export type IconComponent = typeof Icon

function Icon({ size = 16, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    />
  )
}

export const ArrowLeft = (props: IconProps) => (
  <Icon {...props}>
    <g transform="rotate(180 8 8)">
      <line x1="2.75" y1="8" x2="13.25" y2="8" />
      <path d="M8.5 3.25 L13.25 8 L8.5 12.75" />
    </g>
  </Icon>
)

export const ArrowRight = (props: IconProps) => (
  <Icon {...props}>
    <line x1="2.75" y1="8" x2="13.25" y2="8" />
    <path d="M8.5 3.25 L13.25 8 L8.5 12.75" />
  </Icon>
)

export const Ban = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="8" cy="8" r="6" />
    <line x1="3.76" y1="3.76" x2="12.24" y2="12.24" />
  </Icon>
)

export const Check = (props: IconProps) => (
  <Icon {...props}>
    <path d="M2.75 8.5 L6.25 12 L13.25 4.5" />
  </Icon>
)

export const ChevronDown = (props: IconProps) => (
  <Icon {...props}>
    <g transform="rotate(90 8 8)">
      <path d="M5.875 3.75 L10.125 8 L5.875 12.25" />
    </g>
  </Icon>
)

export const ChevronRight = (props: IconProps) => (
  <Icon {...props}>
    <path d="M5.875 3.75 L10.125 8 L5.875 12.25" />
  </Icon>
)

export const AddCard = (props: IconProps) => (
  <Icon {...props}>
    <path
      d="M8 13H4a2.25 2.25 0 0 1-2.25-2.25v-6A2.25 2.25 0 0 1 4 2.5h7.5a2.25 2.25 0 0 1 2.25 2.25V7"
      fill="currentColor"
      fillOpacity=".07"
    />
    <path d="M4.5 5.5h5M4.5 8h2.25M12 9v5m-2.5-2.5h5" />
  </Icon>
)

export const EditList = (props: IconProps) => (
  <Icon {...props}>
    <path d="M2 3.25h7M2 6.5h4.5M2 9.75h2" />
    <path
      d="m6.5 13.75.55-2.7 5.1-5.1a1.52 1.52 0 0 1 2.15 2.15l-5.1 5.1z"
      fill="currentColor"
      fillOpacity=".1"
    />
    <path d="m11.25 6.85 2.15 2.15" />
  </Icon>
)

export const MoveColumn = (props: IconProps) => (
  <Icon {...props}>
    <rect x="1.75" y="2" width="5" height="12" rx="1.5" fill="currentColor" fillOpacity=".12" />
    <path d="M9 8h5.25m-2.5-2.75L14.25 8l-2.5 2.75" />
  </Icon>
)

export const MoreHorizontal = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="3" cy="8" r="1.25" fill="currentColor" fillRule="evenodd" stroke="none" />
    <circle cx="8" cy="8" r="1.25" fill="currentColor" fillRule="evenodd" stroke="none" />
    <circle cx="13" cy="8" r="1.25" fill="currentColor" fillRule="evenodd" stroke="none" />
  </Icon>
)

export const Edit = (props: IconProps) => (
  <Icon {...props}>
    <path d="M10.957 3.457 L12.543 5.043 C12.933 5.433 12.933 6.067 12.543 6.457 L5.793 13.207 C5.605 13.395 5.351 13.5 5.086 13.5 L2.5 13.5 L2.5 10.914 C2.5 10.649 2.605 10.395 2.793 10.207 L9.543 3.457 C9.933 3.067 10.567 3.067 10.957 3.457 Z" />
    <line x1="8.75" y1="4.25" x2="11.75" y2="7.25" />
  </Icon>
)

export const Plus = (props: IconProps) => (
  <Icon {...props}>
    <line x1="8" y1="2.75" x2="8" y2="13.25" />
    <line x1="2.75" y1="8" x2="13.25" y2="8" />
  </Icon>
)

export const Shapes = (props: IconProps) => (
  <Icon {...props}>
    <path d="M8.671 2.782 L10.447 5.514 C10.793 6.046 10.411 6.75 9.776 6.75 L6.224 6.75 C5.589 6.75 5.207 6.046 5.553 5.514 L7.329 2.782 C7.645 2.297 8.355 2.297 8.671 2.782 Z" />
    <rect x="2.25" y="9.25" width="4.5" height="4.5" rx="1" />
    <circle cx="11.5" cy="11.5" r="2.25" />
  </Icon>
)

export const Trash = (props: IconProps) => (
  <Icon {...props}>
    <path d="M3.5 4.25 L4.105 11.907 C4.187 12.948 5.055 13.75 6.098 13.75 L9.902 13.75 C10.945 13.75 11.813 12.948 11.895 11.907 L12.5 4.25" />
    <line x1="2.25" y1="4.25" x2="13.75" y2="4.25" />
    <path d="M6 4.25 L6 3.25 C6 2.698 6.448 2.25 7 2.25 L9 2.25 C9.552 2.25 10 2.698 10 3.25 L10 4.25" />
    <line x1="6.75" y1="7" x2="6.75" y2="11" />
    <line x1="9.25" y1="7" x2="9.25" y2="11" />
  </Icon>
)

export const AtSign = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="8" cy="8" r="2.75" />
    <path d="M10.75 5.25v3.5a1.875 1.875 0 0 0 3.75 0V8a6.5 6.5 0 1 0-3 5.48" />
  </Icon>
)

export const Bold = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4.25 2.75 H8.75 A2.625 2.625 0 0 1 8.75 8 H4.25 Z" />
    <path d="M4.25 8 H9.5 A2.625 2.625 0 0 1 9.5 13.25 H4.25 Z" />
  </Icon>
)

export const Italic = (props: IconProps) => (
  <Icon {...props}>
    <line x1="7" y1="2.75" x2="12" y2="2.75" />
    <line x1="4" y1="13.25" x2="9" y2="13.25" />
    <line x1="9.5" y1="2.75" x2="6.5" y2="13.25" />
  </Icon>
)

export const ListBullet = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="2.75" cy="3.25" r="0.825" fill="currentColor" stroke="none" />
    <circle cx="2.75" cy="9.625" r="0.825" fill="currentColor" stroke="none" />
    <line x1="5.5" y1="3.25" x2="13.75" y2="3.25" />
    <line x1="5.5" y1="6.375" x2="11" y2="6.375" />
    <line x1="5.5" y1="9.625" x2="13.75" y2="9.625" />
    <line x1="5.5" y1="12.75" x2="10" y2="12.75" />
  </Icon>
)

export const ListOrdered = (props: IconProps) => (
  <Icon {...props}>
    <line x1="2.25" y1="3.25" x2="3.75" y2="3.25" />
    <line x1="2.25" y1="6.375" x2="3.75" y2="6.375" />
    <line x1="2.25" y1="9.625" x2="3.75" y2="9.625" />
    <line x1="2.25" y1="12.75" x2="3.75" y2="12.75" />
    <line x1="6.75" y1="3.25" x2="13.75" y2="3.25" />
    <line x1="6.75" y1="6.375" x2="13.75" y2="6.375" />
    <line x1="6.75" y1="9.625" x2="13.75" y2="9.625" />
    <line x1="6.75" y1="12.75" x2="13.75" y2="12.75" />
  </Icon>
)

export const Strikethrough = (props: IconProps) => (
  <Icon {...props}>
    <path d="M11.75 2.75 H6.75 A2.375 2.375 0 0 0 4.375 5.125" />
    <path d="M9.25 8 A2.625 2.625 0 0 1 9.25 13.25 H4.25" />
    <line x1="2.25" y1="8" x2="13.75" y2="8" />
  </Icon>
)

export const HelpIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="8" cy="8" r="6" />
    <path d="M6.25 6.4 A1.75 1.75 0 1 1 8.6 8.05 C8.25 8.2 8 8.55 8 8.95 V9.25" />
    <circle cx="8" cy="11.1" r="0.825" fill="currentColor" stroke="none" />
  </Icon>
)

export const Home = (props: IconProps) => (
  <Icon {...props}>
    <path d="M3.234 6.15 L6.734 3.286 C7.47 2.683 8.53 2.683 9.266 3.286 L12.766 6.15 C13.231 6.53 13.5 7.098 13.5 7.698 L13.5 11.5 C13.5 12.605 12.605 13.5 11.5 13.5 L4.5 13.5 C3.395 13.5 2.5 12.605 2.5 11.5 L2.5 7.698 C2.5 7.098 2.769 6.53 3.234 6.15 Z" />
    <path d="M6.25 13.5 L6.25 11.2 C6.25 10.537 6.787 10 7.45 10 L8.55 10 C9.213 10 9.75 10.537 9.75 11.2 L9.75 13.5" />
  </Icon>
)

export const LinkIcon = (props: IconProps) => (
  <Icon {...props}>
    <g transform="rotate(-45 8 8)">
      <path d="M7 5.75 H4.75 A2.25 2.25 0 0 0 4.75 10.25 H7" />
      <path d="M9 5.75 H11.25 A2.25 2.25 0 0 1 11.25 10.25 H9" />
      <line x1="5.75" y1="8" x2="10.25" y2="8" />
    </g>
  </Icon>
)

export const Filter = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4.346 3 L11.654 3 C12.495 3 12.96 3.975 12.431 4.629 L9.723 7.975 C9.579 8.153 9.5 8.375 9.5 8.604 L9.5 11.382 C9.5 12.125 8.718 12.609 8.053 12.276 L7.053 11.776 C6.714 11.607 6.5 11.261 6.5 10.882 L6.5 8.604 C6.5 8.375 6.421 8.153 6.277 7.975 L3.569 4.629 C3.04 3.975 3.505 3 4.346 3 Z" />
  </Icon>
)

export const ListPlus = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="2.75" cy="2.75" r="0.825" fill="currentColor" stroke="none" />
    <circle cx="2.75" cy="6.25" r="0.825" fill="currentColor" stroke="none" />
    <circle cx="2.75" cy="9.75" r="0.825" fill="currentColor" stroke="none" />
    <line x1="6" y1="2.75" x2="13.25" y2="2.75" />
    <line x1="6" y1="6.25" x2="13.25" y2="6.25" />
    <line x1="6" y1="9.75" x2="7.75" y2="9.75" />
    <line x1="11.75" y1="9.75" x2="11.75" y2="13.75" />
    <line x1="9.75" y1="11.75" x2="13.75" y2="11.75" />
  </Icon>
)

export const MenuIcon = (props: IconProps) => (
  <Icon {...props}>
    <line x1="2.75" y1="3.75" x2="13.25" y2="3.75" />
    <line x1="2.75" y1="8" x2="13.25" y2="8" />
    <line x1="2.75" y1="12.25" x2="13.25" y2="12.25" />
  </Icon>
)

export const Search = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="7" cy="7" r="4.75" />
    <line x1="10.375" y1="10.375" x2="13.75" y2="13.75" />
  </Icon>
)

export const Sliders = (props: IconProps) => (
  <Icon {...props}>
    <line x1="2.25" y1="4.75" x2="7.75" y2="4.75" />
    <circle cx="9.75" cy="4.75" r="2" />
    <line x1="11.75" y1="4.75" x2="13.75" y2="4.75" />
    <line x1="2.25" y1="11.25" x2="4.25" y2="11.25" />
    <circle cx="6.25" cy="11.25" r="2" />
    <line x1="8.25" y1="11.25" x2="13.75" y2="11.25" />
  </Icon>
)

export const PlusSquare = (props: IconProps) => (
  <Icon {...props}>
    <rect x="2.25" y="2.25" width="11.5" height="11.5" rx="2" />
    <line x1="8" y1="5.25" x2="8" y2="10.75" />
    <line x1="5.25" y1="8" x2="10.75" y2="8" />
  </Icon>
)

export const Close = (props: IconProps) => (
  <Icon {...props}>
    <line x1="3.75" y1="3.75" x2="12.25" y2="12.25" />
    <line x1="12.25" y1="3.75" x2="3.75" y2="12.25" />
  </Icon>
)

export const MoveHorizontal = (props: IconProps) => (
  <Icon {...props}>
    <line x1="8" y1="3.5" x2="8" y2="12.5" />
    <line x1="2.5" y1="8" x2="5.25" y2="8" />
    <path d="M4.75 5.75 L2.5 8 L4.75 10.25" />
    <line x1="10.75" y1="8" x2="13.5" y2="8" />
    <path d="M11.25 5.75 L13.5 8 L11.25 10.25" />
  </Icon>
)

export const Copy = (props: IconProps) => (
  <Icon {...props}>
    <rect x="5.25" y="5.25" width="8.5" height="8.5" rx="2" />
    <path d="M3.5 10.75 L2.875 10.75 C2.53 10.75 2.25 10.47 2.25 10.125 L2.25 4.25 C2.25 3.145 3.145 2.25 4.25 2.25 L10.125 2.25 C10.47 2.25 10.75 2.53 10.75 2.875 L10.75 3.5" />
  </Icon>
)

export const Globe = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="8" cy="8" r="6" />
    <line x1="2" y1="8" x2="14" y2="8" />
    <ellipse cx="8" cy="8" rx="2.5" ry="6" />
  </Icon>
)

export const ListTodo = (props: IconProps) => (
  <Icon {...props}>
    <rect x="2" y="3.25" width="3.5" height="3.5" rx="0.8" />
    <path d="M2 11.25 L3.5 12.75 L6 10" />
    <line x1="8.25" y1="3.25" x2="13.75" y2="3.25" />
    <line x1="8.25" y1="6.375" x2="11.75" y2="6.375" />
    <line x1="8.25" y1="9.625" x2="13.75" y2="9.625" />
    <line x1="8.25" y1="12.75" x2="11.75" y2="12.75" />
  </Icon>
)

export const ShareIcon = (props: IconProps) => (
  <Icon {...props}>
    <line x1="5.77" y1="7.14" x2="10.23" y2="4.61" />
    <line x1="5.77" y1="8.86" x2="10.23" y2="11.39" />
    <circle cx="11.75" cy="3.75" r="1.75" />
    <circle cx="4.25" cy="8" r="1.75" />
    <circle cx="11.75" cy="12.25" r="1.75" />
  </Icon>
)

export const Conversations = (props: IconProps) => (
  <Icon {...props}>
    <path d="M6.25 1.75c-3 0-5 1.8-5 4.25 0 1.28.53 2.35 1.5 3.13L2 11.5l2.9-1.38c.43.09.88.13 1.35.13 3 0 5-1.8 5-4.25s-2-4.25-5-4.25Z" />
    <path d="M13.35 6.55a3.8 3.8 0 0 1-.1 5.83l.75 2.12-2.8-1.3a6.1 6.1 0 0 1-4-.65" />
  </Icon>
)

export const ChatBubble = (props: IconProps) => (
  <Icon {...props}>
    <path d="M8 1.75c4.2 0 6.5 2.1 6.5 5.65S12.2 13 8 13c-.85 0-1.63-.09-2.33-.26l-3.5 1.51.88-3.18C2.04 10.15 1.5 8.92 1.5 7.4 1.5 3.85 3.8 1.75 8 1.75Z" />
    <path d="M5 7.5h0m3 0h0m3 0h0" strokeWidth="1.65" />
  </Icon>
)

export const Message = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4.25 3 L11.75 3 C12.855 3 13.75 3.895 13.75 5 L13.75 9.25 C13.75 10.355 12.855 11.25 11.75 11.25 L7.25 11.25 L4.25 13.75 L4.25 11.25 L3.25 11.25 C2.698 11.25 2.25 10.802 2.25 10.25 L2.25 5 C2.25 3.895 3.145 3 4.25 3 Z" />
  </Icon>
)

export const Grip = (props: IconProps) => (
  <Icon {...props} strokeWidth={2}>
    <path d="M6 4h0M6 8h0M6 12h0M10 4h0M10 8h0M10 12h0" />
  </Icon>
)

export const AddReaction = (props: IconProps) => (
  <Icon {...props}>
    <path d="M8.5 2.1a6 6 0 1 0 5.4 5.4M5.5 9.25a3 3 0 0 0 5 0M6 6.25v.5M9.75 6.25v.5M12.75 1.25v4M10.75 3.25h4" />
  </Icon>
)

export const Send = (props: IconProps) => (
  <Icon {...props}>
    <path d="M13.343 3.421 L10.258 12.288 C10.078 12.806 9.356 12.831 9.14 12.327 L7.595 8.721 C7.534 8.579 7.421 8.466 7.279 8.405 L3.673 6.86 C3.169 6.644 3.194 5.922 3.712 5.742 L12.579 2.657 C13.053 2.493 13.507 2.947 13.343 3.421 Z" />
    <line x1="7.5" y1="8.5" x2="13.191" y2="2.81" />
  </Icon>
)

export const AlignLeft = (props: IconProps) => (
  <Icon {...props}>
    <line x1="2.25" y1="3.25" x2="13.75" y2="3.25" />
    <line x1="2.25" y1="6.375" x2="9.75" y2="6.375" />
    <line x1="2.25" y1="9.625" x2="13.75" y2="9.625" />
    <line x1="2.25" y1="12.75" x2="9.75" y2="12.75" />
  </Icon>
)

export const Calendar = (props: IconProps) => (
  <Icon {...props}>
    <rect x="2.25" y="3.25" width="11.5" height="10.5" rx="2" />
    <line x1="5.5" y1="1.75" x2="5.5" y2="4.5" />
    <line x1="10.5" y1="1.75" x2="10.5" y2="4.5" />
    <line x1="2.25" y1="7" x2="13.75" y2="7" />
  </Icon>
)

export const Image = (props: IconProps) => (
  <Icon {...props}>
    <rect x="2" y="2.75" width="12" height="10.5" rx="2" />
    <circle cx="5.625" cy="5.875" r="1" />
    <path d="M2.25 12.25 L6 8.5 L9.25 11.75" />
    <path d="M8.25 10.75 L10.25 8.75 L13.75 12.25" />
  </Icon>
)

export const ImagePlus = (props: IconProps) => (
  <Icon {...props}>
    <path d="M14 7.5 L14 4.75 C14 3.645 13.105 2.75 12 2.75 L4 2.75 C2.895 2.75 2 3.645 2 4.75 L2 11.25 C2 12.355 2.895 13.25 4 13.25 L7.5 13.25" />
    <circle cx="10.25" cy="6" r="1.25" />
    <path d="M2.25 12.25 L5.25 9.25 L7.5 11.5" />
    <line x1="11.75" y1="9.75" x2="11.75" y2="13.75" />
    <line x1="9.75" y1="11.75" x2="13.75" y2="11.75" />
  </Icon>
)

export const Tag = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4.25 2.25 L7.172 2.25 C7.702 2.25 8.211 2.461 8.586 2.836 L12.336 6.586 C13.117 7.367 13.117 8.633 12.336 9.414 L9.414 12.336 C8.633 13.117 7.367 13.117 6.586 12.336 L2.836 8.586 C2.461 8.211 2.25 7.702 2.25 7.172 L2.25 4.25 C2.25 3.145 3.145 2.25 4.25 2.25 Z" />
    <circle cx="5.5" cy="5.5" r="0.825" fill="currentColor" stroke="none" />
  </Icon>
)

export const Enter = (props: IconProps) => (
  <Icon {...props}>
    <rect x="2.25" y="2.25" width="11.5" height="11.5" rx="2" />
    <path d="M10.75 4.75 L10.75 8 C10.75 8.552 10.302 9 9.75 9 L5.25 9" />
    <path d="M7.25 7 L5.25 9 L7.25 11" />
  </Icon>
)

export const CheckboxChecked = (props: IconProps) => (
  <Icon {...props}>
    <rect x="3.25" y="3.25" width="9.5" height="9.5" rx="1" />
    <path d="M5.5 8.25 L7.25 10 L10.5 6.5" />
  </Icon>
)

export const Flag = (props: IconProps) => (
  <Icon {...props}>
    <path d="M3.25 2.5 L10.719 2.5 C11.549 2.5 12.018 3.452 11.512 4.11 L10.25 5.75 L11.512 7.39 C12.018 8.048 11.549 9 10.719 9 L3.25 9 L3.25 2.5 Z" />
    <line x1="3.25" y1="2.5" x2="3.25" y2="14" />
  </Icon>
)

export const Clock = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="8" cy="8" r="6" />
    <path d="M8 4.75 L8 8 L10.5 9.5" />
  </Icon>
)

export const Star = (props: IconProps) => (
  <Icon {...props}>
    <path d="M8.454 3.234 L9.646 5.819 C9.719 5.977 9.869 6.085 10.041 6.106 L12.868 6.441 C13.291 6.491 13.461 7.015 13.148 7.305 L11.059 9.237 C10.931 9.355 10.874 9.531 10.908 9.702 L11.462 12.493 C11.546 12.912 11.1 13.235 10.728 13.027 L8.244 11.637 C8.092 11.552 7.908 11.552 7.756 11.637 L5.272 13.027 C4.9 13.235 4.454 12.912 4.538 12.493 L5.092 9.702 C5.126 9.531 5.069 9.355 4.941 9.237 L2.852 7.305 C2.539 7.015 2.709 6.491 3.132 6.441 L5.959 6.106 C6.131 6.085 6.281 5.977 6.354 5.819 L7.546 3.234 C7.725 2.847 8.275 2.847 8.454 3.234 Z" />
  </Icon>
)

export const Bolt = (props: IconProps) => (
  <Icon {...props}>
    <path d="M8.772 2.336 L3.183 8.753 C3.014 8.947 3.152 9.25 3.409 9.25 L7.137 9.25 C7.326 9.25 7.467 9.421 7.432 9.606 L6.708 13.41 C6.65 13.711 7.027 13.895 7.228 13.664 L12.817 7.247 C12.986 7.053 12.848 6.75 12.591 6.75 L8.863 6.75 C8.674 6.75 8.533 6.579 8.568 6.394 L9.292 2.59 C9.35 2.289 8.973 2.105 8.772 2.336 Z" />
  </Icon>
)

export const Pin = (props: IconProps) => (
  <Icon {...props}>
    <path d="M8 14 C8 14 3.25 10 3.25 6.75 A4.75 4.75 0 0 1 12.75 6.75 C12.75 10 8 14 8 14 Z" />
    <circle cx="8" cy="6.75" r="1.75" />
  </Icon>
)

export const Target = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="8" cy="8" r="6" />
    <circle cx="8" cy="8" r="3.25" />
    <circle cx="8" cy="8" r="0.825" fill="currentColor" stroke="none" />
  </Icon>
)

export const Inbox = (props: IconProps) => (
  <Icon {...props}>
    <path d="M2.31 8.334 L4.011 3.658 C4.154 3.263 4.53 3 4.95 3 L11.05 3 C11.47 3 11.846 3.263 11.989 3.658 L13.69 8.334 C13.73 8.444 13.75 8.56 13.75 8.676 L13.75 12 C13.75 12.552 13.302 13 12.75 13 L3.25 13 C2.698 13 2.25 12.552 2.25 12 L2.25 8.676 C2.25 8.56 2.27 8.444 2.31 8.334 Z" />
    <path d="M2.25 8.5 L5.152 8.5 C5.367 8.5 5.566 8.615 5.673 8.802 L6.327 9.948 C6.434 10.135 6.633 10.25 6.848 10.25 L9.152 10.25 C9.367 10.25 9.566 10.135 9.673 9.948 L10.327 8.802 C10.434 8.615 10.633 8.5 10.848 8.5 L13.75 8.5" />
  </Icon>
)

export const Bookmark = (props: IconProps) => (
  <Icon {...props}>
    <path d="M5.75 2.25 L10.25 2.25 C11.355 2.25 12.25 3.145 12.25 4.25 L12.25 13.75 L8 10.5 L3.75 13.75 L3.75 4.25 C3.75 3.145 4.645 2.25 5.75 2.25 Z" />
  </Icon>
)

export const Heart = (props: IconProps) => (
  <Icon {...props}>
    <path d="M8 13.25 C5.5 11.75 2 9.25 2 5.75 C2 3.9 3.4 2.5 5.15 2.5 C6.45 2.5 7.45 3.25 8 4.35 C8.55 3.25 9.55 2.5 10.85 2.5 C12.6 2.5 14 3.9 14 5.75 C14 9.25 10.5 11.75 8 13.25 Z" />
  </Icon>
)

export const Eye = (props: IconProps) => (
  <Icon {...props}>
    <path d="M2 8 C3.4 5.2 5.6 3.75 8 3.75 C10.4 3.75 12.6 5.2 14 8 C12.6 10.8 10.4 12.25 8 12.25 C5.6 12.25 3.4 10.8 2 8 Z" />
    <circle cx="8" cy="8" r="2.25" />
  </Icon>
)

export const Pause = (props: IconProps) => (
  <Icon {...props}>
    <rect x="3.5" y="2.75" width="3" height="10.5" rx="0.8" />
    <rect x="9.5" y="2.75" width="3" height="10.5" rx="0.8" />
  </Icon>
)

export const Play = (props: IconProps) => (
  <Icon {...props}>
    <path d="M6.537 3.728 L11.924 7.156 C12.542 7.549 12.542 8.451 11.924 8.844 L6.537 12.272 C5.871 12.696 5 12.217 5 11.428 L5 4.572 C5 3.783 5.871 3.304 6.537 3.728 Z" />
  </Icon>
)

export const Box = (props: IconProps) => (
  <Icon {...props}>
    <path d="M8.37 1.943 L13.32 4.526 C13.584 4.664 13.75 4.937 13.75 5.235 L13.75 10.765 C13.75 11.063 13.584 11.336 13.32 11.474 L8.37 14.057 C8.138 14.178 7.862 14.178 7.63 14.057 L2.68 11.474 C2.416 11.336 2.25 11.063 2.25 10.765 L2.25 5.235 C2.25 4.937 2.416 4.664 2.68 4.526 L7.63 1.943 C7.862 1.822 8.138 1.822 8.37 1.943 Z" />
    <path d="M2.382 4.819 L8 7.75 L13.618 4.819" />
    <line x1="8" y1="7.75" x2="8" y2="14.125" />
  </Icon>
)

export const Sparkles = (props: IconProps) => (
  <Icon {...props}>
    <path d="M7 4 C7.5 7.25 8.75 8.5 12 9 C8.75 9.5 7.5 10.75 7 14 C6.5 10.75 5.25 9.5 2 9 C5.25 8.5 6.5 7.25 7 4 Z" />
    <path d="M12 1.75 C12.225 3.212 12.787 3.775 14.25 4 C12.787 4.225 12.225 4.787 12 6.25 C11.775 4.787 11.213 4.225 9.75 4 C11.213 3.775 11.775 3.212 12 1.75 Z" />
  </Icon>
)

export const Alert = (props: IconProps) => (
  <Icon {...props}>
    <path d="M9.311 4.36 L13.012 11.022 C13.567 12.021 12.844 13.25 11.701 13.25 L4.299 13.25 C3.156 13.25 2.433 12.021 2.988 11.022 L6.689 4.36 C7.26 3.332 8.74 3.332 9.311 4.36 Z" />
    <line x1="8" y1="6.25" x2="8" y2="8.75" />
    <circle cx="8" cy="10.9" r="0.825" fill="currentColor" stroke="none" />
  </Icon>
)

export const Lock = (props: IconProps) => (
  <Icon {...props}>
    <path d="M5.25 7 V5 A2.75 2.75 0 0 1 10.75 5 V7" />
    <rect x="3" y="7" width="10" height="7" rx="2" />
    <line x1="8" y1="9.75" x2="8" y2="11.25" />
  </Icon>
)

export const Lightbulb = (props: IconProps) => (
  <Icon {...props}>
    <path d="M6.25 9.25 C6.25 8.6 5.8 8.1 5.25 7.6 C4.45 6.9 4 6.4 4 5.75 A4 4 0 0 1 12 5.75 C12 6.4 11.55 6.9 10.75 7.6 C10.2 8.1 9.75 8.6 9.75 9.25" />
    <line x1="6" y1="11.75" x2="10" y2="11.75" />
    <line x1="7" y1="14.25" x2="9" y2="14.25" />
  </Icon>
)

export const Bug = (props: IconProps) => (
  <Icon {...props}>
    <rect x="4.5" y="5.25" width="7" height="8.5" rx="3.5" />
    <path d="M5.031 4.677 A2.5 2.5 0 0 1 10.969 4.677" />
    <line x1="8" y1="8" x2="8" y2="13.75" />
    <line x1="2.25" y1="9" x2="4.5" y2="9" />
    <line x1="11.5" y1="9" x2="13.75" y2="9" />
    <line x1="2.5" y1="13" x2="4.75" y2="11.75" />
    <line x1="13.5" y1="13" x2="11.25" y2="11.75" />
  </Icon>
)

export const Code = (props: IconProps) => (
  <Icon {...props}>
    <path d="M5.25 4 L1.75 8 L5.25 12" />
    <path d="M10.75 4 L14.25 8 L10.75 12" />
    <line x1="9.25" y1="2.75" x2="6.75" y2="13.25" />
  </Icon>
)

export const Rocket = (props: IconProps) => (
  <Icon {...props}>
    <path d="M13.125 2.875 C13.625 5.75 12.625 8 10.875 9.75 L9.125 11.5 L4.5 6.875 L6.25 5.125 C8 3.375 10.25 2.375 13.125 2.875 Z" />
    <path d="M6.125 5.25 L3.625 5.25 L2.25 6.75 L5.125 7.5 M10.75 9.875 L10.75 12.375 L9.25 13.75 L8.5 10.875" />
    <circle cx="9.5" cy="6.5" r="1.25" />
    <path d="M5.375 10.625 L4.5 11.5" />
  </Icon>
)

export const Users = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="6" cy="5.25" r="2.5" />
    <path d="M1.75 13.5 C2.25 11.25 3.9 9.75 6 9.75 C8.1 9.75 9.75 11.25 10.25 13.5" />
    <path d="M10.25 2.85 A2.5 2.5 0 0 1 10.25 7.65" />
    <path d="M11.75 10 C12.9 10.5 13.7 11.8 14 13.5" />
  </Icon>
)

export const Folder = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4.25 3.25 L5.33 3.25 C5.914 3.25 6.469 3.505 6.849 3.948 L7.151 4.302 C7.531 4.745 8.086 5 8.67 5 L11.75 5 C12.855 5 13.75 5.895 13.75 7 L13.75 10.75 C13.75 11.855 12.855 12.75 11.75 12.75 L4.25 12.75 C3.145 12.75 2.25 11.855 2.25 10.75 L2.25 5.25 C2.25 4.145 3.145 3.25 4.25 3.25 Z" />
  </Icon>
)

export const Archive = (props: IconProps) => (
  <Icon {...props}>
    <rect x="1.75" y="2.75" width="12.5" height="3.5" rx="1" />
    <path d="M2.75 6.25 L2.75 11.25 C2.75 12.355 3.645 13.25 4.75 13.25 L11.25 13.25 C12.355 13.25 13.25 12.355 13.25 11.25 L13.25 6.25" />
    <line x1="6.5" y1="9" x2="9.5" y2="9" />
  </Icon>
)

export const Coffee = (props: IconProps) => (
  <Icon {...props}>
    <path d="M2.5 6.25 L11 6.25 L11 11.75 C11 12.855 10.105 13.75 9 13.75 L4.5 13.75 C3.395 13.75 2.5 12.855 2.5 11.75 L2.5 6.25 Z" />
    <path d="M11 7.75 L12.55 7.75 C13.213 7.75 13.75 8.287 13.75 8.95 L13.75 10.05 C13.75 10.713 13.213 11.25 12.55 11.25 L11 11.25" />
    <path d="M5.5 4.25 C4.6 3.5 6.4 2.5 5.5 1.75" />
    <path d="M8.25 4.25 C7.35 3.5 9.15 2.5 8.25 1.75" />
  </Icon>
)

export const Trophy = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4.5 2.25 H11.5 V5.75 A3.5 3.5 0 0 1 4.5 5.75 Z" />
    <path d="M4.5 3.75 H3.5 C2.6 3.75 2 4.35 2 5.25 C2 6.5 3.455 7.598 5.205 7.848 M11.5 3.75 H12.5 C13.4 3.75 14 4.35 14 5.25 C14 6.5 12.545 7.598 10.795 7.848" />
    <path d="M8 9.25 V13.25 M5 13.25 H11" />
  </Icon>
)

export const Backlog = (props: IconProps) => (
  <Icon {...props}>
    <path d="M8 2.25 L13.75 5.25 L8 8.25 L2.25 5.25 Z" />
    <path d="M2.25 8 L8 11 L13.75 8" />
    <path d="M2.25 10.75 L8 13.75 L13.75 10.75" />
  </Icon>
)

export const Progress = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="8" cy="8" r="5.5" opacity=".28" />
    <path d="M8 2.5 A5.5 5.5 0 1 1 2.5 8" />
  </Icon>
)

// Filled wedges read as progress stages: empty, quarter, half, three
// quarters and done. The fill uses currentColor so they stay monochrome.
export const Empty = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="8" cy="8" r="5.5" strokeDasharray="2.6 2.2" />
  </Icon>
)

export const Quarter = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="8" cy="8" r="5.5" />
    <path d="M8 8 L8 2.5 A5.5 5.5 0 0 1 13.5 8 Z" fill="currentColor" stroke="none" />
  </Icon>
)

export const Half = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="8" cy="8" r="5.5" />
    <path d="M8 8 L8 2.5 A5.5 5.5 0 0 1 8 13.5 Z" fill="currentColor" stroke="none" />
  </Icon>
)

export const ThreeQuarter = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="8" cy="8" r="5.5" />
    <path d="M8 8 L8 2.5 A5.5 5.5 0 1 1 2.5 8 Z" fill="currentColor" stroke="none" />
  </Icon>
)

export const Full = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="8" cy="8" r="5.5" fill="currentColor" />
  </Icon>
)

export const Reply = (props: IconProps) => (
  <Icon {...props}>
    <path d="M6 3.5 L2.5 7 L6 10.5" />
    <path d="M2.5 7 L9.5 7 C11.571 7 13.25 8.679 13.25 10.75 L13.25 12.5" />
  </Icon>
)

export const UserIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="8" cy="5" r="2.75" />
    <path d="M2.75 13.75 C3.3 11.15 5.4 9.5 8 9.5 C10.6 9.5 12.7 11.15 13.25 13.75" />
  </Icon>
)
export const LogOut = (props: IconProps) => (
  <Icon {...props}>
    <path d="M6.25 2.25H5.25Q3.25 2.25 3.25 4.25V11.75Q3.25 13.75 5.25 13.75H6.25M6.75 8H13.5M10.5 5L13.5 8L10.5 11" />
  </Icon>
)
export const SettingsIcon = (props: IconProps) => (
  <Icon {...props}>
    <polygon points="6.68,3.70 6.59,1.91 9.41,1.91 9.32,3.70 11.07,4.71 12.57,3.74 13.98,6.17 12.38,6.99 12.38,9.01 13.98,9.83 12.57,12.26 11.07,11.29 9.32,12.30 9.41,14.09 6.59,14.09 6.68,12.30 4.93,11.29 3.43,12.26 2.02,9.83 3.62,9.01 3.62,6.99 2.02,6.17 3.43,3.74 4.93,4.71" />
    <circle cx="8" cy="8" r="2" />
  </Icon>
)

export const Bell = (props: IconProps) => (
  <Icon {...props}>
    <path d="M8 1.6a4.4 4.4 0 0 0-4.4 4.4c0 2.2-.5 3.2-1.3 4.4-.4.6 0 1.3.7 1.3h10c.7 0 1.1-.7.7-1.3-.8-1.2-1.3-2.2-1.3-4.4A4.4 4.4 0 0 0 8 1.6ZM6.4 13.6a2 2 0 0 0 3.2 0" />
  </Icon>
)

export const Underline = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4 2.5v4.8a4 4 0 0 0 8 0V2.5M2.5 14h11" />
  </Icon>
)
export const Highlighter = (props: IconProps) => (
  <Icon {...props}>
    <path d="m9 11 5-5-4-4-5 5-.6 2.5 2.1 2.1L9 11ZM5 7l4 4M4.5 9.6 2 12.1h4l.6-.6M2 14.5h12" />
  </Icon>
)
export const ClearFormatting = (props: IconProps) => (
  <Icon {...props}>
    <path d="M3 3h10M9 3 6 13M3.5 13h4M10 10l4 4m0-4-4 4" />
  </Icon>
)
