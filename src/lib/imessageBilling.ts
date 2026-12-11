export const BILLING_MESSAGES_NUMBER = "+14158234581";
export const IMESSAGE_WEB_ROUTE = "/imessage";
export const IMESSAGE_API_ORIGIN = (
  import.meta.env.VITE_IMESSAGE_API_ORIGIN || "https://msg.mnemos.chat"
).replace(/\/+$/, "");
export const IMESSAGE_HOME_URL = `${IMESSAGE_API_ORIGIN}/home`;

export type IMessageHomeSection = "overview" | "library" | "routines" | "keys" | "plan";
export type IMessageWebTab = "overview" | "library" | "routines" | "setup";

export function messagesConnectUrl(): string {
  return `sms:${BILLING_MESSAGES_NUMBER}?&body=CONNECT`;
}

export function messagesLinkUrl(): string {
  return `sms:${BILLING_MESSAGES_NUMBER}?&body=LINK`;
}

export function messagesOpenUrl(): string {
  return `sms:${BILLING_MESSAGES_NUMBER}`;
}

export function imessageHomeUrl(section?: IMessageHomeSection): string {
  return section ? `${IMESSAGE_HOME_URL}#${section}` : IMESSAGE_HOME_URL;
}

export function imessageWebUrl(tab?: IMessageWebTab): string {
  if (!tab || tab === "overview") return IMESSAGE_WEB_ROUTE;
  return `${IMESSAGE_WEB_ROUTE}?tab=${encodeURIComponent(tab)}`;
}
