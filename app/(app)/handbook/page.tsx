import { getHandbookTree, getViewerContext } from '@/lib/queries/handbook'
import HandbookClient from './handbook-client'

export const metadata = {
  title: 'Handbook — SCRM OS',
}

export default async function HandbookPage() {
  const [tree, viewer] = await Promise.all([getHandbookTree(), getViewerContext()])

  return <HandbookClient tree={tree} viewer={viewer} />
}
