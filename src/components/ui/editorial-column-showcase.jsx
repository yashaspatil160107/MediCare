import { useEffect, useId, useState } from 'react'
import {
  ArrowDown,
  ArrowRight,
  CalendarClock,
  ChartNoAxesCombined,
  Check,
  ChevronRight,
  Pill,
  Users,
  X,
} from 'lucide-react'

/**
 * MediCare core feature pillars adapted for the Editorial Column Showcase.
 */
const SHOWCASE_PILLARS = [
  {
    id: 'medications',
    number: '01',
    kicker: 'Organise details',
    title: 'MEDICATIONS',
    summary: 'Keep medication names, strengths, dosage instructions, and notes clearly organised in one personal list.',
    points: [
      'Record medication names, dosage forms, and instructions',
      'Review prescription details manually before saving',
      'Archive older entries without losing past records',
    ],
    imageSrc: '/images/medicare-medications.png',
    imageAlt: 'Organised weekly pill box beside a prescription bottle and glass of water',
    objectPosition: 'center 42%',
    Icon: Pill,
  },
  {
    id: 'schedule',
    number: '02',
    kicker: 'Plan your day',
    title: 'SCHEDULE',
    summary: 'Confirm your medication routine and generate daily dose schedules matched to your saved timezone.',
    points: [
      'Confirm structured frequencies and scheduled dose times',
      'Generate schedules for explicit, bounded date ranges',
      'Mark scheduled doses as taken as you go through your day',
    ],
    imageSrc: '/images/medicare-schedule.png',
    imageAlt: 'Woman writing in a daily schedule planner at a bright table',
    objectPosition: 'center 22%',
    Icon: CalendarClock,
  },
  {
    id: 'adherence',
    number: '03',
    kicker: 'Review activity',
    title: 'ADHERENCE',
    summary: 'Understand your recorded medication history with clear breakdowns of taken, pending, and missed doses.',
    points: [
      'View weekly or monthly dose history by medication',
      'Pending doses stay separate and are never treated as missed',
      'Rates reflect only explicitly recorded dose outcomes',
    ],
    imageSrc: '/images/medicare-adherence.png',
    imageAlt: 'Older adult reviewing daily routine activity on a tablet beside a glass of water',
    objectPosition: 'center 20%',
    Icon: ChartNoAxesCombined,
  },
  {
    id: 'care-support',
    number: '04',
    kicker: 'Shared with consent',
    title: 'CARE SUPPORT',
    summary: 'Invite a trusted caregiver and choose exactly which medication, schedule, or dose records they can view.',
    points: [
      'Granular, consent-based read-only sharing permissions',
      'In-app invitations with clear acceptance records',
      'Revoke caregiver access at any time from your account',
    ],
    imageSrc: '/images/medicare-care-support.png',
    imageAlt: 'Caregiver smiling alongside an older adult while reviewing a tablet together',
    objectPosition: 'center 18%',
    Icon: Users,
  },
]

