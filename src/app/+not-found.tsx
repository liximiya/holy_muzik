import { Redirect } from 'expo-router';

/** There is no page at this address: the link is wrong or came from another version of the app. */
export default function NotFound() {
  return <Redirect href="/" />;
}
