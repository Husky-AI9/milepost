// Confluence is an optional product for this app. Reads run as the user so people
// only scan pages they can see.
import api, { route } from '@forge/api';
import { htmlToText } from '../lib/extract.js';

async function call(asUser, path, options) {
  const client = asUser ? api.asUser() : api.asApp();
  const res = await client.requestConfluence(path, {
    ...options,
    headers: { Accept: 'application/json', ...(options?.body ? { 'Content-Type': 'application/json' } : {}) },
  });
  if (!res.ok) {
    const err = new Error(`Confluence responded ${res.status}: ${(await res.text()).slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  return res.status === 204 ? null : res.json();
}

export async function getPage(pageId, { asUser = true } = {}) {
  const page = await call(asUser, route`/wiki/api/v2/pages/${pageId}?body-format=storage`);
  const base = page?._links?.base || '';
  return {
    id: String(page.id),
    title: page.title,
    url: page?._links?.webui ? `${base}${page._links.webui}` : null,
    text: htmlToText(page?.body?.storage?.value || ''),
    createdAt: page.createdAt || null,
  };
}

export async function createPage(spaceKey, title, storageHtml) {
  const spaces = await call(false, route`/wiki/api/v2/spaces?keys=${spaceKey}`);
  const space = spaces?.results?.[0];
  if (!space) throw new Error(`Confluence space ${spaceKey} not found`);
  const page = await call(false, route`/wiki/api/v2/pages`, {
    method: 'POST',
    body: JSON.stringify({ spaceId: space.id, status: 'current', title, body: { representation: 'storage', value: storageHtml } }),
  });
  return { id: String(page.id), url: page?._links?.webui ? `${page?._links?.base || ''}${page._links.webui}` : null };
}
