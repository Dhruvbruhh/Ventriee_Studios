import { useCallback, useEffect, useRef } from 'react'
import { createLiquidGlass, type LiquidGlassHandle, type LiquidGlassOptions } from './liquidGlass'

/**
 * Puts a live liquid-glass canvas behind an area and refracts its `[data-glass]`
 * children. Attach `ref` to the element that also carries `className="glass-area"`.
 *
 * This is a callback ref, not a `useEffect` + `useRef` pair, because areas mount
 * after a loading gate (App returns a skeleton first) and dialogs mount and unmount
 * on click; a callback ref catches every one of those without extra plumbing.
 */
export function useLiquidGlass<T extends HTMLElement = HTMLDivElement>(options: LiquidGlassOptions = {}) {
  const handle = useRef<LiquidGlassHandle | null>(null)
  const latest = useRef(options)
  latest.current = options

  const ref = useCallback((area: T | null) => {
    if (handle.current) {
      handle.current.destroy()
      handle.current = null
    }
    // Option changes are cheap: the shapes are re-picked and the shader reads the new numbers.
    if (area) handle.current = createLiquidGlass(area, latest.current)
  }, [])

  // Nothing outside the callback can outlive the element, so one teardown covers unmount.
  useEffect(() => () => {
    handle.current?.destroy()
    handle.current = null
  }, [])

  useEffect(() => {
    handle.current?.set(options)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.rimWidth, options.bend, options.dispersion, options.zoom, options.highlight, options.brightness, options.maxShapes, options.selector, options.image, options.overlay])

  return { ref, glass: handle }
}
