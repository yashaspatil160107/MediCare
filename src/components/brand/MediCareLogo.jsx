export default function MediCareLogo({
  iconOnly = false,
  size = 40,
  title = 'MediCare',
  description = 'Official MediCare healthcare logo.',
}) {
  return (
    <img
      className={`medicare-logo-image${iconOnly ? ' is-icon-only' : ' is-full-logo'}`}
      src={iconOnly ? '/medicare-icon.png' : '/images/medicare-logo.png'}
      alt={title}
      aria-description={description}
      width={iconOnly ? size : size * 4}
      height={iconOnly ? size : undefined}
      style={iconOnly ? { width: size, height: size } : { width: size * 4, height: 'auto' }}
      decoding="async"
      draggable="false"
    />
  )
}
