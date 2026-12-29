import type { gmail_v1 } from '@googleapis/gmail';
import isNotFound from './not-found.ts';
import waitFor from './wait-for.ts';

export default function waitForLabel(gmail: gmail_v1.Gmail, id: string): Promise<gmail_v1.Schema$Label> {
  return waitFor(`label ${id}`, async () => {
    try {
      const resp = await gmail.users.labels.get({ userId: 'me', id });
      return resp.data?.id ? resp.data : undefined;
    } catch (error) {
      if (!isNotFound(error)) throw error;
      return undefined;
    }
  });
}
