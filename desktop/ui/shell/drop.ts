import type { DeviceSong } from 'holy-player';
import { router } from 'expo-router';

import { describeSong } from '@/providers/LocalProvider';
import { openText } from '@/services/openText';
import { playTracks } from '@/services/player/controller';

import { holy } from '../bridge';
import { useShell } from './state';

/** Files opened with the app, or dropped on it: they play at once, whole folders too. */
async function playFiles(paths: string[]) {
  const songs = await holy.ask<DeviceSong[]>('music:describe', paths);
  if (songs.length > 0) await playTracks(songs.map(describeSong));
}

export function listenToDrops(): () => void {
  let depth = 0;
  const show = (isDropping: boolean) => {
    if (!isDropping) depth = 0;
    useShell.setState({ isDropping });
  };
  const isWelcome = ({ dataTransfer }: DragEvent) =>
    dataTransfer?.types.some(
      (type) => type === 'Files' || type === 'text/uri-list' || type === 'text/plain',
    ) ?? false;
  const onEnter = (event: DragEvent) => {
    if (!isWelcome(event)) return;
    depth++;
    show(true);
  };
  const onLeave = () => {
    if (--depth <= 0) show(false);
  };
  const onOver = (event: DragEvent) => event.preventDefault();
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    show(false);
    const { files } = event.dataTransfer ?? {};
    const text = event.dataTransfer?.getData('text/uri-list') || event.dataTransfer?.getData('text/plain');
    if (files?.length) void playFiles([...files].map((file) => holy.pathOf(file)).filter(Boolean));
    else if (text) void openText(text.trim(), router);
  };
  const events = { dragenter: onEnter, dragleave: onLeave, dragover: onOver, drop: onDrop };
  for (const [name, listener] of Object.entries(events))
    window.addEventListener(name, listener as EventListener);
  const stop = holy.on('open:files', (paths: string[]) => void playFiles(paths));
  return () => {
    stop();
    for (const [name, listener] of Object.entries(events))
      window.removeEventListener(name, listener as EventListener);
  };
}
