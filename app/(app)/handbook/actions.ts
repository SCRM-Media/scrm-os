'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { HandbookArticleStatus, HandbookSection, UserRole } from '@/types/database'

const PATH = '/handbook'

// Documents the library is meant to hold, plus the image types used for inline
// embeds in article bodies. Anything else is refused before it reaches storage.
const DOCUMENT_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
]

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

/** Keeps the original name readable in storage without letting it escape its folder. */
function safeFileName(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 120)
}

async function assertCanEdit() {
  const supabase = await createClient()
  const { data } = await supabase.rpc('can_edit_handbook')
  if (!data) throw new Error('Not authorised to edit the handbook')
  return supabase
}

// ============================================================
// Categories
// ============================================================

const categorySchema = z.object({
  section: z.enum(['team', 'manager'] as [HandbookSection, ...HandbookSection[]]),
  name: z.string().min(1, 'Name is required'),
  description: z.string().optional(),
  icon: z.string().optional(),
  sort_order: z.number().int().optional(),
})

export type CategoryFormData = z.infer<typeof categorySchema>

export async function createCategory(data: CategoryFormData) {
  const parsed = categorySchema.parse(data)
  const supabase = await assertCanEdit()

  // Mirrors the CHECK constraint in the migration so the user gets a sentence
  // instead of a Postgres violation.
  const name =
    parsed.section === 'manager' && !parsed.name.startsWith('Internal ')
      ? `Internal ${parsed.name}`
      : parsed.name

  const { error } = await supabase.from('handbook_category').insert({
    section: parsed.section,
    name,
    slug: slugify(name),
    description: parsed.description || null,
    icon: parsed.icon || null,
    sort_order: parsed.sort_order ?? 0,
  })

  if (error) throw new Error(error.message)
  revalidatePath(PATH)
}

export async function updateCategory(id: string, data: Partial<CategoryFormData>) {
  const supabase = await assertCanEdit()
  const { error } = await supabase
    .from('handbook_category')
    .update({
      ...(data.name ? { name: data.name, slug: slugify(data.name) } : {}),
      ...(data.description !== undefined ? { description: data.description || null } : {}),
      ...(data.icon !== undefined ? { icon: data.icon || null } : {}),
      ...(data.sort_order !== undefined ? { sort_order: data.sort_order } : {}),
      ...(data.section ? { section: data.section } : {}),
    })
    .eq('id', id)

  if (error) throw new Error(error.message)
  revalidatePath(PATH)
}

/** Archive, never delete — the guardrail on this whole feature. */
export async function archiveCategory(id: string) {
  const supabase = await assertCanEdit()
  const { error } = await supabase
    .from('handbook_category')
    .update({ is_archived: true })
    .eq('id', id)

  if (error) throw new Error(error.message)
  revalidatePath(PATH)
}

// ============================================================
// Articles
// ============================================================

const articleSchema = z.object({
  category_id: z.string().uuid(),
  title: z.string().min(1, 'Title is required'),
  summary: z.string().optional(),
  body: z.string().optional(),
  status: z
    .enum(['draft', 'published'] as [HandbookArticleStatus, ...HandbookArticleStatus[]])
    .optional(),
  sort_order: z.number().int().optional(),
})

export type ArticleFormData = z.infer<typeof articleSchema>

export async function createArticle(data: ArticleFormData) {
  const parsed = articleSchema.parse(data)
  const supabase = await assertCanEdit()
  const { data: { user } } = await supabase.auth.getUser()

  const { data: created, error } = await supabase
    .from('handbook_article')
    .insert({
      category_id: parsed.category_id,
      title: parsed.title,
      slug: `${slugify(parsed.title)}-${Date.now().toString(36)}`,
      summary: parsed.summary || null,
      body: parsed.body || null,
      status: parsed.status ?? 'draft',
      sort_order: parsed.sort_order ?? 0,
      created_by: user?.id ?? null,
      updated_by: user?.id ?? null,
    })
    .select('id')
    .single()

  if (error) throw new Error(error.message)
  revalidatePath(PATH)
  return created.id
}

export async function updateArticle(id: string, data: Partial<ArticleFormData>) {
  const supabase = await assertCanEdit()
  const { data: { user } } = await supabase.auth.getUser()

  const { error } = await supabase
    .from('handbook_article')
    .update({
      ...(data.title ? { title: data.title } : {}),
      ...(data.summary !== undefined ? { summary: data.summary || null } : {}),
      ...(data.body !== undefined ? { body: data.body || null } : {}),
      ...(data.status ? { status: data.status } : {}),
      ...(data.category_id ? { category_id: data.category_id } : {}),
      ...(data.sort_order !== undefined ? { sort_order: data.sort_order } : {}),
      updated_by: user?.id ?? null,
    })
    .eq('id', id)

  if (error) throw new Error(error.message)
  revalidatePath(PATH)
}

