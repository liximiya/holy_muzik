import { useState } from 'react';
import Animated from 'react-native-reanimated';

import { Appear } from '@/components/ui/Appear';
import { Sheet } from '@/components/ui/Sheet';
import { useFadingEdges } from '@/hooks/useFadingEdges';
import { closeSheet, useSheet, type SheetContent } from '@/store/sheet';

import { ChooseArtist } from './ChooseArtist';
import { ChoosePlaylist } from './ChoosePlaylist';
import { ChooseOther, JoinQuestion } from './JoinPlaylists';
import { MoveWords } from './MoveWords';
import { PlaylistMenu } from './PlaylistMenu';
import { PlaylistName } from './PlaylistName';
import { QuestionSheet } from './QuestionSheet';
import { RefuseMenu } from './RefuseMenu';
import { RemovePhoneSongs } from './RemovePhoneSongs';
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
  // A long menu does not fit into the screen.
  const edges = useFadingEdges(56);
  return (
    <Animated.ScrollView
      key={content.kind}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      {...edges}
    >
      <Appear duration={content === first ? 0 : 260}>
        {content.kind === 'track' && <TrackMenu {...content} />}
        {content.kind === 'artists' && <ChooseArtist track={content.track} />}
        {content.kind === 'refuse' && <RefuseMenu track={content.track} />}
        {content.kind === 'removePhoneSongs' && <RemovePhoneSongs tracks={content.tracks} />}
        {content.kind === 'choosePlaylist' && <ChoosePlaylist tracks={content.tracks} />}
        {content.kind === 'playlistName' && <PlaylistName {...content} />}
        {content.kind === 'playlist' && <PlaylistMenu id={content.playlistId} title={content.title} />}
        {content.kind === 'join' && <ChooseOther playlistId={content.playlistId} title={content.title} />}
        {content.kind === 'joinWith' && <JoinQuestion {...content} />}
        {content.kind === 'sleep' && <SleepTimer />}
        {content.kind === 'moveWords' && <MoveWords />}
        {content.kind === 'update' && <UpdateSheet release={content.release} />}
        {content.kind === 'question' && <QuestionSheet {...content} />}
      </Appear>
    </Animated.ScrollView>
  );
}
