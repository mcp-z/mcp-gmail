import type { gmail_v1 } from '@googleapis/gmail';
import isNotFound from './not-found.ts';
import waitFor from './wait-for.ts';

export type GoogleApisLike = gmail_v1.Gmail;
export type HttpClientLike = { getMessage?: (id: string, format?: string) => Promise<{ id?: string }> };

export default function waitForMessage(gmail: GoogleApisLike | HttpClientLike, id: string): Promise<unknown> {
  return waitFor(`message ${id}`, async () => {
    try {
      const googleApis = gmail as GoogleApisLike;
      if (googleApis.users?.messages?.get) {
        const resp = await googleApis.users.messages.get({ userId: 'me', id });
        return resp.data?.id ? resp.data : undefined;
      }
      const httpClient = gmail as HttpClientLike;
      if (typeof httpClient.getMessage === 'function') {
        const msg = await httpClient.getMessage(id, 'minimal');
        return msg?.id ? msg : undefined;
      }
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
    return undefined;
  });
}
