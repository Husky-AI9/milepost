export const pushed = [];
// The real ingestion API rejects unknown enum values with a 400 (e.g. category "document");
// check the same here so the smoke test catches it.
const CATEGORIES = new Set(['FOLDER', 'DOCUMENT', 'PRESENTATION', 'SPREADSHEET', 'IMAGE', 'AUDIO', 'VIDEO', 'PDF', 'SHORTCUT', 'CODE', 'ARCHIVE', 'FORM', 'WEB_PAGE', 'PAGE', 'BLOGPOST', 'OTHER']);
export const graph = {
  async setObjects(req) {
    for (const o of req.objects) {
      const category = o['atlassian:document']?.type?.category;
      if (!CATEGORIES.has(category)) throw new Error(`Failed to set objects: Bad Request - category "${category}" is not one of the accepted values`);
      if (!o.displayName || !o.lastUpdatedAt || !Array.isArray(o.permissions)) throw new Error('Failed to set objects: Bad Request - missing required fields');
    }
    pushed.push(...req.objects);
    return { success: true, results: { accepted: req.objects.map((o) => ({ entityType: 'atlassian:document', entityId: o.id })) } };
  },
};
