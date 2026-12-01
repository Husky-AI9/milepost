// graph:connector lifecycle. No external system is involved: the data already lives
// in this app, so the admin just names the connection and ingestion starts.
import { setConnectionId, syncAll } from '../services/graph.js';

export async function onGraphConnectionChange(event) {
  const body = event?.body || event || {};
  const { action, connectionId } = body;
  if (action === 'CREATED' || action === 'UPDATED') {
    await setConnectionId(connectionId);
    const result = await syncAll();
    console.log('Teamwork Graph connected; pushed', result.pushed);
  } else if (action === 'DELETED') {
    await setConnectionId(null); // Atlassian deletes the ingested objects itself.
  }
  return { statusCode: 200 };
}
