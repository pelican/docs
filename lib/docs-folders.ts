import { getBreadcrumbItems } from 'fumadocs-core/breadcrumb';
import { source } from '@/lib/source';

/**
 * The sidebar folders above a docs page: the first is its section ("Panel"), the rest its trail
 * (["Advanced"]). The sidebar lists a few pages at the top for the reading order (panel/install,
 * wings/install, panel/first-server); they still belong to the folder their file is in, so for
 * those the section comes from another page in the same folder.
 */
export function docsFolders(url: string): string[] {
  const folders = foldersInTree(url);
  if (folders.length > 0) return folders;

  const page = source.getPages().find((p) => p.url === url);
  if (!page || page.slugs.length < 2) return [];
  const sibling = source
    .getPages()
    .find((p) => p.slugs.length === 2 && p.slugs[0] === page.slugs[0] && foldersInTree(p.url).length > 0);
  return sibling ? foldersInTree(sibling.url).slice(0, 1) : [];
}

function foldersInTree(url: string): string[] {
  return getBreadcrumbItems(url, source.getPageTree())
    .map((item) => item.name)
    .filter((name): name is string => typeof name === 'string');
}
