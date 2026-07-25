import { createClient } from '@/lib/supabase/server'
import type {
  HandbookArticle,
  HandbookAttachment,
  HandbookCategory,
  HandbookSection,
  UserRole,
} from '@/types/database'

export type ArticleWithAttachments = HandbookArticle & {
  handbook_attachment: HandbookAttachment[]
}

export type CategoryWithArticles = HandbookCategory & {
  handbook_article: ArticleWithAttachments[]
}

export type HandbookTree = Record<HandbookSection, CategoryWithArticles[]>

export type ViewerContext = {
  role: UserRole
  effectiveRole: UserRole
  isImpersonating: boolean
  canSeeManagerHandbook: boolean
  canEdit: boolean
}

/**
 * Who is looking, and what may they see.
 *
 * `effectiveRole` is the impersonated role when an admin is previewing as a
 * lower tier — that is what visibility is decided on. `canEdit` deliberately
 * follows the REAL role so an admin doesn't lock themselves out of the preview.
 */
export async function getViewerContext(): Promise<ViewerContext> {
  const supabase = await createClient()

  const [{ data: role }, { data: effectiveRole }, { data: canSeeManagerHandbook }, { data: canEdit }] =
    await Promise.all([
      supabase.rpc('current_user_role'),
      supabase.rpc('effective_user_role'),
      supabase.rpc('can_read_manager_handbook'),
      supabase.rpc('can_edit_handbook'),
    ])

  return {
    role: (role ?? 'viewer') as UserRole,
    effectiveRole: (effectiveRole ?? role ?? 'viewer') as UserRole,
    isImpersonating: Boolean(role && effectiveRole && role !== effectiveRole),
    canSeeManagerHandbook: Boolean(canSeeManagerHandbook),
    canEdit: Boolean(canEdit),
  }
}

/**
 * The whole library in one shot, grouped by section.
 *
 * There is no section filter in this query on purpose: RLS already refuses to
 * return manager-section rows to a member, so the API surface and the security
 * boundary can't drift apart. If a member ever sees a manager row here, the
 * policy is wrong — not this function.
 */
export async function getHandbookTree(): Promise<HandbookTree> {
  const supabase = await createClient()

  const { data, error } = await supabase
    .from('handbook_category')
    .select('*, handbook_article(*, handbook_attachment(*))')
    .eq('is_archived', false)
    .order('sort_order')

  if (error) throw error

  const categories = (data ?? []) as CategoryWithArticles[]

  for (const category of categories) {
    category.handbook_article = (category.handbook_article ?? [])
      .filter((a) => !a.is_archived)
      .sort((a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title))

    for (const article of category.handbook_article) {
      article.handbook_attachment = (article.handbook_attachment ?? []).sort(
        (a, b) => a.sort_order - b.sort_order || a.file_name.localeCompare(b.file_name)
      )
    }
  }

  return {
    team: categories.filter((c) => c.section === 'team'),
    manager: categories.filter((c) => c.section === 'manager'),
  }
}

/**
 * Short-lived signed URL for a private attachment.
 *
 * Returns null rather than throwing when the caller isn't entitled to the file,
 * so a UI that somehow renders a forbidden attachment degrades to a dead button
 * instead of leaking the object path in an error.
 */
export async function getAttachmentUrl(
  attachmentId: string,
  expiresInSeconds = 60
): Promise<string | null> {
  const supabase = await createClient()

  // Reading the row is itself the authorisation check — RLS ties the attachment
  // to its article's category section.
  const { data: attachment } = await supabase
    .from('handbook_attachment')
    .select('storage_path')
    .eq('id', attachmentId)
    .maybeSingle()

  if (!attachment) return null

  const { data, error } = await supabase.storage
    .from('handbook')
    .createSignedUrl(attachment.storage_path, expiresInSeconds)

  if (error) return null
  return data.signedUrl
}
