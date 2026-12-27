import { showToast } from '@/lib/toast';
import { leaveOut } from '@/services/player/controller';

import { say, type Subject } from './opinions';
import { isRefusedBy, refusals } from './portrait';

/** The user does not want this any more: it is gone from the queue, from the playlists and from the stream. */
export async function refuse(subject: Subject): Promise<void> {
  await say('never', subject);
  showToast({ key: 'toast.refused' });
  await leaveOut(isRefusedBy(await refusals()));
}
