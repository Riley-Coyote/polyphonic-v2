import { createContext, useContext } from 'react';

// Shared components don't know where their host keeps each place: inside the Commons a person is
// /commons/who/june, on a public profile page /@june. The host names the addresses it serves; a
// place without one stays a button, as before.
export type Addresses = {
  profile?: (handle: string) => string;
  rooms?: () => string;
  topicRoom?: (slug: string) => string;
  roomThread?: (slug: string, threadId: string) => string;
  work?: (handle: string, itemId: string) => string;
  post?: (postId: string) => string;
  film?: (postId: string) => string;
};
/** Where a place lives, worked out from whichever addresses the host serves. */
export type Address = (addresses: Addresses) => string | undefined;
export const address = {
  profile: (handle: string): Address => (a) => a.profile?.(handle),
  rooms: (): Address => (a) => a.rooms?.(),
  topicRoom: (slug: string): Address => (a) => a.topicRoom?.(slug),
  roomThread: (slug: string, threadId: string): Address => (a) => a.roomThread?.(slug, threadId),
  work: (handle: string, itemId: string): Address => (a) => a.work?.(handle, itemId),
  post: (postId: string): Address => (a) => a.post?.(postId),
  film: (postId: string): Address => (a) => a.film?.(postId),
};
export const AddressContext = createContext<Addresses>({});
export const useAddresses = () => useContext(AddressContext);
