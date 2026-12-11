export const BILLING_MESSAGES_NUMBER = "+14158234581";
export const IMESSAGE_HOME_URL = "https://msg.mnemos.chat/home";

export type IMessageHomeSection = "overview" | "library" | "routines" | "keys" | "plan";

export function messagesConnectUrl(): string {
  return `sms:${BILLING_MESSAGES_NUMBER}?&body=CONNECT`;
}

export function imessageHomeUrl(section?: IMessageHomeSection): string {
  return section ? `${IMESSAGE_HOME_URL}#${section}` : IMESSAGE_HOME_URL;
}
