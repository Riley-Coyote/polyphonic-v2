export const BILLING_MESSAGES_NUMBER = "+14158234581";

export function messagesConnectUrl(): string {
  return `sms:${BILLING_MESSAGES_NUMBER}?&body=CONNECT`;
}
