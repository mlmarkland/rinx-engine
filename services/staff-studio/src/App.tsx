import { useCallback, useEffect, useState } from 'react'
import {
  deleteSegmentExport,
  fetchAllRows,
  fetchArmJobsAwaitingCount,
  fetchMeta,
  fetchStaffEmail,
  getExport,
  pullSegment,
} from './api/client'
import { ArmReview } from './components/ArmReview'
import { Home } from './components/Home'
import { Layout } from './components/Layout'
import { ResultsGrid } from './components/ResultsGrid'
import { StepCriteria } from './components/StepCriteria'
import { StepGeography } from './components/StepGeography'
import { StepReview } from './components/StepReview'
import { usePreview } from './hooks/usePreview'
import { defaultFilter, normalizeFilter } from './lib/filter'
import { resetCriteria, resetGeography } from './lib/reset'
import {
  fetchRecentExports,
  fetchSavedSegments,
  persistSavedSegment,
  removeSavedSegment,
} from './lib/storage'
import type { RecentExport, SavedSegment, SegmentFilter } from './types'

type View =
  | { kind: 'home' }
  | { kind: 'arm-review' }
  | { kind: 'wizard'; step: 1 | 2 | 3 }
  | { kind: 'results'; exportId: string }

function App() {
  const [view, setView] = useState<View>({ kind: 'home' })
  const [meta, setMeta] = useState<Awaited<ReturnType<typeof fetchMeta>> | null>(null)
  const [metaError, setMetaError] = useState<string | null>(null)
  const [filter, setFilter] = useState<SegmentFilter | null>(null)
  const [staffEmail, setStaffEmail] = useState('studio@rinx.win')
  const [saved, setSaved] = useState<SavedSegment[]>([])
  const [recent, setRecent] = useState<RecentExport[]>([])
  const [pulling, setPulling] = useState(false)
  const [pullError, setPullError] = useState<string | null>(null)
  const [rows, setRows] = useState<Record<string, string>[]>([])
  const [rowsLoading, setRowsLoading] = useState(false)
  const [activeSegmentId, setActiveSegmentId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [armQueueTick, setArmQueueTick] = useState(0)
  const [armAwaitingCount, setArmAwaitingCount] = useState<number | null>(null)
  const refreshArmQueueCount = useCallback(async () => {
    try {
      const res = await fetchArmJobsAwaitingCount()
      setArmAwaitingCount(res.awaitingReview)
    } catch {
      setArmAwaitingCount(null)
    }
  }, [])

  const bumpArmQueue = useCallback(() => {
    setArmQueueTick((n) => n + 1)
    void refreshArmQueueCount()
  }, [refreshArmQueueCount])

  const refreshLists = useCallback(async () => {
    if (!meta) return
    const [savedList, recentList] = await Promise.all([
      fetchSavedSegments(meta, staffEmail),
      fetchRecentExports(staffEmail),
    ])
    setSaved(savedList)
    setRecent(recentList)
  }, [meta, staffEmail])

  useEffect(() => {
    if (view.kind === 'home') {
      void refreshArmQueueCount()
    }
  }, [view.kind, armQueueTick, refreshArmQueueCount])

  const previewEnabled = view.kind === 'wizard'
  const { preview, loading: previewLoading, error: previewError } = usePreview(filter, previewEnabled)

  useEffect(() => {
    fetchMeta()
      .then(async (m) => {
        setMeta(m)
        setMetaError(null)
        const email = (await fetchStaffEmail()) || 'studio@rinx.win'
        setStaffEmail(email)
        const [savedList, recentList] = await Promise.all([
          fetchSavedSegments(m, email),
          fetchRecentExports(email),
        ])
        setSaved(savedList)
        setRecent(recentList)
      })
      .catch((err: Error) => setMetaError(err.message))
  }, [])

  const goHome = useCallback(() => {
    setArmQueueTick((n) => n + 1)
    setView({ kind: 'home' })
    void refreshLists()
  }, [refreshLists])

  const startNew = useCallback(() => {
    if (!meta) return
    setFilter(defaultFilter(meta))
    setActiveSegmentId(null)
    setPullError(null)
    setView({ kind: 'wizard', step: 1 })
  }, [meta])

  const openSaved = useCallback(
    (segment: SavedSegment) => {
      if (!meta) return
      setFilter(normalizeFilter(segment.filter, meta))
      setActiveSegmentId(segment.id)
      setPullError(null)
      setView({ kind: 'wizard', step: 1 })
    },
    [meta],
  )

  const purgeExports = useCallback(async (exportIds: string[]) => {
    for (const exportId of exportIds) {
      try {
        await deleteSegmentExport(exportId)
      } catch {
        /* best-effort */
      }
    }
  }, [])

  const handleDeleteSaved = useCallback(
    async (segment: SavedSegment) => {
      setDeletingId(segment.id)
      try {
        await removeSavedSegment(segment.id)
        await refreshLists()
      } finally {
        setDeletingId(null)
      }
    },
    [refreshLists],
  )

  const handleDeleteExport = useCallback(
    async (entry: RecentExport) => {
      setDeletingId(entry.exportId)
      try {
        await purgeExports([entry.exportId])
        await refreshLists()
      } finally {
        setDeletingId(null)
      }
    },
    [purgeExports, refreshLists],
  )

  const loadExportRows = useCallback(async (exportId: string) => {
    setRowsLoading(true)
    try {
      let status = await getExport(exportId)
      let attempts = 0
      while (status.status !== 'ready' && status.status !== 'failed' && attempts < 30) {
        await new Promise((r) => setTimeout(r, 1000))
        status = await getExport(exportId)
        attempts += 1
      }
      if (status.status === 'failed') {
        throw new Error(status.errorMessage || 'Export failed')
      }
      const total = status.rowCount || 0
      const data = total > 0 ? await fetchAllRows(exportId, total) : []
      setRows(data)
      setView({ kind: 'results', exportId })
    } finally {
      setRowsLoading(false)
    }
  }, [])

  const handlePull = useCallback(
    async (label: string) => {
      if (!filter || !meta) return
      setPulling(true)
      setPullError(null)
      try {
        const result = await pullSegment(filter, staffEmail, label || undefined, activeSegmentId || undefined)
        await refreshLists()
        await loadExportRows(result.exportId)
      } catch (err) {
        setPullError(err instanceof Error ? err.message : 'Pull failed')
      } finally {
        setPulling(false)
      }
    },
    [filter, meta, staffEmail, loadExportRows, activeSegmentId, refreshLists],
  )

  const handleSave = useCallback(
    async (name: string, exportId?: string) => {
      if (!filter) return
      try {
        const persisted = await persistSavedSegment(
          {
            id: activeSegmentId || '',
            name,
            filter,
            lastCount: preview?.count,
            updatedAt: new Date().toISOString(),
            exportIds: exportId ? [exportId] : undefined,
          },
          staffEmail,
          activeSegmentId,
          exportId,
        )
        setActiveSegmentId(persisted.id)
        await refreshLists()
      } catch (err) {
        window.alert(err instanceof Error ? err.message : 'Save failed')
      }
    },
    [filter, preview?.count, activeSegmentId, staffEmail, refreshLists],
  )

  if (metaError) {
    return (
      <Layout onHome={goHome}>
        <div className="alert error">
          Cannot load segment meta: {metaError}. Check API connectivity and staff auth.
        </div>
      </Layout>
    )
  }

  if (!meta) {
    return (
      <Layout>
        <div className="loading-screen">Loading Segment Studio…</div>
      </Layout>
    )
  }

  if (rowsLoading) {
    return (
      <Layout>
        <div className="loading-screen">Materializing walk list…</div>
      </Layout>
    )
  }

  if (view.kind === 'home') {
    return (
      <Layout onHome={goHome}>
        <Home
          saved={saved}
          recent={recent}
          onNew={startNew}
          onOpenArmReview={() => setView({ kind: 'arm-review' })}
          onOpenSaved={openSaved}
          onOpenExport={loadExportRows}
          onDeleteSaved={handleDeleteSaved}
          onDeleteExport={handleDeleteExport}
          deletingId={deletingId}
          awaitingReview={armAwaitingCount}
        />
      </Layout>
    )
  }

  if (view.kind === 'arm-review') {
    return (
      <Layout onHome={goHome}>
        <ArmReview staffEmail={staffEmail} onBack={goHome} onQueueChange={bumpArmQueue} />
      </Layout>
    )
  }

  if (view.kind === 'results' && filter) {
    return (
      <Layout onHome={goHome}>
        <ResultsGrid
          rows={rows}
          filter={filter}
          exportId={view.exportId}
          onSave={(name) => void handleSave(name, view.exportId)}
          onHome={goHome}
        />
      </Layout>
    )
  }

  if (view.kind === 'wizard' && filter) {
    const step = view.step
    return (
      <Layout step={step} onHome={goHome}>
        {step === 1 && (
          <StepGeography
            meta={meta}
            filter={filter}
            onChange={setFilter}
            preview={preview}
            previewLoading={previewLoading}
            previewError={previewError}
            staffEmail={staffEmail}
            onNext={() => setView({ kind: 'wizard', step: 2 })}
            onReset={() => filter && setFilter(resetGeography(filter))}
          />
        )}
        {step === 2 && (
          <StepCriteria
            meta={meta}
            filter={filter}
            onChange={setFilter}
            preview={preview}
            previewLoading={previewLoading}
            previewError={previewError}
            onBack={() => setView({ kind: 'wizard', step: 1 })}
            onNext={() => setView({ kind: 'wizard', step: 3 })}
            onReset={() => filter && setFilter(resetCriteria(filter, meta))}
          />
        )}
        {step === 3 && (
          <StepReview
            meta={meta}
            filter={filter}
            preview={preview}
            previewLoading={previewLoading}
            previewError={previewError}
            pulling={pulling}
            pullError={pullError}
            onBack={() => setView({ kind: 'wizard', step: 2 })}
            onPull={handlePull}
          />
        )}
      </Layout>
    )
  }

  return null
}

export default App