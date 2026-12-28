/** On a computer one shares by pasting. */
const Share = {
  async share({ message, url }: { message?: string; url?: string }) {
    await navigator.clipboard.writeText(message ?? url ?? '');
    return { action: 'sharedAction' };
  },
};

export default Share;
