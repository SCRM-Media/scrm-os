'use client'

import { useState, useTransition } from 'react'
import { ChevronRight, Download, FileText, Loader2, Paperclip } from 'lucide-react'
import { toast } from 'sonner'
import { cn, fileKindLabel, formatFileSize } from '@/lib/utils'
import type { ArticleWithAttachments } from '@/lib/queries/handbook'
import { requestAttachmentUrl } from './actions'
import AttachmentUploader from './attachment-uploader'

interface Props {
  article: ArticleWithAttachments
  canEdit: boolean
}

export default function ArticleCard({ article, canEdit }: Props) {
  const [open, setOpen] = useState(false)
  const attachments = article.handbook_attachment

  return (
    <article className="rounded-lg border border-gray-200 bg-white overflow-hidden">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-start gap-3 px-4 py-3.5 text-left hover:bg-gray-50 transition-colors"
      >
        <ChevronRight
          className={cn(
            'w-4 h-4 mt-0.5 shrink-0 text-muted-foreground transition-transform',
            open && 'rotate-90'
          )}
        />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-medium text-gray-900 text-[15px]">{article.title}</h3>
            {article.status === 'draft' && (
              <span className="text-[10px] font-semibold uppercase tracking-wide bg-gray-100 text-gray-600 rounded px-1.5 py-0.5">
                Draft
              </span>
            )}
          </div>
          {article.summary && (
            <p className="text-sm text-muted-foreground mt-0.5 line-clamp-2">{article.summary}</p>
          )}
        </div>
        {attachments.length > 0 && (
          <span className="flex items-center gap-1 text-xs text-muted-foreground shrink-0 mt-0.5">
            <Paperclip className="w-3.5 h-3.5" />
            {attachments.length}
          </span>
        )}
      </button>

      {open && (
        <div className="border-t border-gray-100 px-4 py-4 space-y-4">
          {article.body ? (
            /*
             * Article bodies are rich text authored only by admins and managers,
             * who already have write access to every handbook table — so this
             * renders as-is. If authorship is ever opened up beyond that, this
             * needs to run through a sanitiser first.
             */
            <div
              className="prose prose-sm max-w-none text-gray-700 prose-headings:text-gray-900 prose-a:text-blue-600 prose-img:rounded-md"
              dangerouslySetInnerHTML={{ __html: article.body }}
            />
          ) : (
            <p className="text-sm text-muted-foreground italic">
              No content yet.
              {canEdit && ' Paste the document body in to fill this out.'}
            </p>
          )}

          {attachments.length > 0 && (
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground mb-2">
                Attachments
              </p>
              <ul className="space-y-1.5">
                {attachments.map((attachment) => (
                  <AttachmentRow
                    key={attachment.id}
                    id={attachment.id}
                    fileName={attachment.file_name}
                    mimeType={attachment.mime_type}
                    sizeBytes={attachment.size_bytes}
                  />
                ))}
              </ul>
            </div>
          )}

          {canEdit && <AttachmentUploader articleId={article.id} />}
        </div>
      )}
    </article>
  )
}

function AttachmentRow({
  id,
  fileName,
  mimeType,
  sizeBytes,
}: {
  id: string
  fileName: string
  mimeType: string | null
  sizeBytes: number | null
}) {
  const [pending, startTransition] = useTransition()

  // The signed URL is minted at click time, not baked into the page — a URL
  // rendered into HTML outlives the render and can be lifted out of the markup.
  function handleOpen() {
    startTransition(async () => {
      const url = await requestAttachmentUrl(id)
      if (!url) {
        toast.error("That file isn't available to you.")
        return
      }
      window.open(url, '_blank', 'noopener,noreferrer')
    })
  }

  return (
    <li>
      <button
        onClick={handleOpen}
        disabled={pending}
        className="w-full flex items-center gap-3 px-3 py-2 rounded-md border border-gray-200 hover:bg-gray-50 transition-colors text-left disabled:opacity-60"
      >
        <FileText className="w-4 h-4 shrink-0 text-muted-foreground" />
        <span className="flex-1 min-w-0 truncate text-sm text-gray-900">{fileName}</span>
        <span className="text-[10px] font-semibold tracking-wide text-muted-foreground bg-gray-100 rounded px-1.5 py-0.5 shrink-0">
          {fileKindLabel(fileName, mimeType)}
        </span>
        <span className="text-xs text-muted-foreground tabular-nums shrink-0 w-16 text-right">
          {formatFileSize(sizeBytes)}
        </span>
        {pending ? (
          <Loader2 className="w-4 h-4 shrink-0 text-muted-foreground animate-spin" />
        ) : (
          <Download className="w-4 h-4 shrink-0 text-muted-foreground" />
        )}
      </button>
    </li>
  )
}
