'use client'

import { useTransition } from 'react'
import { Eye, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import type { UserRole } from '@/types/database'
import { setPreviewRole } from './actions'

/**
 * Admin-only "view as" switch.
 *
 * This exists so the Manager Handbook boundary can actually be checked rather
 * than assumed — switch to `member`-equivalent and confirm the section and its
 * attachments disappear.
 */
const PREVIEW_ROLES: { value: UserRole | 'off'; label: string }[] = [
  { value: 'off', label: 'Yourself (admin)' },
  { value: 'manager', label: 'Manager' },
  { value: 'content_creator', label: 'Content creator' },
  { value: 'editor', label: 'Editor' },
  { value: 'viewer', label: 'Viewer' },
]

interface Props {
  effectiveRole: UserRole
  isImpersonating: boolean
}

export default function PreviewAs({ effectiveRole, isImpersonating }: Props) {
  const [pending, startTransition] = useTransition()

  function handleChange(value: string) {
    startTransition(async () => {
      try {
        await setPreviewRole(value === 'off' ? null : (value as UserRole))
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Could not switch preview')
      }
    })
  }

  return (
    <label className="flex items-center gap-2 text-sm">
      {pending ? (
        <Loader2 className="w-4 h-4 text-muted-foreground animate-spin" />
      ) : (
        <Eye className="w-4 h-4 text-muted-foreground" />
      )}
      <span className="text-muted-foreground">View as</span>
      <select
        value={isImpersonating ? effectiveRole : 'off'}
        onChange={(e) => handleChange(e.target.value)}
        disabled={pending}
        className="h-9 rounded-md border border-gray-200 bg-white px-2 text-sm outline-none focus:ring-2 focus:ring-gray-900/10 disabled:opacity-60"
      >
        {PREVIEW_ROLES.map((role) => (
          <option key={role.value} value={role.value}>
            {role.label}
          </option>
        ))}
      </select>
    </label>
  )
}
