import { useEffect, useRef, useState } from 'react'
import { embedDemoSrc } from './appSurface'

type LandingProductDemoProps = {
  /** Static fallback while the iframe loads, or when embedding is skipped. */
  fallbackSrc?: string
  fallbackAlt?: string
}

/**
 * Circleback-style interactive product frame: loads the real app in demo/embed
 * mode inside a sandboxed iframe when the section is near the viewport.
 */
export function LandingProductDemo({
  fallbackSrc = '/landing/shot-hero.png?v=home',
  fallbackAlt = 'annotated Home with meeting history on Windows.',
}: LandingProductDemoProps) {
  const shellRef = useRef<HTMLDivElement | null>(null)
  const [active, setActive] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    // Keep a static shot for reduced motion — still readable, less busy.
    if (reduce) return
    const node = shellRef.current
    if (!node) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setActive(true)
          observer.disconnect()
        }
      },
      { rootMargin: '200px 0px', threshold: 0.05 },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const showFrame = active && !failed

  return (
    <div ref={shellRef} className={loaded ? 'lp-product-shell is-live' : 'lp-product-shell'}>
      <img
        className={showFrame && loaded ? 'lp-product-fallback is-hidden' : 'lp-product-fallback'}
        src={fallbackSrc}
        alt={fallbackAlt}
      />
      {showFrame ? (
        <iframe
          className="lp-product-frame-live"
          title="annotated product demo"
          src={embedDemoSrc()}
          sandbox="allow-scripts allow-same-origin allow-forms"
          loading="lazy"
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
        />
      ) : null}
      {showFrame && !loaded ? <p className="lp-product-loading">Loading interactive demo…</p> : null}
    </div>
  )
}
