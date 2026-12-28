import { processAIQuery } from '@/lib/ai/aiEngine';
import { failure, HttpError, requireUser } from '@/lib/server/requireUser';

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const { message, history, currentRoute, useGemini } = await req.json();
    if (!message || typeof message !== 'string') throw new HttpError(400, 'Type a question first.');
    if (message.length > 4000) throw new HttpError(400, 'That message is too long.');
    // The role comes from the database, never from the browser.
    const response = await processAIQuery({ query: message, history: Array.isArray(history) ? history.slice(-20) : [], currentRoute, userRole: me.role, userName: me.name, userEmail: me.email, useGemini, authHeader: me.authHeader });
    return Response.json({ success: true, message: response });
  } catch (e) { return failure(e, 'POST /api/ai/chat'); }
}
