/** Outgoing email. The placeholder prints to the server console until a provider is registered. */
export interface Mailer {
  send(to: string, subject: string, text: string): Promise<void>;
}

export const consoleMailer: Mailer = {
  async send(to, subject, text) {
    console.log(`\n--- email to ${to} ---\n${subject}\n${text}\n---------------------\n`);
  },
};
