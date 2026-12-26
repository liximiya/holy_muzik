import { useEffect, useId } from 'react';
import { scheduleOnRN } from 'react-native-worklets';

type Call = (...args: unknown[]) => void;

/** Functions of the components that are on the screen now. */
const calls = new Map<string, Call>();

function call(id: string, args: unknown[]): void {
  calls.get(id)?.(...args);
}

/**
 * Makes a function of a component callable from worklets: `const stop = useFromUI(() => …)`.
 *
 * Handing such a function straight to `scheduleOnRN` keeps the whole component in memory for ever.
 * The worklet holds the function, the function sees the variables around it and through them the
 * worklet, and since the two live in different JavaScript engines, no garbage collector notices the
 * ring. Every visit to the lyrics cost 3-5 MB that way. So the worklet gets only a name, and the
 * function is looked up by it while the component exists.
 *
 * Functions declared outside of components (`scheduleOnRN(skipTo, 3)`) are safe as they are.
 */
export function useFromUI<Args extends unknown[]>(run: (...args: Args) => void): (...args: Args) => void {
  const id = useId();
  useEffect(() => {
    calls.set(id, run as Call);
    return () => void calls.delete(id);
  }, [id, run]);
  return (...args: Args) => {
    'worklet';
    scheduleOnRN(call, id, args);
  };
}
