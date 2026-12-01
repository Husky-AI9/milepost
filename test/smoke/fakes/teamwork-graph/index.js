export const pushed = [];
export const graph = { async setObjects(req) { pushed.push(...req.objects); return { success: true, results: { accepted: req.objects.map((o) => ({ entityType: 'atlassian:document', entityId: o.id })) } }; } };
