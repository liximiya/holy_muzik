import { useQuery } from '@tanstack/react-query';

import { portraitQuery } from '@/services/taste/portrait';

const NOBODY: string[] = [];

/** Artists who mean the most to the user, the dearest first. Not known at once after a start. */
export function useFavourites(): readonly string[] | undefined {
  const { data, isError } = useQuery({
    ...portraitQuery,
    select: ({ loved }) => loved.map(({ name }) => name),
  });
  return isError ? NOBODY : data;
}
