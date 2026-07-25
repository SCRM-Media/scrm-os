'use client'

import { useMemo, useState } from 'react'
import {
  BookOpen,
  Building2,
  ClipboardList,
  DollarSign,
  FileSignature,
  GraduationCap,
  KeyRound,
  Lock,
  Mail,
  Megaphone,
  Receipt,
  Scissors,
  Search,
  Settings,
  Share2,
  TrendingUp,
  UserPlus,
  Video,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import type { CategoryWithArticles, HandbookTree, ViewerContext } from '@/lib/queries/handbook'
import type { HandbookSection } from '@/types/database'
import ArticleCard from './article-card'
import PreviewAs from './preview-as'

// Categories store their icon as a lucide name, so the taxonomy can grow from
// the database without a code change. Anything unrecognised falls back.
const ICONS: Record<string, LucideIcon> = {
  Video, Scissors, Share2, Building2, Wrench, GraduationCap, ClipboardList, Mail,
  DollarSign, TrendingUp, Megaphone, FileSignature, Receipt, UserPlus, Settings, KeyRound,
}

function categoryIcon(name: string | null): LucideIcon {
  return (name && ICONS[name]) || BookOpen
}

const SECTION_COPY: Record<HandbookSection, { label: string; blurb: string }> = {
  team: {
    label: 'Team Handbook',
    blurb: 'Everything the whole team can read.',
  },
  manager: {
    label: 'Manager Handbook',
    blurb: 'Commercially sensitive. Admins and managers only.',
  },
}

interface Props {
  tree: HandbookTree
  viewer: ViewerContext
}

export default function HandbookClient({ tree, viewer }: Props) {
  const [section, setSection] = useState<HandbookSection>('team')
  const [categorySlug, setCategorySlug] = useState<string | null>(null)
  const [query, setQuery] = useState('')

  const sections: HandbookSection[] = viewer.canSeeManagerHandbook ? ['team', 'manager'] : ['team']

  // If a preview drops the viewer out of the manager section, don't strand them
  // on a tab they can no longer read.
  const activeSection = sections.includes(section) ? section : 'team'
  const categories = tree[activeSection] ?? []

  const searching = query.trim().length > 0

  // Search spans the section rather than the selected category — looking for one
  // answer shouldn't require knowing which category it was filed under.
  const results = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return null

    return categories
      .map((category) => ({
        ...category,
        handbook_article: category.handbook_article.filter((article) =>
          [article.title, article.summary ?? '', article.body ?? '']
            .join(' ')
            .toLowerCase()
            .includes(needle)
        ),
      }))
      .filter((category) => category.handbook_article.length > 0)
  }, [categories, query])

  const activeCategory =
    categories.find((c) => c.slug === categorySlug) ?? null

  const visible: CategoryWithArticles[] = searching
    ? results ?? []
    : activeCategory
      ? [activeCategory]
      : categories

  const totalArticles = categories.reduce((n, c) => n + c.handbook_article.length, 0)

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Handbook</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {SECTION_COPY[activeSection].blurb}
          </p>
        </div>
        {viewer.role === 'admin' && (
          <PreviewAs effectiveRole={viewer.effectiveRole} isImpersonating={viewer.isImpersonating} />
        )}
      </div>

      {viewer.isImpersonating && (
        <div className="mb-5 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <Lock className="w-4 h-4 shrink-0" />
          Previewing as <strong>{viewer.effectiveRole}</strong> — you are seeing exactly what they see.
        </div>
      )}

      {/* Search */}
      <div className="relative mb-5">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`Search ${SECTION_COPY[activeSection].label.toLowerCase()}…`}
          className="w-full h-11 pl-9 pr-3 rounded-lg border border-gray-200 bg-white text-sm outline-none focus:ring-2 focus:ring-gray-900/10 focus:border-gray-300"
        />
      </div>

      {/* Section tabs */}
      {sections.length > 1 && (
        <div className="flex gap-1 mb-6 p-1 bg-gray-100 rounded-lg w-fit">
          {sections.map((s) => (
            <button
              key={s}
              onClick={() => {
                setSection(s)
                setCategorySlug(null)
              }}
              className={cn(
                'px-4 py-1.5 rounded-md text-sm font-medium transition-colors',
                activeSection === s
                  ? 'bg-white text-gray-900 shadow-sm'
                  : 'text-muted-foreground hover:text-gray-900'
              )}
            >
              {s === 'manager' && <Lock className="w-3 h-3 inline-block mr-1.5 -mt-0.5" />}
              {SECTION_COPY[s].label}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-col lg:flex-row gap-6">
        {/* Category rail — horizontal chips on mobile, sticky list on desktop */}
        <nav className="lg:w-56 shrink-0">
          <div className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible pb-2 lg:pb-0 lg:sticky lg:top-6">
            <CategoryButton
              label="All"
              icon={BookOpen}
              count={totalArticles}
              active={categorySlug === null}
              onClick={() => setCategorySlug(null)}
            />
            {categories.map((category) => (
              <CategoryButton
                key={category.id}
                label={category.name}
                icon={categoryIcon(category.icon)}
                count={category.handbook_article.length}
                active={category.slug === categorySlug}
                onClick={() => setCategorySlug(category.slug)}
              />
            ))}
          </div>
        </nav>

        {/* Articles */}
        <div className="flex-1 min-w-0 space-y-6">
          {searching && (
            <p className="text-sm text-muted-foreground">
              {visible.reduce((n, c) => n + c.handbook_article.length, 0)} result
              {visible.reduce((n, c) => n + c.handbook_article.length, 0) === 1 ? '' : 's'} for “{query}”
            </p>
          )}

          {visible.map((category) => (
            <section key={category.id}>
              <div className="flex items-baseline justify-between gap-3 mb-2">
                <h2 className="text-sm font-semibold text-gray-900">{category.name}</h2>
                <span className="text-xs text-muted-foreground shrink-0">
                  {category.handbook_article.length}
                  {category.handbook_article.length === 1 ? ' article' : ' articles'}
                </span>
              </div>
              {category.description && !searching && (
                <p className="text-sm text-muted-foreground mb-3">{category.description}</p>
              )}

              <div className="space-y-2">
                {category.handbook_article.map((article) => (
                  <ArticleCard key={article.id} article={article} canEdit={viewer.canEdit} />
                ))}

                {category.handbook_article.length === 0 && (
                  <div className="rounded-lg border border-dashed border-gray-200 px-4 py-6 text-center">
                    <p className="text-sm text-muted-foreground">Nothing filed here yet.</p>
                    {viewer.canEdit && (
                      <p className="text-xs text-muted-foreground mt-1">
                        Add an article to start filling this category.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </section>
          ))}

          {visible.length === 0 && (
            <div className="rounded-lg border border-dashed border-gray-200 px-4 py-12 text-center">
              <BookOpen className="w-6 h-6 mx-auto text-gray-300 mb-2" />
              <p className="text-sm font-medium text-gray-900">
                {searching ? 'No matches' : 'The handbook is empty'}
              </p>
              <p className="text-sm text-muted-foreground mt-1">
                {searching
                  ? 'Try a different word, or clear the search.'
                  : 'Categories are set up and waiting for content.'}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function CategoryButton({
  label,
  icon: Icon,
  count,
  active,
  onClick,
}: {
  label: string
  icon: LucideIcon
  count: number
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'flex items-center gap-2.5 px-3 py-2 rounded-md text-sm text-left transition-colors shrink-0 lg:w-full',
        active ? 'bg-gray-900 text-white' : 'text-gray-700 hover:bg-gray-100'
      )}
    >
      <Icon className="w-4 h-4 shrink-0" />
      <span className="truncate">{label}</span>
      <span
        className={cn(
          'ml-auto text-xs tabular-nums shrink-0',
          active ? 'text-white/60' : 'text-muted-foreground'
        )}
      >
        {count}
      </span>
    </button>
  )
}
