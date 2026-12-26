import { useState } from 'react';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Sheet } from '@/components/ui/Sheet';
import { closeSheet, useSheet, type SheetContent } from '@/store/sheet';

import { ChoosePlaylist } from './ChoosePlaylist';
import { ChooseOther, JoinQuestion } from './JoinPlaylists';
import { PlaylistMenu } from './PlaylistMenu';
import { PlaylistName } from './PlaylistName';
import { QuestionSheet } from './QuestionSheet';
import { SleepTimer } from './SleepTimer';
import { TrackMenu } from './TrackMenu';
import { UpdateSheet } from './UpdateSheet';

function forget(): void {
  // While it was sliding away something else may have been opened in it.
  if (useSheet.getState().isClosing) useSheet.setState({ content: null, isClosing: false });
}

/** All bottom sheets of the app, one at a time, above everything else. */
export function SheetHost() {
  const { content, isClosing } = useSheet();
  if (!content) return null;
  return (
    <Sheet isClosing={isClosing} onClose={closeSheet} onClosed={forget}>
      <Content content={content} />
    </Sheet>
  );
}

/** One step leads to another in the same sheet: the next one fades in while the sheet changes its height. */
function Content({ content }: { content: SheetContent }) {
  const [first] = useState(content);
  return (
    <Animated.ScrollView
      key={content.kind}
      entering={content === first ? undefined : FadeIn.duration(260)}
      // On a phone lying on its side a menu is taller than the screen.
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {content.kind === 'track' && <TrackMenu {...content} />}
      {content.kind === 'choosePlaylist' && <ChoosePlaylist tracks={content.tracks} />}
      {content.kind === 'playlistName' && <PlaylistName {...content} />}
      {content.kind === 'playlist' && <PlaylistMenu id={content.playlistId} title={content.title} />}
      {content.kind === 'join' && <ChooseOther playlistId={content.playlistId} title={content.title} />}
      {content.kind === 'joinWith' && <JoinQuestion {...content} />}
      {content.kind === 'sleep' && <SleepTimer />}
      {content.kind === 'update' && <UpdateSheet release={content.release} />}
      {content.kind === 'question' && <QuestionSheet {...content} />}
    </Animated.ScrollView>
  );
}
