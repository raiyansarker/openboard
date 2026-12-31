import type { Editor } from '@tiptap/core'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  maxPhotoBytes,
  maxPhotos,
  photoPath,
  photosIn,
  photoTypes,
  type RichDocument,
} from '../domain/rich-text'
import { newId } from './id'
import { errorText, type PhotoFiles } from './api'

// Preserve small originals. Larger camera images are reduced in the browser
// before they enter the same bounded multipart request as the document.
export async function preparePhoto(file: File) {
  if (!photoTypes.some((type) => type === file.type))
    throw new Error('Choose a JPEG, PNG or WebP photo.')
  const image = await createImageBitmap(file).catch(() => null)
  if (!image)
    throw new Error(
      file.size > maxPhotoBytes
        ? 'Photo is too large.'
        : 'This photo could not be opened. Choose another image.',
    )
  try {
    if (file.size <= maxPhotoBytes) return file
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Choose a photo under 512 KB.')
    let scale = Math.min(1, 2048 / Math.max(image.width, image.height))
    for (let attempt = 0; attempt < 6; attempt++) {
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/webp', 0.86),
      )
      if (blob && blob.size <= maxPhotoBytes) {
        return new File([blob], 'photo', { type: blob.type })
      }
      scale *= 0.75
    }
    throw new Error('This photo is too large. Try a smaller one.')
  } finally {
    image.close()
  }
}

export function usePhotoPreview(file: File | null) {
  const [preview, setPreview] = useState('')
  useEffect(() => {
    if (!file) {
      setPreview('')
      return
    }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  return file ? preview : ''
}

export function usePhotos(boardId: string, cardId: string) {
  const local = useRef(new Map<string, { file: File; url: string }>())
  const [preparing, setPreparing] = useState(false)
  const [error, setError] = useState('')
  const url = useCallback(
    (id: string) => local.current.get(id)?.url ?? photoPath(boardId, cardId, id),
    [boardId, cardId],
  )

  const clear = useCallback(() => {
    for (const photo of local.current.values()) URL.revokeObjectURL(photo.url)
    local.current.clear()
  }, [])
  useEffect(() => clear, [clear])

  async function insert(editor: Editor, files: File[]) {
    if (!files.length || preparing) return
    setError('')
    setPreparing(true)
    try {
      if (photosIn(editor.getJSON() as RichDocument).length + files.length > maxPhotos)
        throw new Error(`Add up to ${maxPhotos} photos.`)
      const ready: File[] = []
      for (const file of files) ready.push(await preparePhoto(file))
      if (editor.isDestroyed) return
      const nodes = ready.map((file) => {
        const id = newId()
        local.current.set(id, { file, url: URL.createObjectURL(file) })
        return { type: 'image', attrs: { id, alt: '' } }
      })
      // Leave a text cursor after the images. A node selection would replace
      // the last photo as soon as someone types a caption or adds another file.
      // The file picker can still own focus here. Hand it back before the
      // preview appears so the first keystroke reaches the new paragraph.
      editor.view.focus()
      editor
        .chain()
        .insertContent([...nodes, { type: 'paragraph' }])
        .scrollIntoView()
        .run()
      // Chrome only accepts typed characters once its caret has been armed by
      // a DOM selection write. Inserting the photo re-parents the caret's
      // paragraph past the uneditable photo view, which strands that state,
      // and ProseMirror skips the rewrite because the DOM selection still
      // reads as the same position. Write the range once more so the first
      // keystroke after an upload lands in the new paragraph.
      const selection = editor.view.dom.ownerDocument.getSelection()
      const at = editor.view.domAtPos(editor.state.selection.from)
      if (selection) {
        const range = editor.view.dom.ownerDocument.createRange()
        range.setStart(at.node, at.offset)
        selection.removeAllRanges()
        selection.addRange(range)
      }
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setPreparing(false)
    }
  }

  // Keep previews available for Undo but upload only the files still in the document.
  function uploads(document: RichDocument | null): PhotoFiles {
    const ids = new Set(photosIn(document).map((photo) => photo.attrs.id))
    return Array.from(local.current, ([id, { file }]) => ({ id, file })).filter(({ id }) =>
      ids.has(id),
    )
  }

  return {
    url,
    insert,
    uploads,
    preparing,
    error,
    reset() {
      clear()
      setError('')
    },
  }
}