export default function EditorialColumnShowcase({ nextSectionHref = '#how-it-works', nextSectionLabel = 'How it works' }) {
  const headingId = useId()
  const [activeIndex, setActiveIndex] = useState(0)
  const [expandedId, setExpandedId] = useState(null)
  const [reducedMotion, setReducedMotion] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    setReducedMotion(mediaQuery.matches)
    const onChange = (event) => setReducedMotion(event.matches)
    mediaQuery.addEventListener('change', onChange)
    return () => mediaQuery.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    if (!expandedId) return undefined
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setExpandedId(null)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [expandedId])

  const activePillar = SHOWCASE_PILLARS[activeIndex] ?? SHOWCASE_PILLARS[0]

  function handleSelectColumn(index, pillarId) {
    setActiveIndex(index)
    setExpandedId((current) => (current === pillarId ? null : pillarId))
  }

  function handleNextColumn() {
    const nextIndex = (activeIndex + 1) % SHOWCASE_PILLARS.length
    setActiveIndex(nextIndex)
    if (expandedId) {
      setExpandedId(SHOWCASE_PILLARS[nextIndex].id)
    }
  }

  function handleColumnKeyDown(event, index) {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault()
      const nextIndex = (index + 1) % SHOWCASE_PILLARS.length
      setActiveIndex(nextIndex)
      if (expandedId) setExpandedId(SHOWCASE_PILLARS[nextIndex].id)
      const nextButton = document.getElementById(`showcase-col-${SHOWCASE_PILLARS[nextIndex].id}`)
      nextButton?.focus()
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault()
      const prevIndex = (index - 1 + SHOWCASE_PILLARS.length) % SHOWCASE_PILLARS.length
      setActiveIndex(prevIndex)
      if (expandedId) setExpandedId(SHOWCASE_PILLARS[prevIndex].id)
      const prevButton = document.getElementById(`showcase-col-${SHOWCASE_PILLARS[prevIndex].id}`)
      prevButton?.focus()
    }
  }

  return (
    <section className="editorial-showcase" id="features" aria-labelledby={headingId}>
      <div className="editorial-showcase-header">
        <div className="editorial-showcase-intro">
          <span className="section-eyebrow">Built around your routine</span>
          <h2 id={headingId}>Everything You Need to Stay on Track</h2>
          <p>
            Explore the four core parts of MediCare. Select any column to expand details, or step through each pillar.
          </p>
        </div>

        <div className="editorial-showcase-controls">
          <button
            type="button"
            className="editorial-next-btn"
            onClick={handleNextColumn}
            aria-label={`Highlight next pillar: ${SHOWCASE_PILLARS[(activeIndex + 1) % SHOWCASE_PILLARS.length].title}`}
          >
            <span>Next pillar</span>
            <ChevronRight size={17} aria-hidden="true" />
          </button>
          <a className="editorial-next-btn" href={nextSectionHref}>
            <span>{nextSectionLabel}</span>
            <ArrowDown size={16} aria-hidden="true" />
          </a>
        </div>
      </div>

      <div className="editorial-stage" role="region" aria-label="MediCare feature pillars">
        <div className="editorial-backdrop-layer" aria-hidden="true">
          {SHOWCASE_PILLARS.map((pillar, index) => (
            <img
              key={pillar.id}
              src={pillar.imageSrc}
              alt=""
              className={`editorial-backdrop-img${activeIndex === index ? ' is-visible' : ''}`}
              style={{
                objectPosition: pillar.objectPosition,
                transition: reducedMotion ? 'none' : undefined,
              }}
            />
          ))}
        </div>

        <div className="editorial-columns">
          {SHOWCASE_PILLARS.map((pillar, index) => {
            const Icon = pillar.Icon
            const isActive = activeIndex === index
            const isExpanded = expandedId === pillar.id
            const panelId = `showcase-panel-${pillar.id}`

            return (
              <div
                key={pillar.id}
                className={`editorial-column${isActive ? ' is-active' : ''}${isExpanded ? ' is-expanded' : ''}`}
                onMouseEnter={() => setActiveIndex(index)}
                style={reducedMotion ? { transition: 'none' } : undefined}
              >
                <div className="editorial-column-media" aria-hidden="true">
                  <img
                    src={pillar.imageSrc}
                    alt=""
                    className="editorial-column-img"
                    style={{
                      objectPosition: pillar.objectPosition,
                      transition: reducedMotion ? 'none' : undefined,
                    }}
                  />
                  <div className="editorial-column-scrim" />
                </div>

                <button
                  id={`showcase-col-${pillar.id}`}
                  type="button"
                  className="editorial-column-trigger"
                  aria-expanded={isExpanded}
                  aria-controls={panelId}
                  onClick={() => handleSelectColumn(index, pillar.id)}
                  onFocus={() => setActiveIndex(index)}
                  onKeyDown={(event) => handleColumnKeyDown(event, index)}
                >
                  <div className="editorial-column-top">
                    <span className="editorial-column-index">{pillar.number}</span>
                    <span className="editorial-column-icon" aria-hidden="true">
                      <Icon size={20} strokeWidth={1.9} />
                    </span>
                  </div>

                  <div className="editorial-column-body">
                    <span className="editorial-column-kicker">{pillar.kicker}</span>
                    <h3 className="editorial-column-title">{pillar.title}</h3>
                    <p className="editorial-column-summary">{pillar.summary}</p>
                  </div>
                </button>

                {isExpanded && (
                  <div id={panelId} className="editorial-column-detail">
                    <div className="editorial-thumb-card">
                      <img
                        src={pillar.imageSrc}
                        alt={pillar.imageAlt}
                        className="editorial-thumb-img"
                        style={{ objectPosition: pillar.objectPosition }}
                      />
                    </div>

                    <ul className="editorial-detail-points">
                      {pillar.points.map((point) => (
                        <li key={point}>
                          <Check size={16} strokeWidth={2.4} aria-hidden="true" />
                          <span>{point}</span>
                        </li>
                      ))}
                    </ul>

                    <div className="editorial-column-actions">
                      <a className="button button-primary" href="#how-it-works">
                        <span>See how it works</span>
                        <ArrowRight size={16} aria-hidden="true" />
                      </a>
                      <button
                        type="button"
                        className="editorial-close-btn"
                        onClick={() => setExpandedId(null)}
                        aria-label={`Close ${pillar.title} details`}
                      >
                        <X size={16} aria-hidden="true" />
                        <span>Close</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>

        {!expandedId && (
          <aside className="editorial-preview-bar" aria-label={`Active pillar preview: ${activePillar.title}`}>
            <div className="editorial-preview-bar-thumb">
              <img
                src={activePillar.imageSrc}
                alt={activePillar.imageAlt}
                className="editorial-thumb-img"
                style={{ objectPosition: activePillar.objectPosition }}
              />
            </div>
            <div className="editorial-preview-bar-copy">
              <span className="editorial-column-kicker">{activePillar.number} · {activePillar.kicker}</span>
              <strong>{activePillar.title}</strong>
              <p>{activePillar.summary}</p>
            </div>
            <button
              type="button"
              className="editorial-next-btn"
              onClick={() => handleSelectColumn(activeIndex, activePillar.id)}
            >
              <span>Expand</span>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </aside>
        )}
      </div>
    </section>
  )
}
