import { useId } from 'react'

export default function MediCareLogo({
  iconOnly = false,
  size = 40,
  title = 'MediCare',
  description = 'MediCare healthcare logo with a heart, medical cross, and capsule.',
}) {
  const id = useId()

  return (
    <svg
      className="medicare-logo-svg"
      xmlns="http://www.w3.org/2000/svg"
      width={iconOnly ? size : size * 4}
      height={size}
      viewBox={iconOnly ? '0 0 48 48' : '0 0 192 48'}
      role="img"
      aria-labelledby={`${id}-title ${id}-description`}
      focusable="false"
    >
      <title id={`${id}-title`}>{title}</title>
      <desc id={`${id}-description`}>{description}</desc>
      <path
        d="M24 41C20.9 38.2 7 28.6 7 17.8 7 11.9 11.2 8 16.6 8c3.5 0 6.1 1.8 7.4 4.5C25.3 9.8 27.9 8 31.4 8 36.8 8 41 11.9 41 17.8 41 28.6 27.1 38.2 24 41Z"
        fill="#639AA4"
        stroke="#70ACB8"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M21.3 15.5h5.4v14h-5.4zM17 19.8h14v5.4H17z" fill="#FFFFFF" />
      <g transform="rotate(-35 24 33)">
        <rect x="17" y="30" width="14" height="6" rx="3" fill="#FFFFFF" />
        <path d="M20 30h4v6h-4a3 3 0 0 1 0-6Z" fill="#97BDC5" />
        <path d="M24 30v6" stroke="#639AA4" strokeWidth="0.8" />
      </g>
      {!iconOnly && (
        <text
          x="56"
          y="32"
          fontFamily="Inter, Arial, sans-serif"
          fontSize="22"
          fontWeight="700"
          letterSpacing="-0.65"
        >
          <tspan fill="#639AA4">Medi</tspan>
          <tspan fill="#70ACB8">Care</tspan>
        </text>
      )}
    </svg>
  )
}
