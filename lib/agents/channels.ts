// Contract for future WhatsApp and Telegram connectors. No connector exists yet.
export type InboundMessage = { channel: "whatsapp" | "telegram"; externalId: string; from: string; text: string };
export interface ChannelAdapter {
  verifyWebhook(req: Request): Promise<boolean>;
  parse(body: unknown): InboundMessage[];
  send(to: string, text: string, approvalId: string): Promise<void>; // sending requires an approval
}