export async function archiveArticle(id: string) {
  const supabase = await assertCanEdit()
  const { error } = await supabase
    .from('handbook_article')
    .update({ is_archived: true })
    .eq('id', id)

  if (error) throw new Error(error.message)
  revalidatePath(PATH)
}

// ============================================================
// Attachments
// ============================================================

/**
 * Upload a file against an article.
 *
 * The storage path is derived from the article's own category section, never
 * from anything the client sends — that leading path segment is what the
 * storage policies gate on, so letting a caller choose it would hand them the
 * key to the manager section.
 */
export async function uploadAttachment(articleId: string, formData: FormData) {
  const supabase = await assertCanEdit()
  const file = formData.get('file')

  if (!(file instanceof File) || file.size === 0) {
    throw new Error('No file provided')
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('File is larger than the 25 MB limit')
  }
  if (![...DOCUMENT_TYPES, ...IMAGE_TYPES].includes(file.type)) {
    throw new Error(`Unsupported file type: ${file.type || 'unknown'}`)
  }

  const { data: article, error: articleError } = await supabase
    .from('handbook_article')
    .select('id, handbook_category!inner(section)')
    .eq('id', articleId)
    .single()

  if (articleError || !article) throw new Error('Article not found')

  const section = (article as unknown as { handbook_category: { section: HandbookSection } })
    .handbook_category.section

  const storagePath = `${section}/${articleId}/${crypto.randomUUID()}-${safeFileName(file.name)}`

  const { error: uploadError } = await supabase.storage
    .from('handbook')
    .upload(storagePath, file, { contentType: file.type, upsert: false })

  if (uploadError) throw new Error(uploadError.message)

  const { data: { user } } = await supabase.auth.getUser()
  const { error: insertError } = await supabase.from('handbook_attachment').insert({
    article_id: articleId,
    file_name: file.name,
    storage_path: storagePath,
    mime_type: file.type,
    size_bytes: file.size,
    uploaded_by: user?.id ?? null,
  })

  // Don't leave an orphaned object behind if the row fails to write.
  if (insertError) {
    await supabase.storage.from('handbook').remove([storagePath])
    throw new Error(insertError.message)
  }

  revalidatePath(PATH)
}

export async function deleteAttachment(attachmentId: string) {
  const supabase = await assertCanEdit()

  const { data: attachment } = await supabase
    .from('handbook_attachment')
    .select('storage_path')
    .eq('id', attachmentId)
    .single()

  if (!attachment) throw new Error('Attachment not found')

  await supabase.storage.from('handbook').remove([attachment.storage_path])
  const { error } = await supabase.from('handbook_attachment').delete().eq('id', attachmentId)

  if (error) throw new Error(error.message)
  revalidatePath(PATH)
}

/**
 * Mint a signed URL on demand, at click time.
 *
 * Deliberately not pre-generated with the page: a signed URL baked into HTML
 * outlives the render and can be copied out of the markup.
 */
export async function requestAttachmentUrl(attachmentId: string): Promise<string | null> {
  const supabase = await createClient()

  const { data: attachment } = await supabase
    .from('handbook_attachment')
    .select('storage_path')
    .eq('id', attachmentId)
    .maybeSingle()

  if (!attachment) return null

  const { data, error } = await supabase.storage
    .from('handbook')
    .createSignedUrl(attachment.storage_path, 60)

  return error ? null : data.signedUrl
}

// ============================================================
// Preview as
// ============================================================

/**
 * Admin-only "view as" toggle. Pass null to stop previewing.
 *
 * This is the intended way to verify the guardrail that a member cannot reach
 * Manager Handbook content. `effective_user_role()` ignores this column unless
 * the real role is admin, so it can only ever narrow what is visible.
 */
export async function setPreviewRole(role: UserRole | null) {
  const supabase = await createClient()
  const { data: isAdmin } = await supabase.rpc('is_admin')
  if (!isAdmin) throw new Error('Only admins can preview as another role')

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('Not signed in')

  const { error } = await supabase
    .from('user_profiles')
    .update({ impersonating_role: role })
    .eq('id', user.id)

  if (error) throw new Error(error.message)
  revalidatePath(PATH)
}
