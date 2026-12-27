import { useRouter } from 'expo-router';

import { Row } from '@/components/lists/Row';
import { Card } from '@/components/lists/Shelf';
import { Cover } from '@/components/ui/Cover';
import { useArtistPhoto } from '@/services/artists';
import { openArtist } from '@/services/openArtist';
import { GUTTER } from '@/theme';

const SIZE = 104;
const NAME = 32;

export function ArtistCard({ name, size }: { name: string; size: number }) {
  const router = useRouter();
  const photo = useArtistPhoto(name);
  return (
    <Card
      title={name}
      cover={<Cover url={photo} size={size} isFace />}
      size={size}
      isCentred
      onPress={() => openArtist(name, router)}
    />
  );
}

/** Artists by name alone: their photos arrive as the row is scrolled. */
export function ArtistShelf({ names }: { names: readonly string[] }) {
  return (
    <Row items={names} keyOf={(name) => name} width={SIZE} height={SIZE + NAME} gap={16} side={GUTTER}>
      {(name) => <ArtistCard name={name} size={SIZE} />}
    </Row>
  );
}
