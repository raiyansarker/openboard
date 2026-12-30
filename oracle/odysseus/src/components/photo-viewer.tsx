import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { twMerge } from 'tailwind-merge'
import { photosIn, type RichDocument } from '../domain/rich-text'
import { ArrowLeft, ArrowRight, Image, Search } from './icons'
import { Modal } from './primitives'
import { Button } from './ui'

type Picture = { src: string; alt: string }

// Resolve only the photos belonging to the opened description or comment.
// Draft URL resolution stays with the editor that owns the files.
export function photoAlbum(document: RichDocument, url: (id: string) => string): Picture[] {
  return photosIn(document).map(({ attrs }) => ({ src: url(attrs.id), alt: attrs.alt }))
}

export function PhotoPreview({
  src,
  alt,
  id,
  selected,
  album,
  cover,
}: Picture & {
  id?: string
  selected?: boolean
  album?: () => Picture[]
  cover?: boolean
}) {
  const trigger = useId()
  const [pictures, setPictures] = useState<Picture[]>()
  const [failed, setFailed] = useState<string>()
  return (
    <>
      <button
        id={trigger}
        type="button"
        aria-label={cover ? 'View cover photo' : alt ? `View photo, ${alt}` : 'View photo'}
        aria-haspopup="dialog"
        className={twMerge(
          'group/preview relative grid max-w-full cursor-zoom-in place-items-center overflow-hidden rounded-xl',
          cover ? 'h-28 w-full bg-soft sm:h-36' : id ? 'min-h-14 min-w-12' : 'min-h-10 min-w-8',
          failed === src && 'bg-soft',
          selected && 'ring-2 ring-accent ring-offset-2',
        )}
        onClick={() => setPictures(album?.() ?? [{ src, alt }])}
      >
        {failed === src ? (
          <span className="flex items-center gap-2 px-3 py-2 text-xs text-muted">
            <Image /> Photo unavailable
          </span>
        ) : (
          <img
            // Media can arrive from the bucket rather than this origin, and a
            // credential-bearing image request needs CORS headers a private
            // bucket does not send. A plain image request loads either way,
            // and a same-origin address still carries the session cookie.
            data-photo={id}
            className={
              cover
                ? 'absolute inset-0 size-full object-cover'
                : 'block rounded-[inherit] bg-soft outline-1 -outline-offset-1 outline-ink/5'
            }
            loading={id || cover ? 'eager' : 'lazy'}
            draggable={false}
            alt={alt}
            src={src}
            onError={() => setFailed(src)}
          />
        )}
        {cover && (
          <span className="absolute right-3 bottom-3 rounded-full bg-ink/75 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-sm motion-safe:transition-opacity pointer-fine:opacity-0 pointer-fine:group-hover/preview:opacity-100 pointer-fine:group-focus-visible/preview:opacity-100">
            View photo
          </span>
        )}
      </button>
      {pictures &&
        createPortal(
          <PhotoViewer
            trigger={trigger}
            pictures={pictures}
            start={Math.max(
              0,
              pictures.findIndex((photo) => photo.src === src),
            )}
            close={() => setPictures(undefined)}
          />,
          document.body,
        )}
    </>
  )
}

const control =
  'size-9 rounded-full text-white enabled:hover:bg-white/15 enabled:hover:text-white focus-visible:outline-white pointer-coarse:size-11'

function PhotoViewer({
  trigger,
  pictures,
  start,
  close,
}: {
  trigger: string
  pictures: Picture[]
  start: number
  close: () => void
}) {
  const [index, setIndex] = useState(start)
  const [zoomWidth, setZoomWidth] = useState(0)
  const [failed, setFailed] = useState<string>()
  const image = useRef<HTMLImageElement>(null)
  const picture = pictures[index]
  const multiple = pictures.length > 1
  const zoomLabel = zoomWidth ? 'Fit photo' : 'Zoom in'

  const move = useCallback(
    (step: number) => {
      setZoomWidth(0)
      setIndex((current) => (current + step + pictures.length) % pictures.length)
    },
    [pictures.length],
  )

  useEffect(() => {
    if (!multiple) return
    const navigate = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) move(event.key === 'ArrowLeft' ? -1 : 1)
    }
    window.addEventListener('keydown', navigate, true)
    return () => window.removeEventListener('keydown', navigate, true)
  }, [multiple, move])

  function zoom(x?: number, y?: number) {
    const img = image.current
    if (!img?.naturalWidth || !img.parentElement) return
    const area = img.parentElement
    if (zoomWidth) {
      setZoomWidth(0)
      return
    }
    const box = img.getBoundingClientRect()
    const left = x === undefined ? box.width / 2 : x - box.left
    const top = y === undefined ? box.height / 2 : y - box.top
    // A long screenshot can still be a narrow strip at twice its fitted size.
    const width = Math.max(box.width * 2, Math.min(img.naturalWidth, area.clientWidth))
    const scale = width / box.width
    setZoomWidth(width)
    requestAnimationFrame(() => {
      area.scrollTo(left * scale - area.clientWidth / 2, top * scale - area.clientHeight / 2)
    })
  }

  if (!picture) return null
  return (
    <Modal
      wide
      title="Photo preview"
      className="bg-ink text-white"
      finalFocus={`[id="${trigger}"]`}
      onDismiss={close}
    >
      <div data-focus tabIndex={-1} className="flex h-full flex-col gap-3 p-3 outline-none sm:p-4">
        {failed === picture.src ? (
          <p role="status" className="m-auto text-sm text-white/80">
            Photo unavailable
          </p>
        ) : (
          <button
            type="button"
            aria-label={zoomWidth ? 'Zoom out of photo' : 'Zoom into photo'}
            className={twMerge(
              'flex min-h-0 flex-1 cursor-zoom-in overflow-auto overscroll-contain rounded-xl focus-visible:-outline-offset-2 focus-visible:outline-white/60 [scrollbar-width:thin]',
              zoomWidth && 'cursor-zoom-out',
            )}
            onClick={(event) => (event.detail ? zoom(event.clientX, event.clientY) : zoom())}
          >
            <img
              crossOrigin="use-credentials"
              ref={image}
              key={picture.src}
              className="m-auto shrink-0 rounded-lg select-none"
              style={zoomWidth ? { width: zoomWidth, maxWidth: 'none' } : { maxHeight: '100%' }}
              alt={picture.alt}
              src={picture.src}
              draggable={false}
              onError={() => setFailed(picture.src)}
            />
          </button>
        )}
        <div className="flex shrink-0 items-center gap-1 self-center rounded-full bg-white/10 p-1 empty:hidden">
          {multiple && (
            <>
              <Button
                variant="icon"
                className={control}
                aria-label="Previous photo"
                onClick={() => move(-1)}
              >
                <ArrowLeft size={18} />
              </Button>
              <span aria-live="polite" className="text-[13px] font-medium tabular-nums">
                {index + 1} / {pictures.length}
              </span>
              <Button
                variant="icon"
                className={control}
                aria-label="Next photo"
                onClick={() => move(1)}
              >
                <ArrowRight size={18} />
              </Button>
              {failed !== picture.src && <span className="h-4 w-px bg-white/20" />}
            </>
          )}
          {failed !== picture.src && (
            <Button
              variant="text"
              className="min-h-9 rounded-full px-3 text-white enabled:hover:bg-white/15 enabled:hover:no-underline focus-visible:outline-white pointer-coarse:min-h-11"
              onClick={() => zoom()}
            >
              <Search size={15} /> {zoomLabel}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}
