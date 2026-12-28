/** "Back" of a phone is Esc here, or the side button of a mouse. */
type Listener = () => boolean | null | undefined;

const listeners: Listener[] = [];

const BackHandler = {
  exitApp: () => undefined,
  addEventListener(_: string, listener: Listener) {
    listeners.push(listener);
    return {
      remove() {
        const at = listeners.lastIndexOf(listener);
        if (at >= 0) listeners.splice(at, 1);
      },
    };
  },
};

/** The last one to come is asked first. Returns false if nobody has anything to close. */
export const goBack = () => [...listeners].reverse().some((listener) => listener());

export default BackHandler;
