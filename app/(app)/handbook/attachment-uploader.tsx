'use client'

import { useRef, useState, useTransition } from 'react'
import { Loader2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { uploadAttachment } from './actions'

const ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg,.webp,.gif'

interface Props {
  articleId: string
}

export default function AttachmentUploader({ articleId }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [pending, startTransition] = useTransition()

  function send(files: FileList | null) {
    if (!files || files.length === 0) return

    startTransition(async () => {
      for (const file of Array.from(files)) {
        const formData = new FormData()
        formData.append('file', file)
        try {
          await uploadAttachment(articleId, formData)
          toast.success(`Uploaded ${file.name}`)
        } catch (error) {
          toast.error(error instanceof Error ? error.message : `Could not upload ${file.name}`)
        }
      }
      if (inputRef.current) inputRef.current.value = ''
    })
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        send(e.dataTransfer.files)
      }}
      className={cn(
        'rounded-md border border-dashed px-4 py-4 text-center transition-colors',
        dragging ? 'border-gray-900 bg-gray-50' : 'border-gray-200'
      )}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => send(e.target.files)}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={pending}
        className="inline-flex items-center gap-2 text-sm font-medium text-gray-900 disabled:opacity-60"
      >
        {pending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
        {pending ? 'Uploading…' : 'Add files'}
      </button>
      <p className="text-xs text-muted-foreground mt-1">
        Drop here, or click to browse. PDF, Word, Excel or images, up to 25 MB.
      </p>
    </div>
  )
}
