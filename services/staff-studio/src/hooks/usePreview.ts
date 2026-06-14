import { useEffect, useRef, useState } from 'react'
import { previewSegment } from '../api/client'
import type { PreviewResult, SegmentFilter } from '../types'
import { hasGeoConstraint } from '../lib/filter'

export function usePreview(filter: SegmentFilter | null, enabled: boolean) {
  const [preview, setPreview] = useState<PreviewResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current)
    abortRef.current?.abort()
    if (!enabled || !filter || !hasGeoConstraint(filter)) {
      setPreview(null)
      setError(null)
      setLoading(false)
      return
    }

    setLoading(true)
    setError(null)
    timer.current = setTimeout(() => {
      const controller = new AbortController()
      abortRef.current = controller
      previewSegment(filter, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return
          setPreview(res)
          setError(null)
        })
        .catch((err: Error) => {
          if (err.name === 'AbortError') return
          setPreview(null)
          setError(err.message)
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false)
        })
    }, 500)

    return () => {
      if (timer.current) clearTimeout(timer.current)
      abortRef.current?.abort()
    }
  }, [filter, enabled])

  return { preview, loading, error }
}